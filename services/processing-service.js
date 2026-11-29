const runtime = require('../config/runtime')
const aiSettings = require('./ai-settings')
const cloudApi = require('./cloud-api')
const mealService = require('./meal-service')

const activeStarts = new Map()
const activeWatchers = new Set()
const DELETE_QUEUE_KEY = 'meal-diary-cloud-delete-queue-v1'

function isRemoteMode() {
  return runtime.serviceMode === 'remote'
}

function canStylize() {
  if (!isRemoteMode()) return true
  return aiSettings.hasCustomApiKey()
}

function notifyWatchers() {
  activeWatchers.forEach((watcher) => watcher())
}

function runDetached(work) {
  Promise.resolve(work).catch(() => {})
}

function mealFromSnapshot(snapshot) {
  return snapshot && snapshot.meal ? snapshot.meal : snapshot
}

function stylizationResultFromTask(task) {
  const imagePath = task && task.result && (task.result.imageUrl || task.result.imagePath)
  return imagePath ? { imagePath, imageManaged: false } : null
}

function applyRemoteSnapshot(recordId, snapshot) {
  const remoteMeal = mealFromSnapshot(snapshot)
  const record = mealService.getRecordById(recordId)
  if (!record || !remoteMeal || !remoteMeal.id) return false

  const remoteTasks = remoteMeal.tasks || {}
  const remoteStylization = remoteTasks.stylization
  const stylizationResult = remoteStylization && remoteStylization.result
  const patch = {
    ...(remoteMeal.style && mealService.STYLE_OPTIONS.includes(remoteMeal.style) ? { style: remoteMeal.style } : {}),
    remote: {
      ...(record.remote || {}),
      mealId: remoteMeal.id,
      status: remoteMeal.status || 'processing',
      lastSyncedAt: Date.now(),
      lastPollError: ''
    }
  }
  if (stylizationResult) {
    patch.remote.stylizedAssetId = stylizationResult.assetId || patch.remote.stylizedAssetId
    patch.remote.stylizedImageExpiresAt = stylizationResult.imageExpiresAt || patch.remote.stylizedImageExpiresAt
    if (
      record.stylizationTask.status === 'completed' &&
      remoteStylization.clientTaskId === record.stylizationTask.id
    ) {
      patch.stylizedImage = stylizationResult.imageUrl || stylizationResult.imagePath || record.stylizedImage
    }
  }

  if (
    remoteStylization &&
    remoteStylization.id &&
    record.stylizationTask &&
    remoteStylization.clientTaskId === record.stylizationTask.id
  ) {
    patch.stylizationTask = { ...record.stylizationTask, remoteId: remoteStylization.id }
  }
  mealService.updateRecord(recordId, patch)

  const latest = mealService.getRecordById(recordId)
  const localTask = latest && latest.stylizationTask
  if (!localTask || !remoteStylization || localTask.status !== 'processing') return false
  if (remoteStylization.clientTaskId !== localTask.id) return false

  if (remoteStylization.status === 'completed') {
    const result = stylizationResultFromTask(remoteStylization)
    if (result) {
      return mealService.applyTaskResult({
        recordId,
        taskType: 'stylization',
        taskId: localTask.id,
        result,
        completedAt: remoteStylization.completedAt || Date.now()
      })
    }
  } else if (remoteStylization.status === 'failed') {
    return mealService.failTask({
      recordId,
      taskType: 'stylization',
      taskId: localTask.id,
      error: remoteStylization.error && remoteStylization.error.message
        ? remoteStylization.error.message
        : '云端生图失败，请稍后重试。'
    })
  }
  return false
}

async function startRemoteRecord(recordId) {
  if (activeStarts.has(recordId)) return activeStarts.get(recordId)

  const work = (async () => {
    const record = mealService.getRecordById(recordId)
    if (!record || record.isMock !== false || record.stylizationTask.status === 'skipped') return null
    if (record.remote && record.remote.mealId) {
      return cloudApi.getMeal(record.remote.mealId).then((snapshot) => applyRemoteSnapshot(recordId, snapshot))
    }

    const capturedTaskId = record.stylizationTask.id
    let asset = null
    try {
      mealService.updateRecord(recordId, { remote: { status: 'uploading', startedAt: Date.now() } })
      asset = await cloudApi.uploadOriginal(record)
      if (!asset.id) throw new Error('上传服务没有返回照片资源标识。')

      const current = mealService.getRecordById(recordId)
      if (!current || current.imagePath !== record.imagePath) {
        queueDeletionTarget('upload', asset.id)
        runDetached(flushDeleteQueue())
        return null
      }

      mealService.updateRecord(recordId, { remote: { status: 'creating', assetId: asset.id } })
      const snapshot = await cloudApi.createMeal(current, asset.id)
      const remoteMeal = mealFromSnapshot(snapshot)
      const latest = mealService.getRecordById(recordId)
      if (!latest) {
        if (remoteMeal && remoteMeal.id) queueDeletionTarget('meal', remoteMeal.id)
        else queueDeletionTarget('upload', asset.id)
        runDetached(flushDeleteQueue())
        return null
      }
      applyRemoteSnapshot(recordId, snapshot)
      return snapshot
    } catch (error) {
      if (asset && asset.id && !mealService.getRecordById(recordId)) {
        queueDeletionTarget('upload', asset.id)
        runDetached(flushDeleteQueue())
      }
      mealService.failTask({
        recordId,
        taskType: 'stylization',
        taskId: capturedTaskId,
        error: error && error.message ? error.message : '云端生图启动失败，请稍后重试。'
      })
      throw error
    }
  })().finally(() => activeStarts.delete(recordId))

  activeStarts.set(recordId, work)
  return work
}

