Component({
  data: {
    selected: -1,
    tabs: [
      { index: 0, pagePath: '/pages/home/index', text: '今天', icon: 'home' },
      { index: 1, pagePath: '/pages/calendar/index', text: '日历', icon: 'calendar' },
      { index: 2, pagePath: '/pages/discover/index', text: '食光集', icon: 'compass' }
    ]
  },

  methods: {
    switchTab(event) {
      const { index, path } = event.currentTarget.dataset
      if (Number(index) === this.data.selected) return
      wx.switchTab({ url: path })
    }
  }
})
