import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import * as orders from '../src/orders.js'
import { customerStatement, ordersReport } from '../src/report.js'

function paid(store, customer, lines) {
  const o = orders.createOrder(store, customer, lines)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  return o
}

test('t15 orders report amounts use the report money format', () => {
  const store = fx()
  // 3 x 39900 = 119700, free shipping, tax 6% = 7182 -> 126882
  const a = paid(store, 'C0001', [{ sku: 'SET-0001', qty: 3 }])
  const b = paid(store, 'C0004', [{ sku: 'CUP-0001', qty: 1 }])
  assert.equal(ordersReport(store), `${a.id} C0001 paid 1,268.82\n${b.id} C0004 paid 34.77`)
})

test('t15 customer statement', () => {
  const store = fx()
  const a = paid(store, 'C0001', [{ sku: 'SET-0001', qty: 3 }])
  orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  const c = paid(store, 'C0001', [{ sku: 'TEA-0002', qty: 1 }])
  orders.cancelOrder(store, c.id)
  const d = paid(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.shipOrder(store, d.id)
  orders.deliverOrder(store, d.id)
  paid(store, 'C0002', [{ sku: 'TEA-0001', qty: 1 }])
  assert.equal(customerStatement(store, 'C0001'), [
    `${a.id} paid 1,268.82`,
    `${d.id} delivered 58.88`,
    'TOTAL 1,327.70',
  ].join('\n'))
})

test('t15 statement for a customer without orders', () => {
  assert.equal(customerStatement(fx(), 'C0005'), 'TOTAL 0.00')
})
