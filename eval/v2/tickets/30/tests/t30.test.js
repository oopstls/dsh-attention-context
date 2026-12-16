import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx, pinClock } from './_fx.js'
import * as orders from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'
import { requestRefund } from '../src/paylane.js'

function paidAt(store, set, iso) {
  const o = orders.createOrder(store, 'C0001', [{ sku: 'SET-0001', qty: 1 }])
  orders.placeOrder(store, o.id)
  set(iso)
  orders.payOrder(store, o.id)
  return o
}

test('t30 partial refunds up to the amount paid', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const o = paidAt(store, set, '2026-12-01T10:00:00Z')
  const total = orderTotals(store, o).total
  set('2026-12-02T10:00:00Z')
  const r = requestRefund(store, o.id, 1000)
  assert.deepEqual(r, { amount: 1000, at: '2026-12-02T10:00:00.000Z', requested: true })
  requestRefund(store, o.id, total - 1000)
  assert.equal(o.refunds.length, 2)
  assert.throws(() => requestRefund(store, o.id, 100))
})

test('t30 minimum refund and earlier refunds count', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const o = paidAt(store, set, '2026-12-01T10:00:00Z')
  assert.throws(() => requestRefund(store, o.id, 99))
  requestRefund(store, o.id, 100)
  o.refunds.push({ amount: orderTotals(store, o).total - 200, at: '2026-12-01T11:00:00.000Z' })
  assert.throws(() => requestRefund(store, o.id, 101))
  requestRefund(store, o.id, 100)
})

test('t30 day 180 is accepted, day 181 is not', () => {
  const store = fx()
  const set = pinClock(store, '2026-01-01T10:00:00Z')
  const o = paidAt(store, set, '2026-01-01T10:00:00Z')
  set('2026-06-30T10:00:00Z') // 180 whole days
  requestRefund(store, o.id, 500)
  set('2026-07-01T10:00:00Z') // 181
  assert.throws(() => requestRefund(store, o.id, 500))
})

test('t30 error codes continue the paylane numbering', () => {
  const store = fx()
  const set = pinClock(store, '2026-01-01T10:00:00Z')
  const placed = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.placeOrder(store, placed.id)
  assert.throws(() => requestRefund(store, placed.id, 500), { code: 'E_PAYLANE_003' })
  const o = paidAt(store, set, '2026-01-01T10:00:00Z')
  assert.throws(() => requestRefund(store, o.id, 50), { code: 'E_PAYLANE_004' })
  set('2026-12-01T10:00:00Z')
  assert.throws(() => requestRefund(store, o.id, 500), { code: 'E_PAYLANE_005' })
})

test('t30 refunds are audited', () => {
  const store = fx()
  const set = pinClock(store, '2026-12-01T10:00:00Z')
  const o = paidAt(store, set, '2026-12-01T10:00:00Z')
  const before = (store.audit ?? []).length
  requestRefund(store, o.id, 500)
  assert.equal((store.audit ?? []).length, before + 1)
})
