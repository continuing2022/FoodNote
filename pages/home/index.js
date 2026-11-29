const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')
const { displayDate, toDateKey, yesterdayKey } = require('../../utils/date')
const { getNavigationMetrics } = require('../../utils/navigation')

const SLOT_PRESENTATION = {
  breakfast: { icon: '☀', accent: 'sunrise' },
  lunch: { icon: '♨', accent: 'lunch' },
  dinner: { icon: '◒', accent: 'dinner' },
  lateNight: { icon: '☾', accent: 'late-night' }
}

function todayPresentation(date = new Date()) {
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
  const hour = date.getHours()
  let greeting = '今天也要好好吃饭'
  if (hour < 10) greeting = '早上好，记得吃早餐'
  else if (hour >= 18) greeting = '晚上好，慢慢享用今天'
  return {
    dateTitle: `${date.getMonth() + 1}月${date.getDate()}日`,
    weekdayLabel: weekdays[date.getDay()],
    greeting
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
  const { record } = slot
  const hasStylized = record.stylizationTask.status === 'completed' && Boolean(record.stylizedImage)
  const isOriginalOnly = record.stylizationTask.status === 'skipped'
  const statusLines = isOriginalOnly
    ? [{ text: '原始照片已收藏', state: 'saved' }]
    : [
      taskLine(
        record.stylizationTask,
        `${record.style}风格回忆`,
        '正在生成风格回忆',
        '风格图未生成 · 已保留原图'
      ),
      { text: '原始照片已保存', state: 'saved' }
    ]
  return {
    ...slot,
    ...presentation,
    hasStylized,
    imageSource: hasStylized ? record.stylizedImage : record.imagePath,
    statusLines
  }
}

Page({
  data: {
    statusBarHeight: 20,
    navigationBarHeight: 44,
    navigationTotalHeight: 64,
    navigationRightInset: 109,
    todayKey: toDateKey(new Date()),
    dateLabel: '',
    dateTitle: '',
    weekdayLabel: '',
    greeting: '',
    currentStyle: '插画',
    canStylize: false,
    slots: [],
    recordedCount: 0,
    hasRecords: false,
    yesterdayRecap: null
  },

  onLoad() {
    this.setData(getNavigationMetrics(wx))
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar()
    if (tabBar) tabBar.setData({ selected: 0 })
    this.openingAutomaticRecap = false
    this.refresh()
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
    if (this.pageReady) this.scheduleAutomaticRecap()
  },

  onReady() {
    this.pageReady = true
    this.scheduleAutomaticRecap()
  },

  onHide() {
    clearTimeout(this.recapTimer)
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  scheduleAutomaticRecap() {
    clearTimeout(this.recapTimer)
    this.recapTimer = setTimeout(() => this.maybeOpenAutomaticRecap(), 300)
  },

  refresh() {
    const now = new Date()
    const todayKey = toDateKey(now)
    mealService.finishPendingRecords()
    const slots = mealService.getSlots(todayKey).map(decorateSlot)
    const recordedCount = slots.filter((slot) => Boolean(slot.record)).length
    const yesterdayRecap = mealService.getDayRecap(yesterdayKey())
    this.setData({
      todayKey,
      dateLabel: displayDate(todayKey),
      ...todayPresentation(now),
      currentStyle: mealService.getStylePreference(),
      canStylize: processingService.canStylize(),
      slots,
      recordedCount,
      hasRecords: recordedCount > 0,
      yesterdayRecap: yesterdayRecap.recordedMeals ? yesterdayRecap : null
    })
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
      confirmColor: '#EF625E',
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

  promptChooseSource(slot) {
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success: (result) => {
        wx.chooseImage({
          count: 1,
          sizeType: ['compressed'],
          sourceType: result.tapIndex === 0 ? ['camera'] : ['album'],
          success: (imageResult) => this.saveImage(slot, imageResult.tempFilePaths[0])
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
      itemList: ['查看详情', styleActionLabel, '替换照片'],
      success: (result) => {
        if (result.tapIndex === 0) this.openRecord(slot.record.id)
        if (result.tapIndex === 1) {
          if (!canStylize) return this.guideConfigureApiKey()
          this.promptRetryWithStyle(slot.record)
        }
        if (result.tapIndex === 2) this.promptChooseSource(slot)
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
        processingService.retryStylization(record.id, chosen)
        this.refresh()
        wx.showToast({ title: `正在生成${chosen}风格`, icon: 'none' })
      }
    })
  },

  async saveImage(slot, tempFilePath) {
    const existing = slot.record
    const preservedNote = existing && existing.note ? existing.note : ''
    const create = async () => {
      wx.showLoading({ title: '正在保存', mask: true })
      let savedImage = null
      try {
        savedImage = await imageStorage.saveSelectedImage(tempFilePath)
        const result = processingService.createRecord({
          dateKey: this.data.todayKey,
          slotKey: slot.key,
          style: this.data.currentStyle,
          note: preservedNote,
          ...savedImage
        })
        await imageStorage.removeRecordFiles(result.replacedRecord)
        this.refresh()
        const toastTitle = processingService.canStylize()
          ? `已保存，正在生成${result.record.style}风`
          : '原始照片已保存'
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
        ? (willStylize ? '替换后将用新照片重新生成风格图，你已写的小记会保留。' : '替换后将更新这餐的照片，你已写的小记会保留。')
        : (willStylize ? '替换后将删除原照片与风格图，并用新照片重新生成。' : '替换后将删除原照片并保存新照片。'),
      confirmText: '确认替换',
      confirmColor: '#EF625E',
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
