// Orders and their lifecycle.
// Order: { id, customerId, lines: [{ sku, qty, warehouse? }], coupon?, status, history: [{ status, at }] }
// Status flow: draft -> placed -> paid -> shipped -> delivered; draft/placed/paid -> cancelled.
import { AppError, invalid, notFound } from './errors.js'
import { getCustomer } from './customers.js'
import { getItem } from './catalog.js'
import { commit, pickWarehouse, release, reserve } from './inventory.js'
import { nextOrderId } from './store.js'
import { orderTotals } from './pricing.js'

const NEXT = {
  draft: ['placed', 'cancelled'],
  placed: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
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

export function shipOrder(store, id) {
  const order = getOrder(store, id)
  if (order.status !== 'paid') throw new AppError('BAD_STATE', `order ${id} is ${order.status}, not paid`)
  for (const line of order.lines) commit(store, line.sku, line.warehouse, line.qty)
  stamp(store, order, 'shipped')
  return order
}

export function deliverOrder(store, id) {
  const order = getOrder(store, id)
  stamp(store, order, 'delivered')
  return order
}

export function cancelOrder(store, id) {
  const order = getOrder(store, id)
  const reserved = order.status === 'placed'
  stamp(store, order, 'cancelled')
  if (reserved) for (const line of order.lines) release(store, line.sku, line.warehouse, line.qty)
  return order
}

export function totalsFor(store, id) {
  return orderTotals(store, getOrder(store, id))
}