function readDeleteQueue() {
  const queue = wx.getStorageSync(DELETE_QUEUE_KEY)
  return Array.isArray(queue) ? queue : []
}

function queueDeletionTarget(type, id) {
  if (!id) return
  const queue = readDeleteQueue()
  if (!queue.some((item) => item.type === type && item.id === id)) {
    queue.push({ type, id, queuedAt: Date.now() })
    wx.setStorageSync(DELETE_QUEUE_KEY, queue)
  }
}

function queueRemoteDeletion(record) {
  if (!isRemoteMode() || !record || record.isMock !== false || !record.remote) return
  const target = record.remote.mealId
    ? { type: 'meal', id: record.remote.mealId }
    : record.remote.assetId
      ? { type: 'upload', id: record.remote.assetId }
      : null
  if (!target) return
  queueDeletionTarget(target.type, target.id)
}

async function flushDeleteQueue() {
  if (!isRemoteMode()) return
  const remaining = []
  for (const target of readDeleteQueue()) {
    try {
      if (target.type === 'meal') await cloudApi.deleteMeal(target.id)
      else await cloudApi.deleteUpload(target.id)
    } catch (error) {
      remaining.push(target)
    }
  }
  wx.setStorageSync(DELETE_QUEUE_KEY, remaining)
}

function createRecord(input) {
  const remote = isRemoteMode()
  const shouldStylize = canStylize()
  const result = mealService.createRecord({
    ...input,
    isMock: !remote,
    skipStylization: remote && !shouldStylize
  })
  queueRemoteDeletion(result.replacedRecord)
  if (remote && readDeleteQueue().length) {
    runDetached(flushDeleteQueue())
  }
  if (!remote || !shouldStylize) {
    notifyWatchers()
    return result
  }
  result.processing = startRemoteRecord(result.record.id).finally(() => notifyWatchers())
  runDetached(result.processing)
  notifyWatchers()
  return result
}

async function refreshRecord(record) {
  if (!record.remote || !record.remote.mealId) return false
  try {
    const snapshot = await cloudApi.getMeal(record.remote.mealId)
    return applyRemoteSnapshot(record.id, snapshot)
  } catch (error) {
    const latest = mealService.getRecordById(record.id)
    if (latest) {
      mealService.updateRecord(record.id, {
        remote: { ...(latest.remote || {}), lastPollError: error.message, lastPollAt: Date.now() }
      })
    }
    return false
  }
}

async function refreshPending() {
  if (!isRemoteMode()) {
    mealService.finishPendingRecords()
    return false
  }
  if (readDeleteQueue().length) {
    await flushDeleteQueue()
  }
  const unbound = mealService.getAllRecords().filter((record) => (
    record.isMock === false &&
    (!record.remote || !record.remote.mealId) &&
    record.stylizationTask.status === 'processing' &&
    canStylize()
  ))
  await Promise.all(unbound.map((record) => startRemoteRecord(record.id).catch(() => false)))

  const pending = mealService.getAllRecords().filter((record) => (
    record.isMock === false &&
    record.remote && record.remote.mealId &&
    (
      record.stylizationTask.status === 'processing' ||
      (
        record.remote.stylizedImageExpiresAt &&
        Number(record.remote.stylizedImageExpiresAt) <= Date.now() + 5 * 60 * 1000
      )
    )
  ))
  const results = await Promise.all(pending.map(refreshRecord))
  return results.some(Boolean)
}

function hasPendingRecords() {
  return mealService.getAllRecords().some((record) => (
    record.isMock === false && record.stylizationTask.status === 'processing'
  ))
}

function hasLocalPendingRecords() {
  return mealService.getAllRecords().some((record) => (
    record.isMock !== false && record.stylizationTask.status === 'processing'
  ))
}

