const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')
const { fromDateKey, toDateKey, yesterdayKey } = require('../../utils/date')

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const SLOT_ORDER = { breakfast: 0, lunch: 1, dinner: 2, lateNight: 3 }
const SLOT_LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', lateNight: '夜宵' }
const COLLAGE_NOTES = {
  1: '这一餐，\n也值得被记住 ♡',
  2: '生活藏在\n一餐一饭里 ♡',
  3: '一餐一饭，\n就是生活的\n小美好 ♡'
}

const POSTER_THEMES = [
  { key: 'cream', label: '奶油' },
  { key: 'sakura', label: '樱花' },
  { key: 'matcha', label: '抹茶' },
  { key: 'starlight', label: '星夜' }
]

function datePresentation(dateKey) {
  const date = fromDateKey(dateKey)
  return {
    dateLabel: `${date.getMonth() + 1}月${date.getDate()}日`,
    weekdayLabel: WEEKDAYS[date.getDay()]
  }
}

function navigationMetrics() {
  try {
    const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const menuButton = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
    const menuSafeWidth = menuButton && menuButton.left
      ? Math.max(52, windowInfo.windowWidth - menuButton.left + 8)
      : 52
    return {
      statusBarHeight: windowInfo.statusBarHeight || 20,
      navSideWidth: menuSafeWidth
    }
  } catch (error) {
    return { statusBarHeight: 20, navSideWidth: 52 }
  }
}

Page({
  data: {
    statusBarHeight: 20,
    navSideWidth: 52,
    themes: POSTER_THEMES,
    posterTheme: 'cream',
    dateKey: '',
    dateLabel: '',
    weekdayLabel: '',
    title: '食光回顾',
    headingText: '这一天，也有好好吃饭',
    summaryRecordLabel: '当日记录',
    journalTitle: '餐食小记',
    primaryActionLabel: '查看这天的记录',
    secondaryActionLabel: '返回',
    isAutomatic: false,
    collageNote: '',
    photoCount: 0,
    stylizedCount: 0,
    noteCount: 0,
    hydrationCups: 0,
    dayMoodSummary: [],
    dayNotes: [],
    recap: null
  },

  onLoad(query) {
    this.dateKey = query.dateKey || toDateKey(new Date())
    this.isAutomatic = query.automatic === '1'
    if (this.isAutomatic) mealService.markAutomaticRecapShown(toDateKey(new Date()))
    this.setData({ ...navigationMetrics(), isAutomatic: this.isAutomatic })
  },

  onShow() {
    this.refresh()
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
  },

  switchPosterTheme(event) {
    const { theme } = event.currentTarget.dataset
    if (!theme) return
    this.setData({ posterTheme: theme })
  },

  refresh() {
    const recap = mealService.getDayRecap(this.dateKey)
    if (!recap.recordedMeals) return this.leavePage()

    const todayKey = toDateKey(new Date())
    const isToday = this.dateKey === todayKey
    const isYesterday = this.dateKey === yesterdayKey()

    const orderedRecords = recap.records
      .slice()
      .sort((a, b) => (SLOT_ORDER[a.slotKey] ?? 9) - (SLOT_ORDER[b.slotKey] ?? 9))

    const tagSet = new Set()
    const records = orderedRecords.map((rawRecord, index) => {
      const record = mealService.decorateRecordMeta(rawRecord)
      if (record.moodMeta) tagSet.add(`${record.moodMeta.emoji} ${record.moodMeta.label}`)
      ;(record.sceneMetas || []).forEach((sc) => tagSet.add(`${sc.emoji} ${sc.label}`))
      return {
        ...record,
        slotLabel: SLOT_LABELS[record.slotKey] || '餐食',
        imageSource: record.stylizedImage || record.imagePath,
        photoClass: `photo-${index + 1}`
      }
    })

    const dayNotes = records
      .filter((record) => Boolean((record.note && record.note.trim()) || (record.title && record.title.trim())))
      .map((record) => ({
        id: record.id,
        slotLabel: record.slotLabel,
        title: record.title ? record.title.trim() : '',
        note: record.note ? record.note.trim() : ''
      }))

    const noteCount = records.filter((record) => Boolean(record.note && record.note.trim())).length
    const stylizedCount = records.filter((record) => Boolean(record.stylizedImage)).length
    const dailyLog = mealService.getDailyLog(this.dateKey)

    this.setData({
      dateKey: this.dateKey,
      ...datePresentation(this.dateKey),
      title: isToday ? '今日食光回顾' : (isYesterday ? '昨日食光回顾' : '食光回顾'),
      headingText: isToday ? '今天，也有好好吃饭' : (isYesterday ? '昨天，也有好好吃饭' : '这一天，也有好好吃饭'),
      summaryRecordLabel: isToday ? '今日记录' : (isYesterday ? '昨日记录' : '当日记录'),
      journalTitle: isToday ? '今日小记' : (isYesterday ? '昨日小记' : '当日小记'),
      primaryActionLabel: isToday ? '回到今天继续记录' : (isYesterday ? '查看昨天的记录' : '查看这天的记录'),
      secondaryActionLabel: this.isAutomatic ? '稍后再看' : '返回',
      collageNote: COLLAGE_NOTES[recap.recordedMeals] || '',
      photoCount: records.length,
      stylizedCount,
      noteCount,
      hydrationCups: dailyLog.totalCups,
      dayMoodSummary: Array.from(tagSet).slice(0, 6),
      dayNotes,
      recap: { ...recap, records }
    })
  },

  onHide() {
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  leavePage() {
    if (this.isAutomatic) return wx.reLaunch({ url: '/pages/home/index' })
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: '/pages/home/index' })
    })
  },

  close() {
    this.leavePage()
  },

  openDateRecords() {
    if (this.dateKey === toDateKey(new Date())) {
      wx.switchTab({ url: '/pages/home/index' })
      return
    }
    getApp().globalData.pendingCalendarDateKey = this.dateKey
    wx.switchTab({ url: '/pages/calendar/index' })
  },

  openDetail(event) {
    const { id } = event.currentTarget.dataset
    if (id) wx.navigateTo({ url: `/pages/detail/index?id=${id}` })
  },

  previewPhoto(event) {
    const { src } = event.currentTarget.dataset
    const urls = (this.data.recap && this.data.recap.records || []).map((item) => item.imageSource).filter(Boolean)
    if (!urls.length) return
    wx.previewImage({ current: src || urls[0], urls })
  },

  async saveAllPhotos() {
    const records = (this.data.recap && this.data.recap.records) || []
    if (!records.length) return
    wx.showLoading({ title: '正在保存照片', mask: true })
    try {
      for (const item of records) {
        if (item.imageSource) {
          await imageStorage.saveImageToAlbum(item.imageSource)
        }
      }
      wx.hideLoading()
      wx.showToast({ title: `已保存 ${records.length} 张食光照片`, icon: 'none' })
    } catch (error) {
      wx.hideLoading()
      wx.showToast({ title: (error && error.message) || '保存失败，请稍后重试', icon: 'none' })
    }
  },

  onShareAppMessage() {
    const { dateLabel, recap } = this.data
    const cover = recap && recap.records && recap.records[0] ? recap.records[0].imageSource : undefined
    const count = recap ? recap.recordedMeals : 0
    return {
      title: `${dateLabel}的食光日记：好好吃了 ${count} 餐 ♡`,
      path: '/pages/home/index',
      imageUrl: cover
    }
  }
})
