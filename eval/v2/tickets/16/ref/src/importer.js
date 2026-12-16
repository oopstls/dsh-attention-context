// Import of the old shop's catalog export (data/legacy-catalog.csv).
const SKU = /^[A-Z]{3}-\d{4}$/

/** Split one CSV line: fields may be quoted, with "" for a quote inside. */
export function splitCsvLine(line) {
  const fields = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i]
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { field += '"'; i += 1 }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { fields.push(field); field = '' }
    else field += c
  }
  fields.push(field)
  return fields
}

/** "48", "48.00", "¥1,299.00" -> cents; undefined when not a non-negative amount with at most 2 decimals. */
export function parsePrice(text) {
  const m = /^¥?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?$/.exec(text.trim())
  if (!m) return undefined
  return Number(m[1].replace(/,/g, '')) * 100 + Number(m[2] ?? '0')
}

/** "300g", "0.3kg", "300" -> grams; undefined otherwise. */
export function parseWeight(text) {
  const t = text.trim()
  let m = /^(\d+)g?$/.exec(t)
  if (m) return Number(m[1])
  m = /^(\d+(?:\.\d+)?)kg$/.exec(t)
  if (m) return Math.round(Number(m[1]) * 1000)
  return undefined
}

/**
 * Import catalog rows: later rows win for a repeated sku; invalid rows are skipped with a reason.
 * @returns {{ added: number, updated: number, skipped: { line: number, reason: string }[] }}
 */
export function importCatalogCsv(store, text) {
  const lines = text.split(/\r?\n/)
  const rows = new Map()
  const skipped = []
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '') continue
    const [sku = '', name = '', category = '', price = '', weight = '', status = ''] = splitCsvLine(lines[i])
    const line = i + 1
    if (!SKU.test(sku)) { skipped.push({ line, reason: 'bad_sku' }); continue }
    const unitPrice = parsePrice(price)
    if (unitPrice === undefined) { skipped.push({ line, reason: 'bad_price' }); continue }
    const weightGrams = parseWeight(weight)
    if (weightGrams === undefined) { skipped.push({ line, reason: 'bad_weight' }); continue }
    rows.set(sku, { sku, name, category, unitPrice, weightGrams, active: status.trim() !== 'inactive' })
  }
  let added = 0
  let updated = 0
  for (const item of rows.values()) {
    if (store.items.has(item.sku)) updated += 1
    else added += 1
    store.items.set(item.sku, { ...(store.items.get(item.sku) ?? {}), ...item })
  }
  return { added, updated, skipped }
}
