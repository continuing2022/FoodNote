const STORAGE_KEY = 'meal-diary-state-v2'
const LEGACY_STORAGE_KEY = 'meal-diary-state-v1'
const MOCK_DELAY_MS = 1300
const MAX_NOTE_LENGTH = 120

const STYLE_OPTIONS = ['插画', '黏土', '漫画']
const MEAL_SLOTS = [
  { key: 'breakfast', label: '早餐', emoji: '☀️' },
  { key: 'lunch', label: '午餐', emoji: '🍚' },
  { key: 'dinner', label: '晚餐', emoji: '🌙' },
  { key: 'lateNight', label: '夜宵', emoji: '✨' }
]

let sequence = 0

function createId(prefix) {
  sequence += 1
  return `${prefix}-${Date.now()}-${sequence}`
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

function defaultState() {
  return { schemaVersion: 2, records: [], stylePreference: '插画', lastAutomaticRecapDateKey: '' }
}

function legacyStylizationTask(record) {
  const fallbackCompleted = Boolean(record.stylizedImage)
  const rawStatus = record.stylizationStatus || (fallbackCompleted ? 'completed' : 'skipped')
  const status = ['processing', 'completed', 'failed', 'skipped'].includes(rawStatus) ? rawStatus : 'skipped'
  return {
    id: `legacy-stylization-${record.id}`,
    status,
    startedAt: record.createdAt || Date.now(),
    completedAt: status === 'completed' || status === 'skipped' ? (record.updatedAt || record.createdAt || Date.now()) : null,
    error: ''
  }
}

function normalizeStylizationTask(task, record) {
  if (!task || typeof task !== 'object') return legacyStylizationTask(record)
  const status = ['processing', 'completed', 'failed', 'skipped'].includes(task.status)
    ? task.status
    : (record.stylizedImage ? 'completed' : 'skipped')
  return {
    ...task,
    id: task.id || `legacy-stylization-${record.id}`,
    status,
    startedAt: task.startedAt || record.createdAt || Date.now(),
    completedAt: task.completedAt || (status === 'completed' || status === 'skipped' ? (record.updatedAt || Date.now()) : null),
    error: task.error || ''
  }
}

function normalizeRecord(record) {
  return {
    id: record.id,
    dateKey: record.dateKey,
    slotKey: record.slotKey,
    imagePath: record.imagePath,
    imageManaged: Boolean(record.imageManaged),
    style: STYLE_OPTIONS.includes(record.style) ? record.style : '插画',
    createdAt: record.createdAt || Date.now(),
    updatedAt: record.updatedAt || record.createdAt || Date.now(),
    note: record.note || '',
    stylizedImage: record.stylizedImage || '',
    stylizedImageManaged: Boolean(record.stylizedImageManaged),
    stylizationTask: normalizeStylizationTask(record.stylizationTask, record),
    isMock: record.isMock !== false,
    remote: record.remote && typeof record.remote === 'object' ? clone(record.remote) : null
  }
}

function normalizeState(rawState) {
  const state = rawState && typeof rawState === 'object' ? rawState : defaultState()
  return {
    schemaVersion: 2,
    records: Array.isArray(state.records) ? state.records.map(normalizeRecord) : [],
    stylePreference: STYLE_OPTIONS.includes(state.stylePreference) ? state.stylePreference : '插画',
    lastAutomaticRecapDateKey: state.lastAutomaticRecapDateKey || ''
  }
}

function readState() {
  const current = wx.getStorageSync(STORAGE_KEY)
  const state = normalizeState(current || wx.getStorageSync(LEGACY_STORAGE_KEY))
  if (!current || current.schemaVersion !== 2) wx.setStorageSync(STORAGE_KEY, state)
  return state
}

function writeState(state) {
  const normalized = normalizeState(state)
  wx.setStorageSync(STORAGE_KEY, normalized)
  return normalized
}

function makeStylizationTask({ skipped = false, now = Date.now() } = {}) {
  return {
    id: createId('stylization'),
    status: skipped ? 'skipped' : 'processing',
    startedAt: now,
    completedAt: skipped ? now : null,
    error: ''
  }
}

function getRecord(dateKey, slotKey) {
  return readState().records.find((record) => record.dateKey === dateKey && record.slotKey === slotKey) || null
}

function getRecords(dateKey) {
  return readState().records.filter((record) => record.dateKey === dateKey)
}

function getAllRecords() {
  return readState().records
}

function createRecord({ dateKey, slotKey, imagePath, imageManaged = false, isMock = true, skipStylization = false, style, note }) {
  const now = Date.now()
  const state = readState()
  const replacedRecord = state.records.find((record) => record.dateKey === dateKey && record.slotKey === slotKey) || null
  state.records = state.records.filter((record) => !(record.dateKey === dateKey && record.slotKey === slotKey))
  const resolvedStyle = STYLE_OPTIONS.includes(style) ? style : (state.stylePreference || '插画')
  const resolvedNote = typeof note === 'string'
    ? note.slice(0, MAX_NOTE_LENGTH)
    : (replacedRecord && replacedRecord.note ? String(replacedRecord.note).slice(0, MAX_NOTE_LENGTH) : '')
  const record = {
    id: createId(`meal-${slotKey}`),
    dateKey,
    slotKey,
    imagePath,
    imageManaged,
    style: resolvedStyle,
    createdAt: now,
    updatedAt: now,
    note: resolvedNote,
    stylizationTask: makeStylizationTask({ skipped: Boolean(skipStylization), now }),
    stylizedImage: '',
    stylizedImageManaged: false,
    isMock: skipStylization ? false : isMock !== false,
    remote: null
  }
  state.records.unshift(record)
  writeState(state)
  return { record: normalizeRecord(record), replacedRecord }
}

function applyTaskResultToState(state, { recordId, taskType = 'stylization', taskId, result, completedAt = Date.now() }) {
  if (taskType !== 'stylization') return false
  const record = state.records.find((item) => item.id === recordId)
  if (!record || !record.stylizationTask || record.stylizationTask.id !== taskId || record.stylizationTask.status !== 'processing') {
    return false
  }
  record.stylizationTask = { ...record.stylizationTask, status: 'completed', completedAt, error: '' }
  record.updatedAt = completedAt
  record.stylizedImage = result.imagePath
  record.stylizedImageManaged = Boolean(result.imageManaged)
  return true
}

function applyTaskResult(payload) {
  const state = readState()
  if (!applyTaskResultToState(state, payload)) return false
  writeState(state)
  return true
}

function failTask({ recordId, taskType = 'stylization', taskId, error }) {
  if (taskType !== 'stylization') return false
  const state = readState()
  const record = state.records.find((item) => item.id === recordId)
  if (!record || !record.stylizationTask || record.stylizationTask.id !== taskId || record.stylizationTask.status !== 'processing') {
    return false
  }
  const now = Date.now()
  record.stylizationTask = {
    ...record.stylizationTask,
    status: 'failed',
    completedAt: now,
    error: error || '处理失败，请稍后重试。'
  }
  record.updatedAt = now
  writeState(state)
  return true
}

function finishPendingRecords(now = Date.now()) {
  const state = readState()
  let changed = false
  state.records.forEach((record) => {
    if (record.isMock === false) return
    if (record.stylizationTask.status === 'processing' && now - record.stylizationTask.startedAt >= MOCK_DELAY_MS) {
      changed = applyTaskResultToState(state, {
        recordId: record.id,
        taskType: 'stylization',
        taskId: record.stylizationTask.id,
        result: { imagePath: record.imagePath, imageManaged: false },
        completedAt: now
      }) || changed
    }
  })
  if (changed) writeState(state)
  return state.records
}

function getRecordById(id) {
  finishPendingRecords()
  return readState().records.find((record) => record.id === id) || null
}

function updateRecord(id, patch) {
  const state = readState()
  const record = state.records.find((item) => item.id === id)
  if (!record) return null
  Object.assign(record, patch, { updatedAt: Date.now() })
  writeState(state)
  return normalizeRecord(record)
}

function retryStylization(id, nextStyle, { isMock } = {}) {
  const state = readState()
  const record = state.records.find((item) => item.id === id)
  if (!record) return null
  if (STYLE_OPTIONS.includes(nextStyle)) {
    record.style = nextStyle
  }
  if (typeof isMock === 'boolean') {
    record.isMock = isMock
  }
  record.stylizationTask = makeStylizationTask({ skipped: false })
  record.updatedAt = Date.now()
  writeState(state)
  return normalizeRecord(record)
}

function deleteRecord(id) {
  const state = readState()
  const record = state.records.find((item) => item.id === id) || null
  state.records = state.records.filter((item) => item.id !== id)
  writeState(state)
  return record
}

function clearAllRecords() {
  const state = readState()
  const removed = state.records.slice()
  state.records = []
  state.lastAutomaticRecapDateKey = ''
  writeState(state)
  return removed
}

function getStorageSummary() {
  const records = readState().records
  const dateSet = new Set(records.map((item) => item.dateKey))
  const noteCount = records.filter((item) => Boolean(item.note && item.note.trim())).length
  return {
    totalMeals: records.length,
    totalDays: dateSet.size,
    noteCount
  }
}

function formatExportText() {
  const records = readState().records.slice()
  if (!records.length) return ''
  const slotOrder = { breakfast: 0, lunch: 1, dinner: 2, lateNight: 3 }
  const slotLabels = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', lateNight: '夜宵' }
  records.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1
    return (slotOrder[a.slotKey] ?? 9) - (slotOrder[b.slotKey] ?? 9)
  })
  const grouped = new Map()
  records.forEach((record) => {
    if (!grouped.has(record.dateKey)) grouped.set(record.dateKey, [])
    grouped.get(record.dateKey).push(record)
  })
  const lines = ['食光日记 · 记录备份', `导出日期：${new Date().toISOString().slice(0, 10)}`, '']
  for (const [dateKey, dayRecords] of grouped.entries()) {
    lines.push(`【${dateKey}】`)
    dayRecords.forEach((record) => {
      const slotName = slotLabels[record.slotKey] || record.slotKey
      const modeLabel = record.stylizedImage && record.stylizationTask.status === 'completed'
        ? `${record.style}风格`
        : '原始照片'
      lines.push(`- ${slotName}（${modeLabel}）`)
      if (record.note && record.note.trim()) {
        lines.push(`  小记：${record.note.trim()}`)
      }
    })
    lines.push('')
  }
  return lines.join('\n').trim()
}

