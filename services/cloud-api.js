const {
  SESSION_STORAGE_KEY, request, uploadFile, ensureSession, clearSession,
  deleteMeal, deleteUpload, getApiBaseUrl, parseBody, rawRequest
} = require('./diary-api')

function customAiHeaders() {
  const aiSettings = require('./ai-settings')
  const aiConfig = aiSettings.getAiConfig()
  if (!aiConfig.enabled) return {}
  return {
    'X-AI-Provider': aiConfig.provider,
    'X-AI-Api-Key': aiConfig.apiKey
  }
}

async function uploadOriginal(record, canRetry = true) {
  const session = await ensureSession()
  try {
    const response = await uploadFile({
      path: '/v1/uploads',
      filePath: record.imagePath,
      token: session.accessToken,
      formData: {
        clientRecordId: record.id,
        dateKey: record.dateKey,
        slotKey: record.slotKey
      }
    })
    return response.asset || response
  } catch (error) {
    if (canRetry && error.statusCode === 401) {
      clearSession()
      return uploadOriginal(record, false)
    }
    throw error
  }
}

function createMeal(record, assetId) {
  return request({
    path: '/v1/meals',
    method: 'POST',
    extraHeaders: customAiHeaders(),
    data: {
      clientRecordId: record.id,
      dateKey: record.dateKey,
      slotKey: record.slotKey,
      style: record.style,
      note: record.note || '',
      originalAssetId: assetId,
      tasks: {
        stylization: { clientTaskId: record.stylizationTask.id }
      }
    }
  })
}

function getMeal(mealId) {
  return request({ path: `/v1/meals/${encodeURIComponent(mealId)}` })
}

function retryTask(mealId, taskType, clientTaskId, style) {
  return request({
    path: `/v1/meals/${encodeURIComponent(mealId)}/tasks/${encodeURIComponent(taskType)}`,
    method: 'POST',
    extraHeaders: customAiHeaders(),
    data: { clientTaskId, ...(taskType === 'stylization' ? { style } : {}) }
  })
}

function updateMeal(mealId, patch) {
  return request({ path: `/v1/meals/${encodeURIComponent(mealId)}`, method: 'PATCH', data: patch })
}

module.exports = {
  clearSession,
  createMeal,
  deleteMeal,
  deleteUpload,
  getMeal,
  retryTask,
  updateMeal,
  uploadOriginal,
  _test: { SESSION_STORAGE_KEY, customAiHeaders, getApiBaseUrl, parseBody, rawRequest }
}
