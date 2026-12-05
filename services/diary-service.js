const api = require('./diary-api')
const imageStorage = require('./image-storage')
const mealService = require('./meal-service')

const DELETE_QUEUE_KEY = 'meal-diary-cloud-delete-queue-v1'
const PHOTO_REVIEW_WAIT_MS = 90 * 1000
const activeSlots = new Set()
let deleteWork = null

function diaryError(code) {
  return Object.assign(new Error(code), { code })
}

function showSaveError(error, kind) {
  const messages = {
    IMAGE_REJECTED: '照片含有违规信息，请更换后重试',
    TEXT_REJECTED: '内容含有违规信息，请修改后重试',
    MODERATION_TIMEOUT: '审核等待超时，请稍后重试',
    RECORD_CHANGED: '记录已更改，请重新操作',
    UNSUPPORTED_IMAGE_TYPE: '请选择 JPEG 或 PNG 照片',
    PAYLOAD_TOO_LARGE: '照片太大，请缩小后重试',
    INVALID_IMAGE: '照片无法读取，请重新选择',
    IMAGE_DIMENSIONS_EXCEEDED: '照片尺寸太大，请缩小后重试'
  }
  const fallback = kind === 'photo' && !error.code ? '照片保存失败，请重试' : '暂时无法完成审核，请稍后重试'
  wx.showToast({ title: messages[error.code] || fallback, icon: 'none', duration: 3000 })
}

async function requireApprovedPhoto(filePath) {
  const { id, status } = await api.submitImageReview(filePath)
  if (!id || status !== 'pending') throw diaryError('INVALID_RESPONSE')
  const until = Date.now() + PHOTO_REVIEW_WAIT_MS
  while (Date.now() < until) {
    const review = await api.getImageReview(id)
    if (review.status === 'pass') return
    if (review.status === 'rejected') throw diaryError('IMAGE_REJECTED')
    if (review.status !== 'pending') throw diaryError('MODERATION_UNAVAILABLE')
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw diaryError('MODERATION_TIMEOUT')
}

async function savePhoto({ tempFilePath, dateKey, slotKey, expectedId, title }) {
  const slot = `${dateKey}:${slotKey}`
  if (activeSlots.has(slot)) throw diaryError('REVIEW_IN_PROGRESS')
  activeSlots.add(slot)
  try {
    await requireApprovedPhoto(tempFilePath)
    const image = await imageStorage.saveSelectedImage(tempFilePath)
    let result
    try {
      const current = mealService.getSlots(dateKey).find((entry) => entry.key === slotKey)?.record
      if ((current?.id || '') !== (expectedId || '')) throw diaryError('RECORD_CHANGED')
      result = mealService.createRecord({ dateKey, slotKey, title, ...image, isMock: false, skipStylization: true })
    } catch (error) {
      await imageStorage.removeSavedFile(image.imagePath, image.imageManaged)
      throw error
    }
    queueDeletion([result.replacedRecord])
    await imageStorage.removeRecordFiles(result.replacedRecord)
    return result.record
  } finally {
    activeSlots.delete(slot)
  }
}

async function saveText(id, patch) {
  const previous = mealService.getRecordById(id)
  if (!previous) throw diaryError('RECORD_CHANGED')
  const changes = { ...patch }
  if (typeof changes.title === 'string') changes.title = changes.title.trim().slice(0, mealService.MAX_TITLE_LENGTH)
  if (typeof changes.note === 'string') changes.note = changes.note.slice(0, mealService.MAX_NOTE_LENGTH)
  const fields = ['title', 'note'].filter((key) => typeof changes[key] === 'string')
  const content = fields.filter((key) => changes[key] !== previous[key]).map((key) => changes[key].trim()).filter(Boolean)
  if (content.length) await api.reviewText(content.join('\n'))
  const current = mealService.getRecordById(id)
  if (!current || fields.some((key) => current[key] !== previous[key])) throw diaryError('RECORD_CHANGED')
  return mealService.updateRecord(id, changes)
}

function readDeleteQueue() {
  const queue = wx.getStorageSync(DELETE_QUEUE_KEY)
  return Array.isArray(queue) ? queue : []
}

function queueDeletion(records) {
  const queue = readDeleteQueue()
  for (const record of records) {
    if (!record?.remote) continue
    const type = record.remote.mealId ? 'meal' : 'upload'
    const id = record.remote.mealId || record.remote.assetId
    if (id && !queue.some((item) => item.id === id && item.type === type)) queue.push({ id, type })
  }
  if (!queue.length) return
  wx.setStorageSync(DELETE_QUEUE_KEY, queue)
  flushDeleteQueue()
}

function flushDeleteQueue() {
  if (deleteWork || !readDeleteQueue().length) return
  deleteWork = (async () => {
    const attempted = new Set()
    while (true) {
      const next = readDeleteQueue().find(({ id, type }) => !attempted.has(`${type}:${id}`))
      if (!next) break
      attempted.add(`${next.type}:${next.id}`)
      try {
        if (next.type === 'meal') await api.deleteMeal(next.id)
        else await api.deleteUpload(next.id)
        wx.setStorageSync(DELETE_QUEUE_KEY, readDeleteQueue().filter(({ id, type }) => id !== next.id || type !== next.type))
      } catch (error) {
        // Keep the job for the next foreground session.
      }
    }
  })().finally(() => { deleteWork = null })
}

function deleteRecord(id) {
  const record = mealService.deleteRecord(id)
  queueDeletion([record])
  return record
}

function clearAllRecords() {
  const records = mealService.clearAllRecords()
  queueDeletion(records)
  return records
}

module.exports = { clearAllRecords, deleteRecord, flushDeleteQueue, savePhoto, saveText, showSaveError }
