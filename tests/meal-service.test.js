const assert = require('node:assert/strict')
const { beforeEach, test } = require('node:test')

const storage = new Map()
global.wx = {
  getStorageSync(key) { return storage.get(key) },
  setStorageSync(key, value) { storage.set(key, JSON.parse(JSON.stringify(value))) },
  removeStorageSync(key) { storage.delete(key) }
}

const mealService = require('../services/meal-service')
const { LEGACY_STORAGE_KEY, MOCK_DELAY_MS, STORAGE_KEY } = mealService._test

beforeEach(() => storage.clear())

test('migrates v1 records without losing user data and strips legacy nutrition fields', () => {
  storage.set(LEGACY_STORAGE_KEY, {
    records: [{
      id: 'legacy-meal',
      dateKey: '2026-09-08',
      slotKey: 'dinner',
      imagePath: 'wxfile://tmp/photo.jpg',
      createdAt: 100,
      note: '旧记录',
      stylizationStatus: 'completed',
      stylizedImage: 'wxfile://tmp/stylized.jpg',
      nutrition: { calories: 200 }
    }],
    stylePreference: '漫画'
  })

  const record = mealService.getRecordById('legacy-meal')
  assert.equal(record.note, '旧记录')
  assert.equal(record.stylizationTask.status, 'completed')
  assert.equal(record.stylizedImage, 'wxfile://tmp/stylized.jpg')
  assert.equal('nutrition' in record, false)
  assert.equal(storage.get(STORAGE_KEY).schemaVersion, 2)
})

test('skipStylization creates an original-photo record without pending mock tasks', () => {
  const { record } = mealService.createRecord({
    dateKey: '2026-09-09',
    slotKey: 'breakfast',
    imagePath: 'wxfile://saved/original.jpg',
    imageManaged: true,
    skipStylization: true
  })
  assert.equal(record.stylizationTask.status, 'skipped')
  assert.equal(record.isMock, false)
  assert.equal(record.stylizedImage, '')

  mealService.finishPendingRecords(record.createdAt + MOCK_DELAY_MS * 10)
  assert.equal(mealService.getRecordById(record.id).stylizationTask.status, 'skipped')
})

test('rejects stale task results after a retry', () => {
  const { record } = mealService.createRecord({ dateKey: '2026-09-09', slotKey: 'lunch', imagePath: 'saved-a', imageManaged: true })
  const staleTaskId = record.stylizationTask.id
  const retried = mealService.retryStylization(record.id)

  assert.notEqual(retried.stylizationTask.id, staleTaskId)
  assert.equal(mealService.applyTaskResult({
    recordId: record.id,
    taskType: 'stylization',
    taskId: staleTaskId,
    result: { imagePath: 'stale-result', imageManaged: true }
  }), false)
  assert.equal(mealService.getRecordById(record.id).stylizedImage, '')
})

test('deleted and replaced records cannot receive late results', () => {
  const first = mealService.createRecord({ dateKey: '2026-09-09', slotKey: 'breakfast', imagePath: 'saved-a' }).record
  const second = mealService.createRecord({ dateKey: '2026-09-09', slotKey: 'breakfast', imagePath: 'saved-b' })

  assert.equal(second.replacedRecord.id, first.id)
  assert.equal(mealService.applyTaskResult({
    recordId: first.id,
    taskType: 'stylization',
    taskId: first.stylizationTask.id,
    result: { imagePath: 'late-first' }
  }), false)

  mealService.deleteRecord(second.record.id)
  assert.equal(mealService.applyTaskResult({
    recordId: second.record.id,
    taskType: 'stylization',
    taskId: second.record.stylizationTask.id,
    result: { imagePath: 'late-result' }
  }), false)
})

test('daily recap returns recorded meals cleanly without calorie estimates', () => {
  mealService.createRecord({ dateKey: '2026-09-08', slotKey: 'breakfast', imagePath: 'saved-a', skipStylization: true })
  mealService.createRecord({ dateKey: '2026-09-08', slotKey: 'lunch', imagePath: 'saved-b', skipStylization: true })

  const recap = mealService.getDayRecap('2026-09-08')
  assert.equal(recap.recordedMeals, 2)
  assert.equal(recap.records.length, 2)
  assert.equal('totals' in recap, false)
})

test('automatic recap appears once per opening date and only when yesterday has records', () => {
  assert.equal(mealService.shouldShowAutomaticRecap('2026-09-09', '2026-09-08'), false)
  mealService.createRecord({ dateKey: '2026-09-08', slotKey: 'dinner', imagePath: 'saved-a', skipStylization: true })
  assert.equal(mealService.shouldShowAutomaticRecap('2026-09-09', '2026-09-08'), true)

  mealService.markAutomaticRecapShown('2026-09-09')
  assert.equal(mealService.shouldShowAutomaticRecap('2026-09-09', '2026-09-08'), false)
  assert.equal(mealService.shouldShowAutomaticRecap('2026-09-10', '2026-09-09'), false)
})

test('persists selected images and only removes managed files', async () => {
  const removed = []
  global.wx.saveFile = ({ tempFilePath, success }) => success({ savedFilePath: `saved:${tempFilePath}` })
  global.wx.removeSavedFile = ({ filePath, success }) => { removed.push(filePath); success() }
  const imageStorage = require('../services/image-storage')
  const saved = await imageStorage.saveSelectedImage('temporary-photo')
  assert.deepEqual(saved, { imagePath: 'saved:temporary-photo', imageManaged: true })

  await imageStorage.removeSavedFile('temporary-photo', false)
  await imageStorage.removeSavedFile(saved.imagePath, true)
  assert.deepEqual(removed, ['saved:temporary-photo'])
})

