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

function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function mergeSections(dictionary, ...sources) {
  const values = {}
  sources.forEach((sections) => {
    ;(sections || []).forEach((business) => {
      ;(business.fields || []).forEach((field) => {
        const key = `${business.id}:${field.id}`
        values[key] = values[key] || {}
        if (hasValue(field.today)) values[key].today = field.today
        if (hasValue(field.month)) values[key].month = field.month
      })
    })
  })
  const source = normalizeDictionary(dictionary).map((business) => ({
    id: business.id,
    fields: business.fields.map((field) => ({ id: field.id, ...(values[`${business.id}:${field.id}`] || {}) }))
  }))
  return buildSections(dictionary, source)
}

function hasDraft(date) {
  const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
  return Array.isArray(drafts[date]) && drafts[date].some((business) =>
    (business.fields || []).some((field) => hasValue(field.today) || hasValue(field.month))
  )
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
    saveState: 'save',
    saveLabel: '保存',
    revision: 0,
    dictionaryOpen: false,
    editingDictionary: [],
    newBusinessName: '',
    dictionaryEffectiveFrom: todayValue()
  },

  onLoad() {
    const latestDictionary = normalizeDictionary(wx.getStorageSync(DICTIONARY_KEY) || DEFAULT_DICTIONARY)
    this.setData({ latestDictionary })
    if (hasDraft(this.data.date)) this.scheduleAutoSave()
    this.loadLatestDictionary()
  },

  onHide() {
    this.flushAutoSave()
  },

  onUnload() {
    this.flushAutoSave()
  },

  onDateChange(event) {
    const date = event.detail.value
    this.setData({ date, summary: '', saveState: 'save', saveLabel: '保存' })
    this.setActiveDictionary(this.data.latestDictionary, date)
    this.loadSavedReport(date)
  },

  setActiveDictionary(dictionary, date, saveLocal = false) {
    const normalized = normalizeDictionary(dictionary)
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    const sections = mergeSections(normalized, drafts[date] || [])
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
        this.loadSavedReport(this.data.date)
      },
      fail: () => this.loadSavedReport(this.data.date)
    })
  },

  loadSavedReport(date) {
    wx.request({
      url: `${API_BASE_URL}/api/reports?date=${date}`,
      success: (response) => {
        const report = response.data && response.data.item
        if (!report || this.data.date !== date) return
        const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
        const sections = mergeSections(this.data.latestDictionary, report.sections, drafts[date] || [])
        const draftPending = hasDraft(date)
        const isSaving = this.data.submitting
        this.setData({
          sections,
          summary: draftPending ? '' : report.summary,
          totalToday: draftPending ? '0' : report.totals.today,
          totalMonth: draftPending ? '0' : report.totals.month,
          saveState: isSaving ? 'saving' : (draftPending ? 'save' : 'saved'),
          saveLabel: isSaving ? '保存中' : (draftPending ? '保存' : '已保存')
        })
        if (draftPending) this.scheduleAutoSave()
      }
    })
  },

  scheduleAutoSave() {
    if (this.autoSaveTimer) clearTimeout(this.autoSaveTimer)
    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = null
      this.saveReport()
    }, 1500)
  },

  flushAutoSave() {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer)
      this.autoSaveTimer = null
    }
    if (this.data.saveState === 'save') this.saveReport()
  },

  saveDraft(sections) {
    const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
    drafts[this.data.date] = sections
    wx.setStorageSync(DRAFTS_KEY, drafts)
  },

  refreshSections(sections) {
    const refreshed = buildSections(this.data.dictionary, sections)
    const isSaving = this.data.saveState === 'saving'
    this.setData({
      sections: refreshed,
      summary: '',
      saveState: isSaving ? 'saving' : 'save',
      saveLabel: isSaving ? '保存中' : '保存',
      revision: this.data.revision + 1
    })
    this.saveDraft(refreshed)
    this.scheduleAutoSave()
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
    if (this.data.submitting) return
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer)
      this.autoSaveTimer = null
    }
    const savingDate = this.data.date
    const savingRevision = this.data.revision
    const savingSections = deepClone(this.data.sections)
    const generated = createSummary(savingDate, savingSections)
    const payload = {
      date: savingDate,
      sections: savingSections,
      dictionarySnapshot: this.data.dictionary,
      summary: generated.text,
      totals: generated.totals
    }
    this.setData({
      submitting: true,
      saveState: 'saving',
      saveLabel: '保存中',
      summary: '',
      totalToday: '0',
      totalMonth: '0'
    })
    wx.request({
      url: `${API_BASE_URL}/api/reports`,
      method: 'POST',
      data: payload,
      success: (response) => {
        const report = response.data && response.data.item
        if (response.statusCode < 200 || response.statusCode >= 300 || !report) {
          if (this.data.date === savingDate) this.setData({ saveState: 'save', saveLabel: '保存' })
          return wx.showToast({ title: '保存失败，请重试', icon: 'none' })
        }
        const drafts = wx.getStorageSync(DRAFTS_KEY) || {}
        const changedWhileSaving = this.data.date === savingDate && this.data.revision !== savingRevision
        if (!changedWhileSaving) {
          delete drafts[savingDate]
          wx.setStorageSync(DRAFTS_KEY, drafts)
        }
        if (this.data.date !== savingDate) return
        if (changedWhileSaving) {
          this.setData({ saveState: 'save', saveLabel: '保存' })
          this.scheduleAutoSave()
          return
        }
        this.setData({
          sections: mergeSections(this.data.dictionary, report.sections),
          summary: '',
          totalToday: '0',
          totalMonth: '0',
          saveState: 'saved',
          saveLabel: '已保存'
        })
      },
      fail: () => {
        if (this.data.date === savingDate) this.setData({ saveState: 'save', saveLabel: '保存' })
        wx.showToast({ title: '保存失败，请检查网络', icon: 'none' })
      },
      complete: () => this.setData({ submitting: false })
    })
  }
})
