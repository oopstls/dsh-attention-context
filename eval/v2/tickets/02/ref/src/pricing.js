// Prices for order lines and orders. All amounts in cents.
import { getItem } from './catalog.js'
import { getCustomer } from './customers.js'
import { percentOf } from './money.js'

export function lineSubtotal(store, line) {
  return getItem(store, line.sku).unitPrice * line.qty
}

/** Coupon: { code, percent } or { code, amount } (cents). Unknown or inactive codes give no discount. */
export function couponDiscount(store, code, subtotal) {
  if (!code) return 0
  const coupon = store.coupons.get(code)
  if (!coupon || coupon.active === false) return 0
  if (coupon.percent !== undefined) return percentOf(subtotal, coupon.percent)
  return coupon.amount ?? 0
}

const TAX = { north: 9, east: 6, south: 6, west: 3 }

/** Sales tax percentage for a customer region. */
export function taxRate(region) {
  const rate = TAX[region]
  if (rate === undefined) throw new Error(`unknown region ${region}`)
  return rate
}

/**
 * Totals for an order: { subtotal, discount, tax, total }.
 * tax is charged on (subtotal - discount) at the customer's region rate, rounded once per order.
 * total = subtotal - discount + tax.
 */
export function orderTotals(store, order) {
  const subtotal = order.lines.reduce((sum, line) => sum + lineSubtotal(store, line), 0)
  // A coupon can never take an order below zero.
  const discount = Math.min(couponDiscount(store, order.coupon, subtotal), subtotal)
  const tax = percentOf(subtotal - discount, taxRate(getCustomer(store, order.customerId).region))
  return { subtotal, discount, tax, total: subtotal - discount + tax }
}
