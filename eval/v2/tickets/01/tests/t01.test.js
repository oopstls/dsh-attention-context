import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { createOrder } from '../src/orders.js'
import * as pricing from '../src/pricing.js'

test('t01 taxRate per region', () => {
  assert.equal(pricing.taxRate('north'), 9)
  assert.equal(pricing.taxRate('east'), 6)
  assert.equal(pricing.taxRate('south'), 6)
  assert.equal(pricing.taxRate('west'), 3)
  assert.throws(() => pricing.taxRate('moon'))
})

test('t01 tax on subtotal minus coupon, east', () => {
  const store = fx()
  // 4 x 6650 = 26600, 10% coupon -> 2660, base 23940, 6% = 1436.4 -> 1436
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' })
  const t = pricing.orderTotals(store, order)
  assert.equal(t.subtotal, 26600)
  assert.equal(t.discount, 2660)
  assert.equal(t.tax, 1436)
  assert.equal(t.total - (t.shipping ?? 0), 26600 - 2660 + 1436)
})

test('t01 tax rounds half up once per order, west', () => {
  const store = fx()
  // 3 x 2599 + 15900 = 23697; 3% = 710.91 -> 711
  const order = createOrder(store, 'C0004', [{ sku: 'CUP-0001', qty: 3 }, { sku: 'POT-0001', qty: 1 }])
  const t = pricing.orderTotals(store, order)
  assert.equal(t.tax, 711)
  // 5 x 4800 = 24000 at north 9% = 2160 exactly
  const big = createOrder(store, 'C0005', [{ sku: 'TEA-0001', qty: 5 }])
  assert.equal(pricing.orderTotals(store, big).tax, 2160)
})

test('t01 half-cent rounds up', () => {
  const store = fx()
  // 2 x 39900 + 2599 = 82399 at 6% = 4943.94 -> 4944
  const a = createOrder(store, 'C0001', [{ sku: 'SET-0001', qty: 2 }, { sku: 'CUP-0001', qty: 1 }])
  assert.equal(pricing.orderTotals(store, a).tax, 4944)
  // 25 x 2599 = 64975 at 6% = 3898.5 -> 3899
  const b = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 25 }])
  assert.equal(pricing.orderTotals(store, b).tax, 3899)
})
