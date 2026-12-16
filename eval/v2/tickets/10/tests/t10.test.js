import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { available } from '../src/inventory.js'
import * as orders from '../src/orders.js'

test('t10 cancelling a paid order releases the reservation', () => {
  const store = fx()
  const o = orders.createOrder(store, 'C0001', [{ sku: 'POT-0001', qty: 2 }, { sku: 'CUP-0001', qty: 4 }])
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 0)
  orders.cancelOrder(store, o.id)
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 2)
  assert.equal(available(store, 'CUP-0001', 'WH-CD-03'), 30)
  assert.equal(store.stock.get('POT-0001@WH-BJ-02').onHand, 2)
})

test('t10 placed and draft cancels still behave', () => {
  const store = fx()
  const placed = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 5 }])
  orders.placeOrder(store, placed.id)
  orders.cancelOrder(store, placed.id)
  assert.equal(available(store, 'TEA-0002', 'WH-BJ-02'), 5)
  const draft = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 1 }])
  orders.cancelOrder(store, draft.id)
  assert.equal(available(store, 'TEA-0002', 'WH-BJ-02'), 5)
  assert.throws(() => orders.cancelOrder(store, draft.id))
})
