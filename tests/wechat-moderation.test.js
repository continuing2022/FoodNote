const { test } = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const { once } = require('node:events')
const { createServer } = require('../server/app')
const { createAccessToken } = require('../server/security')
const { createWechatModeration } = require('../server/wechat-moderation')

const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9n0AAAAASUVORK5CYII=', 'base64')

function createReviewDatabase() {
  const requests = new Map()
  const results = new Map()
  return {
    async query(sql, [id, value, type, bytes] = []) {
      if (sql.includes('INSERT INTO image_moderation_requests')) requests.set(id, { owner: value, mime_type: type, image_bytes: bytes })
      else if (sql.includes(' SET trace_id')) requests.get(id).trace = value
      else if (sql.includes('DELETE FROM image_moderation_requests')) requests.delete(id)
      else if (sql.includes('INSERT INTO image_moderation_results')) {
        if (!results.has(id)) results.set(id, value)
      } else if (sql.includes(' SET image_bytes')) {
        for (const row of requests.values()) if (row.trace === id && results.has(id)) row.image_bytes = null
      } else if (sql.includes('SELECT coalesce')) {
        const row = requests.get(id)
        return { rows: row?.owner === value ? [{ status: results.get(row.trace) || 'pending' }] : [] }
      } else if (sql.includes('SELECT image_bytes')) {
        const row = requests.get(id)
        return { rows: row?.image_bytes ? [row] : [] }
      } else {
        assert.fail(`Unexpected SQL: ${sql}`)
      }
      return { rows: [] }
    }
  }
}

function pushMessage(base, config, event) {
  const key = Buffer.from(`${config.wechatPushEncodingAesKey}=`, 'base64')
  const body = Buffer.from(JSON.stringify(event))
  const length = Buffer.alloc(4)
  length.writeUInt32BE(body.length)
  const frame = Buffer.concat([crypto.randomBytes(16), length, body, Buffer.from(config.wechatAppId)])
  const padding = 32 - (frame.length % 32)
  const cipher = crypto.createCipheriv('aes-256-cbc', key, key.subarray(0, 16))
  cipher.setAutoPadding(false)
  const Encrypt = Buffer.concat([cipher.update(Buffer.concat([frame, Buffer.alloc(padding, padding)])), cipher.final()]).toString('base64')
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = 'test-push'
  const msg_signature = crypto.createHash('sha1').update([config.wechatPushToken, timestamp, nonce, Encrypt].sort().join('')).digest('hex')
  const path = new URL('/v1/wechat/messages', base)
  path.search = new URLSearchParams({ timestamp, nonce, msg_signature })
  return { path, body: JSON.stringify({ Encrypt }) }
}

test('production requires an authenticated approval, serves temporary photos, and disables generation', async (t) => {
  const config = {
    authMode: 'wechat',
    production: true,
    publicBaseUrl: 'https://diary.example.com',
    wechatAppId: 'wx_test_moderation',
    wechatAppSecret: 'app-secret-for-this-test',
    wechatPushToken: 'test-push-token',
    wechatPushEncodingAesKey: 'A'.repeat(43),
    tokenSecret: '12345678901234567890123456789012',
    assetSigningSecret: '12345678901234567890123456789013',
    sessionTtlMs: 900000
  }
  let latestMedia
  let textResult = { errcode: 0, result: { suggest: 'pass' } }
  let base
  let sendEarly = false
  let trace = 0
  const makeEvent = (traceId, result) => ({
    Event: 'wxa_media_check', version: 2, appid: config.wechatAppId, trace_id: traceId, result
  })
  const sendEvent = (event, validSignature = true) => {
    const { path, body } = pushMessage(base, config, event)
    if (!validSignature) path.searchParams.set('msg_signature', '0'.repeat(40))
    return fetch(path, { method: 'POST', body })
  }
  const moderation = createWechatModeration(config, createReviewDatabase(), async (url, { body }) => {
    const path = new URL(url).pathname
    if (path === '/cgi-bin/stable_token') return Response.json({ access_token: 'test-token', expires_in: 7200 })
    const data = JSON.parse(body)
    assert.equal(data.openid, 'test-owner')
    assert.equal(data.version, 2)
    assert.equal(data.scene, 4)
    if (path === '/wxa/msg_sec_check') return Response.json(textResult)
    assert.equal(path, '/wxa/media_check_async')
    assert.equal(data.media_type, 2)
    assert.equal(new URL(data.media_url).origin, config.publicBaseUrl)
    latestMedia = new URL(data.media_url.replace(config.publicBaseUrl, base))
    const traceId = `test-trace-${++trace}`
    if (sendEarly) assert.equal((await sendEvent(makeEvent(traceId, { suggest: 'review' }))).status, 200)
    return Response.json({ errcode: 0, trace_id: traceId })
  })
  const server = createServer({ config, moderation })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`
  const health = await (await fetch(`${base}/health`)).json()
  assert.equal(health.moderationConfigured, true)
  assert.equal(health.legacyGenerationEnabled, false)
  const headers = { Authorization: `Bearer ${createAccessToken('wx_test-owner', config)}` }
  const stranger = { Authorization: `Bearer ${createAccessToken('wx_stranger', config)}` }
  const request = (path, options) => fetch(base + path, { headers, ...options })
  const submit = async () => {
    const form = new FormData()
    form.append('file', new Blob([photo], { type: 'image/png' }), 'meal.png')
    const response = await request('/v1/moderation/images', { method: 'POST', body: form })
    assert.equal(response.status, 202)
    const { id, status } = await response.json()
    assert.equal(status, 'pending')
    return `/v1/moderation/images/${id}`
  }

  const first = await submit()
  assert.deepEqual(await (await request(first)).json(), { status: 'pending' })
  assert.equal((await request(first, { headers: stranger })).status, 404)
  const unsignedMedia = new URL(latestMedia)
  unsignedMedia.search = ''
  assert.equal((await fetch(unsignedMedia)).status, 404)
  assert.deepEqual(Buffer.from(await (await fetch(latestMedia)).arrayBuffer()), photo)
  const approved = makeEvent('test-trace-1', { suggest: 'pass' })
  assert.equal((await sendEvent(approved, false)).status, 403)
  assert.deepEqual(await (await request(first)).json(), { status: 'pending' })
  assert.equal(await (await sendEvent(approved)).text(), 'success')
  assert.deepEqual(await (await request(first)).json(), { status: 'pass' })
  assert.equal((await fetch(latestMedia)).status, 404)

  sendEarly = true
  const second = await submit()
  assert.deepEqual(await (await request(second)).json(), { status: 'rejected' })
  assert.equal((await fetch(latestMedia)).status, 404)

  const reviewNote = () => request('/v1/moderation/text', { method: 'POST', body: JSON.stringify({ content: '餐食小记' }) })
  assert.equal((await reviewNote()).status, 204)
  textResult = { errcode: 0, result: { suggest: 'risky' } }
  assert.equal((await reviewNote()).status, 422)
  assert.equal((await request('/v1/meals', { method: 'POST' })).status, 410)
  assert.equal((await request('/v1/meals/previous/tasks/stylization', { method: 'POST' })).status, 410)
})
