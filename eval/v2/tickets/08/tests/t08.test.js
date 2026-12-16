import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { createOrder } from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'

test('t08 gold: the bigger coupon wins, tier reported as 0', () => {
  const store = fx()
  // 26600: gold 5% = 1330 < TEN 2660 -> coupon; tax 9% of 23940 = 2154.6 -> 2155
  const t = orderTotals(store, createOrder(store, 'C0002', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' }))
  assert.equal(t.tierDiscount, 0)
  assert.equal(t.couponDiscount, 2660)
  assert.equal(t.discount, 2660)
  assert.equal(t.tax, 2155)
})

test('t08 platinum is now 10% and beats a small coupon', () => {
  const store = fx()
  // 31800: platinum 10% = 3180 > MINUS20 2000 -> tier; tax 6% of 28620 = 1717.2 -> 1717
  const t = orderTotals(store, createOrder(store, 'C0003', [{ sku: 'POT-0001', qty: 2 }], { coupon: 'MINUS20' }))
  assert.equal(t.tierDiscount, 3180)
  assert.equal(t.couponDiscount, 0)
  assert.equal(t.tax, 1717)
})

test('t08 tie goes to the tier discount', () => {
  const store = fx()
  store.items.get('CUP-0001').unitPrice = 4000
  // 40000: gold 5% = 2000 == MINUS20 2000
  const t = orderTotals(store, createOrder(store, 'C0002', [{ sku: 'CUP-0001', qty: 10 }], { coupon: 'MINUS20' }))
  assert.equal(t.tierDiscount, 2000)
  assert.equal(t.couponDiscount, 0)
})

test('t08 platinum without coupon, and the subtotal cap', () => {
  const store = fx()
  const t = orderTotals(store, createOrder(store, 'C0003', [{ sku: 'SET-0001', qty: 1 }]))
  assert.equal(t.tierDiscount, 3990)
  assert.equal(t.discount, 3990)
  store.items.get('CUP-0001').unitPrice = 1500
  const c = orderTotals(store, createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' }))
  assert.equal(c.couponDiscount, 1500)
  assert.equal(c.discount, 1500)
})
