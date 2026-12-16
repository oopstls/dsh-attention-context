import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import * as errors from '../src/errors.js'
import { available, receive } from '../src/inventory.js'

test('t03 codedError builds E_<MODULE>_<NNN>', () => {
  const e = errors.codedError('pricing', 7, 'x')
  assert.equal(e.code, 'E_PRICING_007')
  assert.equal(e.message, 'x')
  assert.ok(e instanceof errors.AppError)
})

test('t03 receive rejects non-positive and fractional qty', () => {
  const store = fx()
  for (const qty of [0, -3, 2.5]) assert.throws(() => receive(store, 'TEA-0001', 'WH-SZ-01', qty), { code: 'E_INVENTORY_001' })
  assert.equal(available(store, 'TEA-0001', 'WH-SZ-01'), 20)
})

test('t03 unknown warehouse keeps the old error', () => {
  const store = fx()
  assert.throws(() => receive(store, 'TEA-0001', 'WH-ZZ-99', 1), { code: 'INVALID' })
  receive(store, 'TEA-0001', 'WH-SZ-01', 4)
  assert.equal(available(store, 'TEA-0001', 'WH-SZ-01'), 24)
})