function setStylePreference(style) {
  if (!STYLE_OPTIONS.includes(style)) return
  const state = readState()
  state.stylePreference = style
  writeState(state)
}

function getStylePreference() {
  return readState().stylePreference || '插画'
}

function getDayRecap(dateKey) {
  finishPendingRecords()
  const records = getRecords(dateKey)
  return {
    dateKey,
    records,
    recordedMeals: records.length
  }
}

function shouldShowAutomaticRecap(todayDateKey, recapDateKey) {
  const state = readState()
  return state.lastAutomaticRecapDateKey !== todayDateKey && state.records.some((record) => record.dateKey === recapDateKey)
}

function markAutomaticRecapShown(todayDateKey) {
  const state = readState()
  state.lastAutomaticRecapDateKey = todayDateKey
  writeState(state)
}

function getDatesWithRecords() {
  return [...new Set(readState().records.map((record) => record.dateKey))].sort().reverse()
}

function getSlots(dateKey) {
  finishPendingRecords()
  const records = readState().records.filter((record) => record.dateKey === dateKey)
  return MEAL_SLOTS.map((slot) => ({ ...slot, record: records.find((record) => record.slotKey === slot.key) || null }))
}

module.exports = {
  MAX_NOTE_LENGTH,
  MEAL_SLOTS,
  STYLE_OPTIONS,
  applyTaskResult,
  clearAllRecords,
  createRecord,
  deleteRecord,
  failTask,
  finishPendingRecords,
  formatExportText,
  getDatesWithRecords,
  getAllRecords,
  getDayRecap,
  getRecord,
  getRecordById,
  getRecords,
  getSlots,
  getStorageSummary,
  getStylePreference,
  markAutomaticRecapShown,
  retryStylization,
  setStylePreference,
  shouldShowAutomaticRecap,
  updateRecord,
  _test: { LEGACY_STORAGE_KEY, MOCK_DELAY_MS, STORAGE_KEY, normalizeState }
}
