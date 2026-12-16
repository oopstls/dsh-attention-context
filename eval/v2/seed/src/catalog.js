// Catalog of sellable items.
// Item: { sku, name, category, unitPrice (cents), weightGrams, active }
import { AppError, invalid, notFound } from './errors.js'

const SKU = /^[A-Z]{3}-\d{4}$/

export function addItem(store, item) {
  if (!SKU.test(item.sku ?? '')) throw invalid(`bad sku ${item.sku}`)
  if (store.items.has(item.sku)) throw new AppError('DUPLICATE', `item ${item.sku} exists`)
  if (!Number.isInteger(item.unitPrice) || item.unitPrice < 0) throw invalid('unitPrice must be a non-negative integer of cents')
  const record = {
    sku: item.sku,
    name: item.name ?? item.sku,
    category: item.category ?? 'general',
    unitPrice: item.unitPrice,
    weightGrams: item.weightGrams ?? 0,
    active: item.active ?? true,
  }
  store.items.set(record.sku, record)
  return record
}

export function getItem(store, sku) {
  const item = store.items.get(sku)
  if (!item) throw notFound('item', sku)
  return item
}

export function listItems(store, { category, activeOnly = false } = {}) {
  return [...store.items.values()]
    .filter(item => (category === undefined || item.category === category) && (!activeOnly || item.active))
    .sort((a, b) => a.sku.localeCompare(b.sku))
}

export function updatePrice(store, sku, unitPrice) {
  if (!Number.isInteger(unitPrice) || unitPrice < 0) throw invalid('unitPrice must be a non-negative integer of cents')
  const item = getItem(store, sku)
  item.unitPrice = unitPrice
  return item
}

export function deactivate(store, sku) {
  const item = getItem(store, sku)
  item.active = false
  return item
}
