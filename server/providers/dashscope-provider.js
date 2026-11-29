const { createLocalProvider } = require('./local-provider')
const { validateAndSanitizeImage } = require('../image-safety')
const { STYLE_PROMPTS } = require('./hunyuan-provider')

const ENDPOINT = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'
const DEFAULT_MODEL = 'qwen-image-edit'

function fail(code, message) {
  return Object.assign(new Error(message), { code, publicMessage: message })
}

function safeCode(value) {
  const code = String(value || '')
  return /^[a-zA-Z0-9_.-]{1,100}$/.test(code) ? code : ''
}

function responseFailure(status, upstreamCode) {
  if (status === 401 || status === 403 || /InvalidApiKey|AccessDenied|Unauthorized/i.test(upstreamCode)) {
    return fail('DASHSCOPE_ACCESS_DENIED', '阿里百炼 API Key 无效或未开通千问图像编辑权限，请检查密钥配置。')
  }
  if (status === 402 || /Arrearage|Quota|InsufficientBalance|PaymentRequired/i.test(upstreamCode)) {
    return fail('DASHSCOPE_BILLING', '阿里百炼账户余额或免费额度不足，请检查百炼控制台计费状态。')
  }
  if (status === 422 || /DataInspectionFailed|ContentModeration/i.test(upstreamCode)) {
    return fail('DASHSCOPE_MODERATION', '图片生成未通过内容安全审核，请更换照片或风格后重试。')
  }
  if (status === 429 || /Throttling|RateLimit/i.test(upstreamCode)) {
    return fail('DASHSCOPE_RATE_LIMITED', '千问生图当前调用较频繁，请稍后重试。')
  }
  if (status === 400 || /InvalidParameter/i.test(upstreamCode)) {
    return fail('DASHSCOPE_INVALID_PARAMETER', '千问拒绝了生图参数，请检查照片格式或尺寸后重试。')
  }
  if (status === 404 || /ModelNotFound/i.test(upstreamCode)) {
    return fail('DASHSCOPE_MODEL_UNAVAILABLE', '千问图像编辑模型暂不可用，请确认百炼账号已开通 qwen-image-edit。')
  }
  return fail('DASHSCOPE_FAILED', `千问图片生成失败${upstreamCode ? `（${upstreamCode}）` : `（HTTP ${status}）`}，请稍后重试。`)
}

async function readResult(response) {
  if (!response.body) return {}
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 2 * 1024 * 1024) throw fail('DASHSCOPE_INVALID_RESPONSE', '千问返回的数据超过大小限制。')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch (error) {
    if (!response.ok) return {}
    throw fail('DASHSCOPE_INVALID_RESPONSE', '千问返回的数据格式无效。')
  }
}

async function downloadDashScopeImage(url, config, fetchImpl) {
  let parsed
  try {
    parsed = new URL(url)
  } catch (error) {
    throw fail('DASHSCOPE_INVALID_RESULT', '千问返回的图片地址无效。')
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (parsed.port && parsed.port !== '443') ||
    !/\.aliyuncs\.com$/i.test(parsed.hostname)
  ) {
    throw fail('DASHSCOPE_INVALID_RESULT', '千问返回的图片地址不在受信任的存储域名内。')
  }
  const timeoutMs = config.dashscopeRequestTimeoutMs || config.hunyuanRequestTimeoutMs || 30000
  const response = await fetchImpl(parsed.href, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error'
  })
  if (!response.ok || !response.body) {
    throw fail('DASHSCOPE_DOWNLOAD_FAILED', '千问结果图片下载失败，请稍后重试。')
  }
  const limit = config.maxUploadBytes
  const chunks = []
  let size = 0
  try {
    if (Number(response.headers.get('content-length')) > limit) throw new Error('Result too large')
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > limit) throw new Error('Result too large')
      chunks.push(chunk)
    }
    return validateAndSanitizeImage(Buffer.concat(chunks), response.headers.get('content-type'), config)
  } catch (error) {
    if (!response.body.locked) await response.body.cancel().catch(() => {})
    throw fail('DASHSCOPE_INVALID_RESULT', '千问返回的图片无效或超过大小限制。')
  }
}

