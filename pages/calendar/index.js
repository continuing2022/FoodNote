const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')
const { fromDateKey, toDateKey } = require('../../utils/date')
const { getNavigationMetrics, syncTabPage } = require('../../utils/navigation')

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六']

const FILTER_OPTIONS = [
  { key: 'all', label: '全部日期' },
  { key: 'favorite', label: '♥ 含偏爱餐' },
  { key: 'noted', label: '✍️ 含小记' },
  { key: 'homemade', label: '🍳 自己做' }
]

const SLOT_PRESENTATION = {
  breakfast: { icon: '☀', accent: 'sunrise' },
  lunch: { icon: '♨', accent: 'lunch' },
  dinner: { icon: '♡', accent: 'dinner' },
  lateNight: { icon: '☆', accent: 'late-night' }
}

function monthKeyFrom(dateKey) {
  return dateKey.slice(0, 7)
}

function monthDate(monthKey) {
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(year, month - 1, 1)
}

function shiftMonth(monthKey, offset) {
  const date = monthDate(monthKey)
  date.setMonth(date.getMonth() + offset)
  return toDateKey(date).slice(0, 7)
}

function monthLabel(monthKey) {
  const date = monthDate(monthKey)
  return `${date.getFullYear()}年${date.getMonth() + 1}月`
}

function buildMonthGrid(monthKey, todayKey, selectedDateKey, recordedSet, highlightSelected, dayMetaMap = new Map()) {
  const [year, month] = monthKey.split('-').map(Number)
  const firstDay = new Date(year, month - 1, 1)
  const leadingBlanks = firstDay.getDay()
  const totalDays = new Date(year, month, 0).getDate()
  const cells = []

  for (let i = 0; i < leadingBlanks; i += 1) {
    cells.push({ key: `blank-${i}`, empty: true })
  }

  for (let day = 1; day <= totalDays; day += 1) {
    const dayStr = String(day).padStart(2, '0')
    const dateKey = `${monthKey}-${dayStr}`
    const dayInfo = dayMetaMap.get(dateKey) || { count: 0, moodEmoji: '' }
    cells.push({
      key: dateKey,
      empty: false,
      day,
      dateKey,
      hasRecords: recordedSet.has(dateKey),
      mealCount: Math.min(4, dayInfo.count || (recordedSet.has(dateKey) ? 1 : 0)),
      moodEmoji: dayInfo.moodEmoji || '',
      isToday: dateKey === todayKey,
      isSelected: Boolean(highlightSelected && dateKey === selectedDateKey),
      isFuture: dateKey > todayKey
    })
  }

  return cells
}

function dayPresentation(dateKey) {
  const date = fromDateKey(dateKey)
  const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
  return { dateTitle: `${date.getMonth() + 1}月${date.getDate()}日`, weekdayLabel: weekdays[date.getDay()] }
}

function memoryNote(recordedMeals) {
  if (recordedMeals >= 4) return '这一天的四餐食光已圆满收藏 ♡'
  if (recordedMeals === 3) return '一日三餐，认真吃饭也认真生活'
  if (recordedMeals === 2) return '生活的小确幸藏在一餐一饭里 ♡'
  return '这一餐的味道，也值得被温柔记住 ♡'
}

function decorateSlot(slot) {
  const moodMeta = slot.record ? mealService.getMoodMeta(slot.record.mood) : null
  return {
    ...slot,
    ...SLOT_PRESENTATION[slot.key],
    moodEmoji: moodMeta ? moodMeta.emoji : '',
    imageSource: slot.record ? (slot.record.stylizedImage || slot.record.imagePath) : ''
  }
}

function calendarDay(dateKey, highlightedDateKey) {
  const slots = mealService.getSlots(dateKey).map(decorateSlot)
  const records = slots.map((s) => s.record).filter(Boolean)
  const recordedMeals = records.length
  const dailyLog = mealService.getDailyLog(dateKey)
  return {
    dateKey,
    ...dayPresentation(dateKey),
    slots,
    records,
    recordedMeals,
    hydrationCups: dailyLog.totalCups,
    hasRecords: recordedMeals > 0,
    hasFavorite: records.some((r) => Boolean(r.favorite)),
    hasNote: records.some((r) => Boolean(r.note && r.note.trim())),
    hasHomemade: records.some((r) => Array.isArray(r.sceneTags) && r.sceneTags.includes('homemade')),
    isSelected: dateKey === highlightedDateKey,
    note: memoryNote(recordedMeals)
  }
}

