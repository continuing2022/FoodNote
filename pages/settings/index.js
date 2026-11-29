const aiSettings = require('../../services/ai-settings')
const mealService = require('../../services/meal-service')
const imageStorage = require('../../services/image-storage')
const processingService = require('../../services/processing-service')

const STYLE_VISUALS = {
  '插画': 'illustration',
  '黏土': 'clay',
  '漫画': 'comic'
}

Page({
  data: {
    styles: mealService.STYLE_OPTIONS.map((name) => ({
      name,
      visual: STYLE_VISUALS[name] || 'illustration'
    })),
    selectedStyle: '',
    providers: aiSettings.AI_PROVIDERS,
    aiConfig: {
      provider: 'dashscope',
      providerLabel: '阿里千问（百炼）',
      providerShortLabel: '阿里千问',
      modelLabel: 'qwen-image-edit',
      maskedKey: '',
      enabled: false
    },
    selectedProviderMeta: aiSettings.AI_PROVIDERS[0],
    editingApiKey: false,
    apiKeyDraft: '',
    canStylize: false,
    summary: { totalMeals: 0, totalDays: 0, noteCount: 0 }
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const aiConfig = aiSettings.getAiConfig()
    const selectedProviderMeta = aiSettings.AI_PROVIDERS.find((item) => item.key === aiConfig.provider) || aiSettings.AI_PROVIDERS[0]
    this.setData({
      selectedStyle: mealService.getStylePreference(),
      aiConfig: {
        provider: aiConfig.provider,
        providerLabel: aiConfig.providerLabel,
        providerShortLabel: aiConfig.providerShortLabel,
        modelLabel: aiConfig.modelLabel,
        maskedKey: aiConfig.maskedKey,
        enabled: aiConfig.enabled
      },
      selectedProviderMeta,
      canStylize: processingService.canStylize(),
      summary: mealService.getStorageSummary()
    })
  },

  chooseStyle(event) {
    const { style } = event.currentTarget.dataset
    mealService.setStylePreference(style)
    this.setData({ selectedStyle: style })
    const suffix = this.data.canStylize ? '' : '（配置密钥后生效）'
    wx.showToast({ title: `默认使用${style}风格${suffix}`, icon: 'none' })
  },

  chooseProvider(event) {
    const { provider } = event.currentTarget.dataset
    if (!provider || provider === this.data.aiConfig.provider) return
    aiSettings.setAiProviderPreference(provider)
    this.refresh()
    if (this.data.aiConfig.enabled) {
      wx.showToast({ title: `已切换为${this.data.selectedProviderMeta.shortLabel}，请确认密钥匹配`, icon: 'none' })
    }
  },

  startEditApiKey() {
    this.setData({ editingApiKey: true, apiKeyDraft: '' })
  },

  cancelEditApiKey() {
    this.setData({ editingApiKey: false, apiKeyDraft: '' })
  },

  onApiKeyInput(event) {
    const value = String((event.detail && event.detail.value) || '')
    this.setData({ apiKeyDraft: value })
  },

  pasteFromClipboard() {
    wx.getClipboardData({
      success: (res) => {
        const text = String((res && res.data) || '').trim()
        if (!text) {
          wx.showToast({ title: '剪贴板为空', icon: 'none' })
          return
        }
        this.setData({ apiKeyDraft: text, editingApiKey: true })
        wx.showToast({ title: '已粘贴，点击下方保存生效', icon: 'none' })
      }
    })
  },

  saveApiKey() {
    try {
      const saved = aiSettings.saveAiConfig({
        provider: this.data.aiConfig.provider,
        apiKey: this.data.apiKeyDraft
      })
      this.setData({ editingApiKey: false, apiKeyDraft: '' })
      this.refresh()
      wx.showToast({ title: `已开启${saved.providerShortLabel}生图`, icon: 'none' })
    } catch (error) {
      wx.showToast({ title: error.message || '请输入有效的 API Key', icon: 'none' })
    }
  },

  confirmClearApiKey() {
    wx.showModal({
      title: '清除自定义 API Key？',
      content: '清除后将恢复为「原图直存模式」，新记录直接保存原始照片，已生成的历史风格图不受影响。',
      confirmText: '确认清除',
      confirmColor: '#E8645C',
      success: (res) => {
        if (!res.confirm) return
        aiSettings.clearAiConfig()
        this.setData({ editingApiKey: false, apiKeyDraft: '' })
        this.refresh()
        wx.showToast({ title: '已恢复原图模式', icon: 'none' })
      }
    })
  },

  showPrivacy() {
    const content = this.data.aiConfig.enabled
      ? '本小程序不会读取你的微信头像、昵称或手机号。你的自定义生图 API Key 仅保存在本机小程序空间，仅在发起风格图生成时经 HTTPS 请求头临时透传给生图转发服务，服务端内存用完即弃、绝不落库保存。上传原图会自动剥离 EXIF 拍摄定位信息，删除记录时同步清理云端图像。'
      : '当前处于原图直存模式：餐食照片、日期与小记全部保存在你手机本地的微信小程序空间，不会上传云端，也不会读取你的微信头像、昵称或手机号。'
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
          const removed = processingService.clearAllRecords()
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
