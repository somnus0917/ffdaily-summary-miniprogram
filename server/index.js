const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const port = Number(process.env.PORT || 3000)
const dataDirectory = path.join(__dirname, '.data')
const dataFile = path.join(dataDirectory, 'reports.json')
const settingsFile = path.join(dataDirectory, 'settings.json')

function formatNumber(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0'
  return Number(number.toFixed(2)).toString()
}

function formatDate(date) {
  const parts = String(date || '').split('-')
  return parts.length === 3 ? `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日` : String(date || '')
}

function createSummary(date, sections, departmentName = '凡飞业务部') {
  const blocks = (sections || []).map((business) => {
    const fields = business.fields || []
    const totals = fields.reduce((sum, field) => ({
      today: sum.today + (Number(field.today) || 0),
      month: sum.month + (Number(field.month) || 0)
    }), { today: 0, month: 0 })
    const rows = fields.length
      ? fields.map((field) => `${field.name}：今日销售 ${formatNumber(field.today)} 万元｜本月销售 ${formatNumber(field.month)} 万元`).join('\n')
      : '暂未设置统计字段'
    return {
      text: `【${business.name}】\n${rows}\n${business.name}合计：今日销售 ${formatNumber(totals.today)} 万元｜本月销售 ${formatNumber(totals.month)} 万元`,
      totals
    }
  })
  const total = blocks.reduce((sum, business) => ({ today: sum.today + business.totals.today, month: sum.month + business.totals.month }), { today: 0, month: 0 })
  return {
    text: `${departmentName}销售汇总（${formatDate(date)}）\n\n${blocks.map((business) => business.text).join('\n\n')}\n\n${departmentName}销售合计\n今日总销售：${formatNumber(total.today)}万元\n本月累计销售：${formatNumber(total.month)}万元`,
    totals: { today: formatNumber(total.today), month: formatNumber(total.month) }
  }
}

function readReports() {
  try { return JSON.parse(fs.readFileSync(dataFile, 'utf8')) } catch { return [] }
}

function writeReports(reports) {
  fs.mkdirSync(dataDirectory, { recursive: true })
  fs.writeFileSync(dataFile, JSON.stringify(reports, null, 2))
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')) } catch { return {} }
}

function writeSettings(settings) {
  fs.mkdirSync(dataDirectory, { recursive: true })
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2))
}

function dictionaryForDate(settings, date) {
  const versions = Array.isArray(settings.dictionaryVersions) ? settings.dictionaryVersions : []
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '9999-12-31'
  const matched = versions.filter((item) => item && item.effectiveFrom <= targetDate && Array.isArray(item.dictionary))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]
  return matched ? matched.dictionary : (settings.dictionary || null)
}

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function isReport(value) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value.date) && Array.isArray(value.sections) &&
    value.totals && typeof value.summary === 'string' && value.summary.length > 0
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function mergeSections(previousSections = [], incomingSections = []) {
  const businesses = previousSections.map((business) => ({
    ...business,
    fields: (business.fields || []).map((field) => ({ ...field }))
  }))
  const businessIndex = new Map(businesses.map((business, index) => [business.id, index]))

  incomingSections.forEach((incomingBusiness) => {
    let index = businessIndex.get(incomingBusiness.id)
    if (index === undefined) {
      businesses.push({ ...incomingBusiness, fields: (incomingBusiness.fields || []).map((field) => ({ ...field })) })
      businessIndex.set(incomingBusiness.id, businesses.length - 1)
      return
    }
    const business = businesses[index]
    business.name = incomingBusiness.name || business.name
    const fieldIndex = new Map((business.fields || []).map((field, fieldPosition) => [field.id, fieldPosition]))
    ;(incomingBusiness.fields || []).forEach((incomingField) => {
      const fieldPosition = fieldIndex.get(incomingField.id)
      if (fieldPosition === undefined) {
        business.fields.push({ ...incomingField })
        return
      }
      const field = business.fields[fieldPosition]
      field.name = incomingField.name || field.name
      if (hasValue(incomingField.today)) field.today = incomingField.today
      if (hasValue(incomingField.month)) field.month = incomingField.month
    })
  })
  return businesses
}

function reportFromSections(date, sections) {
  const summary = createSummary(date, sections)
  return {
    sections,
    dictionarySnapshot: sections.map((business) => ({
      id: business.id,
      name: business.name,
      fields: (business.fields || []).map((field) => ({ id: field.id, name: field.name }))
    })),
    summary: summary.text,
    totals: summary.totals
  }
}

const server = http.createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ok: true })
  if (request.method === 'GET' && request.url.startsWith('/api/reports')) {
    const requestUrl = new URL(request.url, 'http://localhost')
    const reports = readReports()
    const date = requestUrl.searchParams.get('date')
    if (date) return send(response, 200, { item: reports.find((item) => item.date === date) || null })
    return send(response, 200, { items: reports.sort((a, b) => b.date.localeCompare(a.date)) })
  }
  if (request.method === 'GET' && request.url.startsWith('/api/settings/dictionary')) {
    const requestUrl = new URL(request.url, 'http://localhost')
    const settings = readSettings()
    return send(response, 200, { dictionary: dictionaryForDate(settings, requestUrl.searchParams.get('date')) })
  }
  if (request.method === 'PUT' && request.url === '/api/settings/dictionary') {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => {
      try {
        const payload = JSON.parse(raw)
        if (!Array.isArray(payload.dictionary) || !/^\d{4}-\d{2}-\d{2}$/.test(payload.effectiveFrom || '')) return send(response, 400, { error: '字段字典格式不正确' })
        const settings = readSettings()
        if (!Array.isArray(settings.dictionaryVersions) || !settings.dictionaryVersions.length) {
          settings.dictionaryVersions = [{ effectiveFrom: '0000-01-01', dictionary: settings.dictionary || payload.previousDictionary || [] }]
        }
        settings.dictionaryVersions = settings.dictionaryVersions.filter((item) => item.effectiveFrom !== payload.effectiveFrom)
        settings.dictionaryVersions.push({ effectiveFrom: payload.effectiveFrom, dictionary: payload.dictionary })
        settings.dictionaryVersions.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        settings.dictionary = payload.dictionary
        writeSettings(settings)
        return send(response, 200, { dictionary: settings.dictionary })
      } catch { return send(response, 400, { error: '请求内容不是有效 JSON' }) }
    })
    return
  }
  if (request.method === 'POST' && request.url === '/api/reports') {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => {
      try {
        const report = JSON.parse(raw)
        if (!isReport(report)) return send(response, 400, { error: '日报字段不完整' })
        const reports = readReports()
        const oldIndex = reports.findIndex((item) => item.date === report.date)
        const previous = oldIndex >= 0 ? reports[oldIndex] : null
        const merged = reportFromSections(report.date, mergeSections(previous ? previous.sections : [], report.sections))
        const record = { ...report, ...merged, id: previous ? previous.id : crypto.randomUUID(), savedAt: new Date().toISOString() }
        if (oldIndex >= 0) reports[oldIndex] = record
        else reports.push(record)
        writeReports(reports)
        return send(response, 201, { item: record })
      } catch { return send(response, 400, { error: '请求内容不是有效 JSON' }) }
    })
    return
  }
  send(response, 404, { error: 'Not found' })
})

server.listen(port, () => console.log(`Sales summary API listening on :${port}`))
