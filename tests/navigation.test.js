const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.join(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

test('default entry opens the today page and every registered route has page files', () => {
  const appConfig = JSON.parse(read('app.json'))
  assert.equal(appConfig.entryPagePath, 'pages/home/index')
  assert.equal(appConfig.pages[0], appConfig.entryPagePath)
  assert.ok(appConfig.tabBar.list.some((item) => item.pagePath === appConfig.entryPagePath))
  for (const route of appConfig.pages) {
    for (const extension of ['js', 'json', 'wxml', 'wxss']) {
      assert.ok(fs.existsSync(path.join(root, `${route}.${extension}`)), `${route}.${extension} must exist`)
    }
  }
})

test('missing launch routes recover to today without redirecting valid launches', () => {
  let app
  const launches = []
  vm.runInNewContext(read('app.js'), {
    App: (config) => { app = config },
    require: () => ({ flushDeleteQueue() {} }),
    wx: { reLaunch: (options) => launches.push(options.url) }
  })
  assert.deepEqual(launches, [])
  app.onPageNotFound({ path: 'pages/index/index', isEntryPage: true })
  assert.deepEqual(launches, ['/pages/home/index'])
  app.onPageNotFound({ path: 'pages/removed/index', isEntryPage: false })
  assert.deepEqual(launches, ['/pages/home/index', '/pages/home/index'])
})

test('today, calendar and discover are configured as real tab pages', () => {
  const appConfig = JSON.parse(read('app.json'))
  assert.equal(appConfig.tabBar.custom, true)
  assert.deepEqual(
    appConfig.tabBar.list.map((item) => item.pagePath),
    ['pages/home/index', 'pages/calendar/index', 'pages/discover/index']
  )
})

test('tab pages use one shared custom tab bar instead of page-local navigation', () => {
  assert.doesNotMatch(read('pages/home/index.wxml'), /class="tabbar"/)
  assert.doesNotMatch(read('pages/calendar/index.wxml'), /class="tabbar"/)
  assert.doesNotMatch(read('pages/discover/index.wxml'), /class="tabbar"/)
  assert.match(read('custom-tab-bar/index.wxml'), /切换到\{\{item\.text\}\}/)
  assert.match(read('custom-tab-bar/index.js'), /wx\.switchTab/)
})

test('home meal cards bind every rendered item to the slot fields used by icons and actions', () => {
  const homeTemplate = read('pages/home/index.wxml')
  assert.match(homeTemplate, /wx:for="\{\{slots\}\}" wx:for-item="slot"/)
  assert.match(homeTemplate, /data-slot="\{\{slot\}\}"/)
  assert.match(homeTemplate, /点击记录\{\{slot\.label\}\}/)
})

test('home uses the top safe area and keeps all meal slots in one adaptive grid', () => {
  const homeConfig = JSON.parse(read('pages/home/index.json'))
  const homeTemplate = read('pages/home/index.wxml')
  assert.equal(homeConfig.navigationStyle, 'custom')
  assert.match(homeTemplate, /<app-nav/)
  assert.match(homeTemplate, /class="slot-list is-grid/)
  assert.doesNotMatch(homeTemplate, /is-mixed/)
  // Content can grow and scroll rather than clipping notes on short screens.
  const homeStyles = read('pages/home/index.wxss')
  const pageRule = homeStyles.match(/\.page\s*\{([^}]*)\}/)[1]
  assert.doesNotMatch(pageRule, /(?:^|;)\s*height\s*:/)
  assert.doesNotMatch(pageRule, /overflow:\s*hidden/)
  assert.match(homeStyles, /\.slot-list\s*\{[^}]*grid-template-columns:\s*repeat\(2,/)
  assert.match(homeStyles, /\.slot-list\.is-timeline\s*\{[^}]*grid-template-columns:\s*minmax/)
  for (const asset of ['meal-breakfast.png', 'meal-lunch.png', 'meal-dinner.png', 'meal-late-night.png']) {
    assert.match(homeTemplate, new RegExp(`/assets/${asset.replace('.', '\\.')}`))
  }
})

test('home and calendar share one safe-area-aware brand navigation component', () => {
  const homeConfig = JSON.parse(read('pages/home/index.json'))
  const calendarConfig = JSON.parse(read('pages/calendar/index.json'))
  const homeTemplate = read('pages/home/index.wxml')
  const calendarTemplate = read('pages/calendar/index.wxml')
  assert.equal(calendarConfig.navigationStyle, 'custom')
  assert.equal(homeConfig.usingComponents['app-nav'], '/components/app-nav/index')
  assert.equal(calendarConfig.usingComponents['app-nav'], '/components/app-nav/index')
  assert.match(homeTemplate, /<app-nav[^>]*right-safe-width="\{\{navigationRightInset\}\}"/)
  assert.match(calendarTemplate, /<app-nav[^>]*right-safe-width="\{\{navigationRightInset\}\}"/)
  assert.match(read('components/app-nav/index.wxml'), /食光日记[\s\S]*饮食日记/)
  assert.match(read('utils/navigation.js'), /getMenuButtonBoundingClientRect/)
})

test('calendar returns to today without adding or popping a route', () => {
  const calendarPage = read('pages/calendar/index.js')
  assert.match(calendarPage, /backToToday\(\)[\s\S]*wx\.switchTab\(\{ url: '\/pages\/home\/index' \}\)/)
  assert.doesNotMatch(calendarPage, /wx\.navigateBack/)
})

test('recap keeps its selected date when switching to the calendar tab', () => {
  assert.match(read('pages/recap/index.js'), /pendingCalendarDateKey = this\.dateKey/)
  assert.match(read('pages/calendar/index.js'), /pendingCalendarDateKey/)
})

test('home, detail, calendar, and recap bind complete data without broken template fields', () => {
  const homeJs = read('pages/home/index.js')
  const homeWxml = read('pages/home/index.wxml')
  assert.match(homeJs, /yesterdayRecap:/)
  assert.match(homeWxml, /yesterdayRecap\.recordedMeals/)

  const detailWxml = read('pages/detail/index.wxml')
  assert.doesNotMatch(detailWxml, /nutrition-card/)
  assert.match(detailWxml, /note-card/)
  assert.match(detailWxml, /saveCurrentImage/)

  const settingsWxml = read('pages/settings/index.wxml')
  assert.match(settingsWxml, /微信内容安全审核/)
  assert.doesNotMatch(settingsWxml, /AI 画风密钥|saveApiKey/)

  const calendarJs = read('pages/calendar/index.js')
  assert.match(calendarJs, /slot\.record\.imagePath/)
  assert.match(calendarJs, /buildMonthGrid/)

  const recapJs = read('pages/recap/index.js')
  assert.match(recapJs, /photoCount:/)
  assert.match(recapJs, /noteCount:/)
  assert.match(recapJs, /dayNotes/)
})

test('all six page controllers execute user flows without runtime errors', async () => {
  const storage = new Map()
  const clipboard = []
  const savedPhotos = []
  const navigation = []
  const app = { globalData: { pendingCalendarDateKey: '' } }
  let previewed = null
  let modalConfirm = true
  let imageReviewStatus = 'pass'
  let rejectText = false
  const uploaded = []
  const reviewedText = []

  global.getApp = () => app
  global.wx = {
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, JSON.parse(JSON.stringify(v))),
    removeStorageSync: (k) => storage.delete(k),
    getWindowInfo: () => ({ statusBarHeight: 20, windowWidth: 375 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, height: 32, left: 278 }),
    showToast: () => {},
    showLoading: () => {},
    hideLoading: () => {},
    navigateTo: ({ url }) => navigation.push(url),
    navigateBack: () => {},
    switchTab: () => {},
    reLaunch: () => {},
    previewImage: (opts) => { previewed = opts },
    saveFile: ({ tempFilePath, success }) => success({ savedFilePath: `saved:${tempFilePath}` }),
    removeSavedFile: ({ success }) => success && success(),
    saveImageToPhotosAlbum: ({ filePath, success }) => { savedPhotos.push(filePath); success() },
    setClipboardData: ({ data, success }) => { clipboard.push(data); success && success() },
    showActionSheet: ({ success }) => success && success({ tapIndex: 0 }),
    showModal: ({ success }) => success && success({ confirm: modalConfirm })
  }
  global.wx.login = ({ success }) => success({ code: 'test-login' })
  global.wx.uploadFile = ({ url, filePath, success }) => {
    assert.match(url, /\/v1\/moderation\/images$/)
    uploaded.push(filePath)
    success({ statusCode: 202, data: JSON.stringify({ id: 'test-review', status: 'pending' }) })
  }
  global.wx.request = ({ url, data, success }) => {
    if (url.endsWith('/v1/auth/wechat')) {
      success({ statusCode: 200, data: { session: { accessToken: 'test-token', expiresAt: Date.now() + 300000 } } })
    } else if (url.endsWith('/v1/moderation/images/test-review')) {
      success({ statusCode: 200, data: { status: imageReviewStatus } })
    } else if (url.endsWith('/v1/moderation/text')) {
      reviewedText.push(data.content)
      success(rejectText ? { statusCode: 422, data: { code: 'TEXT_REJECTED' } } : { statusCode: 204 })
    } else {
      assert.fail(`Unexpected request: ${url}`)
    }
  }

  const runtime = require('../config/runtime')
  const originalMode = runtime.serviceMode
  runtime.serviceMode = 'local'

  function loadPage(pageRelPath) {
    let captured = null
    global.Page = (def) => { captured = def }
    const resolved = require.resolve(path.join(root, pageRelPath))
    delete require.cache[resolved]
    require(resolved)
    const instance = Object.create(captured)
    instance.data = JSON.parse(JSON.stringify(captured.data || {}))
    instance.setData = function (patch) {
      Object.assign(this.data, patch)
    }
    return instance
  }

  try {
    const mealService = require('../services/meal-service')
    const { yesterdayKey, toDateKey } = require('../utils/date')
    const yKey = yesterdayKey()
    const tKey = toDateKey(new Date())

    // Seed yesterday record so yesterdayRecap renders on Home
    const yRec = mealService.createRecord({ dateKey: yKey, slotKey: 'dinner', imagePath: 'y-img' }).record
    mealService.finishPendingRecords(yRec.createdAt + 2000)

    // Seed saved drink counts for the calendar and recap.
    mealService.setDailyHydration(tKey, 4, 'water')
    mealService.setDailyHydration(tKey, 1, 'coffee')
    mealService.setDailyHydration(tKey, 2, 'tea')

    // 1. Home page
    const home = loadPage('pages/home/index.js')
    home.onLoad()
    home.onShow()
    assert.equal(home.data.tabEntering, false)
    assert.equal(home.data.yesterdayRecap.recordedMeals, 1)
    home.openInspirationSheet()
    const inspiration = home.data.currentInspiration
    home.rerollInspiration()
    assert.notEqual(home.data.currentInspiration.title, inspiration.title)
    home.closeInspirationSheet()
    await home.saveImage(home.data.slots[0], 'temp-breakfast.jpg')
    assert.equal(home.data.hasRecords, true)
    const createdId = home.data.slots[0].record.id
    home.openQuickStamp({ currentTarget: { dataset: { slot: home.data.slots[0] } } })
    home.onQuickTitleInput({ detail: { value: '燕麦早餐' } })
    home.selectQuickMood({ currentTarget: { dataset: { mood: 'healing' } } })
    home.toggleQuickScene({ currentTarget: { dataset: { scene: 'homemade' } } })
    await home.saveQuickStamp()
    assert.ok(reviewedText.includes('燕麦早餐'))
    mealService.finishPendingRecords(Date.now() + 2000)
    home.onHide()

    // 2. Detail page
    const detail = loadPage('pages/detail/index.js')
    detail.onLoad({ id: createdId })
    detail.onShow()
    assert.equal('nutrition' in detail.data.record, false)
    detail.startNoteEdit()
    detail.onNoteInput({ detail: { value: '热腾腾的燕麦早餐，心情很好！' } })
    await detail.saveNote()
    assert.equal(detail.data.record.note, '热腾腾的燕麦早餐，心情很好！')
    assert.equal(detail.data.record.title, '燕麦早餐')
    assert.equal(detail.data.record.mood, 'healing')
    detail.previewHeroImage()
    assert.ok(previewed && previewed.urls.length >= 1)
    await detail.saveCurrentImage()
    assert.equal(savedPhotos.length, 1)
    rejectText = true
    detail.startNoteEdit()
    detail.onNoteInput({ detail: { value: '应被拦截的小记' } })
    await detail.saveNote()
    assert.equal(mealService.getRecordById(createdId).note, '热腾腾的燕麦早餐，心情很好！')
    assert.equal(detail.data.noteEditing, true)
    detail.cancelNoteEdit()
    rejectText = false
    imageReviewStatus = 'rejected'
    await detail.replaceImage('rejected-breakfast.jpg')
    assert.equal(mealService.getRecordById(createdId).imagePath, 'saved:temp-breakfast.jpg')
    imageReviewStatus = 'failed'
    await detail.replaceImage('unavailable-breakfast.jpg')
    assert.equal(mealService.getRecordById(createdId).imagePath, 'saved:temp-breakfast.jpg')
    imageReviewStatus = 'pass'
    await detail.replaceImage('temp-breakfast-2.jpg')
    assert.equal(detail.data.record.note, '热腾腾的燕麦早餐，心情很好！')
    assert.equal(detail.data.record.imagePath, 'saved:temp-breakfast-2.jpg')
    assert.equal(detail.data.record.stylizationTask.status, 'skipped')
    assert.deepEqual(uploaded.slice(0, 4), ['temp-breakfast.jpg', 'rejected-breakfast.jpg', 'unavailable-breakfast.jpg', 'temp-breakfast-2.jpg'])
    const replacementId = detail.data.record.id

    // 3. Calendar page
    const calendar = loadPage('pages/calendar/index.js')
    calendar.onLoad({})
    calendar.onShow()
    assert.equal(calendar.data.tabEntering, true)
    assert.ok(calendar.data.monthCells.length >= 28)
    calendar.selectGridDay({ currentTarget: { dataset: { dateKey: tKey, future: false } } })
    assert.ok(calendar.data.days.some((d) => d.dateKey === tKey))
    calendar.switchDayFilter({ currentTarget: { dataset: { filter: 'homemade' } } })
    assert.deepEqual(calendar.data.days.map((day) => day.dateKey), [tKey])
    calendar.switchDayFilter({ currentTarget: { dataset: { filter: 'favorite' } } })
    assert.equal(calendar.data.showEmptyState, true)
    calendar.chooseDate({ detail: { value: tKey } })
    assert.equal(calendar.data.activeFilter, 'all')
    assert.equal(calendar.data.days.find((day) => day.isSelected).hydrationCups, 7)
    calendar.switchDayFilter({ currentTarget: { dataset: { filter: 'favorite' } } })
    app.globalData.pendingCalendarDateKey = yKey
    calendar.onShow()
    assert.equal(calendar.data.activeFilter, 'all')
    assert.equal(calendar.data.days.find((day) => day.isSelected).dateKey, yKey)
    calendar.toggleMonthGrid()
    assert.equal(calendar.data.showMonthGrid, false)
    calendar.onHide()

    // 4. Recap page
    const recap = loadPage('pages/recap/index.js')
    recap.onLoad({ dateKey: tKey })
    recap.onShow()
    assert.equal(recap.data.photoCount, 1)
    assert.equal(recap.data.noteCount, 1)
    assert.equal(recap.data.hydrationCups, 7)
    assert.equal(recap.data.dayNotes[0].note, '热腾腾的燕麦早餐，心情很好！')
    assert.equal(recap.data.title, '今日食光回顾')
    recap.switchPosterTheme({ currentTarget: { dataset: { theme: 'matcha' } } })
    assert.equal(recap.data.posterTheme, 'matcha')
    await recap.saveAllPhotos()
    assert.equal(savedPhotos.length, 2)
    assert.equal(recap.onShareAppMessage().title, '食光日记')

    // 5. Discover page
    const discover = loadPage('pages/discover/index.js')
    discover.onLoad()
    discover.onShow()
    assert.equal(discover.data.tabEntering, true)
    assert.equal(discover.data.insights.totalMeals, 2)
    assert.ok(discover.data.insights.stamps.find((stamp) => stamp.key === 'chef').unlocked)
    assert.equal(discover.data.filteredGallery.length, 2)
    const firstMemoryId = discover.data.randomMemory.id
    discover.shuffleMemory()
    assert.notEqual(discover.data.randomMemory.id, firstMemoryId)
    discover.onSearchInput({ detail: { value: ' 治愈 ' } })
    assert.deepEqual(discover.data.filteredGallery.map((item) => item.id), [replacementId])
    discover.switchGalleryFilter({ currentTarget: { dataset: { filter: 'favorite' } } })
    assert.equal(discover.data.filteredGallery.length, 0)
    mealService.toggleFavorite(replacementId)
    discover.onHide()
    discover.onShow()
    assert.equal(discover.data.tabEntering, false)
    assert.equal(discover.data.filteredGallery.length, 1)
    discover.openRecordDetail({ currentTarget: { dataset: { id: replacementId } } })
    assert.equal(navigation.at(-1), `/pages/detail/index?id=${replacementId}`)
    discover.clearSearch()
    assert.equal(discover.data.searchQuery, '')
    discover.onHide()

    // 6. Settings page
    const settings = loadPage('pages/settings/index.js')
    settings.onShow()
    assert.equal(settings.data.summary.totalMeals, 2)
    settings.exportDiarySummary()
    assert.equal(clipboard.length, 1)
    assert.match(clipboard[0], /热腾腾的燕麦早餐/)
    modalConfirm = true
    settings.confirmClearAll()
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(mealService.getAllRecords().length, 0)

    discover.onShow()
    assert.equal(discover.data.randomMemory, null)
    discover.seedDemoData()
    assert.equal(discover.data.insights.sampleCount, 6)
    discover.removeDemoData()
    assert.equal(discover.data.filteredGallery.length, 0)
    assert.equal(mealService.getAllRecords().length, 0)
    discover.onHide()

    calendar.onShow()
    assert.equal(calendar.data.tabEntering, true)
    calendar.chooseDate({ detail: { value: yKey } })
    const historicalDay = calendar.data.days.find((day) => day.isSelected)
    await calendar.saveImage(historicalDay.slots[0], yKey, 'historical-breakfast.jpg')
    assert.equal(mealService.getRecord(yKey, 'breakfast').imagePath, 'saved:historical-breakfast.jpg')
    assert.equal(mealService.getRecord(tKey, 'breakfast'), null)
    calendar.onHide()
    assert.equal(calendar.data.tabEntering, false)

    home.onShow()
    assert.equal(home.data.tabEntering, true)
    home.onHide()
  } finally {
    runtime.serviceMode = originalMode
  }
})
