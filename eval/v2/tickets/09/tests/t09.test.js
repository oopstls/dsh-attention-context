import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { createOrder } from '../src/orders.js'
import { orderTotals, shippingFee } from '../src/pricing.js'

test('t09 small parcel pays the base fee, untaxed', () => {
  const store = fx()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  const t = orderTotals(store, order)
  assert.equal(t.shipping, 800)
  assert.equal(t.tax, 288)
  assert.equal(t.total, 4800 + 288 + 800)
  assert.equal(shippingFee(store, order), 800)
})

test('t09 each started 500 g above 1000 g adds 3.00', () => {
  const store = fx()
  store.items.get('TEA-0001').unitPrice = 100
  const five = createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 5 }]) // 1500 g
  assert.equal(orderTotals(store, five).shipping, 1100)
  store.items.get('TEA-0001').weightGrams = 301 // 1505 g
  assert.equal(orderTotals(store, five).shipping, 1400)
  const four = createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 3 }]) // 903 g
  assert.equal(orderTotals(store, four).shipping, 800)
})

test('t09 free shipping looks at the amount after discount', () => {
  const store = fx()
  // 8 x 2599 = 20792 >= 19900 -> free; with TEN: 20792 - 2079 = 18713 -> 3360 g -> 800 + 5 x 300
  const plain = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 8 }])
  assert.equal(orderTotals(store, plain).shipping, 0)
  const coupon = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 8 }], { coupon: 'TEN' })
  const t = orderTotals(store, coupon)
  assert.equal(t.shipping, 2300)
  assert.equal(t.total, 20792 - 2079 + t.tax + 2300)
})

test('t09 exactly 199.00 ships free', () => {
  const store = fx()
  store.items.get('CUP-0001').unitPrice = 19900
  assert.equal(orderTotals(store, createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }])).shipping, 0)
  store.items.get('CUP-0001').unitPrice = 19899
  assert.equal(orderTotals(store, createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }])).shipping, 800)
})
