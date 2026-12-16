import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { createOrder } from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'

test('t02 fixed coupon larger than subtotal is capped at the subtotal', () => {
  const store = fx()
  // 1 x 2599 with MINUS20 (2000): fine. With a 1500 basket it must stop at zero.
  store.items.get('CUP-0001').unitPrice = 1500
  const order = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' })
  const t = orderTotals(store, order)
  assert.equal(t.subtotal, 1500)
  assert.equal(t.discount, 1500)
  assert.equal(t.tax, 0)
  assert.equal(t.total - (t.shipping ?? 0), 0)
})

test('t02 coupon below subtotal is unchanged', () => {
  const store = fx()
  const order = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' })
  const t = orderTotals(store, order)
  assert.equal(t.discount, 2000)
  assert.equal(t.tax, 36)
})
