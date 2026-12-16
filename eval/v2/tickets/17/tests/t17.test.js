import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx, pinClock } from './_fx.js'
import { audit } from '../src/log.js'
import { transfer } from '../src/inventory.js'
import * as orders from '../src/orders.js'

test('t17 audit appends entries with the store clock', () => {
  const store = fx()
  pinClock(store, '2026-12-01T08:00:00Z')
  audit(store, 'x.y', { a: 1 })
  assert.deepEqual(store.audit.at(-1), { at: '2026-12-01T08:00:00.000Z', event: 'x.y', a: 1 })
})

test('t17 transfer and setNote are audited, failures are not', () => {
  const store = fx()
  pinClock(store, '2026-12-01T09:00:00Z')
  const before = (store.audit ?? []).length
  transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-BJ-02', 5)
  assert.throws(() => transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-CD-03', 1))
  const o = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.setNote(store, o.id, 'hi')
  assert.throws(() => orders.setNote(store, o.id, 'z'.repeat(201)))
  const added = store.audit.slice(before)
  assert.deepEqual(added, [
    { at: '2026-12-01T09:00:00.000Z', event: 'inventory.transfer', sku: 'CUP-0001', from: 'WH-CD-03', to: 'WH-BJ-02', qty: 5 },
    { at: '2026-12-01T09:00:00.000Z', event: 'orders.note', id: o.id },
  ])
})
