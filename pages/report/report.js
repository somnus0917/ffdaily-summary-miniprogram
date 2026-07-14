const { API_BASE_URL } = require('../../utils/config')
const { DEFAULT_DICTIONARY, buildSections, createId, createSummary, formatNumber, normalizeDictionary } = require('../../utils/report')

const DICTIONARY_KEY = 'sales-dictionary-v3'
const DRAFTS_KEY = 'sales-report-drafts-v3'

function reportDate() {
  const value = new Date()
  value.setDate(value.getDate() - 1)
  const pad = (number) => String(number).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value))
}

Page({
  data: {
    date: reportDate(),
    dictionary: DEFAULT_DICTIONARY,
    sections: buildSections(DEFAULT_DICTIONARY),
    summary: '',
    totalToday: '0',
    totalMonth: '0',
    submitting: false,
    dictionaryOpen: false,
    editingDictionary: []
  },

  onLoad() {
    const localDictionary = wx.getStorageSync(DICTIONARY_KEY) || DEFAULT_DICTIONARY
    this.setDictionary(localDictionary, false)
    this.loadRemoteDictionary()
  },

  onDateChange(event) {
    const date = event.detail.value
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    this.setData({ date, sections: buildSections(this.data.dictionary, drafts[date] || []), summary: '' })
  },

  setDictionary(dictionary, saveLocal = true) {
    const normalized = normalizeDictionary(dictionary)
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    const draft = drafts[this.data.date] || this.data.sections || []
    const sections = buildSections(normalized, draft)
    this.setData({ dictionary: normalized, sections, summary: '' })
    if (saveLocal) wx.setStorageSync(DICTIONARY_KEY, normalized)
  },

  loadRemoteDictionary() {
    wx.request({
      url: `${API_BASE_URL}/api/settings/dictionary`,
      success: (response) => {
        if (response.data && Array.isArray(response.data.dictionary) && response.data.dictionary.length) {
          this.setDictionary(response.data.dictionary)
        }
      }
    })
  },

  saveDraft(sections) {
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    drafts[this.data.date] = sections
    wx.setStorageSync(DRAFTS_KEY, drafts)
  },

  refreshSections(sections) {
    const refreshed = buildSections(this.data.dictionary, sections)
    this.setData({ sections: refreshed, summary: '' })
    this.saveDraft(refreshed)
  },

  onAmountInput(event) {
    const { business, field, type } = event.currentTarget.dataset
    const sections = deepClone(this.data.sections)
    sections[business].fields[field][type] = event.detail.value
    this.refreshSections(sections)
  },

  normalizeAmount(event) {
    const { business, field, type } = event.currentTarget.dataset
    const sections = deepClone(this.data.sections)
    const value = sections[business].fields[field][type]
    sections[business].fields[field][type] = value === '' ? '' : formatNumber(value)
    this.refreshSections(sections)
  },

  openDictionary() {
    this.setData({ dictionaryOpen: true, editingDictionary: deepClone(this.data.dictionary) })
  },

  closeDictionary() {
    this.setData({ dictionaryOpen: false })
  },

  noop() {},

  onDictionaryNameInput(event) {
    const { business, field } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    dictionary[business].fields[field].name = event.detail.value
    this.setData({ editingDictionary: dictionary })
  },

  addField(event) {
    const { business } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    dictionary[business].fields.push({ id: createId(), name: '' })
    this.setData({ editingDictionary: dictionary })
  },

  deleteField(event) {
    const { business, field } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    dictionary[business].fields.splice(field, 1)
    this.setData({ editingDictionary: dictionary })
  },

  saveDictionary() {
    const dictionary = deepClone(this.data.editingDictionary)
    const invalid = dictionary.some((business) => business.fields.some((field) => !String(field.name || '').trim()))
    if (invalid) {
      wx.showToast({ title: '请填写新增字段的名称', icon: 'none' })
      return
    }
    const normalized = normalizeDictionary(dictionary)
    this.setDictionary(normalized)
    this.setData({ dictionaryOpen: false })
    wx.request({
      url: `${API_BASE_URL}/api/settings/dictionary`,
      method: 'PUT',
      data: { dictionary: normalized },
      fail: () => wx.showToast({ title: '已保存到本机，服务器同步失败', icon: 'none' })
    })
    wx.showToast({ title: '字段已保存' })
  },

  generate() {
    const summary = createSummary(this.data.date, this.data.sections)
    this.setData({ summary: summary.text, totalToday: summary.totals.today, totalMonth: summary.totals.month })
  },

  copySummary() {
    if (!this.data.summary) this.generate()
    const text = this.data.summary || createSummary(this.data.date, this.data.sections).text
    wx.setClipboardData({ data: text, success: () => wx.showToast({ title: '已复制，可粘贴到总部群', icon: 'none' }) })
  },

  saveReport() {
    if (!this.data.summary) this.generate()
    if (this.data.submitting) return
    this.setData({ submitting: true })
    wx.request({
      url: `${API_BASE_URL}/api/reports`,
      method: 'POST',
      data: { date: this.data.date, sections: this.data.sections, summary: this.data.summary, totals: { today: this.data.totalToday, month: this.data.totalMonth } },
      success: () => wx.showToast({ title: '日报已保存' }),
      fail: () => wx.showToast({ title: '保存失败，请检查网络', icon: 'none' }),
      complete: () => this.setData({ submitting: false })
    })
  }
})
