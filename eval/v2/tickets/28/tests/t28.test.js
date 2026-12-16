import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { isRetryable } from '../src/paylane.js'

const table = JSON.parse(fs.readFileSync(new URL('./t28-truth.json', import.meta.url), 'utf8'))

for (let part = 0; part < 4; part += 1) {
  test(`t28 retryable codes from the error table, part ${part + 1}/4`, () => {
    const wrong = table.slice(part * 15, part * 15 + 15).filter(e => isRetryable(e.code) !== e.retryable).map(e => e.code)
    assert.deepEqual(wrong, [])
  })
}

test('t28 unknown codes are not retryable', () => {
  assert.equal(isRetryable('PL9999'), false)
  assert.equal(isRetryable(''), false)
})
