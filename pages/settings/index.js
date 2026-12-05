const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const diaryService = require('../../services/diary-service')

Page({
  data: { summary: { totalMeals: 0, totalDays: 0, noteCount: 0 } },

  onShow() {
    this.refresh()
  },

  refresh() {
    this.setData({ summary: mealService.getStorageSummary() })
  },

  showPrivacy() {
    const content = '餐食记录保存在本机。新增或替换照片、保存标题和小记时，相关内容会发送给微信进行内容安全审核。照片送审前会移除拍摄定位等元数据，服务端临时审核图片在审核结束或过期后清理。我们不会读取你的微信头像、昵称或手机号。'
    wx.showModal({
      title: '隐私与数据说明',
      content,
      showCancel: false,
      confirmText: '知道了'
    })
  },

  exportDiarySummary() {
    const text = mealService.formatExportText()
    if (!text) {
      wx.showToast({ title: '还没有可导出的食光记录', icon: 'none' })
      return
    }
    wx.setClipboardData({
      data: text,
      success: () => {
        wx.showToast({ title: '日记摘要已复制，可粘贴保存', icon: 'none' })
      }
    })
  },

  confirmClearAll() {
    const { totalMeals } = this.data.summary
    if (!totalMeals) {
      wx.showToast({ title: '当前没有记录需要清空', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清空全部食光记录？',
      content: `将永久删除全部 ${totalMeals} 餐记录、小记与照片，删除后无法恢复。建议先复制文字备份。`,
      confirmText: '确认清空',
      confirmColor: '#E8645C',
      success: async (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '正在清理', mask: true })
        try {
          const removed = diaryService.clearAllRecords()
          await imageStorage.removeManyRecordFiles(removed)
          this.refresh()
          wx.hideLoading()
          wx.showToast({ title: '已清空全部记录', icon: 'none' })
        } catch (error) {
          wx.hideLoading()
          wx.showToast({ title: '清理时遇到问题，请重试', icon: 'none' })
        }
      }
    })
  }
})
