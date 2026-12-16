import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx, pinClock } from './_fx.js'
import * as orders from '../src/orders.js'
import { dailyReport } from '../src/report.js'

function paidAt(store, set, customer, lines, iso) {
  const o = orders.createOrder(store, customer, lines)
  orders.placeOrder(store, o.id)
  set(iso)
  orders.payOrder(store, o.id)
  return o
}

function day() {
  const store = fx()
  const set = pinClock(store, '2026-11-30T08:00:00Z')
  const a = paidAt(store, set, 'C0001', [{ sku: 'TEA-0001', qty: 1 }], '2026-11-30T16:30:00Z') // 12-01 00:30 Beijing
  const b = paidAt(store, set, 'C0001', [{ sku: 'SET-0001', qty: 3 }], '2026-12-01T15:59:00Z') // 12-01 23:59
  const c = paidAt(store, set, 'C0004', [{ sku: 'CUP-0001', qty: 1 }], '2026-12-01T16:00:00Z') // 12-02 00:00
  const d = paidAt(store, set, 'C0004', [{ sku: 'CUP-0001', qty: 2 }], '2026-11-30T15:59:00Z') // 11-30 23:59
  const e = paidAt(store, set, 'C0001', [{ sku: 'TEA-0002', qty: 1 }], '2026-12-01T03:00:00Z')
  orders.cancelOrder(store, e.id)
  set('2026-12-02T09:00:00Z')
  orders.shipOrder(store, a.id)
  orders.deliverOrder(store, a.id)
  return { store, a, b, c, d }
}

test('t20 business day follows Beijing time', () => {
  const { store, a, b } = day()
  assert.equal(dailyReport(store, '2026-12-01'), `${a.id} C0001 58.88\n${b.id} C0001 1,268.82\nTOTAL 2 1,327.70`)
})

test('t20 neighbouring days and an empty day', () => {
  const { store, c, d } = day()
  assert.equal(dailyReport(store, '2026-12-02'), `${c.id} C0004 34.77\nTOTAL 1 34.77`)
  assert.equal(dailyReport(store, '2026-11-30').split('\n')[0], `${d.id} C0004 61.54`)
  assert.equal(dailyReport(store, '2026-12-05'), 'TOTAL 0 0.00')
})
