import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fx, pinClock } from './_fx.js'
import * as orders from '../src/orders.js'
import { transfer } from '../src/inventory.js'
import { loadStore, saveStore } from '../src/store.js'

function rich() {
  const store = fx()
  const set = pinClock(store, '2026-12-01T08:00:00Z')
  const a = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 3 }], { coupon: 'TEN' })
  orders.placeOrder(store, a.id)
  orders.payOrder(store, a.id)
  orders.setNote(store, a.id, 'gift')
  orders.shipLines(store, a.id, [{ sku: 'TEA-0002', qty: 1 }])
  orders.shipOrder(store, a.id)
  orders.deliverOrder(store, a.id)
  orders.returnOrder(store, a.id, [{ sku: 'TEA-0002', qty: 1 }], { damaged: true })
  const b = orders.createOrder(store, 'C0004', [{ sku: 'POT-0001', qty: 1 }])
  orders.placeOrder(store, b.id)
  set('2026-12-01T09:00:00Z')
  orders.expireUnpaid(store)
  transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-BJ-02', 3)
  return store
}

const plain = store => JSON.parse(JSON.stringify({
  items: [...store.items.values()],
  customers: [...store.customers.values()],
  coupons: [...store.coupons.values()],
  stock: [...store.stock.entries()].map(([k, v]) => [k, { damaged: 0, ...v }]).sort(),
  orders: [...store.orders.values()],
  audit: store.audit ?? [],
  seq: store.seq,
}))

function roundTrip(store) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 't23-')), 'data.json')
  saveStore(store, file)
  return loadStore(file)
}

test('t23 orders survive save and load with every field', () => {
  const store = rich()
  const back = roundTrip(store)
  assert.deepEqual(plain(back).orders, plain(store).orders)
})

test('t23 customers with points, stock with damaged counts, coupons and items survive', () => {
  const store = rich()
  const back = plain(roundTrip(store))
  const orig = plain(store)
  assert.ok(orig.customers.find(c => c.id === 'C0001').points > 0)
  assert.deepEqual(back.customers, orig.customers)
  assert.deepEqual(back.stock, orig.stock)
  assert.deepEqual(back.coupons, orig.coupons)
  assert.deepEqual(back.items, orig.items)
})

test('t23 audit log and order sequence survive', () => {
  const store = rich()
  const back = roundTrip(store)
  assert.ok((store.audit ?? []).length >= 3)
  assert.deepEqual(plain(back).audit, plain(store).audit)
  const next = orders.createOrder(back, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  assert.ok(!store.orders.has(next.id), `reused order id ${next.id}`)
})
