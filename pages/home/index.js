const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')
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

function taskLine(task, completedText, processingText, failedText) {
  if (task.status === 'completed') return { text: completedText, state: 'complete' }
  if (task.status === 'failed') return { text: failedText, state: 'failed' }
  return { text: processingText, state: 'processing' }
}

function decorateSlot(slot) {
  const presentation = SLOT_PRESENTATION[slot.key]
  if (!slot.record) return { ...slot, ...presentation }
  const decorated = mealService.decorateRecordMeta(slot.record)
  const hasStylized = decorated.stylizationTask.status === 'completed' && Boolean(decorated.stylizedImage)
  const isOriginalOnly = decorated.stylizationTask.status === 'skipped'
  const statusLines = isOriginalOnly
    ? [{ text: '高清原图已珍藏', state: 'saved' }]
    : [
      taskLine(
        decorated.stylizationTask,
        `${decorated.style}风手账已绘好`,
        '正在绘制风格回忆…',
        '风格图未生成 · 已存原图'
      )
    ]
  return {
    ...slot,
    ...presentation,
    record: decorated,
    moodMeta: decorated.moodMeta,
    sceneMetas: decorated.sceneMetas,
    hasStylized,
    imageSource: hasStylized ? decorated.stylizedImage : decorated.imagePath,
    statusLines
  }
}

