const crypto = require('node:crypto')
const http = require('node:http')
const { loadConfig } = require('./config')
const { validateAndSanitizeImage } = require('./image-safety')
const { createProvider } = require('./providers')
const { createTokenHubProvider } = require('./providers/tokenhub-provider')
const { createDashScopeProvider } = require('./providers/dashscope-provider')
const { createAssetStore } = require('./storage')
const { createWechatModeration } = require('./wechat-moderation')
const persistentState = require('./db/state-store')
const {
  createAccessToken,
  createAssetSignature,
  verifyAccessToken,
  verifyAssetSignature
} = require('./security')

const SLOTS = new Set(['breakfast', 'lunch', 'dinner', 'lateNight'])
const STYLES = new Set(['插画', '黏土', '漫画'])
const TASK_TYPES = new Set(['stylization'])
const CUSTOM_AI_PROVIDERS = new Set(['tokenhub', 'dashscope'])
const MODERATION_ID = '([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})'

function appError(statusCode, code, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  error.code = code
  return error
}

function sendJson(response, statusCode, body) {
  const data = Buffer.from(JSON.stringify(body))
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Length': data.length,
    'Content-Type': 'application/json; charset=utf-8'
  })
  response.end(data)
}

function sendEmpty(response, statusCode = 204) {
  response.writeHead(statusCode, { 'Cache-Control': 'no-store' })
  response.end()
}

async function readBuffer(request, maxBytes) {
  const declared = Number(request.headers['content-length'])
  if (Number.isFinite(declared) && declared > maxBytes) throw appError(413, 'PAYLOAD_TOO_LARGE', '请求内容超过大小限制。')
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > maxBytes) throw appError(413, 'PAYLOAD_TOO_LARGE', '请求内容超过大小限制。')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(request, maxBytes = 256 * 1024) {
  const buffer = await readBuffer(request, maxBytes)
  if (!buffer.length) return {}
  try {
    return JSON.parse(buffer.toString('utf8'))
  } catch (error) {
    throw appError(400, 'INVALID_JSON', '请求 JSON 格式无效。')
  }
}

function requiredString(value, name, maxLength = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw appError(400, 'INVALID_INPUT', `${name} 无效。`)
  }
  return value.trim()
}

function validDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function parseBearer(request, config) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization || '')
  const session = match && verifyAccessToken(match[1], config)
  if (!session) throw appError(401, 'UNAUTHORIZED', '会话无效或已过期，请重新登录。')
  return session.sub
}

function parseCustomAiAuth(request) {
  const rawKey = typeof request.headers['x-ai-api-key'] === 'string' ? request.headers['x-ai-api-key'].trim() : ''
  const rawProvider = typeof request.headers['x-ai-provider'] === 'string' ? request.headers['x-ai-provider'].trim().toLowerCase() : ''
  if (!rawKey && !rawProvider) return null
  const providerName = rawProvider || 'tokenhub'
  if (!CUSTOM_AI_PROVIDERS.has(providerName)) {
    throw appError(400, 'INVALID_AI_PROVIDER', '不支持该生图服务商，请选择腾讯混元或阿里千问。')
  }
  if (!/^[\x21-\x7E]{8,256}$/.test(rawKey)) {
    throw appError(400, 'INVALID_AI_API_KEY', '自定义 API Key 格式无效，请重新粘贴。')
  }
  return { provider: providerName, apiKey: rawKey }
}

function publicBaseUrl(request, config) {
  if (config.publicBaseUrl) return config.publicBaseUrl.replace(/\/+$/, '')
  const protocol = String(request.headers['x-forwarded-proto'] || 'http').split(',')[0].trim()
  return `${protocol}://${request.headers.host}`
}

