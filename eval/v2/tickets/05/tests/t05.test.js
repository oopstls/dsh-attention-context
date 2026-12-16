import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fx } from './_fx.js'
import { addItem } from '../src/catalog.js'
import { reserve } from '../src/inventory.js'
import { lowStockReport } from '../src/report.js'

test('t05 low stock lists active items under the threshold, lowest first', () => {
  const store = fx()
  assert.equal(lowStockReport(store, 6), [
    'POT-0001 Clay teapot available=2',
    'SET-0001 Gift set available=4',
    'TEA-0002 Oolong 250g available=5',
  ].join('\n'))
})

test('t05 items without stock count as zero; inactive items are left out', () => {
  const store = fx()
  addItem(store, { sku: 'TEA-0005', name: 'White tea', category: 'tea', unitPrice: 5000 })
  const out = lowStockReport(store, 3).split('\n')
  assert.deepEqual(out, ['TEA-0005 White tea available=0', 'POT-0001 Clay teapot available=2'])
})

test('t05 reservations reduce availability; ties sort by sku', () => {
  const store = fx()
  reserve(store, 'TEA-0002', 'WH-BJ-02', 3)
  reserve(store, 'SET-0001', 'WH-CD-03', 2)
  assert.equal(lowStockReport(store, 3), 'POT-0001 Clay teapot available=2\nSET-0001 Gift set available=2\nTEA-0002 Oolong 250g available=2')
  assert.equal(lowStockReport(store, 1), '')
})
