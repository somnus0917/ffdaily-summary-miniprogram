const { API_BASE_URL } = require('../../utils/config')
const { DEFAULT_DICTIONARY, buildSections, createId, createSummary, formatNumber, normalizeDictionary } = require('../../utils/report')

const DICTIONARY_KEY = 'sales-dictionary-v3'
const DICTIONARY_VERSIONS_KEY = 'sales-dictionary-versions-v1'
const DRAFTS_KEY = 'sales-report-drafts-v3'

function formatLocalDate(value) {
  const pad = (number) => String(number).padStart(2, '0')
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
}

function reportDate() {
  return formatLocalDate(new Date())
}

function todayValue() {
  return formatLocalDate(new Date())
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function localVersions() {
  const saved = wx.getStorageSync(DICTIONARY_VERSIONS_KEY)
  if (Array.isArray(saved) && saved.length) return saved
  return [{ effectiveFrom: '0000-01-01', dictionary: deepClone(DEFAULT_DICTIONARY) }]
}

function dictionaryForDate(date, versions) {
  const matched = versions.filter((item) => item && item.effectiveFrom <= date && Array.isArray(item.dictionary))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]
  return matched ? matched.dictionary : DEFAULT_DICTIONARY
}

Page({
  data: {
    date: reportDate(),
    dictionary: DEFAULT_DICTIONARY,
    latestDictionary: DEFAULT_DICTIONARY,
    sections: buildSections(DEFAULT_DICTIONARY),
    summary: '',
    totalToday: '0',
    totalMonth: '0',
    submitting: false,
    dictionaryOpen: false,
    editingDictionary: [],
    newBusinessName: '',
    dictionaryEffectiveFrom: todayValue()
  },

  onLoad() {
    const latestDictionary = normalizeDictionary(wx.getStorageSync(DICTIONARY_KEY) || DEFAULT_DICTIONARY)
    this.setData({ latestDictionary })
    this.loadLatestDictionary()
  },

  onDateChange(event) {
    const date = event.detail.value
    this.setData({ date, summary: '' })
    this.setActiveDictionary(this.data.latestDictionary, date)
  },

  setActiveDictionary(dictionary, date, saveLocal = false) {
    const normalized = normalizeDictionary(dictionary)
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    const sections = buildSections(normalized, drafts[date] || [])
    this.setData({ dictionary: normalized, sections, summary: '' })
    if (saveLocal) wx.setStorageSync(DICTIONARY_KEY, normalized)
  },

  loadLatestDictionary() {
    const date = this.data.date
    this.setActiveDictionary(this.data.latestDictionary, date)
    wx.request({
      url: `${API_BASE_URL}/api/settings/dictionary`,
      success: (response) => {
        if (response.data && Array.isArray(response.data.dictionary) && response.data.dictionary.length) {
          const latestDictionary = normalizeDictionary(response.data.dictionary)
          wx.setStorageSync(DICTIONARY_KEY, latestDictionary)
          this.setData({ latestDictionary })
          this.setActiveDictionary(latestDictionary, this.data.date)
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
    this.setData({ dictionaryOpen: true, editingDictionary: deepClone(this.data.latestDictionary), newBusinessName: '' })
  },

  closeDictionary() {
    this.setData({ dictionaryOpen: false })
  },

  noop() {},

  onBusinessNameInput(event) {
    const { business } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    dictionary[business].name = event.detail.value
    this.setData({ editingDictionary: dictionary })
  },

  onDictionaryNameInput(event) {
    const { business, field } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    dictionary[business].fields[field].name = event.detail.value
    this.setData({ editingDictionary: dictionary })
  },

  onNewBusinessInput(event) {
    this.setData({ newBusinessName: event.detail.value })
  },

  addBusiness() {
    const name = String(this.data.newBusinessName || '').trim()
    if (!name) return wx.showToast({ title: '请先填写业务名称', icon: 'none' })
    const dictionary = deepClone(this.data.editingDictionary)
    if (dictionary.some((business) => business.name === name)) return wx.showToast({ title: '该业务已存在', icon: 'none' })
    dictionary.push({ id: createId('business'), name, fields: [] })
    this.setData({ editingDictionary: dictionary, newBusinessName: '' })
  },

  deleteBusiness(event) {
    const { business } = event.currentTarget.dataset
    const dictionary = deepClone(this.data.editingDictionary)
    if (dictionary.length === 1) return wx.showToast({ title: '至少保留一个业务', icon: 'none' })
    dictionary.splice(business, 1)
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
    const invalid = dictionary.some((business) => !String(business.name || '').trim() || !business.fields.length || business.fields.some((field) => !String(field.name || '').trim()))
    if (invalid) return wx.showToast({ title: '每个业务至少保留一个已命名字段', icon: 'none' })

    const normalized = normalizeDictionary(dictionary)
    const effectiveFrom = todayValue()
    const previousDictionary = this.data.latestDictionary
    const versions = localVersions().filter((item) => item.effectiveFrom !== effectiveFrom)
    versions.push({ effectiveFrom, dictionary: normalized })
    wx.setStorageSync(DICTIONARY_VERSIONS_KEY, versions)
    wx.setStorageSync(DICTIONARY_KEY, normalized)
    this.setData({ latestDictionary: normalized, dictionaryOpen: false, dictionaryEffectiveFrom: effectiveFrom })
    this.setActiveDictionary(normalized, this.data.date)

    wx.request({
      url: `${API_BASE_URL}/api/settings/dictionary`,
      method: 'PUT',
      data: { dictionary: normalized, effectiveFrom, previousDictionary },
      fail: () => wx.showToast({ title: '已保存到本机，服务器同步失败', icon: 'none' })
    })
    wx.showToast({ title: this.data.date >= effectiveFrom ? '字段已保存' : `字段从${effectiveFrom}起生效`, icon: 'none' })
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
      data: { date: this.data.date, sections: this.data.sections, dictionarySnapshot: this.data.dictionary, summary: this.data.summary, totals: { today: this.data.totalToday, month: this.data.totalMonth } },
      success: () => wx.showToast({ title: '日报已保存' }),
      fail: () => wx.showToast({ title: '保存失败，请检查网络', icon: 'none' }),
      complete: () => this.setData({ submitting: false })
    })
  }
})
