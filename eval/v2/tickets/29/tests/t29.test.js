import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { cheapestCarrier } from '../src/carriers.js'

const samples = JSON.parse(fs.readFileSync(new URL('./t29-truth.json', import.meta.url), 'utf8'))

for (const region of ['north', 'east', 'south', 'west']) {
  test(`t29 cheapest carrier, ${region}`, () => {
    const wrong = samples.filter(s => s.region === region)
      .filter(s => JSON.stringify(cheapestCarrier(s.region, s.grams)) !== JSON.stringify(s.quote))
      .map(s => `${s.grams} g: got ${JSON.stringify(cheapestCarrier(s.region, s.grams))}, want ${JSON.stringify(s.quote)}`)
    assert.deepEqual(wrong, [])
  })
}
