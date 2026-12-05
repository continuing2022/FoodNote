const mealService = require('../../services/meal-service')
const diaryService = require('../../services/diary-service')
const { displayDate, toDateKey, yesterdayKey } = require('../../utils/date')
const { getNavigationMetrics, syncTabPage } = require('../../utils/navigation')

const SLOT_PRESENTATION = {
  breakfast: { icon: '☀', accent: 'sunrise', shortLabel: '早' },
  lunch: { icon: '♨', accent: 'lunch', shortLabel: '午' },
  dinner: { icon: '◒', accent: 'dinner', shortLabel: '晚' },
  lateNight: { icon: '☾', accent: 'late-night', shortLabel: '夜' }
}

const DAILY_QUOTES = [
  '好好吃饭\n热爱生活 ♡',
  '人间烟火气\n最抚凡人心',
  '把寻常三餐\n过成温柔诗篇',
  '胃里有热汤\n心里有暖阳 ✦',
  '一蔬一饭里\n藏着好心情',
  '慢慢嚼，认真尝\n今天也很棒'
]

function todayPresentation(date = new Date()) {
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
  const hour = date.getHours()
  let greeting = '今天也要好好吃饭，把喜欢的味道留下来'
  let dayPeriod = 'noon'
  let periodEmoji = '🌤️'
  let periodLabel = '午间慢食时光'
  let suggestedSlotKey = 'lunch'

  if (hour < 10) {
    greeting = '早安，用一口热乎乎的早餐唤醒今天吧'
    dayPeriod = 'morning'
    periodEmoji = '🌅'
    periodLabel = '晨光食刻'
    suggestedSlotKey = 'breakfast'
  } else if (hour >= 10 && hour < 15) {
    greeting = '午安，再忙也别忘了好好吃顿午饭'
    dayPeriod = 'noon'
    periodEmoji = '☀️'
    periodLabel = '午间充能时刻'
    suggestedSlotKey = 'lunch'
  } else if (hour >= 15 && hour < 21) {
    greeting = '傍晚好，卸下疲惫，慢慢享用晚餐吧'
    dayPeriod = 'evening'
    periodEmoji = '🌇'
    periodLabel = '暮色温柔烟火'
    suggestedSlotKey = 'dinner'
  } else {
    greeting = '夜深啦，给今天一份温柔的收尾吧'
    dayPeriod = 'night'
    periodEmoji = '🌙'
    periodLabel = '星夜松弛食刻'
    suggestedSlotKey = 'lateNight'
  }

  return {
    dateTitle: `${date.getMonth() + 1}月${date.getDate()}日`,
    weekdayLabel: weekdays[date.getDay()],
    greeting,
    dayPeriod,
    periodEmoji,
    periodLabel,
    suggestedSlotKey
  }
}

function decorateSlot(slot) {
  const presentation = SLOT_PRESENTATION[slot.key]
  if (!slot.record) return { ...slot, ...presentation }
  const record = mealService.decorateRecordMeta(slot.record)
  return { ...slot, ...presentation, record, moodMeta: record.moodMeta, sceneMetas: record.sceneMetas, imageSource: record.imagePath }
}