function extractImageUrl(result) {
  const choices = result && result.output && Array.isArray(result.output.choices) ? result.output.choices : []
  for (const choice of choices) {
    const content = choice && choice.message && Array.isArray(choice.message.content) ? choice.message.content : []
    for (const item of content) {
      if (item && typeof item.image === 'string' && item.image) return item.image
    }
  }
  return ''
}

function createDashScopeProvider(config, dependencies = {}) {
  const fetchImpl = dependencies.fetch || fetch
  const local = createLocalProvider()
  const model = config.dashscopeImageModel || DEFAULT_MODEL
  return {
    name: 'dashscope',
    configured: Boolean(config.dashscopeApiKey),
    capabilities: { stylization: 'dashscope', model, moderation: 'local-poc' },
    moderateImage: local.moderateImage,
    async stylize({ meal, originalAsset, task = {}, apiKey, onSubmitted = async () => {}, isCurrent = () => true }) {
      let stage = 'validate'
      let status
      let upstreamCode
      let requestId
      const effectiveKey = String(apiKey || config.dashscopeApiKey || '').trim()
      const checkCurrent = () => {
        if (!isCurrent()) throw fail('TASK_CANCELLED', '任务已被替换或删除。')
      }
      try {
        checkCurrent()
        if (!effectiveKey) {
          throw fail('DASHSCOPE_NOT_CONFIGURED', '请先在设置页配置阿里百炼（千问）API Key。')
        }
        if (!STYLE_PROMPTS[meal.style]) throw fail('DASHSCOPE_INVALID_STYLE', '不支持该图片风格。')
        if (task.providerJobId) {
          throw fail('DASHSCOPE_INTERRUPTED', '上次生成因服务重启而中断，如需重新生成请点击重试。')
        }
        if (originalAsset.buffer.length > 10 * 1024 * 1024) {
          throw fail('DASHSCOPE_IMAGE_TOO_LARGE', '参考照片不能超过 10MB。')
        }
        stage = 'persist-start'
        await onSubmitted('dashscope:in-flight', Date.now())
        checkCurrent()
        stage = 'generate'
        const timeoutMs = config.dashscopeGenerationTimeoutMs || 300000
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            Authorization: `Bearer ${effectiveKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model,
            input: {
              messages: [
                {
                  role: 'user',
                  content: [
                    { image: `data:${originalAsset.mimeType};base64,${originalAsset.buffer.toString('base64')}` },
                    { text: `将参考照片转换为${STYLE_PROMPTS[meal.style]}。保持原图食物种类、数量、餐具和构图，不增加食物，不添加文字。` }
                  ]
                }
              ]
            },
            parameters: {
              n: 1,
              watermark: false,
              negative_prompt: '新增食物，改变食物种类，人物，文字，模糊，变形'
            }
          })
        })
        status = response.status
        const result = await readResult(response)
        requestId = safeCode(result.request_id)
        upstreamCode = safeCode(result.code)
        if (!response.ok || result.code) throw responseFailure(status, upstreamCode)
        checkCurrent()
        const url = extractImageUrl(result)
        if (!url) throw fail('DASHSCOPE_NO_IMAGE', '千问未返回生成图片，请更换照片或稍后重试。')
        stage = 'download'
        const output = await downloadDashScopeImage(url, config, fetchImpl)
        checkCurrent()
        return output
      } catch (error) {
        let failure = error
        if (!error.publicMessage) {
          failure = error.name === 'TimeoutError'
            ? fail('DASHSCOPE_TIMEOUT', '千问生图或结果下载超时，请稍后再决定是否重试。')
            : fail('DASHSCOPE_CONNECTION_FAILED', '连接阿里百炼千问或下载结果图片失败，请稍后重试。')
        }
        if (failure.code !== 'TASK_CANCELLED') {
          console.error('dashscope_failed', { stage, code: failure.code, status, upstreamCode, requestId })
        }
        throw failure
      }
    }
  }
}

module.exports = { createDashScopeProvider }
