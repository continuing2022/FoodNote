const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const diaryService = require('../../services/diary-service')
const { displayDate } = require('../../utils/date')

const SLOT_LABELS = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  lateNight: '夜宵'
}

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
    noteEditing: false,
    titleDraft: '',
    noteDraft: '',
    maxTitleLength: mealService.MAX_TITLE_LENGTH,
    maxNoteLength: mealService.MAX_NOTE_LENGTH,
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
  },

  onUnload() {
    if (this.data.noteEditing && !this.noteSave) {
      const patch = { title: this.data.titleDraft, note: this.data.noteDraft }
      diaryService.saveText(this.recordId, patch).catch((error) => diaryService.showSaveError(error, 'text'))
    }
  },

  async navigateBack() {
    if (this.data.noteEditing && !(await this.commitNote(false))) return
    wx.navigateBack()
  },

  refresh() {
    const record = mealService.getRecordById(this.recordId)
    if (!record) return wx.navigateBack()
    const sceneSet = new Set(record.sceneTags || [])
    const foodSet = new Set(record.foodTags || [])

    const nextData = {
      record,
      moodMeta: mealService.getMoodMeta(record.mood),
      dateLabel: displayDate(record.dateKey),
      timeText: formatRecordTime(record.createdAt),
      slotLabel: SLOT_LABELS[record.slotKey] || '餐食详情',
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
    return this.data.record?.imagePath || ''
  },

  onToggleFavorite() {
    if (!this.data.record) return
    const updated = mealService.toggleFavorite(this.recordId)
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
    mealService.updateRecord(this.recordId, { mood: nextMood })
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
    mealService.updateRecord(this.recordId, { sceneTags: Array.from(set) })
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
    mealService.updateRecord(this.recordId, { foodTags: Array.from(set) })
    this.refresh()
  },

  previewHeroImage() {
    const image = this.currentImageSource()
    if (image) wx.previewImage({ current: image, urls: [image] })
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
    if (this.noteSave) return this.noteSave
    const patch = { title: this.data.titleDraft, note: this.data.noteDraft }
    wx.showLoading({ title: '内容审核中', mask: true })
    this.noteSave = (async () => {
      try {
        await diaryService.saveText(this.recordId, patch)
        this.setData({ noteEditing: false })
        this.refresh()
        wx.hideLoading()
        if (showToast) wx.showToast({ title: '小记已保存 ♡', icon: 'none' })
        return true
      } catch (error) {
        wx.hideLoading()
        diaryService.showSaveError(error, 'text')
        return false
      } finally {
        this.noteSave = null
      }
    })()
    return this.noteSave
  },

  saveNote() {
    return this.commitNote()
  },

  onNoteBlur(event) {
    if (event && event.detail && typeof event.detail.value === 'string') {
      this.setData({ noteDraft: event.detail.value.slice(0, mealService.MAX_NOTE_LENGTH) })
    }
  },

  confirmReplacement() {
    if (!this.data.record || this.savingPhoto) return
    wx.showModal({
      title: '替换这餐的照片？',
      content: '新照片通过审核后将替换当前照片，小记与印章会保留。',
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
    if (!previous || this.savingPhoto) return
    this.savingPhoto = true
    wx.showLoading({ title: '照片审核中', mask: true })
    try {
      const record = await diaryService.savePhoto({
        dateKey: previous.dateKey, slotKey: previous.slotKey,
        expectedId: previous.id, tempFilePath
      })
      this.recordId = record.id
      this.refresh()
      wx.hideLoading()
      wx.showToast({ title: '照片已替换', icon: 'none' })
    } catch (error) {
      wx.hideLoading()
      diaryService.showSaveError(error, 'photo')
    } finally {
      this.savingPhoto = false
    }
  },

  deleteRecord() {
    wx.showModal({
      title: '删除这餐？',
      content: '这餐的照片、印章与小记都会被删除。',
      confirmColor: '#E25850',
      success: (result) => {
        if (!result.confirm) return
        const record = diaryService.deleteRecord(this.recordId)
        imageStorage.removeRecordFiles(record)
        wx.navigateBack()
      }
    })
  },

  onShareAppMessage() {
    return { title: '食光日记', path: '/pages/home/index', imageUrl: '/assets/meal-lunch.png' }
  }
})
