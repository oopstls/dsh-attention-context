import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const truth = JSON.parse(fs.readFileSync(new URL('./t07-truth.json', import.meta.url), 'utf8'))
const read = () => JSON.parse(fs.readFileSync('answers/t7.json', 'utf8'))

for (const code of Object.keys(truth)) {
  test(`t07 count of ${code} on /api/orders on 2026-11-15`, () => {
    assert.equal(Number(read()[code]), truth[code])
  })
}

test('t07 no other status codes', () => {
  assert.deepEqual(Object.keys(read()).sort(), Object.keys(truth).sort())
})
