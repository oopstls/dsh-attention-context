import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import * as orders from '../src/orders.js'

function delivered(store, customer, lines, opts) {
  const o = orders.createOrder(store, customer, lines, opts)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  orders.shipOrder(store, o.id)
  orders.deliverOrder(store, o.id)
  return o
}

test('t22 points on delivery from goods after discount', () => {
  const store = fx()
  // 4 x 6650 = 26600, TEN -> 23940 -> 23 points (tax and shipping do not count)
  const o = delivered(store, 'C0001', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' })
  assert.equal(o.points, 23)
  assert.equal(store.customers.get('C0001').points, 23)
  assert.equal(orders.pointsFor(store, o), 23)
  // 999 below a full 10.00 earns nothing
  store.items.get('CUP-0001').unitPrice = 999
  delivered(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }])
  assert.equal(store.customers.get('C0001').points, 23)
})

test('t22 no points before delivery; platinum discount counts', () => {
  const store = fx()
  const o = orders.createOrder(store, 'C0003', [{ sku: 'SET-0001', qty: 1 }])
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  orders.shipOrder(store, o.id)
  assert.equal(store.customers.get('C0003').points ?? 0, 0)
  orders.deliverOrder(store, o.id)
  // 39900 - 10% = 35910 -> 35
  assert.equal(store.customers.get('C0003').points, 35)
})

test('t22 full return gives points back, partial keeps them', () => {
  const store = fx()
  const a = delivered(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  const b = delivered(store, 'C0001', [{ sku: 'TEA-0001', qty: 5 }])
  assert.equal(store.customers.get('C0001').points, 13 + 24)
  orders.returnOrder(store, b.id, [{ sku: 'TEA-0001', qty: 2 }])
  assert.equal(store.customers.get('C0001').points, 37)
  orders.returnOrder(store, a.id, [{ sku: 'TEA-0002', qty: 1 }], { damaged: true })
  orders.returnOrder(store, a.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(a.status, 'returned')
  assert.equal(store.customers.get('C0001').points, 24)
})

test('t22 point changes are audited', () => {
  const store = fx()
  const before = (store.audit ?? []).length
  const a = delivered(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  orders.returnOrder(store, a.id, [{ sku: 'TEA-0002', qty: 2 }])
  const added = (store.audit ?? []).slice(before)
  assert.ok(added.length >= 2, JSON.stringify(added))
  assert.ok(added.every(e => /^[a-z]+\.[a-z_]+$/i.test(e.event)))
})
