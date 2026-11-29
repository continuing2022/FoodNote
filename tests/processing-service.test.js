const assert = require('node:assert/strict')
const { beforeEach, test } = require('node:test')

const storage = new Map()
const runtime = require('../config/runtime')

global.wx = {
  getStorageSync(key) { return storage.get(key) },
  setStorageSync(key, value) { storage.set(key, JSON.parse(JSON.stringify(value))) },
  removeStorageSync(key) { storage.delete(key) }
}

const aiSettings = require('../services/ai-settings')
const mealService = require('../services/meal-service')
const processingService = require('../services/processing-service')

beforeEach(() => {
  storage.clear()
  runtime.serviceMode = 'remote'
  runtime.apiBaseUrl = 'https://api.example.test'
  global.wx.login = ({ success }) => success({ code: 'wechat-code' })
  global.wx.uploadFile = ({ success }) => success({ statusCode: 201, data: JSON.stringify({ asset: { id: 'asset-1' } }) })
})

test('without a custom API Key, remote mode saves the original photo locally without network calls', () => {
  global.wx.login = () => assert.fail('must not call wx.login without API Key')
  global.wx.uploadFile = () => assert.fail('must not upload without API Key')
  global.wx.request = () => assert.fail('must not call remote API without API Key')

  assert.equal(processingService.canStylize(), false)
  const result = processingService.createRecord({
    dateKey: '2026-09-11',
    slotKey: 'breakfast',
    imagePath: 'wxfile://saved/original.jpg',
    imageManaged: true
  })

  assert.equal(result.processing, undefined)
  const record = mealService.getRecordById(result.record.id)
  assert.equal(record.stylizationTask.status, 'skipped')
  assert.equal(record.stylizedImage, '')
  assert.equal(record.imagePath, 'wxfile://saved/original.jpg')
  assert.equal(processingService.retryStylization(record.id, '黏土'), null)
})

test('with a custom API Key, remote processing sends provider/key headers and upgrades original-only records on retry', async () => {
  const originalOnly = processingService.createRecord({
    dateKey: '2026-09-11',
    slotKey: 'lunch',
    imagePath: 'wxfile://saved/photo.jpg',
    imageManaged: true
  }).record
  assert.equal(originalOnly.stylizationTask.status, 'skipped')

  aiSettings.saveAiConfig({ provider: 'dashscope', apiKey: 'sk-dashscope-user-key-1234' })
  assert.equal(processingService.canStylize(), true)

  let mealCreateHeaders = null
  global.wx.request = (options) => {
    if (options.url.endsWith('/v1/auth/wechat')) {
      return options.success({
        statusCode: 200,
        data: { session: { accessToken: 'session-token', expiresAt: Date.now() + 10 * 60 * 1000 } }
      })
    }
    if (options.url.endsWith('/v1/meals') && options.method === 'POST') {
      mealCreateHeaders = options.header
      const tasks = options.data.tasks
      assert.equal('nutrition' in tasks, false)
      return options.success({
        statusCode: 201,
        data: {
          meal: {
            id: 'remote-meal-1',
            style: options.data.style,
            status: 'completed',
            tasks: {
              stylization: {
                id: 'remote-style-task',
                clientTaskId: tasks.stylization.clientTaskId,
                status: 'completed',
                result: { imageUrl: 'https://signed.example.test/stylized.jpg' }
              }
            }
          }
        }
      })
    }
    assert.fail(`Unexpected request: ${options.method} ${options.url}`)
  }

  processingService.retryStylization(originalOnly.id, '漫画')
  await new Promise((resolve) => setTimeout(resolve, 30))

  assert.equal(mealCreateHeaders['X-AI-Provider'], 'dashscope')
  assert.equal(mealCreateHeaders['X-AI-Api-Key'], 'sk-dashscope-user-key-1234')

  const upgraded = mealService.getRecordById(originalOnly.id)
  assert.equal(upgraded.style, '漫画')
  assert.equal(upgraded.remote.mealId, 'remote-meal-1')
  assert.equal(upgraded.stylizationTask.status, 'completed')
  assert.equal(upgraded.stylizedImage, 'https://signed.example.test/stylized.jpg')
})

test('remote records are not completed by the local mock timer', () => {
  const record = mealService.createRecord({
    dateKey: '2026-09-11',
    slotKey: 'dinner',
    imagePath: 'wxfile://saved/photo.jpg',
    isMock: false
  }).record

  mealService.finishPendingRecords(record.createdAt + 60 * 1000)
  const pending = mealService.getRecordById(record.id)
  assert.equal(pending.stylizationTask.status, 'processing')
})

