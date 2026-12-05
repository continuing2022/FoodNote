const diaryService = require('./services/diary-service')

App({
  onShow() {
    diaryService.flushDeleteQueue()
  },

  onPageNotFound() {
    wx.reLaunch({ url: '/pages/home/index' })
  },

  globalData: {
    appName: '食光日记',
    pendingCalendarDateKey: ''
  }
})
