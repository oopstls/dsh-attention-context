import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import * as orders from '../src/orders.js'
import { ordersReport } from '../src/report.js'

function paid(store, customer, lines) {
  const o = orders.createOrder(store, customer, lines)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  return o
}

test('t14 notes appear in the orders report', () => {
  const store = fx()
  const a = paid(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  const b = paid(store, 'C0004', [{ sku: 'CUP-0001', qty: 1 }])
  orders.setNote(store, a.id, 'leave at the door')
  const lines = ordersReport(store).split('\n')
  assert.equal(lines[0], `${a.id} C0001 paid 58.88 note="leave at the door"`)
  assert.equal(lines[1], `${b.id} C0004 paid 34.77`)
})

test('t14 empty string clears the note', () => {
  const store = fx()
  const a = paid(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.setNote(store, a.id, 'x')
  orders.setNote(store, a.id, '')
  assert.equal(a.note, undefined)
  assert.equal(ordersReport(store), `${a.id} C0001 paid 58.88`)
})

test('t14 length counts code points', () => {
  const store = fx()
  const a = paid(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.setNote(store, a.id, '🍵'.repeat(200))
  assert.equal([...a.note].length, 200)
  assert.throws(() => orders.setNote(store, a.id, '🍵'.repeat(201)))
})

test('t14 error codes continue the orders numbering', () => {
  const store = fx()
  const a = paid(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  assert.throws(() => orders.setNote(store, a.id, 'y'.repeat(201)), { code: 'E_ORDERS_003' })
  orders.cancelOrder(store, a.id)
  assert.throws(() => orders.setNote(store, a.id, 'late'), { code: 'E_ORDERS_004' })
})
