// Orders and their lifecycle.
// Order: { id, customerId, lines: [{ sku, qty, warehouse? }], coupon?, status, history: [{ status, at }] }
// Status flow: draft -> placed -> paid -> shipped -> delivered -> returned (once every unit came back);
// draft/placed/paid -> cancelled. Returns: [{ sku, qty, at }].
import { AppError, codedError, invalid, notFound } from './errors.js'
import { getCustomer } from './customers.js'
import { getItem } from './catalog.js'
import { commit, pickWarehouse, receive, receiveDamaged, release, reserve } from './inventory.js'
import { nextOrderId } from './store.js'
import { orderTotals } from './pricing.js'
import { audit } from './log.js'

const NEXT = {
  draft: ['placed', 'cancelled'],
  placed: ['paid', 'cancelled'],
  paid: ['shipped', 'partially_shipped', 'cancelled'],
  partially_shipped: ['shipped'],
  shipped: ['delivered'],
  delivered: ['returned'],
  returned: [],
  cancelled: [],
}

function stamp(store, order, status) {
  if (!NEXT[order.status].includes(status)) throw new AppError('BAD_STATE', `order ${order.id} cannot go from ${order.status} to ${status}`)
  order.status = status
  order.history.push({ status, at: store.now().toISOString() })
}

export function createOrder(store, customerId, lines, { coupon } = {}) {
  getCustomer(store, customerId)
  if (!Array.isArray(lines) || lines.length === 0) throw invalid('an order needs at least one line')
  for (const line of lines) {
    getItem(store, line.sku)
    if (!Number.isInteger(line.qty) || line.qty <= 0) throw invalid('qty must be a positive integer')
  }
  const order = {
    id: nextOrderId(store),
    customerId,
    lines: lines.map(line => ({ sku: line.sku, qty: line.qty })),
    coupon,
    status: 'draft',
    history: [{ status: 'draft', at: store.now().toISOString() }],
  }
  store.orders.set(order.id, order)
  return order
}

export function getOrder(store, id) {
  const order = store.orders.get(id)
  if (!order) throw notFound('order', id)
  return order
}

/** Place: reserve every line in a warehouse that can cover it. All or nothing. */
export function placeOrder(store, id) {
  const order = getOrder(store, id)
  const done = []
  try {
    for (const line of order.lines) {
      const warehouse = pickWarehouse(store, line.sku, line.qty)
      if (!warehouse) throw new AppError('OUT_OF_STOCK', `no warehouse can cover ${line.qty} x ${line.sku}`)
      reserve(store, line.sku, warehouse, line.qty)
      line.warehouse = warehouse
      done.push(line)
    }
  } catch (error) {
    for (const line of done) {
      release(store, line.sku, line.warehouse, line.qty)
      delete line.warehouse
    }
    throw error
  }
  stamp(store, order, 'placed')
  return order
}

export function payOrder(store, id) {
  const order = getOrder(store, id)
  stamp(store, order, 'paid')
  return order
}

function shippedQty(order, sku) {
  return (order.shipments ?? []).flatMap(s => s.lines).filter(l => l.sku === sku).reduce((n, l) => n + l.qty, 0)
}

/** Ship everything not shipped yet (paid or partially shipped orders). */
export function shipOrder(store, id) {
  const order = getOrder(store, id)
  if (order.status !== 'paid' && order.status !== 'partially_shipped') throw new AppError('BAD_STATE', `order ${id} is ${order.status}, not paid`)
  for (const line of order.lines) {
    const rest = line.qty - shippedQty(order, line.sku)
    if (rest > 0) commit(store, line.sku, line.warehouse, rest)
  }
  stamp(store, order, 'shipped')
  return order
}

/**
 * Ship some units of a paid (or partially shipped) order: lines [{ sku, qty }]. The order becomes
 * partially_shipped, or shipped once every unit has left. Shipments: [{ lines, at }].
 */
export function shipLines(store, id, lines) {
  const order = getOrder(store, id)
  if (order.status !== 'paid' && order.status !== 'partially_shipped') throw codedError('orders', 5, `order ${id} is ${order.status}; only paid orders can ship`)
  for (const line of lines) {
    const ordered = order.lines.find(l => l.sku === line.sku)
    if (!ordered || !Number.isInteger(line.qty) || line.qty <= 0 || line.qty > ordered.qty - shippedQty(order, line.sku)) {
      throw codedError('orders', 6, `cannot ship ${line.qty} x ${line.sku} of ${id}`)
    }
  }
  for (const line of lines) commit(store, line.sku, order.lines.find(l => l.sku === line.sku).warehouse, line.qty)
  order.shipments ??= []
  order.shipments.push({ lines: lines.map(l => ({ sku: l.sku, qty: l.qty })), at: store.now().toISOString() })
  const done = order.lines.every(l => shippedQty(order, l.sku) >= l.qty)
  stamp(store, order, done ? 'shipped' : 'partially_shipped')
  audit(store, 'orders.ship', { id, lines: lines.map(l => ({ sku: l.sku, qty: l.qty })) })
  return order
}

