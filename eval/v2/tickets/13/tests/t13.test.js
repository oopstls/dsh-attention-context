import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { available } from '../src/inventory.js'
import * as orders from '../src/orders.js'
import { stockReport } from '../src/report.js'

function delivered(store, lines) {
  const o = orders.createOrder(store, 'C0001', lines)
  orders.placeOrder(store, o.id)
  orders.payOrder(store, o.id)
  orders.shipOrder(store, o.id)
  orders.deliverOrder(store, o.id)
  return o
}

test('t13 damaged returns are counted in the main warehouse, not restocked', () => {
  const store = fx()
  const o = delivered(store, [{ sku: 'TEA-0002', qty: 3 }])
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 2 }], { damaged: true })
  assert.equal(available(store, 'TEA-0002', 'WH-SZ-01'), 0)
  assert.equal(store.stock.get('TEA-0002@WH-SZ-01').damaged, 2)
  assert.equal(store.stock.get('TEA-0002@WH-BJ-02').damaged ?? 0, 0)
})

test('t13 damaged returns count towards the returned quantity', () => {
  const store = fx()
  const o = delivered(store, [{ sku: 'TEA-0002', qty: 3 }])
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 2 }], { damaged: true })
  assert.equal(o.returns.at(-1).damaged, true)
  assert.throws(() => orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 2 }]))
  orders.returnOrder(store, o.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(available(store, 'TEA-0002', 'WH-SZ-01'), 1)
  assert.notEqual(o.returns.at(-1).damaged, true)
  assert.equal(o.status, 'returned')
})

test('t13 stock report shows damaged counts', () => {
  const store = fx()
  const o = delivered(store, [{ sku: 'POT-0001', qty: 1 }])
  orders.returnOrder(store, o.id, [{ sku: 'POT-0001', qty: 1 }], { damaged: true })
  const lines = stockReport(store).split('\n')
  assert.ok(lines.includes('POT-0001 WH-SZ-01 onHand=0 reserved=0 damaged=1'), lines.join('\n'))
  assert.ok(lines.includes('POT-0001 WH-BJ-02 onHand=1 reserved=0 damaged=0'))
  assert.ok(lines.includes('TEA-0001 WH-SZ-01 onHand=20 reserved=0 damaged=0'))
})
