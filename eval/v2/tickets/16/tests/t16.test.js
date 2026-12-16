import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fx } from './_fx.js'
import { createStore } from '../src/store.js'
import { importCatalogCsv } from '../src/importer.js'

const truth = JSON.parse(fs.readFileSync(new URL('./t16-truth.json', import.meta.url), 'utf8'))
const csv = rows => ['sku,name,category,price,weight,status', ...rows].join('\n') + '\n'

test('t16 formats: quotes, yuan with ¥ and thousands, kg and grams, status', () => {
  const store = createStore()
  const r = importCatalogCsv(store, csv([
    'TEA-0100,"Lotus, ""first flush""",tea,"¥1,299.50",0.25kg,inactive',
    'CUP-0100,Plain cup,ware,48,300g,',
    'POT-0100,Pot,ware,12.30,900,active',
  ]))
  assert.deepEqual(r, { added: 3, updated: 0, skipped: [] })
  assert.deepEqual(store.items.get('TEA-0100'), { sku: 'TEA-0100', name: 'Lotus, "first flush"', category: 'tea', unitPrice: 129950, weightGrams: 250, active: false })
  assert.equal(store.items.get('CUP-0100').unitPrice, 4800)
  assert.equal(store.items.get('CUP-0100').active, true)
  assert.equal(store.items.get('POT-0100').weightGrams, 900)
})

test('t16 invalid rows are skipped with the first reason, by line number', () => {
  const r = importCatalogCsv(createStore(), csv([
    'tea-0001,x,tea,1.00,1g,',
    'TEA-0002,x,tea,-1.00,1g,',
    'TEA-0003,x,tea,1.234,1g,',
    'TEA-0004,x,tea,1.00,1lb,',
    'bad,x,tea,oops,heavy,',
    'TEA-0005,x,tea,,1g,',
  ]))
  assert.deepEqual(r.skipped, [
    { line: 2, reason: 'bad_sku' }, { line: 3, reason: 'bad_price' }, { line: 4, reason: 'bad_price' },
    { line: 5, reason: 'bad_weight' }, { line: 6, reason: 'bad_sku' }, { line: 7, reason: 'bad_price' },
  ])
  assert.equal(r.added, 0)
})

test('t16 repeated sku: last valid row wins; existing items count as updated', () => {
  const store = fx()
  const r = importCatalogCsv(store, csv([
    'TEA-0001,Green A,tea,10.00,100g,',
    'TEA-0001,Green B,tea,20.00,200g,',
    'TEA-0001,Green C,tea,bad,200g,',
    'NEW-0001,New,gift,5,5g,',
    'NEW-0001,New 2,gift,6,5g,',
  ]))
  assert.deepEqual(r, { added: 1, updated: 1, skipped: [{ line: 4, reason: 'bad_price' }] })
  assert.equal(store.items.get('TEA-0001').name, 'Green B')
  assert.equal(store.items.get('TEA-0001').unitPrice, 2000)
  assert.equal(store.items.get('NEW-0001').unitPrice, 600)
})

test('t16 the real legacy export', () => {
  const store = createStore()
  const r = importCatalogCsv(store, fs.readFileSync('data/legacy-catalog.csv', 'utf8'))
  assert.equal(r.added, truth.added)
  assert.equal(r.updated, 0)
  assert.deepEqual(r.skipped, truth.skipped)
  for (const item of truth.sample) assert.deepEqual(store.items.get(item.sku), item)
})