test('a remote response with an old client task id cannot overwrite a retry', () => {
  const original = mealService.createRecord({
    dateKey: '2026-09-11',
    slotKey: 'breakfast',
    imagePath: 'wxfile://saved/photo.jpg',
    isMock: false
  }).record
  const retried = mealService.retryStylization(original.id)

  processingService._test.applyRemoteSnapshot(original.id, {
    meal: {
      id: 'remote-meal-2',
      status: 'processing',
      tasks: {
        stylization: {
          id: 'old-remote-task',
          clientTaskId: original.stylizationTask.id,
          status: 'completed',
          result: { imageUrl: 'https://signed.example.test/stale.jpg' }
        }
      }
    }
  })

  const record = mealService.getRecordById(original.id)
  assert.equal(record.stylizationTask.id, retried.stylizationTask.id)
  assert.equal(record.stylizationTask.status, 'processing')
  assert.equal(record.stylizationTask.remoteId, undefined)
  assert.equal(record.stylizedImage, '')
})

test('remote deletion stays queued until the server confirms it', async () => {
  let deleteSucceeds = false
  global.wx.request = (options) => {
    if (options.url.endsWith('/v1/auth/wechat')) {
      return options.success({
        statusCode: 200,
        data: { session: { accessToken: 'session-token', expiresAt: Date.now() + 10 * 60 * 1000 } }
      })
    }
    if (options.method === 'DELETE' && options.url.endsWith('/v1/meals/remote-meal-delete')) {
      if (deleteSucceeds) return options.success({ statusCode: 204, data: '' })
      return options.success({ statusCode: 503, data: { message: 'temporarily unavailable' } })
    }
    assert.fail(`Unexpected request: ${options.method} ${options.url}`)
  }

  const record = mealService.createRecord({
    dateKey: '2026-09-11',
    slotKey: 'lateNight',
    imagePath: 'wxfile://saved/photo.jpg',
    isMock: false
  }).record
  const bound = mealService.updateRecord(record.id, { remote: { mealId: 'remote-meal-delete' } })
  processingService._test.queueRemoteDeletion(bound)

  await processingService._test.flushDeleteQueue()
  assert.equal(storage.get(processingService._test.DELETE_QUEUE_KEY).length, 1)

  deleteSucceeds = true
  await processingService._test.flushDeleteQueue()
  assert.deepEqual(storage.get(processingService._test.DELETE_QUEUE_KEY), [])
})

test('watchPending wakes up on style-switching retry and clearAllRecords queues remote deletions', async () => {
  aiSettings.saveAiConfig({ provider: 'tokenhub', apiKey: 'th-user-key-987654321' })
  let retriedStyle = ''
  let retryHeaders = null
  global.wx.request = (options) => {
    if (options.url.endsWith('/v1/auth/wechat')) {
      return options.success({
        statusCode: 200,
        data: { session: { accessToken: 'session-token', expiresAt: Date.now() + 10 * 60 * 1000 } }
      })
    }
    if (options.method === 'POST' && options.url.includes('/tasks/stylization')) {
      retriedStyle = options.data.style
      retryHeaders = options.header
      return options.success({
        statusCode: 200,
        data: {
          meal: {
            id: 'remote-meal-style',
            style: options.data.style,
            status: 'completed',
            tasks: {
              stylization: {
                id: 'remote-style-2',
                clientTaskId: options.data.clientTaskId,
                status: 'completed',
                result: { imageUrl: 'https://signed.example.test/clay.jpg' }
              }
            }
          }
        }
      })
    }
    if (options.method === 'GET' && options.url.endsWith('/v1/meals/remote-meal-style')) {
      return options.success({ statusCode: 200, data: { meal: { id: 'remote-meal-style', status: 'completed', tasks: {} } } })
    }
    if (options.method === 'DELETE' && options.url.endsWith('/v1/meals/remote-meal-style')) {
      return options.success({ statusCode: 503, data: { message: 'offline' } })
    }
    assert.fail(`Unexpected request: ${options.method} ${options.url}`)
  }

  const record = mealService.createRecord({
    dateKey: '2026-09-12',
    slotKey: 'dinner',
    imagePath: 'wxfile://saved/photo.jpg',
    isMock: false
  }).record
  mealService.applyTaskResult({
    recordId: record.id,
    taskType: 'stylization',
    taskId: record.stylizationTask.id,
    result: { imagePath: 'https://signed.example.test/old.jpg' }
  })
  mealService.updateRecord(record.id, { remote: { mealId: 'remote-meal-style' } })

  let refreshes = 0
  const stop = processingService.watchPending(() => { refreshes += 1 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  const beforeRetry = refreshes

  processingService.retryStylization(record.id, '黏土')
  await new Promise((resolve) => setTimeout(resolve, 30))
  stop()

  assert.equal(retriedStyle, '黏土')
  assert.equal(retryHeaders['X-AI-Provider'], 'tokenhub')
  assert.equal(retryHeaders['X-AI-Api-Key'], 'th-user-key-987654321')
  assert.ok(refreshes > beforeRetry)
  assert.equal(mealService.getRecordById(record.id).stylizedImage, 'https://signed.example.test/clay.jpg')

  processingService.clearAllRecords()
  assert.equal(mealService.getAllRecords().length, 0)
  assert.equal(storage.get(processingService._test.DELETE_QUEUE_KEY).length, 1)
})