Page({
  data: {
    tabEntering: false,
    statusBarHeight: 20,
    navigationBarHeight: 44,
    navigationTotalHeight: 64,
    navigationRightInset: 109,
    todayKey: toDateKey(new Date()),
    dateLabel: '',
    dateTitle: '',
    weekdayLabel: '',
    greeting: '',
    dayPeriod: 'noon',
    periodEmoji: '☀️',
    periodLabel: '午间慢食时光',
    suggestedSlotKey: 'lunch',
    quoteIndex: 0,
    dailyQuote: DAILY_QUOTES[0],
    viewMode: 'grid',
    slots: [],
    recordedCount: 0,
    hasRecords: false,
    totalAllMeals: 0,
    sampleCount: 0,
    yesterdayRecap: null,
    showInspirationSheet: false,
    inspirationSlotKey: 'lunch',
    currentInspiration: null,
    moodOptions: mealService.MOOD_OPTIONS,
    sceneOptions: [],
    quickStampRecord: null,
    quickStampLabel: '',
    quickTitleDraft: ''
  },

  onLoad() {
    this.setData(getNavigationMetrics(wx))
  },

  onShow() {
    const tabEntering = syncTabPage(this, 0)
    this.openingAutomaticRecap = false
    this.refresh(tabEntering)
    if (this.pageReady) this.scheduleAutomaticRecap()
  },

  onReady() {
    this.pageReady = true
    this.scheduleAutomaticRecap()
  },

  onHide() {
    if (this.data.tabEntering) this.setData({ tabEntering: false })
    clearTimeout(this.recapTimer)
  },

  scheduleAutomaticRecap() {
    clearTimeout(this.recapTimer)
    this.recapTimer = setTimeout(() => this.maybeOpenAutomaticRecap(), 300)
  },

  refresh(tabEntering = this.data.tabEntering) {
    const now = new Date()
    const todayKey = toDateKey(now)
    const slots = mealService.getSlots(todayKey).map(decorateSlot)
    const recordedCount = slots.filter((slot) => Boolean(slot.record)).length
    const yesterdayRecap = mealService.getDayRecap(yesterdayKey())
    const summary = mealService.getStorageSummary()
    const pres = todayPresentation(now)

    this.setData({
      tabEntering,
      todayKey,
      dateLabel: displayDate(todayKey),
      ...pres,
      slots,
      recordedCount,
      hasRecords: recordedCount > 0,
      totalAllMeals: summary.totalMeals,
      sampleCount: summary.sampleCount,
      yesterdayRecap: yesterdayRecap.recordedMeals ? yesterdayRecap : null
    })
  },

  cycleDailyQuote() {
    const nextIdx = (this.data.quoteIndex + 1) % DAILY_QUOTES.length
    this.setData({
      quoteIndex: nextIdx,
      dailyQuote: DAILY_QUOTES[nextIdx]
    })
  },

  switchViewMode(event) {
    const { mode } = event.currentTarget.dataset
    if (!mode || mode === this.data.viewMode) return
    this.setData({ viewMode: mode })
  },

  onRhythmPillTap(event) {
    const { slot, id } = event.currentTarget.dataset
    if (id) return this.openRecord(id)
    if (slot) this.promptChooseSource(slot)
  },

  loadSampleShowcase() {
    const added = mealService.seedSampleRecords(this.data.todayKey)
    this.refresh()
    wx.showToast({
      title: added ? `已装填 ${added} 餐示例手账` : '示例手账已就绪',
      icon: 'none'
    })
  },

  removeSampleShowcase() {
    const removed = mealService.clearSampleRecords()
    this.refresh()
    wx.showToast({
      title: removed ? '已移除演示示例' : '已还原真实记录',
      icon: 'none'
    })
  },

  openInspirationSheet() {
    const slotKey = this.data.suggestedSlotKey || 'lunch'
    const currentInspiration = mealService.drawMealInspiration(slotKey)
    this.setData({
      showInspirationSheet: true,
      inspirationSlotKey: slotKey,
      currentInspiration
    })
  },

  closeInspirationSheet() {
    this.setData({ showInspirationSheet: false })
  },

  switchInspirationSlot(event) {
    const { slotKey } = event.currentTarget.dataset
    if (!slotKey) return
    this.setData({
      inspirationSlotKey: slotKey,
      currentInspiration: mealService.drawMealInspiration(slotKey)
    })
  },

  rerollInspiration() {
    const prevTitle = this.data.currentInspiration ? this.data.currentInspiration.title : ''
    this.setData({
      currentInspiration: mealService.drawMealInspiration(this.data.inspirationSlotKey, prevTitle)
    })
  },

  recordFromInspiration() {
    const slotKey = this.data.inspirationSlotKey
    const targetSlot = this.data.slots.find((item) => item.key === slotKey) || this.data.slots[0]
    const suggestedTitle = this.data.currentInspiration ? this.data.currentInspiration.title : ''
    this.setData({ showInspirationSheet: false })
    if (!targetSlot) return
    if (targetSlot.record) {
      this.openRecord(targetSlot.record.id)
      return
    }
    this.promptChooseSource(targetSlot, suggestedTitle)
  },

  toggleCardFavorite(event) {
    const { id } = event.currentTarget.dataset
    if (!id) return
    const updated = mealService.toggleFavorite(id)
    this.refresh()
    if (updated) {
      wx.showToast({
        title: updated.favorite ? '已加入我的偏爱 ♥' : '已取消偏爱',
        icon: 'none'
      })
    }
  },

  openQuickStamp(event) {
    const { slot } = event.currentTarget.dataset
    if (!slot || !slot.record) return
    const sceneSet = new Set(slot.record.sceneTags || [])
    this.setData({
      quickStampRecord: { ...slot.record },
      quickStampLabel: slot.label,
      quickTitleDraft: slot.record.title || '',
      sceneOptions: mealService.SCENE_OPTIONS.map((item) => ({
        ...item,
        selected: sceneSet.has(item.key)
      }))
    })
  },

  closeQuickStamp() {
    this.setData({ quickStampRecord: null })
  },

  onQuickTitleInput(event) {
    this.setData({ quickTitleDraft: String((event.detail && event.detail.value) || '').slice(0, mealService.MAX_TITLE_LENGTH) })
  },

  selectQuickMood(event) {
    const { mood } = event.currentTarget.dataset
    if (!this.data.quickStampRecord) return
    const nextMood = this.data.quickStampRecord.mood === mood ? '' : mood
    this.setData({
      quickStampRecord: { ...this.data.quickStampRecord, mood: nextMood }
    })
  },

  toggleQuickScene(event) {
    const { scene } = event.currentTarget.dataset
    if (!this.data.quickStampRecord || !scene) return
    const current = new Set(this.data.quickStampRecord.sceneTags || [])
    if (current.has(scene)) {
      current.delete(scene)
    } else if (current.size < 3) {
      current.add(scene)
    } else {
      wx.showToast({ title: '最多选择 3 个场景标签', icon: 'none' })
      return
    }
    const nextScenes = Array.from(current)
    this.setData({
      quickStampRecord: { ...this.data.quickStampRecord, sceneTags: nextScenes },
      sceneOptions: mealService.SCENE_OPTIONS.map((item) => ({
        ...item,
        selected: current.has(item.key)
      }))
    })
  },

  async saveQuickStamp() {
    const record = this.data.quickStampRecord
    if (!record || this.savingQuickStamp) return
    this.savingQuickStamp = true
    wx.showLoading({ title: '内容审核中', mask: true })
    try {
      await diaryService.saveText(record.id, {
        title: this.data.quickTitleDraft,
        mood: record.mood || '',
        sceneTags: record.sceneTags || []
      })
      this.setData({ quickStampRecord: null })
      this.refresh()
      wx.hideLoading()
      wx.showToast({ title: '印章已盖好 ♡', icon: 'none' })
    } catch (error) {
      wx.hideLoading()
      diaryService.showSaveError(error, 'text')
    } finally {
      this.savingQuickStamp = false
    }
  },

  maybeOpenAutomaticRecap() {
    const todayKey = toDateKey(new Date())
    const recapDateKey = yesterdayKey()
    if (this.openingAutomaticRecap || !mealService.shouldShowAutomaticRecap(todayKey, recapDateKey)) return
    this.openingAutomaticRecap = true
    wx.navigateTo({
      url: `/pages/recap/index?dateKey=${recapDateKey}&automatic=1`,
      fail: () => { this.openingAutomaticRecap = false }
    })
  },

  chooseSource(event) {
    this.promptChooseSource(event.currentTarget.dataset.slot)
  },

  promptChooseSource(slot, suggestedTitle = '') {
    const dateKey = this.data.todayKey
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success: (result) => {
        wx.chooseImage({
          count: 1,
          sizeType: ['compressed'],
          sourceType: result.tapIndex === 0 ? ['camera'] : ['album'],
          success: (imageResult) => this.saveImage(slot, imageResult.tempFilePaths[0], suggestedTitle, dateKey)
        })
      }
    })
  },

  showRecordActions(event) {
    const { slot } = event.currentTarget.dataset
    wx.showActionSheet({
      itemList: ['查看详情与写小记', '贴心情 / 场景印章', '替换照片'],
      success: (result) => {
        if (result.tapIndex === 0) this.openRecord(slot.record.id)
        if (result.tapIndex === 1) this.openQuickStamp({ currentTarget: { dataset: { slot } } })
        if (result.tapIndex === 2) this.promptChooseSource(slot)
      }
    })
  },

  async saveImage(slot, tempFilePath, suggestedTitle = '', dateKey = this.data.todayKey) {
    const save = async () => {
      if (this.savingPhoto) return
      this.savingPhoto = true
      wx.showLoading({ title: '照片审核中', mask: true })
      try {
        await diaryService.savePhoto({
          dateKey, slotKey: slot.key, tempFilePath,
          expectedId: slot.record?.id, title: suggestedTitle || undefined
        })
        this.refresh()
        wx.hideLoading()
        wx.showToast({ title: slot.record ? '照片已替换' : '照片已收藏', icon: 'none' })
      } catch (error) {
        wx.hideLoading()
        diaryService.showSaveError(error, 'photo')
      } finally {
        this.savingPhoto = false
      }
    }
    if (!slot.record) return save()
    wx.showModal({
      title: `替换${slot.label}`,
      content: '新照片通过审核后将替换当前照片，小记与印章会保留。',
      confirmText: '确认替换',
      confirmColor: '#E85D56',
      success: (result) => result.confirm && save()
    })
  },

  openDetail(event) {
    this.openRecord(event.currentTarget.dataset.id)
  },

  openRecord(recordId) {
    wx.navigateTo({ url: `/pages/detail/index?id=${recordId}` })
  },

  openYesterdayRecap() {
    wx.navigateTo({ url: `/pages/recap/index?dateKey=${yesterdayKey()}` })
  },

  openTodayRecap() {
    if (!this.data.hasRecords) return
    wx.navigateTo({ url: `/pages/recap/index?dateKey=${this.data.todayKey}` })
  }
})
