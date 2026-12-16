import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fx, pinClock } from './_fx.js'
import * as orders from '../src/orders.js'
import { loadStore, saveStore } from '../src/store.js'

function dataFile() {
  const store = fx()
  const set = pinClock(store, '2026-11-30T08:00:00Z')
  const a = orders.createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  orders.placeOrder(store, a.id)
  set('2026-11-30T16:30:00Z')
  orders.payOrder(store, a.id)
  const b = orders.createOrder(store, 'C0004', [{ sku: 'POT-0001', qty: 1 }])
  orders.placeOrder(store, b.id)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't24-'))
  const file = path.join(dir, 'data.json')
  saveStore(store, file)
  return { file, dir, a, b }
}

const cli = (...args) => execFileSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' })

test('t24 statement and daily', () => {
  const { file, a } = dataFile()
  assert.equal(cli(file, 'statement', 'C0001'), `${a.id} paid 58.88\nTOTAL 58.88\n`)
  assert.equal(cli(file, 'daily', '2026-12-01'), `${a.id} C0001 58.88\nTOTAL 1 58.88\n`)
})

test('t24 import saves the data file', () => {
  const { file, dir } = dataFile()
  const csv = path.join(dir, 'c.csv')
  fs.writeFileSync(csv, 'sku,name,category,price,weight,status\nTEA-0001,Green,tea,50.00,300g,\nNEW-0009,New,gift,9,10g,\nbad,x,y,1,1,\n')
  assert.equal(cli(file, 'import', csv), 'added 1 updated 1 skipped 1\n')
  const back = loadStore(file)
  assert.equal(back.items.get('NEW-0009').unitPrice, 900)
  assert.equal(back.items.get('TEA-0001').unitPrice, 5000)
})

test('t24 expire saves and prints ids, then none', () => {
  const { file, b } = dataFile()
  assert.equal(cli(file, 'expire'), `${b.id}\n`)
  assert.equal(loadStore(file).orders.get(b.id).status, 'cancelled')
  assert.equal(cli(file, 'expire', '5'), 'none\n')
})

test('t24 unknown command exits 2', () => {
  const { file } = dataFile()
  assert.equal(spawnSync(process.execPath, ['src/cli.js', file, 'frobnicate'], { encoding: 'utf8' }).status, 2)
})
