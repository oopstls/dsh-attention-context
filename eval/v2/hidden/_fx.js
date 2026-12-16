// Fixture for the hidden tests. Uses only createStore's data format, which no ticket changes.
import { createStore } from '../src/store.js'

export function fx() {
  const store = createStore({
    items: [
      { sku: 'TEA-0001', name: 'Green tea 250g', category: 'tea', unitPrice: 4800, weightGrams: 300, active: true },
      { sku: 'TEA-0002', name: 'Oolong 250g', category: 'tea', unitPrice: 6650, weightGrams: 300, active: true },
      { sku: 'TEA-0009', name: 'Old pu-erh', category: 'tea', unitPrice: 12000, weightGrams: 350, active: false },
      { sku: 'CUP-0001', name: 'Glass cup', category: 'ware', unitPrice: 2599, weightGrams: 420, active: true },
      { sku: 'POT-0001', name: 'Clay teapot', category: 'ware', unitPrice: 15900, weightGrams: 900, active: true },
      { sku: 'SET-0001', name: 'Gift set', category: 'gift', unitPrice: 39900, weightGrams: 2400, active: true },
    ],
    customers: [
      { id: 'C0001', name: 'Lin', tier: 'standard', region: 'east' },
      { id: 'C0002', name: 'Zhao', tier: 'gold', region: 'north' },
      { id: 'C0003', name: 'Qian', tier: 'platinum', region: 'south' },
      { id: 'C0004', name: 'Sun', tier: 'standard', region: 'west' },
      { id: 'C0005', name: 'Zhou', tier: 'standard', region: 'north' },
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
      { sku: 'SET-0001', warehouse: 'WH-CD-03', onHand: 4 },
    ],
  })
  let t = Date.parse('2026-11-02T09:00:00Z')
  store.now = () => new Date((t += 60_000))
  return store
}

/** Store clock pinned to a given ISO time until changed with the returned setter. */
export function pinClock(store, iso) {
  let now = new Date(iso)
  store.now = () => new Date(now)
  return next => { now = new Date(next) }
}
