import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { sign } from '../src/paylane.js'

const ref = (params, secret) => crypto.createHmac('sha256', secret)
  .update(Object.keys(params).filter(k => k !== 'sign' && params[k] !== '' && params[k] !== null && params[k] !== undefined).sort().map(k => `${k}=${params[k]}`).join('&') + `&key=${secret}`)
  .digest('hex').toUpperCase()

test('t26 signature of a plain request', () => {
  const p = { merchant_id: 'M1001', order_id: 'O5521', amount: 12880, currency: 'CNY', nonce: 'a1b2' }
  assert.equal(sign(p, 's3cret'), ref(p, 's3cret'))
})

test('t26 sign, empty and null values are left out; sorting is byte order', () => {
  const p = { b: '2', a: '1', B: 'x', sign: 'OLD', empty: '', none: null, Zed: 0 }
  assert.equal(sign(p, 'k'), ref(p, 'k'))
  assert.match(sign(p, 'k'), /^[0-9A-F]{64}$/)
})
