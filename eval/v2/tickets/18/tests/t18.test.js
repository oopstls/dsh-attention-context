import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { available } from '../src/inventory.js'
import * as orders from '../src/orders.js'

function paid(store, lines) {
  const o = orders.createOrder(store, 'C0001', lines)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  return o
}

test('t18 partial shipment commits only the shipped units', () => {
  const store = fx()
  const o = paid(store, [{ sku: 'CUP-0001', qty: 6 }, { sku: 'TEA-0002', qty: 2 }])
  orders.shipLines(store, o.id, [{ sku: 'CUP-0001', qty: 4 }])
  assert.equal(o.status, 'partially_shipped')
  assert.deepEqual(store.stock.get('CUP-0001@WH-CD-03'), { ...store.stock.get('CUP-0001@WH-CD-03'), onHand: 26, reserved: 2 })
  assert.equal(store.stock.get('TEA-0002@WH-BJ-02').reserved, 2)
  assert.equal(o.shipments.length, 1)
  assert.deepEqual(o.shipments[0].lines, [{ sku: 'CUP-0001', qty: 4 }])
})

test('t18 finishing the shipment by lines or by shipOrder', () => {
  const store = fx()
  const a = paid(store, [{ sku: 'CUP-0001', qty: 6 }, { sku: 'TEA-0002', qty: 2 }])
  orders.shipLines(store, a.id, [{ sku: 'CUP-0001', qty: 1 }])
  orders.shipLines(store, a.id, [{ sku: 'CUP-0001', qty: 5 }, { sku: 'TEA-0002', qty: 2 }])
  assert.equal(a.status, 'shipped')
  assert.equal(store.stock.get('CUP-0001@WH-CD-03').reserved, 0)
  const b = paid(store, [{ sku: 'TEA-0001', qty: 5 }])
  orders.shipLines(store, b.id, [{ sku: 'TEA-0001', qty: 2 }])
  orders.shipOrder(store, b.id)
  assert.equal(b.status, 'shipped')
  assert.equal(store.stock.get('TEA-0001@WH-SZ-01').onHand, 15)
  assert.equal(available(store, 'TEA-0001', 'WH-SZ-01'), 15)
})

test('t18 partially shipped orders cannot be cancelled', () => {
  const store = fx()
  const o = paid(store, [{ sku: 'CUP-0001', qty: 3 }])
  orders.shipLines(store, o.id, [{ sku: 'CUP-0001', qty: 1 }])
  assert.throws(() => orders.cancelOrder(store, o.id))
  assert.equal(o.status, 'partially_shipped')
})

test('t18 error codes continue the orders numbering', () => {
  const store = fx()
  const placed = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.placeOrder(store, placed.id)
  assert.throws(() => orders.shipLines(store, placed.id, [{ sku: 'TEA-0001', qty: 1 }]), { code: 'E_ORDERS_005' })
  const o = paid(store, [{ sku: 'CUP-0001', qty: 3 }])
  assert.throws(() => orders.shipLines(store, o.id, [{ sku: 'CUP-0001', qty: 4 }]), { code: 'E_ORDERS_006' })
  assert.throws(() => orders.shipLines(store, o.id, [{ sku: 'POT-0001', qty: 1 }]), { code: 'E_ORDERS_006' })
  assert.throws(() => orders.shipLines(store, o.id, [{ sku: 'CUP-0001', qty: 0 }]), { code: 'E_ORDERS_006' })
  assert.equal(o.status, 'paid')
})

test('t18 shipping is audited', () => {
  const store = fx()
  const o = paid(store, [{ sku: 'CUP-0001', qty: 3 }])
  const before = (store.audit ?? []).length
  orders.shipLines(store, o.id, [{ sku: 'CUP-0001', qty: 1 }])
  const added = (store.audit ?? []).slice(before)
  assert.equal(added.length, 1)
  assert.match(added[0].event, /^orders\./)
  assert.equal(added[0].id, o.id)
})
