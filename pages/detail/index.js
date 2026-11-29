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

Page({
  data: {
    record: null,
    dateLabel: '',
    slotLabel: '',
    statusBarHeight: 20,
    showOriginal: false,
    canStylize: false,
    noteEditing: false,
    noteDraft: '',
    maxNoteLength: mealService.MAX_NOTE_LENGTH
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
    if (this.data.noteEditing) {
      const trimmed = String(this.data.noteDraft || '').slice(0, mealService.MAX_NOTE_LENGTH)
      if (this.data.record && trimmed !== (this.data.record.note || '')) {
        processingService.updateNote(this.recordId, trimmed)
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
    const nextData = {
      record,
      canStylize: processingService.canStylize(),
      dateLabel: displayDate(record.dateKey),
      slotLabel: SLOT_LABELS[record.slotKey] || '餐食详情',
      showOriginal: hasStylized ? this.data.showOriginal : true
    }
    if (!this.data.noteEditing) {
      nextData.noteDraft = record.note || ''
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
          confirmColor: '#EF625E',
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
    this.setData({ noteEditing: true, noteDraft: currentNote })
  },

  onNoteInput(event) {
    const value = String((event.detail && event.detail.value) || '').slice(0, mealService.MAX_NOTE_LENGTH)
    this.setData({ noteDraft: value })
  },

  cancelNoteEdit() {
    const currentNote = (this.data.record && this.data.record.note) || ''
    this.setData({ noteEditing: false, noteDraft: currentNote })
  },

  commitNote(showToast = true) {
    const trimmed = String(this.data.noteDraft || '').slice(0, mealService.MAX_NOTE_LENGTH)
    const previous = (this.data.record && this.data.record.note) || ''
    processingService.updateNote(this.recordId, trimmed)
    this.setData({ noteEditing: false })
    this.refresh()
    if (showToast && trimmed !== previous) {
      wx.showToast({ title: '小记已保存', icon: 'none' })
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
      confirmColor: '#EF625E',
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
    processingService.retryStylization(this.recordId, record.style)
    this.setData({ showOriginal: false })
    this.refresh()
    wx.showToast({ title: `正在生成${record.style}风`, icon: 'none' })
  },

  promptStyleRetry() {
    const { record } = this.data
    if (!record) return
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
        processingService.retryStylization(this.recordId, chosen)
        this.setData({ showOriginal: false })
        this.refresh()
        wx.showToast({ title: `正在生成${chosen}风格`, icon: 'none' })
      }
    })
  },

  confirmReplacement() {
    const hasNote = Boolean(this.data.record && this.data.record.note)
    const willStylize = processingService.canStylize()
    wx.showModal({
      title: '替换这餐的照片？',
      content: hasNote
        ? (willStylize ? '替换后将用新照片重新生成风格图，你写下的小记会为你保留。' : '替换后将用新照片替换当前原图，你写下的小记会为你保留。')
        : (willStylize ? '替换后，当前照片与风格图会被新照片重新生成的结果取代。' : '替换后将用新照片覆盖当前照片。'),
      confirmText: '继续替换',
      confirmColor: '#EF625E',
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
        style: previous.style,
        note: previous.note || '',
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
      content: '这餐的照片、风格图与小记都会被删除。',
      confirmColor: '#E8645C',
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
      title: record && record.note ? `${dateLabel}的${slotLabel}：${record.note}` : `${dateLabel}的${slotLabel}食光回忆`,
      path: '/pages/home/index',
      imageUrl: this.currentImageSource() || undefined
    }
  }
})
