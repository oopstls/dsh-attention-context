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

function november() {
  const store = fx()
  const set = pinClock(store, '2026-11-01T08:00:00Z')
  const a = paidAt(store, set, 'C0001', [{ sku: 'TEA-0001', qty: 3 }, { sku: 'CUP-0001', qty: 2 }], '2026-11-30T23:59:00Z')
  const b = paidAt(store, set, 'C0002', [{ sku: 'POT-0001', qty: 1 }, { sku: 'SET-0001', qty: 1 }], '2026-11-10T10:00:00Z')
  paidAt(store, set, 'C0001', [{ sku: 'TEA-0002', qty: 1 }], '2026-12-01T00:00:30Z')
  const d = paidAt(store, set, 'C0001', [{ sku: 'TEA-0001', qty: 1 }], '2026-11-05T10:00:00Z')
  orders.cancelOrder(store, d.id)
  const e = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.placeOrder(store, e.id)
  paidAt(store, set, 'C0004', [{ sku: 'SET-0001', qty: 3 }], '2026-11-20T10:00:00Z')
  set('2026-12-02T10:00:00Z')
  orders.shipOrder(store, a.id)
  orders.shipOrder(store, b.id)
  orders.deliverOrder(store, b.id)
  return store
}

test('t12 formatMoney', () => {
  assert.equal(formatMoney(123456789), '1,234,567.89')
  assert.equal(formatMoney(100000), '1,000.00')
  assert.equal(formatMoney(99999), '999.99')
  assert.equal(formatMoney(5), '0.05')
})

test('t12 monthly sales by category', () => {
  assert.equal(monthlySalesCsv(november(), '2026-11'), [
    'category,orders,units,revenue',
    'gift,2,4,"1,596.00"',
    'ware,2,3,"210.98"',
    'tea,1,3,"144.00"',
  ].join('\n'))
})

test('t12 month boundary is UTC by payment time', () => {
  assert.equal(monthlySalesCsv(november(), '2026-12'), 'category,orders,units,revenue\ntea,1,1,"66.50"')
})

test('t12 empty month gives only the header', () => {
  assert.equal(monthlySalesCsv(november(), '2026-10'), 'category,orders,units,revenue')
})
