import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const truth = JSON.parse(fs.readFileSync(new URL('./t25-truth.json', import.meta.url), 'utf8'))
const read = () => JSON.parse(fs.readFileSync('answers/t25.json', 'utf8'))

test('t25 orders charged more than once', () => {
  assert.deepEqual(read().orders, truth.orders)
})

test('t25 overcharged amount', () => {
  assert.equal(Number(read().overchargedCents), truth.overchargedCents)
})
