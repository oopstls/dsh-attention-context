// Stock per (sku, warehouse): onHand units and units reserved for open orders.
import { AppError, codedError, invalid } from './errors.js'
import { getItem } from './catalog.js'
import { stockKey } from './store.js'
import { audit } from './log.js'

export const WAREHOUSES = ['WH-SZ-01', 'WH-BJ-02', 'WH-CD-03']

function row(store, sku, warehouse) {
  if (!WAREHOUSES.includes(warehouse)) throw invalid(`unknown warehouse ${warehouse}`)
  const key = stockKey(sku, warehouse)
  let entry = store.stock.get(key)
  if (!entry) {
    entry = { onHand: 0, reserved: 0 }
    store.stock.set(key, entry)
  }
  return entry
}

export function receive(store, sku, warehouse, qty) {
  getItem(store, sku)
  if (!Number.isInteger(qty) || qty <= 0) throw codedError('inventory', 1, 'received qty must be a positive integer')
  const entry = row(store, sku, warehouse)
  entry.onHand += qty
  return { ...entry }
}

export function available(store, sku, warehouse) {
  const entry = store.stock.get(stockKey(sku, warehouse))
  return entry ? entry.onHand - entry.reserved : 0
}

/** Total available across all warehouses. */
export function totalAvailable(store, sku) {
  return WAREHOUSES.reduce((sum, wh) => sum + available(store, sku, wh), 0)
}

/** Reserve qty units of sku in one warehouse; throws if not enough is available. */
export function reserve(store, sku, warehouse, qty) {
  if (!Number.isInteger(qty) || qty <= 0) throw invalid('qty must be a positive integer')
  const entry = row(store, sku, warehouse)
  if (entry.onHand - entry.reserved < qty) throw new AppError('OUT_OF_STOCK', `not enough ${sku} in ${warehouse}`)
  entry.reserved += qty
  return { ...entry }
}

export function release(store, sku, warehouse, qty) {
  const entry = row(store, sku, warehouse)
  entry.reserved = Math.max(0, entry.reserved - qty)
  return { ...entry }
}

/** Ship reserved units: they leave both reserved and onHand. */
export function commit(store, sku, warehouse, qty) {
  const entry = row(store, sku, warehouse)
  if (entry.reserved < qty) throw new AppError('NOT_RESERVED', `only ${entry.reserved} of ${sku} reserved in ${warehouse}`)
  entry.reserved -= qty
  entry.onHand -= qty
  return { ...entry }
}

/** Pick the warehouse for a line: the first in WAREHOUSES order with enough available. */
export function pickWarehouse(store, sku, qty) {
  return WAREHOUSES.find(wh => available(store, sku, wh) >= qty)
}

/** Move available units between warehouses. Reserved units never move. */
export function transfer(store, sku, from, to, qty) {
  getItem(store, sku)
  if (!Number.isInteger(qty) || qty <= 0) throw codedError('inventory', 2, 'transfer qty must be a positive integer')
  if (from === to) throw codedError('inventory', 3, 'transfer needs two different warehouses')
  const source = row(store, sku, from)
  const target = row(store, sku, to)
  if (source.onHand - source.reserved < qty) throw codedError('inventory', 4, `only ${source.onHand - source.reserved} of ${sku} available in ${from}`)
  source.onHand -= qty
  target.onHand += qty
  audit(store, 'inventory.transfer', { sku, from, to, qty })
  return { from: { ...source }, to: { ...target } }
}

/** Count returned units that failed inspection; they never become sellable. */
export function receiveDamaged(store, sku, warehouse, qty) {
  getItem(store, sku)
  const entry = row(store, sku, warehouse)
  entry.damaged = (entry.damaged ?? 0) + qty
  return { ...entry }
}