function createApplication(options = {}) {
  const config = loadConfig(options.config)
  const legacyGenerationEnabled = !config.production
  const provider = legacyGenerationEnabled ? (options.provider || createProvider(config)) : { name: 'disabled' }
  const customProviders = legacyGenerationEnabled ? {
    tokenhub: (options.customProviders && options.customProviders.tokenhub) || createTokenHubProvider(config),
    dashscope: (options.customProviders && options.customProviders.dashscope) || createDashScopeProvider(config)
  } : {}
  const assetStore = options.assetStore || createAssetStore(config)
  const databasePool = options.databasePool || null
  const moderation = options.moderation || createWechatModeration(config, databasePool)
  const state = {
    assets: new Map(),
    uploadsByClientId: new Map(),
    meals: new Map(),
    mealsByClientId: new Map(),
    costsByOwner: new Map(),
    rateLimits: new Map()
  }

  function ownerKey(owner, value) {
    return `${owner}:${value}`
  }

  function ownedMeal(owner, mealId) {
    const meal = state.meals.get(mealId)
    if (!meal || meal.deleted || meal.owner !== owner) throw appError(404, 'MEAL_NOT_FOUND', '餐食记录不存在。')
    return meal
  }

  function ownedAsset(owner, assetId) {
    const asset = state.assets.get(assetId)
    if (!asset || asset.deleted || asset.owner !== owner) throw appError(404, 'ASSET_NOT_FOUND', '照片资源不存在。')
    return asset
  }

  function consumeRateLimit(owner) {
    const now = Date.now()
    const window = state.rateLimits.get(owner)
    if (!window || window.resetAt <= now) {
      state.rateLimits.set(owner, { count: 1, resetAt: now + 60 * 1000 })
      return
    }
    if (window.count >= config.mutationLimitPerMinute) throw appError(429, 'RATE_LIMITED', '操作过于频繁，请稍后重试。')
    window.count += 1
  }

  function reserveCost(owner, amount) {
    if (!amount || amount <= 0) return
    const current = state.costsByOwner.get(owner) || 0
    if (current + amount > config.pocBudgetCny) {
      throw appError(429, 'POC_BUDGET_EXCEEDED', '已达到服务端体验额度上限，可在设置页配置你自己的生图 API Key。')
    }
    state.costsByOwner.set(owner, Math.round((current + amount) * 10000) / 10000)
  }

  function releaseCost(owner, amount) {
    if (!amount || amount <= 0) return
    const current = state.costsByOwner.get(owner) || 0
    state.costsByOwner.set(owner, Math.max(0, Math.round((current - amount) * 10000) / 10000))
  }

  async function assetUrl(request, asset) {
    const imageExpiresAt = Date.now() + config.assetUrlTtlMs
    const signedUrl = await assetStore.getSignedUrl(asset.objectKey, config.assetUrlTtlMs / 1000)
    if (signedUrl) return { imageUrl: signedUrl, imageExpiresAt }
    const assetId = asset.id
    const signature = createAssetSignature(assetId, imageExpiresAt, config)
    return {
      imageUrl: `${publicBaseUrl(request, config)}/v1/assets/${encodeURIComponent(assetId)}?expires=${imageExpiresAt}&signature=${encodeURIComponent(signature)}`,
      imageExpiresAt
    }
  }

  async function taskSnapshot(request, task) {
    const snapshot = {
      id: task.id,
      clientTaskId: task.clientTaskId,
      status: task.status
    }
    if (task.completedAt) snapshot.completedAt = task.completedAt
    if (task.error) snapshot.error = task.error
    if (task.result && task.type === 'stylization') {
      const asset = state.assets.get(task.result.assetId)
      if (!asset || asset.deleted) throw new Error('风格化图片资源不存在。')
      snapshot.result = { assetId: asset.id, ...await assetUrl(request, asset) }
    }
    return snapshot
  }

  async function mealSnapshot(request, meal) {
    const stylization = meal.tasks.stylization
      ? await taskSnapshot(request, meal.tasks.stylization)
      : null
    const tasks = stylization ? { stylization } : {}
    const status = stylization ? stylization.status : 'completed'
    return {
      meal: {
        id: meal.id,
        clientRecordId: meal.clientRecordId,
        dateKey: meal.dateKey,
        slotKey: meal.slotKey,
        style: meal.style,
        note: meal.note,
        status,
        tasks
      }
    }
  }

  function assetObjectKey(owner, kind, assetId, mimeType) {
    const ownerHash = crypto.createHash('sha256').update(String(owner)).digest('hex')
    const safeKind = kind === 'stylized' ? 'stylized' : 'original'
    const extension = mimeType === 'image/jpeg' ? 'jpg' : 'png'
    return `${config.cosKeyPrefix}/users/${ownerHash}/${safeKind}/${assetId}.${extension}`
  }

  async function addAsset(owner, source) {
    const id = `asset_${crypto.randomUUID()}`
    const kind = source.kind || 'original'
    const objectKey = assetObjectKey(owner, kind, id, source.mimeType)
    await assetStore.put({ key: objectKey, buffer: source.buffer, mimeType: source.mimeType })
    const asset = {
      id,
      owner,
      clientRecordId: source.clientRecordId || '',
      objectKey,
      mimeType: source.mimeType,
      width: source.width,
      height: source.height,
      boundMealId: source.boundMealId || '',
      kind,
      deleted: false,
      createdAt: Date.now()
    }
    try {
      if (databasePool) await persistentState.insertAsset(databasePool, asset)
      state.assets.set(asset.id, asset)
    } catch (error) {
      await assetStore.delete(objectKey).catch(() => {})
      throw error
    }
    return asset
  }

  async function completeTask(mealId, type, taskId, customAuth = null) {
    const meal = state.meals.get(mealId)
    if (!meal || meal.deleted || !meal.tasks[type] || meal.tasks[type].id !== taskId) return
    const task = meal.tasks[type]
    try {
      const originalAsset = state.assets.get(meal.originalAssetId)
      if (!originalAsset || originalAsset.deleted || meal.deleting) throw new Error('原始照片已不存在。')
      const originalWithBuffer = {
        ...originalAsset,
        buffer: await assetStore.get(originalAsset.objectKey)
      }
      const activeProvider = customAuth
        ? customProviders[customAuth.provider]
        : provider
      const output = await activeProvider.stylize({
        meal: { ...meal },
        originalAsset: originalWithBuffer,
        task,
        ...(customAuth ? { apiKey: customAuth.apiKey } : {}),
        isCurrent: () => !meal.deleted && !meal.deleting && meal.tasks[type].id === taskId,
        onSubmitted: async (jobId, submittedAt) => {
          task.providerJobId = jobId
          task.providerSubmittedAt = submittedAt
          if (databasePool) await persistentState.persistProviderJob(databasePool, task)
        }
      })
      if (meal.deleted || meal.deleting || meal.tasks[type].id !== taskId) return
      const asset = await addAsset(meal.owner, {
        buffer: output.buffer,
        mimeType: output.mimeType,
        width: output.width || originalAsset.width,
        height: output.height || originalAsset.height,
        boundMealId: meal.id,
        kind: 'stylized'
      })
      if (meal.deleted || meal.deleting || meal.tasks[type].id !== taskId) {
        await assetStore.delete(asset.objectKey)
        asset.deleted = true
        if (databasePool) await persistentState.markAssetDeleted(databasePool, asset)
        return
      }
      task.result = { assetId: asset.id }
      task.status = 'completed'
      task.completedAt = Date.now()
      if (databasePool) await persistentState.persistTask(databasePool, meal, task)
    } catch (error) {
      if (!meal.deleted && meal.tasks[type].id === taskId) {
        task.status = 'failed'
        task.error = { message: error.publicMessage || '云端处理失败，请稍后重试。' }
        if (error.publicMessage) task.error.code = error.code
        task.completedAt = Date.now()
        if (databasePool) await persistentState.persistTask(databasePool, meal, task).catch(() => {})
      }
    }
  }

  function buildTask(meal, type, clientTaskId) {
    const task = {
      id: `task_${type}_${crypto.randomUUID()}`,
      type,
      clientTaskId,
      status: 'processing',
      createdAt: Date.now(),
      error: null,
      result: null
    }
    meal.tasks[type] = task
    meal.usedTaskClientIds[type].add(clientTaskId)
    return task
  }

  function activateTask(meal, task, customAuth = null) {
    const type = task.type
    const timer = setTimeout(() => completeTask(meal.id, type, task.id, customAuth), config.taskDelayMs)
    if (typeof timer.unref === 'function') timer.unref()
    return task
  }

  async function initialize() {
    if (!databasePool) return
    await persistentState.hydrateState(databasePool, state)
    if (!legacyGenerationEnabled) return
    for (const meal of state.meals.values()) {
      if (meal.deleted || meal.deleting) continue
      for (const task of Object.values(meal.tasks)) {
        if (task && task.status === 'processing') activateTask(meal, task)
      }
    }
  }

  async function exchangeWechatCode(code) {
    const safeCode = requiredString(code, '微信登录 code', 300)
    if (config.authMode === 'dev') return `dev_${crypto.createHash('sha256').update(safeCode).digest('hex').slice(0, 24)}`
    const endpoint = new URL('https://api.weixin.qq.com/sns/jscode2session')
    endpoint.searchParams.set('appid', config.wechatAppId)
    endpoint.searchParams.set('secret', config.wechatAppSecret)
    endpoint.searchParams.set('js_code', safeCode)
    endpoint.searchParams.set('grant_type', 'authorization_code')
    const result = await fetch(endpoint)
    const body = await result.json()
    if (!result.ok || !body.openid || body.errcode) throw appError(401, 'WECHAT_LOGIN_FAILED', '微信登录校验失败。')
    return `wx_${body.openid}`
  }

  async function parseUpload(request, requireRecord = true) {
    const body = await readBuffer(request, config.maxUploadBytes + 256 * 1024)
    let form
    try {
      form = await new Request('http://localhost/v1/uploads', {
        method: 'POST',
        headers: { 'content-type': request.headers['content-type'] || '' },
        body
      }).formData()
    } catch (error) {
      throw appError(400, 'INVALID_MULTIPART', '照片上传表单无效。')
    }
    const file = form.get('file')
    if (!file || typeof file.arrayBuffer !== 'function') throw appError(400, 'FILE_REQUIRED', '照片文件不能为空。')
    if (file.size > config.maxUploadBytes) throw appError(413, 'PAYLOAD_TOO_LARGE', '照片超过大小限制。')
    return {
      ...(requireRecord ? {
        clientRecordId: requiredString(form.get('clientRecordId'), 'clientRecordId'),
        dateKey: requiredString(form.get('dateKey'), 'dateKey', 10),
        slotKey: requiredString(form.get('slotKey'), 'slotKey', 20)
      } : {}),
      file: {
        buffer: Buffer.from(await file.arrayBuffer()),
        mimeType: String(file.type || '').toLowerCase()
      }
    }
  }

  async function route(request, response) {
    const url = new URL(request.url, 'http://localhost')
    const method = request.method || 'GET'

    if (method === 'GET' && url.pathname === '/health') {
      return sendJson(response, 200, {
        ok: true,
        ...(config.production || moderation.ready ? { moderationConfigured: moderation.ready, legacyGenerationEnabled } : {}),
        provider: provider.name || 'custom',
        storage: assetStore.name || 'custom',
        ...(process.env.RENDER_GIT_COMMIT ? { revision: process.env.RENDER_GIT_COMMIT } : {}),
        ...(provider.capabilities ? { capabilities: provider.capabilities } : {}),
        ...(typeof provider.configured === 'boolean' ? { aiConfigured: provider.configured } : {}),
        ...(databasePool ? { database: 'postgres', persistence: 'postgres' } : {})
      })
    }

    if (url.pathname === '/v1/wechat/messages' && (method === 'GET' || method === 'POST')) {
      let reply
      if (method === 'GET') {
        reply = moderation.verifyEndpoint(url)
      } else {
        await moderation.receiveResult(url, await readJson(request, 64 * 1024))
        reply = 'success'
      }
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      return response.end(reply)
    }

    const mediaMatch = new RegExp(`^/v1/moderation/media/${MODERATION_ID}$`).exec(url.pathname)
    if ((method === 'GET' || method === 'HEAD') && mediaMatch) {
      const image = await moderation.readImage(mediaMatch[1], url)
      response.writeHead(200, {
        'Content-Type': image.mime_type,
        'Content-Length': image.image_bytes.length,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      })
      return response.end(method === 'HEAD' ? undefined : image.image_bytes)
    }

    if (method === 'POST' && url.pathname === '/v1/auth/wechat') {
      consumeRateLimit(`auth:${request.socket.remoteAddress || 'unknown'}`)
      const body = await readJson(request)
      const owner = await exchangeWechatCode(body.code)
      const accessToken = createAccessToken(owner, config)
      return sendJson(response, 200, { session: { accessToken, expiresAt: Date.now() + config.sessionTtlMs } })
    }

    const assetMatch = /^\/v1\/assets\/([^/]+)$/.exec(url.pathname)
    if (method === 'GET' && assetMatch) {
      const assetId = decodeURIComponent(assetMatch[1])
      if (!verifyAssetSignature(assetId, url.searchParams.get('expires'), url.searchParams.get('signature'), config)) {
        throw appError(403, 'INVALID_ASSET_SIGNATURE', '照片链接无效或已过期。')
      }
      const asset = state.assets.get(assetId)
      if (!asset || asset.deleted) throw appError(404, 'ASSET_NOT_FOUND', '照片资源不存在。')
      let buffer
      try {
        buffer = await assetStore.get(asset.objectKey)
      } catch (error) {
        if (error && (error.code === 'ASSET_OBJECT_NOT_FOUND' || error.statusCode === 404)) {
          throw appError(404, 'ASSET_NOT_FOUND', '照片资源不存在。')
        }
        throw error
      }
      response.writeHead(200, {
        'Cache-Control': 'private, max-age=60',
        'Content-Length': buffer.length,
        'Content-Type': asset.mimeType,
        'X-Content-Type-Options': 'nosniff'
      })
      return response.end(buffer)
    }

    const owner = parseBearer(request, config)
    if (method !== 'GET') consumeRateLimit(owner)

    if (method === 'POST' && url.pathname === '/v1/moderation/images') {
      const { file } = await parseUpload(request, false)
      const image = validateAndSanitizeImage(file.buffer, file.mimeType, config)
      const id = await moderation.submitImage(owner, image)
      return sendJson(response, 202, { id, status: 'pending' })
    }

    const reviewMatch = new RegExp(`^/v1/moderation/images/${MODERATION_ID}$`).exec(url.pathname)
    if (method === 'GET' && reviewMatch) {
      const status = await moderation.imageStatus(owner, reviewMatch[1])
      return sendJson(response, 200, { status })
    }

    if (method === 'POST' && url.pathname === '/v1/moderation/text') {
      const body = await readJson(request, 4096)
      const content = requiredString(body.content, '待审核文字', 2500)
      await moderation.checkText(owner, content)
      return sendEmpty(response)
    }

    if (!legacyGenerationEnabled && (
      (method === 'POST' && ['/v1/uploads', '/v1/meals'].includes(url.pathname)) ||
      (method === 'POST' && /^\/v1\/meals\/[^/]+\/tasks\//.test(url.pathname)) ||
      (method === 'PATCH' && /^\/v1\/meals\/[^/]+$/.test(url.pathname))
    )) throw appError(410, 'LEGACY_SERVICE_DISABLED', '此服务已停止。')

    if (method === 'POST' && url.pathname === '/v1/uploads') {
      const upload = await parseUpload(request)
      if (!validDateKey(upload.dateKey) || !SLOTS.has(upload.slotKey)) throw appError(400, 'INVALID_RECORD_SLOT', '记录日期或餐次无效。')
      const key = ownerKey(owner, upload.clientRecordId)
      const existingId = state.uploadsByClientId.get(key)
      if (existingId) {
        const existing = state.assets.get(existingId)
        if (existing && !existing.deleted) return sendJson(response, 200, { asset: { id: existing.id } })
      }
      const safeImage = validateAndSanitizeImage(upload.file.buffer, upload.file.mimeType, config)
      const moderation = await provider.moderateImage({ ...safeImage, owner })
      if (!moderation || moderation.safe !== true) throw appError(422, 'IMAGE_REJECTED', '照片未通过内容安全检查。')
      const asset = await addAsset(owner, { ...safeImage, clientRecordId: upload.clientRecordId })
      state.uploadsByClientId.set(key, asset.id)
      return sendJson(response, 201, { asset: { id: asset.id } })
    }

    if (method === 'POST' && url.pathname === '/v1/meals') {
      const customAuth = parseCustomAiAuth(request)
      const body = await readJson(request)
      const clientRecordId = requiredString(body.clientRecordId, 'clientRecordId')
      const key = ownerKey(owner, clientRecordId)
      const existingId = state.mealsByClientId.get(key)
      if (existingId) return sendJson(response, 200, await mealSnapshot(request, ownedMeal(owner, existingId)))
      const dateKey = requiredString(body.dateKey, 'dateKey', 10)
      const slotKey = requiredString(body.slotKey, 'slotKey', 20)
      const style = requiredString(body.style, 'style', 20)
      if (!validDateKey(dateKey) || !SLOTS.has(slotKey) || !STYLES.has(style)) throw appError(400, 'INVALID_MEAL', '餐食记录日期、餐次或风格无效。')
      const asset = ownedAsset(owner, requiredString(body.originalAssetId, 'originalAssetId'))
      if (asset.boundMealId) throw appError(409, 'ASSET_ALREADY_BOUND', '照片已经绑定到另一条餐食记录。')
      const stylizationId = requiredString(body.tasks && body.tasks.stylization && body.tasks.stylization.clientTaskId, 'stylization clientTaskId')
      const taskCost = customAuth ? 0 : config.stylizationCostCny
      reserveCost(owner, taskCost)
      const meal = {
        id: `meal_${crypto.randomUUID()}`,
        owner,
        clientRecordId,
        dateKey,
        slotKey,
        style,
        note: typeof body.note === 'string' ? body.note.slice(0, 1000) : '',
        originalAssetId: asset.id,
        nutrition: null,
        candidateNutrition: null,
        manuallyConfirmed: false,
        deleted: false,
        tasks: {},
        usedTaskClientIds: { stylization: new Set() }
      }
      const stylizationTask = buildTask(meal, 'stylization', stylizationId)
      try {
        if (databasePool) {
          await persistentState.createMeal(databasePool, meal, asset, {
            stylization: taskCost
          })
        }
        state.meals.set(meal.id, meal)
        state.mealsByClientId.set(key, meal.id)
        asset.boundMealId = meal.id
        activateTask(meal, stylizationTask, customAuth)
      } catch (error) {
        releaseCost(owner, taskCost)
        throw error
      }
      return sendJson(response, 201, await mealSnapshot(request, meal))
    }

    const mealMatch = /^\/v1\/meals\/([^/]+)$/.exec(url.pathname)
    if (mealMatch) {
      const mealId = decodeURIComponent(mealMatch[1])
      if (method === 'DELETE') {
        const meal = state.meals.get(mealId)
        if (!meal || meal.deleted || meal.owner !== owner) return sendEmpty(response)
        meal.deleting = true
        if (databasePool) await persistentState.persistMeal(databasePool, meal)
        try {
          const assets = [...state.assets.values()].filter((asset) => (
            !asset.deleted && asset.owner === owner && (asset.id === meal.originalAssetId || asset.boundMealId === meal.id)
          ))
          await Promise.all(assets.map(async (asset) => {
            await assetStore.delete(asset.objectKey)
            asset.deleted = true
          }))
          meal.deleted = true
          meal.deleting = false
          if (databasePool) await persistentState.finishMealDeletion(databasePool, meal, assets)
        } finally {
          meal.deleting = false
          if (databasePool && !meal.deleted) await persistentState.persistMeal(databasePool, meal).catch(() => {})
        }
        return sendEmpty(response)
      }
      const meal = ownedMeal(owner, mealId)
      if (method === 'GET') return sendJson(response, 200, await mealSnapshot(request, meal))
      if (method === 'PATCH') {
        const body = await readJson(request)
        if (typeof body.note !== 'string' || body.note.length > 1000) throw appError(400, 'INVALID_NOTE', '备注长度不能超过 1000 个字符。')
        meal.note = body.note
        if (databasePool) await persistentState.persistMeal(databasePool, meal)
        return sendJson(response, 200, await mealSnapshot(request, meal))
      }
    }

    const taskMatch = /^\/v1\/meals\/([^/]+)\/tasks\/([^/]+)$/.exec(url.pathname)
    if (method === 'POST' && taskMatch) {
      const customAuth = parseCustomAiAuth(request)
      const meal = ownedMeal(owner, decodeURIComponent(taskMatch[1]))
      const type = decodeURIComponent(taskMatch[2])
      if (!TASK_TYPES.has(type)) throw appError(404, 'TASK_TYPE_NOT_FOUND', '处理任务类型不存在。')
      const body = await readJson(request)
      const clientTaskId = requiredString(body.clientTaskId, 'clientTaskId')
      if (meal.usedTaskClientIds[type].has(clientTaskId)) return sendJson(response, 200, await mealSnapshot(request, meal))
      const oldTask = meal.tasks[type]
      const previousStyle = meal.style
      const style = requiredString(body.style, 'style', 20)
      if (!STYLES.has(style)) throw appError(400, 'INVALID_STYLE', '风格选项无效。')
      meal.style = style
      const taskCost = customAuth ? 0 : config.stylizationCostCny
      reserveCost(owner, taskCost)
      const newTask = buildTask(meal, type, clientTaskId)
      try {
        if (databasePool) await persistentState.retryTask(databasePool, meal, oldTask, newTask, taskCost)
        activateTask(meal, newTask, customAuth)
      } catch (error) {
        meal.style = previousStyle
        meal.tasks[type] = oldTask
        meal.usedTaskClientIds[type].delete(clientTaskId)
        releaseCost(owner, taskCost)
        throw error
      }
      return sendJson(response, 200, await mealSnapshot(request, meal))
    }

    const uploadMatch = /^\/v1\/uploads\/([^/]+)$/.exec(url.pathname)
    if (method === 'DELETE' && uploadMatch) {
      const asset = state.assets.get(decodeURIComponent(uploadMatch[1]))
      if (asset && !asset.deleted && asset.owner === owner && !asset.boundMealId) {
        await assetStore.delete(asset.objectKey)
        asset.deleted = true
        if (databasePool) await persistentState.markAssetDeleted(databasePool, asset)
      }
      return sendEmpty(response)
    }

    throw appError(404, 'NOT_FOUND', '接口不存在。')
  }

  const handler = (request, response) => {
    Promise.resolve(route(request, response)).catch((error) => {
      if (response.headersSent) return response.destroy()
      const statusCode = Number(error.statusCode) || 500
      if (statusCode >= 500) console.error('request_failed', { method: request.method, path: new URL(request.url, 'http://localhost').pathname, code: error.code || 'INTERNAL_ERROR' })
      sendJson(response, statusCode, {
        code: error.code || 'INTERNAL_ERROR',
        message: statusCode >= 500 ? '服务暂时不可用，请稍后重试。' : error.message
      })
    })
  }

  return { assetStore, config, databasePool, handler, initialize, moderation, state }
}

function createServer(options) {
  const application = createApplication(options)
  const server = http.createServer(application.handler)
  server.application = application
  return server
}

module.exports = { createApplication, createServer }
