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

const FREE_SHIPPING_FROM = 19900

/** Shipping by total weight: 8.00 up to 1000 g, +3.00 per started 500 g above that. */
export function shippingByWeight(grams) {
  if (grams <= 1000) return 800
  return 800 + Math.ceil((grams - 1000) / 500) * 300
}

/** Shipping for an order; free when the discounted goods amount reaches 199.00. */
export function shippingFee(store, order, discount = orderTotals(store, order).discount) {
  const subtotal = order.lines.reduce((sum, line) => sum + lineSubtotal(store, line), 0)
  if (subtotal - discount >= FREE_SHIPPING_FROM) return 0
  return shippingByWeight(order.lines.reduce((sum, line) => sum + getItem(store, line.sku).weightGrams * line.qty, 0))
}

const TIER_PERCENT = { standard: 0, gold: 5, platinum: 10 }

/**
 * Totals for an order: { subtotal, tierDiscount, couponDiscount, discount, tax, total }.
 * The member tier discount and the coupon do not stack: both are computed on the subtotal and only
 * the larger one applies (the tier discount on a tie); the other is reported as 0. The discount
 * never exceeds the subtotal. tax is charged on (subtotal - discount) at the customer's region
 * rate, rounded once per order; shipping is not taxed. total = subtotal - discount + tax + shipping.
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
  const shipping = shippingFee(store, order, discount)
  return { subtotal, tierDiscount, couponDiscount: couponPart, discount, tax, shipping, total: subtotal - discount + tax + shipping }
}
