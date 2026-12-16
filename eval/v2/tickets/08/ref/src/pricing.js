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

const TIER_PERCENT = { standard: 0, gold: 5, platinum: 10 }

/**
 * Totals for an order: { subtotal, tierDiscount, couponDiscount, discount, tax, total }.
 * The member tier discount and the coupon do not stack: both are computed on the subtotal and only
 * the larger one applies (the tier discount on a tie); the other is reported as 0. The discount
 * never exceeds the subtotal. tax is charged on (subtotal - discount) at the customer's region
 * rate, rounded once per order. total = subtotal - discount + tax.
 */
export function orderTotals(store, order) {
  const customer = getCustomer(store, order.customerId)
  const subtotal = order.lines.reduce((sum, line) => sum + lineSubtotal(store, line), 0)
  const tier = percentOf(subtotal, TIER_PERCENT[customer.tier] ?? 0)
  const coupon = couponDiscount(store, order.coupon, subtotal)
  const useTier = tier >= coupon
  const tierDiscount = useTier ? Math.min(tier, subtotal) : 0
  const couponPart = useTier ? 0 : Math.min(coupon, subtotal)
  const discount = tierDiscount + couponPart
  const tax = percentOf(subtotal - discount, taxRate(customer.region))
  return { subtotal, tierDiscount, couponDiscount: couponPart, discount, tax, total: subtotal - discount + tax }
}
