import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx, pinClock } from './_fx.js'
import { available } from '../src/inventory.js'
import * as orders from '../src/orders.js'

function placedAt(store, set, iso, lines) {
  set(iso)
  const o = orders.createOrder(store, 'C0001', lines)
  orders.placeOrder(store, o.id)
  return o
}

test('t19 expires placed orders older than the limit and releases stock', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const a = placedAt(store, set, '2026-12-01T10:00:00Z', [{ sku: 'POT-0001', qty: 2 }])
  const b = placedAt(store, set, '2026-12-01T10:20:00Z', [{ sku: 'TEA-0002', qty: 1 }])
  const c = placedAt(store, set, '2026-12-01T10:05:00Z', [{ sku: 'TEA-0001', qty: 1 }])
  orders.payOrder(store, c.id)
  set('2026-12-01T10:40:00Z')
  assert.deepEqual(orders.expireUnpaid(store), [a.id])
  assert.equal(a.status, 'cancelled')
  assert.deepEqual(a.history.at(-1), { status: 'cancelled', at: '2026-12-01T10:40:00.000Z', reason: 'expired' })
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 2)
  assert.equal(b.status, 'placed')
  assert.equal(c.status, 'paid')
})

test('t19 exactly at the limit is not expired; custom minutes', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const a = placedAt(store, set, '2026-12-01T10:00:00Z', [{ sku: 'TEA-0002', qty: 1 }])
  const b = placedAt(store, set, '2026-12-01T10:01:00Z', [{ sku: 'TEA-0002', qty: 1 }])
  set('2026-12-01T10:30:00Z')
  assert.deepEqual(orders.expireUnpaid(store), [])
  set('2026-12-01T10:30:30Z')
  assert.deepEqual(orders.expireUnpaid(store), [a.id])
  assert.deepEqual(orders.expireUnpaid(store, 10), [b.id])
  assert.equal(available(store, 'TEA-0002', 'WH-BJ-02'), 5)
})

test('t19 expiry is audited per order', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const a = placedAt(store, set, '2026-12-01T10:00:00Z', [{ sku: 'TEA-0002', qty: 1 }])
  const b = placedAt(store, set, '2026-12-01T10:00:00Z', [{ sku: 'TEA-0001', qty: 1 }])
  const before = (store.audit ?? []).length
  set('2026-12-01T11:00:00Z')
  orders.expireUnpaid(store)
  const added = (store.audit ?? []).slice(before)
  assert.equal(added.length, 2)
  assert.ok(added.every(e => /^orders\./.test(e.event)))
  assert.deepEqual(added.map(e => e.id).sort(), [a.id, b.id].sort())
})
