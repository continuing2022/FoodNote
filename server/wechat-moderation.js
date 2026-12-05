const crypto = require('node:crypto')
const { createAssetSignature, verifyAssetSignature } = require('./security')

const IMAGE_TTL_MS = 35 * 60 * 1000
const TOKEN_ERRORS = new Set([40001, 40014, 42001])

function moderationError(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code })
}

function unavailable() {
  return moderationError(503, 'MODERATION_UNAVAILABLE', '暂时无法完成审核。')
}

function createWechatModeration(config, database, fetchWechat = fetch) {
  const ready = Boolean(database && config.authMode === 'wechat' && config.publicBaseUrl &&
    config.wechatPushToken && /^[a-zA-Z0-9]{43}$/.test(config.wechatPushEncodingAesKey))
  const aesKey = ready && Buffer.from(`${config.wechatPushEncodingAesKey}=`, 'base64')
  let cachedToken = null
  let tokenRequest = null

  function requireReady() {
    if (!ready) throw unavailable()
  }

  async function fetchJson(url, data) {
    try {
      const response = await fetchWechat(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(8000)
      })
      if (response.ok) return await response.json()
    } catch (error) {
      // Do not log signed media URLs, tokens, or submitted content.
    }
    throw unavailable()
  }

  async function accessToken() {
    if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value
    if (!tokenRequest) {
      tokenRequest = fetchJson('https://api.weixin.qq.com/cgi-bin/stable_token', {
        grant_type: 'client_credential',
        appid: config.wechatAppId,
        secret: config.wechatAppSecret,
        force_refresh: false
      }).then((body) => {
        if (body.errcode || !body.access_token || !(body.expires_in > 0)) throw unavailable()
        cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in - 60) * 1000 }
        return body.access_token
      }).finally(() => { tokenRequest = null })
    }
    return tokenRequest
  }

  async function check(endpoint, owner, fields) {
    requireReady()
    if (!owner.startsWith('wx_')) throw unavailable()
    const body = { ...fields, openid: owner.slice(3), scene: 4, version: 2 }
    const call = (token) => fetchJson(
      `https://api.weixin.qq.com/wxa/${endpoint}?access_token=${encodeURIComponent(token)}`, body
    )
    const token = await accessToken()
    let result = await call(token)
    if (TOKEN_ERRORS.has(result.errcode)) {
      if (cachedToken && cachedToken.value === token) cachedToken = null
      result = await call(await accessToken())
    }
    return result
  }

  async function checkText(owner, content) {
    const result = await check('msg_sec_check', owner, { content })
    if (result.errcode === 87014 || (result.errcode === 0 && ['risky', 'review', 'block'].includes(result.result?.suggest))) {
      throw moderationError(422, 'TEXT_REJECTED', '内容含有违规信息，请修改后重试。')
    }
    if (result.errcode !== 0 || result.result?.suggest !== 'pass') throw unavailable()
  }

  async function submitImage(owner, image) {
    requireReady()
    const id = crypto.randomUUID()
    const expiresAt = Date.now() + IMAGE_TTL_MS
    const mediaUrl = new URL(`/v1/moderation/media/${id}`, config.publicBaseUrl)
    mediaUrl.searchParams.set('exp', expiresAt)
    mediaUrl.searchParams.set('sig', createAssetSignature(`moderation:${id}`, expiresAt, config))
    await database.query(`INSERT INTO image_moderation_requests (id, owner, mime_type, image_bytes, expires_at)
      VALUES ($1, $2, $3, $4, $5)`, [id, owner, image.mimeType, image.buffer, new Date(expiresAt)])
    try {
      const result = await check('media_check_async', owner, { media_url: mediaUrl.href, media_type: 2 })
      if (result.errcode === 87014) throw moderationError(422, 'IMAGE_REJECTED', '照片含有违规信息，请更换后重试。')
      if (result.errcode !== 0 || typeof result.trace_id !== 'string' || !result.trace_id) throw unavailable()
      await database.query('UPDATE image_moderation_requests SET trace_id = $2 WHERE id = $1', [id, result.trace_id])
      await removeReviewedImages(result.trace_id)
      return id
    } catch (error) {
      await database.query('DELETE FROM image_moderation_requests WHERE id = $1', [id])
      throw error
    }
  }

  async function imageStatus(owner, id) {
    requireReady()
    const { rows: [row] } = await database.query(`SELECT coalesce(result.status, 'pending') AS status
      FROM image_moderation_requests request LEFT JOIN image_moderation_results result USING (trace_id)
      WHERE request.id = $1 AND request.owner = $2 AND request.expires_at > now()`, [id, owner])
    if (!row) throw moderationError(404, 'MODERATION_NOT_FOUND', '审核已过期，请重新选择照片。')
    return row.status
  }

  async function readImage(id, url) {
    requireReady()
    if (!verifyAssetSignature(`moderation:${id}`, url.searchParams.get('exp'), url.searchParams.get('sig'), config)) {
      throw moderationError(404, 'NOT_FOUND', '图片不可用。')
    }
    const { rows: [row] } = await database.query(`SELECT image_bytes, mime_type FROM image_moderation_requests
      WHERE id = $1 AND image_bytes IS NOT NULL AND expires_at > now()`, [id])
    if (!row) throw moderationError(404, 'NOT_FOUND', '图片不可用。')
    return row
  }

  function verifySignature(url, encrypted) {
    const timestamp = url.searchParams.get('timestamp') || ''
    const nonce = url.searchParams.get('nonce') || ''
    const signature = url.searchParams.get(encrypted ? 'msg_signature' : 'signature') || ''
    const parts = [config.wechatPushToken, timestamp, nonce]
    if (encrypted) parts.push(encrypted)
    const expected = crypto.createHash('sha1').update(parts.sort().join('')).digest()
    if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 600 ||
      !nonce || !/^[\da-f]{40}$/.test(signature) || !crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
      throw moderationError(403, 'INVALID_WECHAT_SIGNATURE', '微信消息签名无效。')
    }
  }

  function decrypt(url, encrypted) {
    verifySignature(url, encrypted)
    try {
      const decipher = crypto.createDecipheriv('aes-256-cbc', aesKey, aesKey.subarray(0, 16))
      decipher.setAutoPadding(false)
      const decoded = Buffer.concat([decipher.update(encrypted, 'base64'), decipher.final()])
      const padding = decoded.at(-1)
      if (!padding || padding > 32 || !decoded.subarray(-padding).every((value) => value === padding)) throw new Error()
      const end = 20 + decoded.readUInt32BE(16)
      if (end > decoded.length - padding || decoded.subarray(end, decoded.length - padding).toString() !== config.wechatAppId) throw new Error()
      return decoded.subarray(20, end).toString()
    } catch (error) {
      throw moderationError(403, 'INVALID_WECHAT_MESSAGE', '微信消息验证失败。')
    }
  }

  function verifyEndpoint(url) {
    requireReady()
    const echo = url.searchParams.get('echostr') || ''
    if (url.searchParams.has('msg_signature') && echo) return decrypt(url, echo)
    verifySignature(url)
    return echo
  }

  async function removeReviewedImages(traceId) {
    await database.query(`UPDATE image_moderation_requests SET image_bytes = NULL
      WHERE trace_id = $1 AND EXISTS (SELECT 1 FROM image_moderation_results WHERE trace_id = $1)`, [traceId])
  }

  async function receiveResult(url, envelope) {
    requireReady()
    if (typeof envelope.Encrypt !== 'string' || !envelope.Encrypt) {
      throw moderationError(403, 'INVALID_WECHAT_MESSAGE', '请使用加密的微信 JSON 消息推送。')
    }
    let event
    try {
      event = JSON.parse(decrypt(url, envelope.Encrypt))
    } catch (error) {
      if (error.statusCode) throw error
      throw moderationError(400, 'INVALID_WECHAT_MESSAGE', '微信消息格式无效。')
    }
    if (event.Event !== 'wxa_media_check' || typeof event.trace_id !== 'string' || !event.trace_id) return
    if (event.appid && event.appid !== config.wechatAppId) throw moderationError(403, 'INVALID_WECHAT_MESSAGE', '微信应用验证失败。')
    const hasResult = event.version === 2 && (event.errcode === undefined || event.errcode === 0)
    let status = 'failed'
    if (hasResult && event.result?.suggest === 'pass') status = 'pass'
    if (hasResult && ['risky', 'review', 'block'].includes(event.result?.suggest)) status = 'rejected'
    await database.query(`INSERT INTO image_moderation_results (trace_id, status) VALUES ($1, $2)
      ON CONFLICT (trace_id) DO NOTHING`, [event.trace_id, status])
    await removeReviewedImages(event.trace_id)
  }

  async function purgeExpired() {
    if (!ready) return
    await database.query('DELETE FROM image_moderation_requests WHERE expires_at <= now()')
    await database.query("DELETE FROM image_moderation_results WHERE received_at <= now() - interval '1 hour'")
  }

  return { ready, checkText, submitImage, imageStatus, readImage, verifyEndpoint, receiveResult, purgeExpired }
}

module.exports = { createWechatModeration }