test('replacing a meal preserves an existing note by default and supports per-meal style and style-switching retry', () => {
  const first = mealService.createRecord({
    dateKey: '2026-09-12',
    slotKey: 'lunch',
    imagePath: 'photo-1',
    style: '黏土'
  }).record
  assert.equal(first.style, '黏土')
  mealService.updateRecord(first.id, { note: '和朋友在街角吃的意面' })

  const replaced = mealService.createRecord({
    dateKey: '2026-09-12',
    slotKey: 'lunch',
    imagePath: 'photo-2'
  })
  assert.equal(replaced.record.note, '和朋友在街角吃的意面')

  const switched = mealService.retryStylization(replaced.record.id, '漫画')
  assert.equal(switched.style, '漫画')
})

test('storage summary, export text, and clearAllRecords work consistently', () => {
  const b = mealService.createRecord({ dateKey: '2026-09-12', slotKey: 'breakfast', imagePath: 'p1', skipStylization: true }).record
  mealService.createRecord({ dateKey: '2026-09-13', slotKey: 'dinner', imagePath: 'p2', skipStylization: true })
  mealService.updateRecord(b.id, { note: '热豆浆配油条' })

  const summary = mealService.getStorageSummary()
  assert.equal(summary.totalMeals, 2)
  assert.equal(summary.totalDays, 2)
  assert.equal(summary.noteCount, 1)

  const exported = mealService.formatExportText()
  assert.match(exported, /2026-09-13/)
  assert.match(exported, /原始照片/)
  assert.match(exported, /热豆浆配油条/)
  assert.doesNotMatch(exported, /kcal/)

  const removed = mealService.clearAllRecords()
  assert.equal(removed.length, 2)
  assert.equal(mealService.getAllRecords().length, 0)
})

test('loading and removing sample records leaves real meals, drinks, and recap eligibility intact', () => {
  const today = '2026-09-01'
  const yesterday = '2026-08-31'
  const original = mealService.createRecord({
    dateKey: yesterday,
    slotKey: 'dinner',
    imagePath: 'real-photo',
    skipStylization: true,
    note: '真实小记'
  }).record
  mealService.setDailyHydration(today, 0, 'coffee')
  assert.equal(mealService.seedSampleRecords(today), 5)
  assert.equal(mealService.seedSampleRecords(today), 0)
  assert.equal(mealService.getStorageSummary().sampleCount, 5)
  assert.equal(mealService.getDailyLog(today).cups, 0)
  assert.equal(mealService.getDailyLog(today).drinkType, 'coffee')
  assert.equal(mealService.shouldShowAutomaticRecap(today, yesterday), true)
  assert.equal(mealService.shouldShowAutomaticRecap('2026-09-02', today), false)

  const sample = mealService.getRecord(today, 'breakfast')
  assert.equal(mealService.retryStylization(sample.id, '漫画'), null)
  const replacement = mealService.createRecord({
    dateKey: today,
    slotKey: 'breakfast',
    imagePath: 'my-breakfast',
    skipStylization: true
  }).record
  assert.equal(replacement.title, '')
  assert.equal(replacement.note, '')
  assert.equal(replacement.favorite, false)
  assert.deepEqual(replacement.foodTags, [])
  assert.equal(mealService.clearSampleRecords(), 4)
  assert.deepEqual(
    new Set(mealService.getAllRecords().map((record) => record.id)),
    new Set([original.id, replacement.id])
  )
})

test('daily drink logs are scoped by date, bounded, and cleared with the diary', () => {
  const dateKey = '2026-09-12'
  mealService.setDailyHydration(dateKey, 50, 'tea')
  assert.equal(mealService.getDailyLog(dateKey).cups, mealService.MAX_HYDRATION_CUPS)
  mealService.setDailyHydration(dateKey, -1, 'unknown')
  assert.equal(mealService.getDailyLog(dateKey).cups, 0)
  assert.equal(mealService.getDailyLog(dateKey).drinkType, 'tea')
  assert.equal(mealService.getDailyLog('2026-09-13').drinkType, 'water')
  mealService.clearAllRecords()
  assert.equal(mealService.getDailyLog(dateKey).drinkType, 'water')
})

test('legacy drink counts are assigned once to the drink saved with the count', () => {
  const dateKey = '2026-09-12'
  storage.set(STORAGE_KEY, {
    schemaVersion: 2,
    dailyLogs: { [dateKey]: { cups: 4, drinkType: 'tea', updatedAt: 1 } }
  })

  assert.equal(mealService.getDailyLog(dateKey).cups, 4)
  const coffee = mealService.setDailyHydration(dateKey, undefined, 'coffee')
  assert.equal(coffee.cups, 0)
  assert.equal(coffee.totalCups, 4)
  mealService.setDailyHydration(dateKey, 1, 'coffee')
  const tea = mealService.setDailyHydration(dateKey, undefined, 'tea')
  assert.equal(tea.cups, 4)
  assert.equal(tea.totalCups, 5)
  assert.equal(mealService.setDailyHydration(dateKey, undefined, 'water').cups, 0)
})
