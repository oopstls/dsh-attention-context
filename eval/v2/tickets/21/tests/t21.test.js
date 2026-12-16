import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx, pinClock } from './_fx.js'
import * as orders from '../src/orders.js'
import { formatMoney } from '../src/money.js'
import { monthlySalesCsv } from '../src/report.js'

function paidAt(store, set, customer, lines, iso) {
  const o = orders.createOrder(store, customer, lines)
  orders.placeOrder(store, o.id)
  set(iso)
  orders.payOrder(store, o.id)
  return o
}

function months() {
  const store = fx()
  const set = pinClock(store, '2026-10-01T08:00:00Z')
  const a = paidAt(store, set, 'C0001', [{ sku: 'TEA-0001', qty: 3 }, { sku: 'CUP-0001', qty: 2 }], '2026-11-30T23:59:00Z') // Beijing 12-01
  const b = paidAt(store, set, 'C0002', [{ sku: 'POT-0001', qty: 1 }, { sku: 'SET-0001', qty: 1 }], '2026-11-10T10:00:00Z')
  paidAt(store, set, 'C0001', [{ sku: 'TEA-0002', qty: 1 }], '2026-12-01T00:00:30Z')
  const d = paidAt(store, set, 'C0001', [{ sku: 'TEA-0001', qty: 1 }], '2026-11-05T10:00:00Z')
  orders.cancelOrder(store, d.id)
  paidAt(store, set, 'C0004', [{ sku: 'SET-0001', qty: 3 }], '2026-11-20T10:00:00Z')
  const p = paidAt(store, set, 'C0004', [{ sku: 'CUP-0001', qty: 5 }], '2026-10-31T17:00:00Z') // Beijing 11-01
  set('2026-12-02T10:00:00Z')
  orders.shipLines(store, p.id, [{ sku: 'CUP-0001', qty: 2 }])
  orders.shipOrder(store, a.id)
  orders.shipOrder(store, b.id)
  orders.deliverOrder(store, b.id)
  return store
}

test('t21 formatMoney still holds', () => {
  assert.equal(formatMoney(123456789), '1,234,567.89')
  assert.equal(formatMoney(99999), '999.99')
})

test('t21 November by Beijing business month, partial shipments included', () => {
  assert.equal(monthlySalesCsv(months(), '2026-11'), [
    'category,orders,units,revenue',
    'gift,2,4,"1,596.00"',
    'ware,2,6,"288.95"',
  ].join('\n'))
})

test('t21 December picks up the order paid late on 11-30 UTC', () => {
  assert.equal(monthlySalesCsv(months(), '2026-12'), 'category,orders,units,revenue\ntea,2,4,"210.50"\nware,1,2,"51.98"')
})

test('t21 October is empty after the shift', () => {
  assert.equal(monthlySalesCsv(months(), '2026-10'), 'category,orders,units,revenue')
})
