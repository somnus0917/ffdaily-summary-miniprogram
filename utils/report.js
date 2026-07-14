const DEFAULT_DICTIONARY = [
  {
    id: 'computer',
    name: '电脑业务',
    fields: [
      { id: 'pinduoduo', name: '拼多多' },
      { id: 'douyin-live', name: '抖音直播' },
      { id: 'miaosuda', name: '喵速达' },
      { id: 'tmall', name: '天猫优品/国际' },
      { id: 'distribution', name: '电脑分销' }
    ]
  },
  { id: 'gnc', name: 'GNC', fields: [{ id: 'sales', name: '销售' }] },
  { id: 'apple', name: '苹果', fields: [{ id: 'sales', name: 'Apple 销售' }] },
  {
    id: 'wuhan',
    name: '武汉芝华仕业务',
    fields: [
      { id: 'juran', name: '居然' },
      { id: 'redstar', name: '红星' },
      { id: 'ouyada', name: '欧亚达' }
    ]
  }
]

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function createId(prefix = 'field') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function formatNumber(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0'
  return Number(number.toFixed(2)).toString()
}

function formatDate(date) {
  const parts = String(date || '').split('-')
  if (parts.length === 3) return `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日`
  return String(date || '')
}

function normalizeDictionary(value) {
  if (!Array.isArray(value) || !value.length) return clone(DEFAULT_DICTIONARY)
  const businessIds = new Set()
  const dictionary = value.map((business, businessIndex) => {
    const id = String(business.id || `business-${businessIndex + 1}`)
    const name = String(business.name || '').trim()
    const fieldIds = new Set()
    const fields = Array.isArray(business.fields) ? business.fields.map((field, fieldIndex) => ({
      id: String(field.id || `field-${fieldIndex + 1}`),
      name: String(field.name || '').trim()
    })).filter((field) => {
      if (!field.name || fieldIds.has(field.id)) return false
      fieldIds.add(field.id)
      return true
    }) : []
    if (!name || businessIds.has(id)) return null
    businessIds.add(id)
    return { id, name, fields }
  }).filter(Boolean)
  return dictionary.length ? dictionary : clone(DEFAULT_DICTIONARY)
}

function fieldValueMap(sections) {
  const values = new Map()
  ;(sections || []).forEach((business) => {
    ;(business.fields || []).forEach((field) => {
      values.set(`${business.id}:${field.id}`, { today: field.today, month: field.month })
    })
  })
  return values
}

function buildSections(dictionary, previousSections = []) {
  const values = fieldValueMap(previousSections)
  return normalizeDictionary(dictionary).map((business) => {
    const fields = business.fields.map((field) => {
      const saved = values.get(`${business.id}:${field.id}`) || {}
      return { ...field, today: saved.today || '', month: saved.month || '' }
    })
    const totals = fields.reduce((sum, field) => ({
      today: sum.today + (Number(field.today) || 0),
      month: sum.month + (Number(field.month) || 0)
    }), { today: 0, month: 0 })
    return { ...business, fields, todayTotal: formatNumber(totals.today), monthTotal: formatNumber(totals.month) }
  })
}

function createSummary(date, sections, departmentName = '凡飞业务部') {
  const normalizedSections = buildSections(sections.map((section) => ({
    id: section.id,
    name: section.name,
    fields: section.fields
  })), sections)
  const blocks = normalizedSections.map((business) => {
    const rows = business.fields.length
      ? business.fields.map((field) => `${field.name}：今日销售 ${formatNumber(field.today)} 万元｜本月销售 ${formatNumber(field.month)} 万元`).join('\n')
      : '暂未设置统计字段'
    return `【${business.name}】\n${rows}\n${business.name}合计：今日销售 ${business.todayTotal} 万元｜本月销售 ${business.monthTotal} 万元`
  })
  const total = normalizedSections.reduce((sum, business) => ({
    today: sum.today + Number(business.todayTotal),
    month: sum.month + Number(business.monthTotal)
  }), { today: 0, month: 0 })
  const footer = `${departmentName}销售合计\n今日总销售：${formatNumber(total.today)}万元\n本月累计销售：${formatNumber(total.month)}万元`
  return {
    text: `${departmentName}销售汇总（${formatDate(date)}）\n\n${blocks.join('\n\n')}\n\n${footer}`,
    totals: { today: formatNumber(total.today), month: formatNumber(total.month) }
  }
}

module.exports = { DEFAULT_DICTIONARY, buildSections, createId, createSummary, formatNumber, normalizeDictionary }
