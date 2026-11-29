const AI_CONFIG_STORAGE_KEY = 'meal-diary-ai-config-v1'

const AI_PROVIDERS = [
  {
    key: 'dashscope',
    label: '阿里千问（百炼）',
    shortLabel: '阿里千问',
    modelLabel: 'qwen-image-edit',
    placeholder: '粘贴阿里百炼 sk-... API Key',
    guide: '前往阿里云百炼控制台获取 API-Key，支持千问图生图风格转换。'
  },
  {
    key: 'tokenhub',
    label: '腾讯混元 TokenHub',
    shortLabel: '腾讯混元',
    modelLabel: 'hy-image-v3.5-preview',
    placeholder: '粘贴腾讯 TokenHub API Key',
    guide: '前往腾讯混元 TokenHub 控制台创建 API Key 并开启生图模型。'
  }
]

const PROVIDER_MAP = new Map(AI_PROVIDERS.map((item) => [item.key, item]))

function normalizeProvider(provider) {
  return PROVIDER_MAP.has(provider) ? provider : 'dashscope'
}

function sanitizeApiKey(rawKey) {
  if (typeof rawKey !== 'string') return ''
  return rawKey.trim()
}

function isValidApiKeyFormat(rawKey) {
  const key = sanitizeApiKey(rawKey)
  return /^[\x21-\x7E]{8,256}$/.test(key)
}

function maskApiKey(rawKey) {
  const key = sanitizeApiKey(rawKey)
  if (!key) return ''
  if (key.length <= 8) return `${key.slice(0, 2)}****${key.slice(-2)}`
  const prefix = key.startsWith('sk-') ? key.slice(0, 5) : key.slice(0, 4)
  return `${prefix}••••${key.slice(-4)}`
}

function getAiConfig() {
  const stored = wx.getStorageSync(AI_CONFIG_STORAGE_KEY)
  const provider = normalizeProvider(stored && stored.provider)
  const apiKey = sanitizeApiKey(stored && stored.apiKey)
  const meta = PROVIDER_MAP.get(provider)
  return {
    provider,
    providerLabel: meta.label,
    providerShortLabel: meta.shortLabel,
    modelLabel: meta.modelLabel,
    apiKey,
    maskedKey: maskApiKey(apiKey),
    enabled: Boolean(apiKey && isValidApiKeyFormat(apiKey))
  }
}

function saveAiConfig({ provider, apiKey }) {
  const normalizedProvider = normalizeProvider(provider)
  const cleanedKey = sanitizeApiKey(apiKey)
  if (!isValidApiKeyFormat(cleanedKey)) {
    const error = new Error('请输入有效的 API Key（8～256 位非空英文与符号字符）。')
    error.code = 'INVALID_API_KEY'
    throw error
  }
  wx.setStorageSync(AI_CONFIG_STORAGE_KEY, {
    provider: normalizedProvider,
    apiKey: cleanedKey,
    updatedAt: Date.now()
  })
  return getAiConfig()
}

function setAiProviderPreference(provider) {
  const current = wx.getStorageSync(AI_CONFIG_STORAGE_KEY) || {}
  const normalizedProvider = normalizeProvider(provider)
  wx.setStorageSync(AI_CONFIG_STORAGE_KEY, {
    ...current,
    provider: normalizedProvider,
    updatedAt: Date.now()
  })
  return getAiConfig()
}

function clearAiConfig() {
  const current = wx.getStorageSync(AI_CONFIG_STORAGE_KEY) || {}
  if (current.provider) {
    wx.setStorageSync(AI_CONFIG_STORAGE_KEY, { provider: normalizeProvider(current.provider), apiKey: '' })
  } else {
    wx.removeStorageSync(AI_CONFIG_STORAGE_KEY)
  }
  return getAiConfig()
}

function hasCustomApiKey() {
  return getAiConfig().enabled
}

module.exports = {
  AI_CONFIG_STORAGE_KEY,
  AI_PROVIDERS,
  clearAiConfig,
  getAiConfig,
  hasCustomApiKey,
  isValidApiKeyFormat,
  maskApiKey,
  saveAiConfig,
  setAiProviderPreference
}
