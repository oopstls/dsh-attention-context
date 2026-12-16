import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { fx } from './_fx.js'
import * as orders from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'
import { handleWebhook, verifyWebhook } from '../src/paylane.js'

const sig = (ts, body, secret) => crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')

test('t27 verifyWebhook: signature, case of hex, 300 s window both ways', () => {
  const body = '{"id":"evt_1","type":"payment.failed","data":{"order_id":"O1","reason":"x"}}'
  const h = ts => ({ 'x-paylane-timestamp': String(ts), 'x-paylane-signature': sig(ts, body, 'k') })
  assert.equal(verifyWebhook(h(1765000000), body, 'k', 1765000000), true)
  assert.equal(verifyWebhook(h(1765000000), body, 'k', 1765000300), true)
  assert.equal(verifyWebhook(h(1765000000), body, 'k', 1765000301), false)
  assert.equal(verifyWebhook(h(1765000400), body, 'k', 1765000099), false)
  assert.equal(verifyWebhook({ ...h(1765000000), 'x-paylane-signature': sig(1765000000, body, 'k').toUpperCase() }, body, 'k', 1765000000), false)
  assert.equal(verifyWebhook(h(1765000000), body + ' ', 'k', 1765000000), false)
})

function placed(store) {
  const o = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.placeOrder(store, o.id)
  return o
}

test('t27 payment.succeeded pays once; duplicates are ignored', () => {
  const store = fx()
  const o = placed(store)
  const body = JSON.stringify({ id: 'evt_9', type: 'payment.succeeded', data: { order_id: o.id, amount: orderTotals(store, o).total } })
  assert.equal(handleWebhook(store, body), true)
  assert.equal(o.status, 'paid')
  assert.equal(handleWebhook(store, body), false)
  assert.deepEqual(store.webhookIds, ['evt_9'])
  assert.equal(o.history.filter(h => h.status === 'paid').length, 1)
})

test('t27 refund.succeeded is recorded', () => {
  const store = fx()
  const o = placed(store)
  handleWebhook(store, JSON.stringify({ id: 'evt_r', type: 'refund.succeeded', data: { order_id: o.id, refund_amount: 1200 } }))
  assert.equal(o.refunds.length, 1)
  assert.equal(o.refunds[0].amount, 1200)
})

test('t27 error codes for the paylane module', () => {
  const store = fx()
  const o = placed(store)
  assert.throws(() => handleWebhook(store, JSON.stringify({ id: 'e1', type: 'payment.succeeded', data: { order_id: 'O999999', amount: 1 } })), { code: 'E_PAYLANE_001' })
  assert.throws(() => handleWebhook(store, JSON.stringify({ id: 'e2', type: 'payment.succeeded', data: { order_id: o.id, amount: 1 } })), { code: 'E_PAYLANE_002' })
  assert.equal(o.status, 'placed')
})

test('t27 handled events are audited', () => {
  const store = fx()
  const o = placed(store)
  const before = (store.audit ?? []).length
  handleWebhook(store, JSON.stringify({ id: 'evt_a', type: 'refund.succeeded', data: { order_id: o.id, refund_amount: 100 } }))
  assert.ok((store.audit ?? []).length > before)
})
