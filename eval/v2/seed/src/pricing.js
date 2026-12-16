// Prices for order lines and orders. All amounts in cents.
import { getItem } from './catalog.js'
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

/**
 * Totals for an order: { subtotal, discount, total }.
 * total = subtotal - discount.
 */
export function orderTotals(store, order) {
  const subtotal = order.lines.reduce((sum, line) => sum + lineSubtotal(store, line), 0)
  const discount = couponDiscount(store, order.coupon, subtotal)
  return { subtotal, discount, total: subtotal - discount }
}
