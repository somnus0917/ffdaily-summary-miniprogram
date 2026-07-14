const { API_BASE_URL } = require('../../utils/config')

Page({
  data: { reports: [], loading: false, noServer: false },

  onShow() { this.loadReports() },

  loadReports() {
    if (API_BASE_URL.includes('your-domain.example.com')) {
      this.setData({ noServer: true, reports: [] })
      return
    }
    this.setData({ loading: true, noServer: false })
    wx.request({
      url: `${API_BASE_URL}/api/reports`,
      success: (response) => this.setData({ reports: response.data.items || [] }),
      fail: () => wx.showToast({ title: '加载失败，请检查服务器', icon: 'none' }),
      complete: () => this.setData({ loading: false })
    })
  },

  copyReport(event) {
    const { summary } = event.currentTarget.dataset
    wx.setClipboardData({ data: summary, success: () => wx.showToast({ title: '汇总已复制' }) })
  }
})