Page({
  data: {
    tabEntering: false,
    statusBarHeight: 20,
    navigationBarHeight: 44,
    navigationTotalHeight: 64,
    navigationRightInset: 109,
    weekdayHeaders: WEEKDAY_HEADERS,
    filterOptions: FILTER_OPTIONS,
    activeFilter: 'all',
    showMonthGrid: true,
    monthCells: [],
    monthRecordedDays: 0,
    monthMealCount: 0,
    monthFavoriteCount: 0,
    todayKey: '',
    currentMonthKey: '',
    selectedDateKey: '',
    selectedMonthKey: '',
    monthLabel: '',
    canGoNextMonth: false,
    days: [],
    showEmptyState: false
  },

  onLoad(query = {}) {
    this.setData(getNavigationMetrics(wx))

    const todayKey = toDateKey(new Date())
    const requestedDateKey = query.dateKey && query.dateKey <= todayKey ? query.dateKey : todayKey
    this.selectedDateKey = requestedDateKey
    this.selectedMonthKey = monthKeyFrom(requestedDateKey)
    this.includeSelectedDate = Boolean(query.dateKey)
  },

  onShow() {
    const tabEntering = syncTabPage(this, 1)
    const app = getApp()
    const pendingDateKey = app.globalData.pendingCalendarDateKey
    const todayKey = toDateKey(new Date())
    if (pendingDateKey && pendingDateKey <= todayKey) {
      this.selectedDateKey = pendingDateKey
      this.selectedMonthKey = monthKeyFrom(pendingDateKey)
      this.includeSelectedDate = true
      this.setData({ activeFilter: 'all' })
    }
    app.globalData.pendingCalendarDateKey = ''
    this.refresh(tabEntering)
    if (pendingDateKey === this.selectedDateKey) this.scrollToSelectedDay()
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = processingService.watchPending(() => this.refresh())
  },

  onHide() {
    if (this.data.tabEntering) this.setData({ tabEntering: false })
    if (this.stopProcessingWatch) this.stopProcessingWatch()
    this.stopProcessingWatch = null
  },

  refresh(tabEntering = this.data.tabEntering) {
    const todayKey = toDateKey(new Date())
    const currentMonthKey = monthKeyFrom(todayKey)
    const selectedMonthKey = this.selectedMonthKey && this.selectedMonthKey <= currentMonthKey ? this.selectedMonthKey : currentMonthKey
    const selectedDateKey = this.selectedDateKey && this.selectedDateKey <= todayKey ? this.selectedDateKey : todayKey

    mealService.finishPendingRecords()
    const allMonthRecords = mealService.getAllRecords().filter(
      (rec) => rec.dateKey <= todayKey && monthKeyFrom(rec.dateKey) === selectedMonthKey
    )

    const dayMetaMap = new Map()
    allMonthRecords.forEach((rec) => {
      const prev = dayMetaMap.get(rec.dateKey) || { count: 0, moodEmoji: '' }
      prev.count += 1
      if (!prev.moodEmoji && rec.mood) {
        const meta = mealService.getMoodMeta(rec.mood)
        if (meta) prev.moodEmoji = meta.emoji
      }
      dayMetaMap.set(rec.dateKey, prev)
    })

    const monthRecordedDates = [...new Set(allMonthRecords.map((r) => r.dateKey))].sort().reverse()
    const recordedSet = new Set(monthRecordedDates)
    const dateKeys = monthRecordedDates.slice()

    if (this.includeSelectedDate && monthKeyFrom(selectedDateKey) === selectedMonthKey && !dateKeys.includes(selectedDateKey)) {
      dateKeys.push(selectedDateKey)
    }

    dateKeys.sort().reverse()
    const highlightedKey = this.includeSelectedDate ? selectedDateKey : ''
    const allDays = dateKeys.map((dateKey) => calendarDay(dateKey, highlightedKey))

    const activeFilter = this.data.activeFilter || 'all'
    const days = allDays.filter((day) => {
      if (day.isSelected && this.includeSelectedDate && activeFilter === 'all') return true
      if (activeFilter === 'favorite') return day.hasFavorite
      if (activeFilter === 'noted') return day.hasNote
      if (activeFilter === 'homemade') return day.hasHomemade
      return true
    })

    const monthCells = buildMonthGrid(selectedMonthKey, todayKey, selectedDateKey, recordedSet, this.includeSelectedDate, dayMetaMap)

    this.selectedDateKey = selectedDateKey
    this.selectedMonthKey = selectedMonthKey
    this.setData({
      tabEntering,
      todayKey,
      currentMonthKey,
      selectedDateKey,
      selectedMonthKey,
      monthLabel: monthLabel(selectedMonthKey),
      canGoNextMonth: selectedMonthKey < currentMonthKey,
      monthCells,
      monthRecordedDays: recordedSet.size,
      monthMealCount: allMonthRecords.length,
      monthFavoriteCount: allMonthRecords.filter((r) => Boolean(r.favorite)).length,
      days,
      showEmptyState: days.length === 0
    })
  },

  switchDayFilter(event) {
    const { filter } = event.currentTarget.dataset
    if (!filter || filter === this.data.activeFilter) return
    this.setData({ activeFilter: filter })
    this.refresh()
  },

  resetDayFilter() {
    this.setData({ activeFilter: 'all' })
    this.refresh()
    this.scrollToSelectedDay()
  },

  scrollToSelectedDay() {
    if (!wx.pageScrollTo) return
    wx.nextTick(() => wx.pageScrollTo({ selector: '.day-card-selected', offsetTop: -16 }))
  },

  toggleMonthGrid() {
    this.setData({ showMonthGrid: !this.data.showMonthGrid })
  },

  selectGridDay(event) {
    const { dateKey, future } = event.currentTarget.dataset
    if (!dateKey || future) return
    this.selectDate(dateKey)
  },

  selectDate(dateKey) {
    if (!dateKey || dateKey > this.data.todayKey) return
    this.selectedDateKey = dateKey
    this.selectedMonthKey = monthKeyFrom(dateKey)
    this.includeSelectedDate = true
    this.setData({ activeFilter: 'all' })
    this.refresh()
  },

  setMonth(monthKey) {
    const todayKey = toDateKey(new Date())
    const currentMonthKey = monthKeyFrom(todayKey)
    const nextMonthKey = monthKey > currentMonthKey ? currentMonthKey : monthKey
    this.selectedMonthKey = nextMonthKey
    this.selectedDateKey = nextMonthKey === currentMonthKey ? todayKey : `${nextMonthKey}-01`
    this.includeSelectedDate = false
    this.refresh()
  },

  jumpToCurrentMonth() {
    this.setMonth(monthKeyFrom(toDateKey(new Date())))
  },

  chooseMonth(event) {
    this.setMonth(monthKeyFrom(event.detail.value))
  },

  showPreviousMonth() {
    this.setMonth(shiftMonth(this.selectedMonthKey, -1))
  },

  showNextMonth() {
    if (!this.data.canGoNextMonth) return
    this.setMonth(shiftMonth(this.selectedMonthKey, 1))
  },

  chooseDate(event) {
    this.selectDate(event.detail.value)
  },

  chooseSource(event) {
    const { slot, id, dateKey } = event.currentTarget.dataset
    if (id) return this.openRecord(id)
    wx.showActionSheet({
      itemList: ['拍照', '从相册选择'],
      success: (result) => {
        wx.chooseImage({
          count: 1,
          sizeType: ['compressed'],
          sourceType: result.tapIndex === 0 ? ['camera'] : ['album'],
          success: (imageResult) => this.saveImage(slot, dateKey, imageResult.tempFilePaths[0])
        })
      }
    })
  },

  async saveImage(slot, dateKey, tempFilePath) {
    wx.showLoading({ title: '正在保存', mask: true })
    let savedImage = null
    try {
      savedImage = await imageStorage.saveSelectedImage(tempFilePath)
      const result = processingService.createRecord({ dateKey, slotKey: slot.key, ...savedImage })
      await imageStorage.removeRecordFiles(result.replacedRecord)
      this.selectedDateKey = dateKey
      this.selectedMonthKey = monthKeyFrom(dateKey)
      this.includeSelectedDate = true
      this.refresh()
      wx.showToast({
        title: processingService.canStylize() ? '补记成功，正在生成' : '补记成功，原图已保存',
        icon: 'none'
      })
    } catch (error) {
      if (savedImage) await imageStorage.removeSavedFile(savedImage.imagePath, savedImage.imageManaged)
      wx.showToast({ title: '照片保存失败，请重试', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  openRecord(recordId) {
    if (recordId) wx.navigateTo({ url: `/pages/detail/index?id=${recordId}` })
  },

  openRecap(event) {
    const { dateKey } = event.currentTarget.dataset
    if (dateKey) wx.navigateTo({ url: `/pages/recap/index?dateKey=${dateKey}` })
  },

  backToToday() {
    wx.switchTab({ url: '/pages/home/index' })
  }
})
