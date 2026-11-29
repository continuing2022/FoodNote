const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createDashScopeProvider } = require('../server/providers/dashscope-provider')
const { createProvider } = require('../server/providers')
const { loadConfig } = require('../server/config')

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const config = {
  dashscopeApiKey: 'sk-default-dashscope-key',
  dashscopeImageModel: 'qwen-image-edit',
  dashscopeGenerationTimeoutMs: 1000,
  dashscopeRequestTimeoutMs: 1000,
  maxUploadBytes: 1024,
  maxImageDimension: 6000
}
const input = { meal: { style: '插画' }, originalAsset: { buffer: PNG, mimeType: 'image/png' } }
const successBody = {
  output: {
    choices: [{
      message: {
        content: [{ image: 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/output.png' }]
      }
    }]
  },
  request_id: 'req-qwen-1'
}
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' }
})

test('DashScope provider sends base64 image + style prompt with per-request API Key override and downloads OSS image', async () => {
  const calls = []
  let persisted = false
  const provider = createDashScopeProvider({ ...config, dashscopeApiKey: '' }, {
    fetch: async (url, options) => {
      assert.equal(persisted, true)
      calls.push({ url, options })
      return calls.length === 1 ? jsonResponse(successBody) : new Response(PNG, { headers: { 'content-type': 'image/png' } })
    }
  })

  const output = await provider.stylize({
    ...input,
    apiKey: 'sk-user-override-key-1234',
    onSubmitted: async (marker) => {
      assert.equal(marker, 'dashscope:in-flight')
      persisted = true
    }
  })

  assert.equal(calls.length, 2)
  assert.equal(calls[0].url, 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-user-override-key-1234')
  const body = JSON.parse(calls[0].options.body)
  assert.equal(body.model, 'qwen-image-edit')
  assert.equal(body.input.messages[0].content[0].image, `data:image/png;base64,${PNG.toString('base64')}`)
  assert.match(body.input.messages[0].content[1].text, /插画/)
  assert.deepEqual(output.buffer, PNG)
})

test('DashScope rejects missing keys, untrusted result domains, and maps upstream errors safely', async () => {
  const unconfigured = createDashScopeProvider({ ...config, dashscopeApiKey: '' })
  assert.equal(unconfigured.configured, false)
  await assert.rejects(unconfigured.stylize(input), { code: 'DASHSCOPE_NOT_CONFIGURED' })

  const untrusted = createDashScopeProvider(config, {
    fetch: async () => jsonResponse({
      output: { choices: [{ message: { content: [{ image: 'https://evil.example.com/fake.png' }] } }] }
    })
  })
  await assert.rejects(untrusted.stylize(input), { code: 'DASHSCOPE_INVALID_RESULT' })

  const denied = createDashScopeProvider(config, {
    fetch: async () => jsonResponse({ code: 'InvalidApiKey', message: 'secret internal detail' }, 401)
  })
  await assert.rejects(denied.stylize(input), (err) => {
    assert.equal(err.code, 'DASHSCOPE_ACCESS_DENIED')
    assert.doesNotMatch(err.message, /secret internal/)
    return true
  })

  const loaded = loadConfig({ aiProvider: 'dashscope', dashscopeApiKey: 'sk-config-test-1234' })
  assert.equal(createProvider(loaded).name, 'dashscope')
})
