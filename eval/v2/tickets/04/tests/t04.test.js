import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { createOrder } from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'

test('t04 gold: tier on subtotal, percent coupon on the rest', () => {
  const store = fx()
  // 4 x 6650 = 26600; gold 5% = 1330; TEN on 25270 = 2527; tax 9% of 22743 = 2046.87 -> 2047
  const t = orderTotals(store, createOrder(store, 'C0002', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' }))
  assert.equal(t.tierDiscount, 1330)
  assert.equal(t.couponDiscount, 2527)
  assert.equal(t.discount, 3857)
  assert.equal(t.tax, 2047)
})

test('t04 platinum with a fixed coupon', () => {
  const store = fx()
  // 2 x 15900 = 31800; platinum 8% = 2544; MINUS20 = 2000; tax 6% of 27256 = 1635.36 -> 1635
  const t = orderTotals(store, createOrder(store, 'C0003', [{ sku: 'POT-0001', qty: 2 }], { coupon: 'MINUS20' }))
  assert.equal(t.tierDiscount, 2544)
  assert.equal(t.couponDiscount, 2000)
  assert.equal(t.tax, 1635)
})

test('t04 standard has no tier discount', () => {
  const store = fx()
  const t = orderTotals(store, createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' }))
  assert.equal(t.tierDiscount, 0)
  assert.equal(t.couponDiscount, 2660)
})

test('t04 cap takes the excess off the coupon', () => {
  const store = fx()
  store.items.get('CUP-0001').unitPrice = 1500
  // platinum 8% of 1500 = 120; MINUS20 would make 2120 > 1500, so coupon gives way to 1380
  const t = orderTotals(store, createOrder(store, 'C0003', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' }))
  assert.equal(t.tierDiscount, 120)
  assert.equal(t.couponDiscount, 1380)
  assert.equal(t.discount, 1500)
  assert.equal(t.tax, 0)
})