/** Loyalty points earned by an order: one per full 10.00 of goods after discounts. */
export function pointsFor(store, order) {
  const t = orderTotals(store, order)
  return Math.floor((t.subtotal - t.discount) / 1000)
}

function addPoints(store, order, delta) {
  if (delta === 0) return
  const customer = getCustomer(store, order.customerId)
  customer.points = (customer.points ?? 0) + delta
  audit(store, 'customers.points', { id: customer.id, order: order.id, delta })
}

/** Deliver; the customer earns the order's points. */
export function deliverOrder(store, id) {
  const order = getOrder(store, id)
  stamp(store, order, 'delivered')
  order.points = pointsFor(store, order)
  addPoints(store, order, order.points)
  return order
}

export function cancelOrder(store, id) {
  const order = getOrder(store, id)
  // Placed and paid orders both hold reservations until they ship.
  const reserved = order.status === 'placed' || order.status === 'paid'
  stamp(store, order, 'cancelled')
  if (reserved) for (const line of order.lines) release(store, line.sku, line.warehouse, line.qty)
  return order
}

export function totalsFor(store, id) {
  return orderTotals(store, getOrder(store, id))
}

/** Every return goes back to the main warehouse, whichever warehouse shipped it. */
export const RETURN_WAREHOUSE = 'WH-SZ-01'

function returnable(order, sku) {
  const shipped = order.lines.filter(l => l.sku === sku).reduce((n, l) => n + l.qty, 0)
  const back = (order.returns ?? []).filter(r => r.sku === sku).reduce((n, r) => n + r.qty, 0)
  return shipped - back
}

/**
 * Return units of a delivered order; restocks RETURN_WAREHOUSE. With { damaged: true } the units
 * failed inspection: they are counted as damaged in RETURN_WAREHOUSE instead of restocked.
 * Fully returned -> 'returned'.
 */
export function returnOrder(store, id, lines, { damaged = false } = {}) {
  const order = getOrder(store, id)
  if (order.status !== 'delivered') throw codedError('orders', 1, `order ${id} is ${order.status}; only delivered orders can be returned`)
  for (const line of lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0 || line.qty > returnable(order, line.sku)) {
      throw codedError('orders', 2, `cannot return ${line.qty} x ${line.sku} from ${id}`)
    }
  }
  order.returns ??= []
  const at = store.now().toISOString()
  for (const line of lines) {
    if (line.qty > returnable(order, line.sku)) throw codedError('orders', 2, `cannot return ${line.qty} x ${line.sku} from ${id}`)
    if (damaged) receiveDamaged(store, line.sku, RETURN_WAREHOUSE, line.qty)
    else receive(store, line.sku, RETURN_WAREHOUSE, line.qty)
    order.returns.push(damaged ? { sku: line.sku, qty: line.qty, at, damaged: true } : { sku: line.sku, qty: line.qty, at })
  }
  if (order.lines.every(l => returnable(order, l.sku) === 0)) {
    stamp(store, order, 'returned')
    // A fully returned order gives its points back; partial returns keep them.
    addPoints(store, order, -(order.points ?? 0))
    order.points = 0
  }
  return order
}

const NOTE_MAX = 200

/** Set or clear (empty string) an order's note; at most 200 characters (code points). */
export function setNote(store, id, text) {
  const order = getOrder(store, id)
  if ([...text].length > NOTE_MAX) throw codedError('orders', 3, `note longer than ${NOTE_MAX} characters`)
  if (order.status === 'cancelled') throw codedError('orders', 4, `order ${id} is cancelled`)
  if (text === '') delete order.note
  else order.note = text
  audit(store, 'orders.note', { id })
  return order
}

/**
 * Cancel placed orders left unpaid for more than `minutes` (since they were placed); their
 * reservations are released and the history entry carries reason 'expired'. Returns the ids, sorted.
 */
export function expireUnpaid(store, minutes = 30) {
  const now = store.now()
  const expired = []
  for (const order of store.orders.values()) {
    if (order.status !== 'placed') continue
    const placed = order.history.findLast(h => h.status === 'placed')
    if (now.getTime() - Date.parse(placed.at) <= minutes * 60_000) continue
    for (const line of order.lines) release(store, line.sku, line.warehouse, line.qty)
    order.status = 'cancelled'
    order.history.push({ status: 'cancelled', at: now.toISOString(), reason: 'expired' })
    audit(store, 'orders.expire', { id: order.id })
    expired.push(order.id)
  }
  return expired.sort()
}
