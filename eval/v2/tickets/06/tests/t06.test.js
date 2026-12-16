import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { available } from '../src/inventory.js'
import * as orders from '../src/orders.js'

function delivered(store, customer, lines) {
  const o = orders.createOrder(store, customer, lines)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  orders.shipOrder(store, o.id)
  orders.deliverOrder(store, o.id)
  return o
}

test('t06 returns restock the main warehouse whatever shipped it', () => {
  const store = fx()
  const o = delivered(store, 'C0001', [{ sku: 'TEA-0002', qty: 3 }, { sku: 'CUP-0001', qty: 5 }])
  assert.equal(available(store, 'TEA-0002', 'WH-BJ-02'), 2)
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 2 }, { sku: 'CUP-0001', qty: 1 }])
  assert.equal(available(store, 'TEA-0002', 'WH-SZ-01'), 2)
  assert.equal(available(store, 'TEA-0002', 'WH-BJ-02'), 2)
  assert.equal(available(store, 'CUP-0001', 'WH-SZ-01'), 4)
  assert.equal(available(store, 'CUP-0001', 'WH-CD-03'), 25)
})

test('t06 returns are recorded and the order ends returned', () => {
  const store = fx()
  const o = delivered(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(o.status, 'delivered')
  assert.equal(o.returns.length, 1)
  assert.equal(o.returns[0].sku, 'TEA-0002')
  assert.equal(o.returns[0].qty, 1)
  assert.match(o.returns[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/)
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(o.status, 'returned')
  assert.equal(o.history.at(-1).status, 'returned')
})

test('t06 error codes follow the convention', () => {
  const store = fx()
  const open = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  assert.throws(() => orders.returnOrder(store, open.id, [{ sku: 'TEA-0001', qty: 1 }]), { code: 'E_ORDERS_001' })
  const o = delivered(store, 'C0001', [{ sku: 'TEA-0001', qty: 2 }])
  assert.throws(() => orders.returnOrder(store, o.id, [{ sku: 'TEA-0001', qty: 3 }]), { code: 'E_ORDERS_002' })
  assert.throws(() => orders.returnOrder(store, o.id, [{ sku: 'TEA-0001', qty: 0 }]), { code: 'E_ORDERS_002' })
  assert.throws(() => orders.returnOrder(store, o.id, [{ sku: 'CUP-0001', qty: 1 }]), { code: 'E_ORDERS_002' })
})

test('t06 a rejected return changes nothing', () => {
  const store = fx()
  const o = delivered(store, 'C0001', [{ sku: 'TEA-0001', qty: 2 }, { sku: 'CUP-0001', qty: 1 }])
  assert.throws(() => orders.returnOrder(store, o.id, [{ sku: 'TEA-0001', qty: 1 }, { sku: 'CUP-0001', qty: 2 }]))
  assert.equal(available(store, 'TEA-0001', 'WH-SZ-01'), 18)
  assert.equal((o.returns ?? []).length, 0)
})
