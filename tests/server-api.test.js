const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { createServer } = require('../server/app')

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const JPEG_2X2 = Buffer.from('/9j/4AAQSkZJRgABAQEAkACQAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==', 'base64')

let server
let baseUrl

before(async () => {
  server = createServer({
    config: {
      authMode: 'dev',
      tokenSecret: 'test-token-secret-at-least-32-bytes',
      assetSigningSecret: 'test-asset-secret-at-least-32-bytes',
      taskDelayMs: 15,
      mutationLimitPerMinute: 1000
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

async function json(response) {
  const body = await response.json()
  if (!response.ok) throw Object.assign(new Error(body.message), { response, body })
  return body
}

async function login(code = 'user-a') {
  const response = await fetch(`${baseUrl}/v1/auth/wechat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code })
  })
  return (await json(response)).session.accessToken
}

function authenticated(token, path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) }
  })
}

async function upload(token, clientRecordId = 'client-meal-1') {
  const form = new FormData()
  form.append('clientRecordId', clientRecordId)
  form.append('dateKey', '2026-09-12')
  form.append('slotKey', 'lunch')
  form.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'meal.png')
  return authenticated(token, '/v1/uploads', { method: 'POST', body: form })
}

async function createMeal(token, assetId, overrides = {}, extraHeaders = {}) {
  return authenticated(token, '/v1/meals', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      clientRecordId: 'client-meal-1',
      dateKey: '2026-09-12',
      slotKey: 'lunch',
      style: '插画',
      originalAssetId: assetId,
      tasks: {
        stylization: { clientTaskId: 'client-style-1' }
      },
      ...overrides
    })
  })
}

test('health endpoint exposes the active provider without credentials', async () => {
  const response = await fetch(`${baseUrl}/health`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true, provider: 'local-poc', storage: 'memory' })
})

test('short sessions isolate users and reject missing credentials', async () => {
  const token = await login()
  const missing = await fetch(`${baseUrl}/v1/meals/anything`)
  assert.equal(missing.status, 401)

  const uploaded = await json(await upload(token, 'isolated-upload'))
  const otherToken = await login('user-b')
  const deletion = await authenticated(otherToken, `/v1/uploads/${uploaded.asset.id}`, { method: 'DELETE' })
  assert.equal(deletion.status, 204)
  assert.equal(server.application.state.assets.get(uploaded.asset.id).deleted, false)
})

test('uploads valid JPEG bytes despite an incorrect multipart MIME and removes EXIF', async () => {
  const token = await login('jpeg-user')
  const exif = Buffer.from([0xff, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00])
  const image = Buffer.concat([JPEG_2X2.subarray(0, 2), exif, JPEG_2X2.subarray(2)])
  const form = new FormData()
  form.append('clientRecordId', 'jpeg-meal-1')
  form.append('dateKey', '2026-09-12')
  form.append('slotKey', 'lunch')
  form.append('file', new Blob([image], { type: 'image/png' }), 'meal.jpg')

  const response = await authenticated(token, '/v1/uploads', { method: 'POST', body: form })
  assert.equal(response.status, 201, JSON.stringify(await response.clone().json()))
  const asset = server.application.state.assets.get((await response.json()).asset.id)
  assert.equal(asset.mimeType, 'image/jpeg')
  assert.equal(asset.width, 2)
  assert.equal(asset.height, 2)
  assert.deepEqual(await server.application.assetStore.get(asset.objectKey), JPEG_2X2)
})

test('multipart upload and meal creation are idempotent and stylization completes cleanly', async () => {
  const token = await login()
  const firstUpload = await upload(token)
  assert.equal(firstUpload.status, 201)
  const assetId = (await firstUpload.json()).asset.id
  const repeatedUpload = await json(await upload(token))
  assert.equal(repeatedUpload.asset.id, assetId)

  const firstCreate = await createMeal(token, assetId)
  assert.equal(firstCreate.status, 201)
  const created = await firstCreate.json()
  assert.equal(created.meal.tasks.stylization.status, 'processing')
  assert.equal(created.meal.tasks.nutrition, undefined)

  const repeatedCreate = await json(await createMeal(token, assetId))
  assert.equal(repeatedCreate.meal.id, created.meal.id)

  await new Promise((resolve) => setTimeout(resolve, 40))
  const completed = await json(await authenticated(token, `/v1/meals/${created.meal.id}`))
  assert.equal(completed.meal.status, 'completed')
  const imageResponse = await fetch(completed.meal.tasks.stylization.result.imageUrl)
  assert.equal(imageResponse.status, 200)
  assert.equal(imageResponse.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), PNG_1X1)
})

test('meal deletion is idempotent and revokes derived image URLs', async () => {
  const token = await login('delete-user')
  const assetId = (await json(await upload(token, 'delete-meal'))).asset.id
  const created = await json(await createMeal(token, assetId, { clientRecordId: 'delete-meal' }))
  await new Promise((resolve) => setTimeout(resolve, 40))
  const completed = await json(await authenticated(token, `/v1/meals/${created.meal.id}`))
  const imageUrl = completed.meal.tasks.stylization.result.imageUrl

  assert.equal((await authenticated(token, `/v1/meals/${created.meal.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await authenticated(token, `/v1/meals/${created.meal.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await authenticated(token, `/v1/meals/${created.meal.id}`)).status, 404)
  assert.equal((await fetch(imageUrl)).status, 404)
})

test('custom user API Key bypasses server POC budget, routes to requested provider, and is never persisted', async () => {
  let seenKey = ''
  let seenStyle = ''
  const limited = createServer({
    customProviders: {
      dashscope: {
        async stylize({ meal, apiKey }) {
          seenKey = apiKey
          seenStyle = meal.style
          return { buffer: PNG_1X1, mimeType: 'image/png', width: 1, height: 1 }
        }
      }
    },
    config: {
      authMode: 'dev',
      tokenSecret: 'limited-token-secret-at-least-32-bytes',
      assetSigningSecret: 'limited-asset-secret-at-least-32-bytes',
      pocBudgetCny: 0,
      taskDelayMs: 10,
      mutationLimitPerMinute: 100
    }
  })
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve))
  const limitedBase = `http://127.0.0.1:${limited.address().port}`
  try {
    const auth = await fetch(`${limitedBase}/v1/auth/wechat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'budget-user' })
    })
    const token = (await auth.json()).session.accessToken

    // Without custom key: blocked by pocBudgetCny = 0
    const form1 = new FormData()
    form1.append('clientRecordId', 'budget-meal-1')
    form1.append('dateKey', '2026-09-12')
    form1.append('slotKey', 'lunch')
    form1.append('file', new Blob([PNG_1X1], { type: 'image/png' }), 'meal.png')
    const up1 = await fetch(`${limitedBase}/v1/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form1 })
    const asset1 = (await up1.json()).asset.id
    const blocked = await fetch(`${limitedBase}/v1/meals`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        clientRecordId: 'budget-meal-1',
        dateKey: '2026-09-12',
        slotKey: 'lunch',
        style: '插画',
        originalAssetId: asset1,
        tasks: { stylization: { clientTaskId: 'budget-style-1' } }
      })
    })
    assert.equal(blocked.status, 429)
    assert.equal((await blocked.json()).code, 'POC_BUDGET_EXCEEDED')

    // With custom DashScope API key: succeeds without consuming POC budget or storing the key
    const allowed = await fetch(`${limitedBase}/v1/meals`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'X-AI-Provider': 'dashscope',
        'X-AI-Api-Key': 'sk-private-user-secret-9999'
      },
      body: JSON.stringify({
        clientRecordId: 'budget-meal-2',
        dateKey: '2026-09-12',
        slotKey: 'lunch',
        style: '黏土',
        originalAssetId: asset1,
        tasks: { stylization: { clientTaskId: 'budget-style-2' } }
      })
    })
    assert.equal(allowed.status, 201)
    const mealId = (await allowed.json()).meal.id
    await new Promise((resolve) => setTimeout(resolve, 35))

    assert.equal(seenKey, 'sk-private-user-secret-9999')
    assert.equal(seenStyle, '黏土')
    const storedMeal = limited.application.state.meals.get(mealId)
    assert.doesNotMatch(JSON.stringify(storedMeal), /sk-private-user-secret/)
  } finally {
    await new Promise((resolve) => limited.close(resolve))
  }
})