function buildCupSlots(dailyLog) {
  const cupSlots = []
  for (let i = 1; i <= dailyLog.maxCups; i += 1) {
    cupSlots.push({
      cupNumber: i,
      filled: i <= dailyLog.cups
    })
  }
  return cupSlots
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
    currentStyle: '插画',
    canStylize: false,
    slots: [],
    recordedCount: 0,
    hasRecords: false,
    totalAllMeals: 0,
    sampleCount: 0,
    yesterdayRecap: null,
    drinkTypes: mealService.DRINK_TYPES,
    dailyLog: { cups: 0, maxCups: 8, drinkType: 'water', drinkEmoji: '💧', drinkLabel: '温水' },
    cupSlots: [],
    gentleHint: { icon: '🌱', title: '', body: '' },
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
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
    if (this.pageReady) this.scheduleAutomaticRecap()
  },

  onReady() {
    this.pageReady = true
    this.scheduleAutomaticRecap()
  },

  onHide() {
    if (this.data.tabEntering) this.setData({ tabEntering: false })
    clearTimeout(this.recapTimer)
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  scheduleAutomaticRecap() {
    clearTimeout(this.recapTimer)
    this.recapTimer = setTimeout(() => this.maybeOpenAutomaticRecap(), 300)
  },

  refresh(tabEntering = this.data.tabEntering) {
    const now = new Date()
    const todayKey = toDateKey(now)
    mealService.finishPendingRecords()
    const slots = mealService.getSlots(todayKey).map(decorateSlot)
    const recordedCount = slots.filter((slot) => Boolean(slot.record)).length
    const yesterdayRecap = mealService.getDayRecap(yesterdayKey())
    const summary = mealService.getStorageSummary()
    const dailyLog = mealService.getDailyLog(todayKey)
    const gentleHint = mealService.getDietaryGentleHint(todayKey)
    const pres = todayPresentation(now)

    this.setData({
      tabEntering,
      todayKey,
      dateLabel: displayDate(todayKey),
      ...pres,
      currentStyle: mealService.getStylePreference(),
      canStylize: processingService.canStylize(),
      slots,
      recordedCount,
      hasRecords: recordedCount > 0,
      totalAllMeals: summary.totalMeals,
      sampleCount: summary.sampleCount,
      yesterdayRecap: yesterdayRecap.recordedMeals ? yesterdayRecap : null,
      dailyLog,
      cupSlots: buildCupSlots(dailyLog),
      gentleHint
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
    const updated = processingService.toggleFavorite(id)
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

  saveQuickStamp() {
    const rec = this.data.quickStampRecord
    if (!rec) return
    processingService.updateRecordMeta(rec.id, {
      title: this.data.quickTitleDraft,
      mood: rec.mood || '',
      sceneTags: rec.sceneTags || []
    })
    this.setData({ quickStampRecord: null })
    this.refresh()
    wx.showToast({ title: '印章已盖好 ♡', icon: 'none' })
  },

  switchDrinkType(event) {
    const { drink } = event.currentTarget.dataset
    if (!drink || drink === this.data.dailyLog.drinkType) return
    mealService.setDailyHydration(this.data.todayKey, undefined, drink)
    this.refresh()
  },

  tapCupSlot(event) {
    const cupNumber = Number(event.currentTarget.dataset.cup)
    if (!cupNumber) return
    const currentCups = this.data.dailyLog.cups
    const nextCups = cupNumber === currentCups ? cupNumber - 1 : cupNumber
    mealService.setDailyHydration(this.data.todayKey, nextCups, this.data.dailyLog.drinkType)
    this.refresh()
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

  guideConfigureApiKey() {
    wx.showModal({
      title: '开启 AI 画风转换',
      content: '当前未配置生图密钥，默认直接保存高清原图。前往「设置」填入阿里千问或腾讯混元 API Key 后，即可自动生成插画、黏土或漫画风回忆。',
      confirmText: '去设置',
      confirmColor: '#E85D56',
      success: (res) => {
        if (res.confirm) wx.navigateTo({ url: '/pages/settings/index' })
      }
    })
  },

  switchQuickStyle() {
    if (!processingService.canStylize()) {
      wx.showActionSheet({
        itemList: ['去设置配置 API Key（开启 AI 画风）', '预设：插画风格', '预设：黏土风格', '预设：漫画风格'],
        success: (result) => {
          if (result.tapIndex === 0) {
            wx.navigateTo({ url: '/pages/settings/index' })
            return
          }
          const chosen = mealService.STYLE_OPTIONS[result.tapIndex - 1]
          if (!chosen) return
          mealService.setStylePreference(chosen)
          this.setData({ currentStyle: chosen })
          wx.showToast({ title: `已预设${chosen}风，配 Key 后生效`, icon: 'none' })
        }
      })
      return
    }
    const styles = mealService.STYLE_OPTIONS
    const current = mealService.getStylePreference()
    wx.showActionSheet({
      itemList: styles.map((name) => (name === current ? `${name}风格（当前默认）` : `${name}风格`)),
      success: (result) => {
        const chosen = styles[result.tapIndex]
        if (!chosen) return
        mealService.setStylePreference(chosen)
        this.setData({ currentStyle: chosen })
        wx.showToast({ title: `新记录将用${chosen}风格`, icon: 'none' })
      }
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
    const canStylize = processingService.canStylize()
    const styleActionLabel = canStylize
      ? (slot.record.stylizationTask.status === 'skipped' ? '生成 AI 风格图' : '换个风格重绘')
      : '开启 AI 画风（去设置）'
    wx.showActionSheet({
      itemList: ['查看详情与写小记', '贴心情 / 场景印章', styleActionLabel, '替换照片'],
      success: (result) => {
        if (result.tapIndex === 0) this.openRecord(slot.record.id)
        if (result.tapIndex === 1) this.openQuickStamp({ currentTarget: { dataset: { slot } } })
        if (result.tapIndex === 2) {
          if (slot.record.isSample) {
            wx.showToast({ title: '换成自己的照片后即可生成画风', icon: 'none' })
            return
          }
          if (!canStylize) return this.guideConfigureApiKey()
          this.promptRetryWithStyle(slot.record)
        }
        if (result.tapIndex === 3) this.promptChooseSource(slot)
      }
    })
  },

  promptRetryWithStyle(record) {
    if (!record) return
    if (!processingService.canStylize()) {
      this.guideConfigureApiKey()
      return
    }
    const styles = mealService.STYLE_OPTIONS
    wx.showActionSheet({
      itemList: styles.map((name) => (
        name === record.style && record.stylizationTask.status === 'completed'
          ? `${name}风格（重绘当前）`
          : `生成${name}风格`
      )),
      success: (result) => {
        const chosen = styles[result.tapIndex]
        if (!chosen) return
        if (!processingService.retryStylization(record.id, chosen)) return
        this.refresh()
        wx.showToast({ title: `正在生成${chosen}风格`, icon: 'none' })
      }
    })
  },

  async saveImage(slot, tempFilePath, suggestedTitle = '', dateKey = this.data.todayKey) {
    const existing = slot.record
    const preservedNote = existing && !existing.isSample ? existing.note : ''
    const create = async () => {
      wx.showLoading({ title: '正在收藏食光', mask: true })
      let savedImage = null
      try {
        savedImage = await imageStorage.saveSelectedImage(tempFilePath)
        const result = processingService.createRecord({
          dateKey,
          slotKey: slot.key,
          style: this.data.currentStyle,
          title: suggestedTitle || undefined,
          ...savedImage
        })
        await imageStorage.removeRecordFiles(result.replacedRecord)
        this.refresh()
        const toastTitle = processingService.canStylize()
          ? `已保存，正在生成${result.record.style}风`
          : '原始照片已收藏'
        wx.showToast({ title: toastTitle, icon: 'none' })
      } catch (error) {
        if (savedImage) await imageStorage.removeSavedFile(savedImage.imagePath, savedImage.imageManaged)
        wx.showToast({ title: '照片保存失败，请重试', icon: 'none' })
      } finally {
        wx.hideLoading()
      }
    }
    if (!existing) return create()
    const willStylize = processingService.canStylize()
    wx.showModal({
      title: `替换${slot.label}`,
      content: preservedNote
        ? (willStylize ? '替换后将用新照片重新生成风格图，你已写的小记与印章会保留。' : '替换后将更新这餐的照片，你已写的小记与印章会保留。')
        : (willStylize ? '替换后将删除原照片与风格图，并用新照片重新生成。' : '替换后将删除原照片并保存新照片。'),
      confirmText: '确认替换',
      confirmColor: '#E85D56',
      success: (result) => result.confirm && create()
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
