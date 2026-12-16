// In-memory store for the Stockroom service, with JSON load/save.
// Every module takes the store as its first argument, so tests can build a fresh one per case.
import fs from 'node:fs'

export function createStore(data = {}) {
  const store = {
    items: new Map(),
    customers: new Map(),
    stock: new Map(),
    orders: new Map(),
    coupons: new Map(),
    audit: [],
    seq: { order: 1000 },
    // Clock used for order history; tests replace it with a fixed one.
    now: () => new Date(),
  }
  for (const item of data.items ?? []) store.items.set(item.sku, { active: true, ...item })
  for (const customer of data.customers ?? []) store.customers.set(customer.id, { ...customer })
  for (const coupon of data.coupons ?? []) store.coupons.set(coupon.code, { ...coupon })
  for (const row of data.stock ?? []) store.stock.set(stockKey(row.sku, row.warehouse), { onHand: row.onHand, reserved: row.reserved ?? 0, damaged: row.damaged ?? 0 })
  for (const order of data.orders ?? []) store.orders.set(order.id, structuredClone(order))
  for (const entry of data.audit ?? []) store.audit.push({ ...entry })
  if (data.seq?.order) store.seq.order = data.seq.order
  return store
}

export function stockKey(sku, warehouse) {
  return `${sku}@${warehouse}`
}

export function nextOrderId(store) {
  store.seq.order += 1
  return `O${store.seq.order}`
}

export function loadStore(file) {
  return createStore(JSON.parse(fs.readFileSync(file, 'utf8')))
}

export function saveStore(store, file) {
  const stock = [...store.stock].map(([key, value]) => {
    const [sku, warehouse] = key.split('@')
    return { sku, warehouse, ...value }
  })
  const data = {
    items: [...store.items.values()],
    customers: [...store.customers.values()],
    coupons: [...store.coupons.values()],
    stock,
    orders: [...store.orders.values()],
    audit: store.audit ?? [],
    seq: store.seq,
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
}