function watchPending(onRefresh) {
  let stopped = false
  let timer = null
  let running = false
  const interval = isRemoteMode()
    ? Math.max(1000, Number(runtime.taskPollIntervalMs) || 2500)
    : 700

  const scheduleNext = () => {
    if (stopped || timer) return
    const shouldPoll = isRemoteMode()
      ? (hasPendingRecords() || hasLocalPendingRecords() || readDeleteQueue().length > 0)
      : hasLocalPendingRecords()
    if (!shouldPoll) return
    timer = setTimeout(() => {
      timer = null
      tick()
    }, interval)
  }

  const tick = async () => {
    if (stopped || running) return
    running = true
    try {
      await refreshPending()
      if (!stopped && typeof onRefresh === 'function') onRefresh()
    } finally {
      running = false
      scheduleNext()
    }
  }

  const wakeup = () => {
    if (stopped) return
    if (typeof onRefresh === 'function') onRefresh()
    scheduleNext()
  }

  activeWatchers.add(wakeup)
  tick()
  return () => {
    stopped = true
    activeWatchers.delete(wakeup)
    if (timer) clearTimeout(timer)
  }
}

async function sendRetry(record) {
  try {
    if (!record.remote || !record.remote.mealId) return await startRemoteRecord(record.id)
    const localTask = record.stylizationTask
    const snapshot = await cloudApi.retryTask(record.remote.mealId, 'stylization', localTask.id, record.style)
    applyRemoteSnapshot(record.id, snapshot)
    return snapshot
  } catch (error) {
    const latest = mealService.getRecordById(record.id)
    if (latest && latest.stylizationTask.status === 'processing') {
      mealService.failTask({
        recordId: record.id,
        taskType: 'stylization',
        taskId: latest.stylizationTask.id,
        error: error.message
      })
    }
    throw error
  } finally {
    notifyWatchers()
  }
}

function retryStylization(id, nextStyle) {
  if (!canStylize()) return null
  const record = mealService.retryStylization(id, nextStyle, { isMock: !isRemoteMode() })
  if (isRemoteMode() && record) runDetached(sendRetry(record))
  notifyWatchers()
  return record
}

function syncRemote(record, operation) {
  if (!isRemoteMode() || !record || !record.remote || !record.remote.mealId) return
  runDetached(operation(record.remote.mealId).catch((error) => {
    const latest = mealService.getRecordById(record.id)
    if (latest) {
      mealService.updateRecord(record.id, { remote: { ...(latest.remote || {}), lastSyncError: error.message } })
    }
  }))
}

function updateNote(id, note) {
  const trimmed = String(note || '').slice(0, mealService.MAX_NOTE_LENGTH)
  const record = mealService.updateRecord(id, { note: trimmed })
  syncRemote(record, (mealId) => cloudApi.updateMeal(mealId, { note: trimmed }))
  notifyWatchers()
  return record
}

function updateRecordMeta(id, patch) {
  const allowed = {}
  if (typeof patch.title === 'string') {
    allowed.title = patch.title.trim().slice(0, mealService.MAX_TITLE_LENGTH)
  }
  if (typeof patch.note === 'string') {
    allowed.note = patch.note.slice(0, mealService.MAX_NOTE_LENGTH)
  }
  if (typeof patch.mood === 'string') {
    allowed.mood = patch.mood
  }
  if (Array.isArray(patch.sceneTags)) {
    allowed.sceneTags = patch.sceneTags
  }
  if (Array.isArray(patch.foodTags)) {
    allowed.foodTags = patch.foodTags
  }
  if (typeof patch.favorite === 'boolean') {
    allowed.favorite = patch.favorite
  }
  const record = mealService.updateRecord(id, allowed)
  if (typeof allowed.note === 'string') {
    syncRemote(record, (mealId) => cloudApi.updateMeal(mealId, { note: allowed.note }))
  }
  notifyWatchers()
  return record
}

function toggleFavorite(id) {
  const record = mealService.toggleFavorite(id)
  notifyWatchers()
  return record
}

function deleteRecord(id) {
  const record = mealService.deleteRecord(id)
  queueRemoteDeletion(record)
  if (readDeleteQueue().length) runDetached(flushDeleteQueue())
  return record
}

function clearAllRecords() {
  const removed = mealService.clearAllRecords()
  removed.forEach((record) => queueRemoteDeletion(record))
  if (readDeleteQueue().length) runDetached(flushDeleteQueue())
  notifyWatchers()
  return removed
}

module.exports = {
  canStylize,
  clearAllRecords,
  createRecord,
  deleteRecord,
  isRemoteMode,
  refreshPending,
  retryStylization,
  toggleFavorite,
  updateNote,
  updateRecordMeta,
  watchPending,
  _test: { DELETE_QUEUE_KEY, applyRemoteSnapshot, flushDeleteQueue, hasPendingRecords, queueRemoteDeletion, startRemoteRecord }
}
