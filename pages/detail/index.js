const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')
const { displayDate } = require('../../utils/date')

const SLOT_LABELS = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  lateNight: '夜宵'
}

const STYLE_CHOICES = [
  { name: '插画', emoji: '🎨' },
  { name: '黏土', emoji: '🧸' },
  { name: '漫画', emoji: '📖' }
]

function formatRecordTime(ts) {
  const d = new Date(Number(ts) || Date.now())
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

Page({
  data: {
    record: null,
    moodMeta: null,
    dateLabel: '',
    timeText: '',
    slotLabel: '',
    statusBarHeight: 20,
    showOriginal: false,
    holdingOriginal: false,
    canStylize: false,
    noteEditing: false,
    titleDraft: '',
    noteDraft: '',
    maxTitleLength: mealService.MAX_TITLE_LENGTH,
    maxNoteLength: mealService.MAX_NOTE_LENGTH,
    styleChoices: STYLE_CHOICES,
    moodOptions: mealService.MOOD_OPTIONS,
    sceneOptions: [],
    foodOptions: [],
    notePrompts: mealService.NOTE_PROMPTS
  },

  onLoad(query) {
    this.recordId = query.id
    const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    this.setData({ statusBarHeight: windowInfo.statusBarHeight || 20 })
  },

  onShow() {
    this.refresh()
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
  },

  onHide() {
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  onUnload() {
    if (this.data.noteEditing && this.data.record) {
      const trimmedNote = String(this.data.noteDraft || '').slice(0, mealService.MAX_NOTE_LENGTH)
      const trimmedTitle = String(this.data.titleDraft || '').trim().slice(0, mealService.MAX_TITLE_LENGTH)
      if (trimmedNote !== (this.data.record.note || '') || trimmedTitle !== (this.data.record.title || '')) {
        processingService.updateRecordMeta(this.recordId, {
          title: trimmedTitle,
          note: trimmedNote
        })
      }
    }
  },

  navigateBack() {
    if (this.data.noteEditing) {
      this.commitNote(false)
    }
    wx.navigateBack()
  },

  refresh() {
    mealService.finishPendingRecords()
    const record = mealService.getRecordById(this.recordId)
    if (!record) return wx.navigateBack()
    const hasStylized = record.stylizationTask.status === 'completed' && Boolean(record.stylizedImage)
    const sceneSet = new Set(record.sceneTags || [])
    const foodSet = new Set(record.foodTags || [])

    const nextData = {
      record,
      moodMeta: mealService.getMoodMeta(record.mood),
      canStylize: processingService.canStylize(),
      dateLabel: displayDate(record.dateKey),
      timeText: formatRecordTime(record.createdAt),
      slotLabel: SLOT_LABELS[record.slotKey] || '餐食详情',
      showOriginal: hasStylized ? this.data.showOriginal : true,
      sceneOptions: mealService.SCENE_OPTIONS.map((item) => ({
        ...item,
        selected: sceneSet.has(item.key)
      })),
      foodOptions: mealService.FOOD_TAG_OPTIONS.map((item) => ({
        ...item,
        selected: foodSet.has(item.key)
      }))
    }
    if (!this.data.noteEditing) {
      nextData.noteDraft = record.note || ''
      nextData.titleDraft = record.title || ''
    }
    this.setData(nextData)
  },

  currentImageSource() {
    const { record, showOriginal } = this.data
    if (!record) return ''
    if (showOriginal || record.stylizationTask.status !== 'completed' || !record.stylizedImage) {
      return record.imagePath
    }
    return record.stylizedImage
  },

  startHoldOriginal() {
    if (!this.data.record || this.data.record.stylizationTask.status !== 'completed') return
    this.setData({ holdingOriginal: true })
  },

  endHoldOriginal() {
    if (this.data.holdingOriginal) {
      this.setData({ holdingOriginal: false })
    }
  },

  onToggleFavorite() {
    if (!this.data.record) return
    const updated = processingService.toggleFavorite(this.recordId)
    this.refresh()
    if (updated) {
      wx.showToast({
        title: updated.favorite ? '已收藏到我的偏爱 ♥' : '已取消偏爱',
        icon: 'none'
      })
    }
  },

  toggleMood(event) {
    const { mood } = event.currentTarget.dataset
    if (!this.data.record || !mood) return
    const nextMood = this.data.record.mood === mood ? '' : mood
    processingService.updateRecordMeta(this.recordId, { mood: nextMood })
    this.refresh()
  },

  toggleScene(event) {
    const { scene } = event.currentTarget.dataset
    if (!this.data.record || !scene) return
    const set = new Set(this.data.record.sceneTags || [])
    if (set.has(scene)) {
      set.delete(scene)
    } else if (set.size < 3) {
      set.add(scene)
    } else {
      wx.showToast({ title: '最多选择 3 个餐桌场景', icon: 'none' })
      return
    }
    processingService.updateRecordMeta(this.recordId, { sceneTags: Array.from(set) })
    this.refresh()
  },

  toggleFoodTag(event) {
    const { food } = event.currentTarget.dataset
    if (!this.data.record || !food) return
    const set = new Set(this.data.record.foodTags || [])
    if (set.has(food)) {
      set.delete(food)
    } else {
      set.add(food)
    }
    processingService.updateRecordMeta(this.recordId, { foodTags: Array.from(set) })
    this.refresh()
  },

  quickSwitchStyle(event) {
    const { style } = event.currentTarget.dataset
    const { record } = this.data
    if (!record || !style) return
    if (!processingService.canStylize()) {
      this.guideConfigureApiKey()
      return
    }
    processingService.retryStylization(this.recordId, style)
    this.setData({ showOriginal: false })
    this.refresh()
    wx.showToast({ title: `正在绘制${style}风`, icon: 'none' })
  },

  previewHeroImage() {
    const { record } = this.data
    if (!record) return
    const current = this.currentImageSource()
    const urls = []
    if (record.stylizationTask.status === 'completed' && record.stylizedImage) {
      urls.push(record.stylizedImage)
    }
    if (record.imagePath && !urls.includes(record.imagePath)) {
      urls.push(record.imagePath)
    }
    if (!urls.length) return
    wx.previewImage({ current, urls })
  },

  async saveCurrentImage() {
    const imageSource = this.currentImageSource()
    if (!imageSource) return
    wx.showLoading({ title: '正在保存', mask: true })
    try {
      await imageStorage.saveImageToAlbum(imageSource)
      wx.hideLoading()
      wx.showToast({ title: '已保存到系统相册', icon: 'none' })
    } catch (error) {
      wx.hideLoading()
      if (error && error.authDenied && wx.openSetting) {
        wx.showModal({
          title: '需要相册权限',
          content: '开启保存图片权限后，就能把食光照片存到手机相册啦。',
          confirmText: '去开启',
          confirmColor: '#E85D56',
          success: (res) => { if (res.confirm) wx.openSetting({}) }
        })
        return
      }
      wx.showToast({ title: (error && error.message) || '保存失败，请稍后重试', icon: 'none' })
    }
  },

  showStylizedImage() {
    if (!this.data.record || this.data.record.stylizationTask.status !== 'completed') return
    this.setData({ showOriginal: false })
  },

  showOriginalImage() { this.setData({ showOriginal: true }) },

  startNoteEdit() {
    const currentNote = (this.data.record && this.data.record.note) || ''
    const currentTitle = (this.data.record && this.data.record.title) || ''
    this.setData({ noteEditing: true, noteDraft: currentNote, titleDraft: currentTitle })
  },

  onTitleInput(event) {
    const value = String((event.detail && event.detail.value) || '').slice(0, mealService.MAX_TITLE_LENGTH)
    this.setData({ titleDraft: value })
  },

  onNoteInput(event) {
    const value = String((event.detail && event.detail.value) || '').slice(0, mealService.MAX_NOTE_LENGTH)
    this.setData({ noteDraft: value })
  },

  applyNotePrompt(event) {
    const { prompt } = event.currentTarget.dataset
    if (!prompt) return
    const existing = this.data.noteDraft ? `${this.data.noteDraft} ` : ''
    const next = `${existing}${prompt}`.slice(0, mealService.MAX_NOTE_LENGTH)
    this.setData({ noteDraft: next })
  },

  cancelNoteEdit() {
    const currentNote = (this.data.record && this.data.record.note) || ''
    const currentTitle = (this.data.record && this.data.record.title) || ''
    this.setData({ noteEditing: false, noteDraft: currentNote, titleDraft: currentTitle })
  },

  commitNote(showToast = true) {
    const trimmed = String(this.data.noteDraft || '').slice(0, mealService.MAX_NOTE_LENGTH)
    const trimmedTitle = String(this.data.titleDraft || '').trim().slice(0, mealService.MAX_TITLE_LENGTH)
    const prevNote = (this.data.record && this.data.record.note) || ''
    const prevTitle = (this.data.record && this.data.record.title) || ''
    if (trimmedTitle !== prevTitle) {
      processingService.updateRecordMeta(this.recordId, { title: trimmedTitle, note: trimmed })
    } else {
      processingService.updateNote(this.recordId, trimmed)
    }
    this.setData({ noteEditing: false })
    this.refresh()
    if (showToast && (trimmed !== prevNote || trimmedTitle !== prevTitle)) {
      wx.showToast({ title: '小记已保存 ♡', icon: 'none' })
    }
  },

  saveNote() {
    this.commitNote(true)
  },

  onNoteBlur(event) {
    if (event && event.detail && typeof event.detail.value === 'string') {
      this.setData({ noteDraft: event.detail.value.slice(0, mealService.MAX_NOTE_LENGTH) })
    }
  },

  guideConfigureApiKey() {
    wx.showModal({
      title: '尚未配置生图 API Key',
      content: '未配置密钥时默认保存高清原图。前往「设置」填写阿里千问或腾讯混元 API Key 后，即可将这餐照片转换为插画、黏土或漫画风格。',
      confirmText: '去设置',
      confirmColor: '#E85D56',
      success: (res) => {
        if (res.confirm) wx.navigateTo({ url: '/pages/settings/index' })
      }
    })
  },

  retryStylization() {
    const { record } = this.data
    if (!record) return
    if (!processingService.canStylize()) {
      this.guideConfigureApiKey()
      return
    }
    if (!processingService.retryStylization(this.recordId, record.style)) return
    this.setData({ showOriginal: false })
    this.refresh()
    wx.showToast({ title: `正在生成${record.style}风`, icon: 'none' })
  },

  promptStyleRetry() {
    const { record } = this.data
    if (!record) return
    if (record.isSample) {
      wx.showToast({ title: '换成自己的照片后即可生成画风', icon: 'none' })
      return
    }
    if (!processingService.canStylize()) {
      this.guideConfigureApiKey()
      return
    }
    const styles = mealService.STYLE_OPTIONS
    const hasStylized = record.stylizationTask.status === 'completed'
    wx.showActionSheet({
      itemList: styles.map((name) => (
        name === record.style && hasStylized ? `${name}风格（重绘当前）` : `生成${name}风格`
      )),
      success: (result) => {
        const chosen = styles[result.tapIndex]
        if (!chosen) return
        if (!processingService.retryStylization(this.recordId, chosen)) return
        this.setData({ showOriginal: false })
        this.refresh()
        wx.showToast({ title: `正在生成${chosen}风格`, icon: 'none' })
      }
    })
  },

  confirmReplacement() {
    const { record } = this.data
    const hasNote = record && !record.isSample && (record.note || record.mood)
    const willStylize = processingService.canStylize()
    wx.showModal({
      title: '替换这餐的照片？',
      content: hasNote
        ? (willStylize ? '替换后将用新照片重新生成风格图，你写下的小记与心情印章会保留。' : '替换后将用新照片替换当前原图，你写下的小记与心情印章会保留。')
        : (willStylize ? '替换后，当前照片与风格图会被新照片重新生成的结果取代。' : '替换后将用新照片覆盖当前照片。'),
      confirmText: '继续替换',
      confirmColor: '#E85D56',
      success: (result) => result.confirm && this.chooseReplacement()
    })
  },

  chooseReplacement() {
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success: (result) => {
        wx.chooseImage({
          count: 1,
          sizeType: ['compressed'],
          sourceType: result.tapIndex === 0 ? ['camera'] : ['album'],
          success: (imageResult) => this.replaceImage(imageResult.tempFilePaths[0])
        })
      }
    })
  },

  async replaceImage(tempFilePath) {
    const previous = this.data.record
    wx.showLoading({ title: '正在替换', mask: true })
    let savedImage = null
    try {
      savedImage = await imageStorage.saveSelectedImage(tempFilePath)
      const result = processingService.createRecord({
        dateKey: previous.dateKey,
        slotKey: previous.slotKey,
        style: previous.isSample ? undefined : previous.style,
        ...savedImage
      })
      this.recordId = result.record.id
      await imageStorage.removeRecordFiles(result.replacedRecord)
      this.setData({ showOriginal: false })
      this.refresh()
      wx.showToast({
        title: processingService.canStylize() ? '已替换，正在生成' : '照片已替换',
        icon: 'none'
      })
    } catch (error) {
      if (savedImage) await imageStorage.removeSavedFile(savedImage.imagePath, savedImage.imageManaged)
      wx.showToast({ title: '照片替换失败，请重试', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  deleteRecord() {
    wx.showModal({
      title: '删除这餐？',
      content: '这餐的照片、风格图、印章与小记都会被删除。',
      confirmColor: '#E25850',
      success: (result) => {
        if (!result.confirm) return
        const record = processingService.deleteRecord(this.recordId)
        imageStorage.removeRecordFiles(record)
        wx.navigateBack()
      }
    })
  },

  onShareAppMessage() {
    const { record, slotLabel, dateLabel } = this.data
    return {
      title: record && (record.title || record.note)
        ? `${dateLabel}的${slotLabel}：${record.title || record.note}`
        : `${dateLabel}的${slotLabel}食光回忆`,
      path: '/pages/home/index',
      imageUrl: this.currentImageSource() || undefined
    }
  }
})
