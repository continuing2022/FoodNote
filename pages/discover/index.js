const mealService = require('../../services/meal-service')
const processingService = require('../../services/processing-service')
const { displayDate, toDateKey } = require('../../utils/date')
const { getNavigationMetrics, syncTabPage } = require('../../utils/navigation')

const SLOT_LABELS = new Map(mealService.MEAL_SLOTS.map(({ key, label }) => [key, label]))

const GALLERY_FILTERS = [
  { key: 'all', label: '全部食光' },
  { key: 'favorite', label: '♥ 我的偏爱' },
  { key: 'stylized', label: '✦ AI 画风' },
  { key: 'noted', label: '✍️ 有小记' }
]

function decorateGalleryItem(raw) {
  const rec = mealService.decorateRecordMeta(raw)
  const hasStylized = rec.stylizationTask.status === 'completed' && Boolean(rec.stylizedImage)
  const parts = String(rec.dateKey || '').split('-')
  const dateShort = parts.length === 3 ? `${Number(parts[1])}月${Number(parts[2])}日` : rec.dateKey
  return {
    id: rec.id,
    title: rec.title,
    note: rec.note,
    favorite: rec.favorite,
    moodMeta: rec.moodMeta,
    sceneMetas: rec.sceneMetas,
    foodMetas: rec.foodMetas,
    hasStylized,
    slotLabel: SLOT_LABELS.get(rec.slotKey) || '餐食',
    dateLabel: displayDate(rec.dateKey),
    dateShort,
    imageSource: hasStylized ? rec.stylizedImage : rec.imagePath
  }
}

Page({
  data: {
    tabEntering: false,
    statusBarHeight: 20,
    navigationBarHeight: 44,
    navigationTotalHeight: 64,
    navigationRightInset: 109,
    insights: {
      totalMeals: 0,
      totalDays: 0,
      noteCount: 0,
      favoriteCount: 0,
      stylizedCount: 0,
      sampleCount: 0,
      unlockedStampCount: 0,
      personaTitle: '初遇食光旅人',
      personaSubtitle: '',
      slotDistribution: [],
      topMoods: [],
      topScenes: [],
      foodOverview: [],
      stamps: []
    },
    randomMemory: null,
    galleryFilters: GALLERY_FILTERS,
    galleryFilter: 'all',
    searchQuery: '',
    filteredGallery: []
  },

  onLoad() {
    this.setData(getNavigationMetrics(wx))
  },

  onShow() {
    this.refresh(syncTabPage(this, 2))
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
  },

  onHide() {
    if (this.data.tabEntering) this.setData({ tabEntering: false })
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  refresh(tabEntering = this.data.tabEntering) {
    const insights = mealService.getInsightsSummary()
    const allRecords = mealService.getAllRecords()
      .slice()
      .sort((a, b) => (a.dateKey !== b.dateKey ? (a.dateKey < b.dateKey ? 1 : -1) : b.createdAt - a.createdAt))
      .map(decorateGalleryItem)

    let randomMemory = null
    if (allRecords.length) {
      const currentId = this.data.randomMemory && this.data.randomMemory.id
      randomMemory = allRecords.find((item) => item.id === currentId) || allRecords[Math.floor(Math.random() * allRecords.length)]
    }

    this.galleryItems = allRecords
    this.applyGalleryFilters({ tabEntering, insights, randomMemory })
  },

  applyGalleryFilters(patch = {}) {
    const { galleryFilter, searchQuery } = { ...this.data, ...patch }
    const q = String(searchQuery || '').trim().toLowerCase()
    const filteredGallery = (this.galleryItems || []).filter((item) => {
      if (galleryFilter === 'favorite' && !item.favorite) return false
      if (galleryFilter === 'stylized' && !item.hasStylized) return false
      if (galleryFilter === 'noted' && !(item.note && item.note.trim())) return false
      if (q) {
        const haystack = [
          item.title || '',
          item.note || '',
          item.slotLabel || '',
          item.moodMeta ? item.moodMeta.label : '',
          ...item.sceneMetas.map((tag) => tag.label),
          ...item.foodMetas.map((tag) => tag.label)
        ].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
    this.setData({ ...patch, filteredGallery })
  },

  shuffleMemory() {
    const items = this.galleryItems || []
    if (items.length < 2) return
    const currentId = this.data.randomMemory && this.data.randomMemory.id
    const pool = items.filter((item) => item.id !== currentId)
    const picked = pool[Math.floor(Math.random() * pool.length)]
    this.setData({ randomMemory: picked })
  },

  inspectStamp(event) {
    const { stamp } = event.currentTarget.dataset
    if (!stamp) return
    wx.showModal({
      title: `${stamp.emoji} ${stamp.title}`,
      content: stamp.unlocked
        ? `已解锁纪念邮戳！${stamp.desc}，感谢你认真对待每一餐 ♡`
        : `解锁方式：${stamp.desc}。不用着急，顺其自然享受生活就能点亮它。`,
      showCancel: false,
      confirmText: stamp.unlocked ? '真好 ♡' : '期待偶遇',
      confirmColor: '#E85D56'
    })
  },

  onSearchInput(event) {
    const value = String((event.detail && event.detail.value) || '')
    this.applyGalleryFilters({ searchQuery: value })
  },

  clearSearch() {
    this.applyGalleryFilters({ searchQuery: '' })
  },

  switchGalleryFilter(event) {
    const { filter } = event.currentTarget.dataset
    if (!filter || filter === this.data.galleryFilter) return
    this.applyGalleryFilters({ galleryFilter: filter })
  },

  seedDemoData() {
    const added = mealService.seedSampleRecords(toDateKey(new Date()))
    this.refresh()
    wx.showToast({
      title: added ? `已装填 ${added} 餐示例食光` : '示例已装填',
      icon: 'none'
    })
  },

  removeDemoData() {
    mealService.clearSampleRecords()
    this.refresh()
    wx.showToast({ title: '已移除演示示例', icon: 'none' })
  },

  openRecordDetail(event) {
    const { id } = event.currentTarget.dataset
    if (id) wx.navigateTo({ url: `/pages/detail/index?id=${id}` })
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/index' })
  }
})
