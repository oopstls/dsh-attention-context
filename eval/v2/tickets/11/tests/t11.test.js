import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { available, reserve, transfer } from '../src/inventory.js'

test('t11 transfer moves onHand between warehouses', () => {
  const store = fx()
  transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-BJ-02', 12)
  assert.equal(store.stock.get('CUP-0001@WH-CD-03').onHand, 18)
  assert.equal(store.stock.get('CUP-0001@WH-BJ-02').onHand, 12)
  assert.equal(available(store, 'CUP-0001', 'WH-BJ-02'), 12)
})

test('t11 reserved units cannot be transferred', () => {
  const store = fx()
  reserve(store, 'TEA-0002', 'WH-BJ-02', 3)
  transfer(store, 'TEA-0002', 'WH-BJ-02', 'WH-SZ-01', 2)
  assert.equal(store.stock.get('TEA-0002@WH-BJ-02').onHand, 3)
  assert.equal(store.stock.get('TEA-0002@WH-BJ-02').reserved, 3)
  assert.throws(() => transfer(store, 'TEA-0002', 'WH-BJ-02', 'WH-SZ-01', 1))
})

test('t11 error codes continue the inventory numbering', () => {
  const store = fx()
  for (const qty of [0, -1, 1.5]) assert.throws(() => transfer(store, 'TEA-0001', 'WH-SZ-01', 'WH-BJ-02', qty), { code: 'E_INVENTORY_002' })
  assert.throws(() => transfer(store, 'TEA-0001', 'WH-SZ-01', 'WH-SZ-01', 1), { code: 'E_INVENTORY_003' })
  assert.throws(() => transfer(store, 'TEA-0001', 'WH-SZ-01', 'WH-BJ-02', 21), { code: 'E_INVENTORY_004' })
})

test('t11 unknown warehouse keeps the existing error', () => {
  const store = fx()
  assert.throws(() => transfer(store, 'TEA-0001', 'WH-SZ-01', 'WH-XX-01', 1), { code: 'INVALID' })
  assert.equal(store.stock.get('TEA-0001@WH-SZ-01').onHand, 20)
})
