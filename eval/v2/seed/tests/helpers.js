// Shared fixtures for tests.
import { createStore } from '../src/store.js'

export function sampleStore() {
  const store = createStore({
    items: [
      { sku: 'TEA-0001', name: 'Green tea 250g', category: 'tea', unitPrice: 4800, weightGrams: 300 },
      { sku: 'TEA-0002', name: 'Oolong 250g', category: 'tea', unitPrice: 6650, weightGrams: 300 },
      { sku: 'CUP-0001', name: 'Glass cup', category: 'ware', unitPrice: 2599, weightGrams: 420 },
      { sku: 'POT-0001', name: 'Clay teapot', category: 'ware', unitPrice: 15900, weightGrams: 900 },
    ],
    customers: [
      { id: 'C0001', name: 'Lin', tier: 'standard', region: 'east' },
      { id: 'C0002', name: 'Zhao', tier: 'gold', region: 'north' },
      { id: 'C0003', name: 'Qian', tier: 'platinum', region: 'south' },
    ],
    coupons: [
      { code: 'TEN', percent: 10 },
      { code: 'MINUS20', amount: 2000 },
      { code: 'OLD', percent: 50, active: false },
    ],
    stock: [
      { sku: 'TEA-0001', warehouse: 'WH-SZ-01', onHand: 20 },
      { sku: 'TEA-0002', warehouse: 'WH-BJ-02', onHand: 5 },
      { sku: 'CUP-0001', warehouse: 'WH-SZ-01', onHand: 3 },
      { sku: 'CUP-0001', warehouse: 'WH-CD-03', onHand: 30 },
      { sku: 'POT-0001', warehouse: 'WH-BJ-02', onHand: 2 },
    ],
  })
  let t = Date.parse('2026-11-02T09:00:00Z')
  store.now = () => new Date((t += 60_000))
  return store
}
