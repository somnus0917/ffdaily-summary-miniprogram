const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const port = Number(process.env.PORT || 3000)
const dataDirectory = path.join(__dirname, '.data')
const dataFile = path.join(dataDirectory, 'reports.json')
const settingsFile = path.join(dataDirectory, 'settings.json')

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

const server = http.createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') return send(response, 200, { ok: true })
  if (request.method === 'GET' && request.url === '/api/reports') {
    return send(response, 200, { items: readReports().sort((a, b) => b.date.localeCompare(a.date)) })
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
        const record = { ...report, id: crypto.randomUUID(), savedAt: new Date().toISOString() }
        const oldIndex = reports.findIndex((item) => item.date === record.date)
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
