import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sampleStore } from './helpers.js'
import { addItem, getItem, listItems } from '../src/catalog.js'
import { available, pickWarehouse, receive, reserve, transfer } from '../src/inventory.js'
import { cancelOrder, createOrder, deliverOrder, payOrder, placeOrder, returnOrder, setNote, shipOrder } from '../src/orders.js'
import { orderTotals } from '../src/pricing.js'
import { formatCents, formatMoney, parseCents, roundCents } from '../src/money.js'
import { lowStockReport, ordersReport } from '../src/report.js'

test('money helpers', () => {
  assert.equal(roundCents(2.5), 3)
  assert.equal(roundCents(-2.5), -3)
  assert.equal(formatCents(123456), '1234.56')
  assert.equal(formatCents(-5), '-0.05')
  assert.equal(parseCents('12.3'), 1230)
})

test('catalog add and list', () => {
  const store = sampleStore()
  addItem(store, { sku: 'TEA-0003', name: 'Black tea', category: 'tea', unitPrice: 3900 })
  assert.equal(getItem(store, 'TEA-0003').unitPrice, 3900)
  assert.deepEqual(listItems(store, { category: 'tea' }).map(i => i.sku), ['TEA-0001', 'TEA-0002', 'TEA-0003'])
  assert.throws(() => addItem(store, { sku: 'bad', unitPrice: 1 }), { code: 'INVALID' })
})

test('inventory reserve and pick', () => {
  const store = sampleStore()
  assert.equal(pickWarehouse(store, 'CUP-0001', 5), 'WH-CD-03')
  reserve(store, 'CUP-0001', 'WH-SZ-01', 3)
  assert.equal(available(store, 'CUP-0001', 'WH-SZ-01'), 0)
  assert.throws(() => reserve(store, 'CUP-0001', 'WH-SZ-01', 1), { code: 'OUT_OF_STOCK' })
  receive(store, 'CUP-0001', 'WH-SZ-01', 4)
  assert.equal(available(store, 'CUP-0001', 'WH-SZ-01'), 4)
})

test('order lifecycle', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 2 }, { sku: 'CUP-0001', qty: 4 }])
  placeOrder(store, order.id)
  assert.deepEqual(order.lines.map(l => l.warehouse), ['WH-SZ-01', 'WH-CD-03'])
  payOrder(store, order.id)
  shipOrder(store, order.id)
  assert.equal(available(store, 'TEA-0001', 'WH-SZ-01'), 18)
  assert.equal(order.status, 'shipped')
})

test('cancel releases reservations', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'POT-0001', qty: 2 }])
  placeOrder(store, order.id)
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 0)
  cancelOrder(store, order.id)
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 2)
})

test('coupon totals', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }], { coupon: 'TEN' })
  assert.deepEqual(orderTotals(store, order), { subtotal: 13300, tierDiscount: 0, couponDiscount: 1330, discount: 1330, tax: 718, shipping: 800, total: 13488 })
  order.coupon = 'OLD'
  assert.equal(orderTotals(store, order).discount, 0)
})

test('orders report', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0002', [{ sku: 'TEA-0001', qty: 1 }])
  placeOrder(store, order.id)
  payOrder(store, order.id)
  assert.equal(ordersReport(store), `${order.id} C0002 paid 57.70`)
})

test('fixed coupon never makes a total negative', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' })
  assert.deepEqual(orderTotals(store, order), { subtotal: 2599, tierDiscount: 0, couponDiscount: 2000, discount: 2000, tax: 36, shipping: 800, total: 1435 })
  const small = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 1 }], { coupon: 'MINUS20' })
  small.lines[0].qty = 0.5
  assert.equal(orderTotals(store, small).total >= 0, true)
})

test('receive rejects bad quantities with a coded error', () => {
  const store = sampleStore()
  for (const qty of [0, -2, 1.5]) assert.throws(() => receive(store, 'TEA-0001', 'WH-SZ-01', qty), { code: 'E_INVENTORY_001' })
  assert.throws(() => receive(store, 'TEA-0001', 'WH-XX-09', 1), { code: 'INVALID' })
})

test('member tier discount and coupon do not stack', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0002', [{ sku: 'TEA-0002', qty: 4 }], { coupon: 'TEN' })
  const t = orderTotals(store, order)
  assert.equal(t.tierDiscount, 0)
  assert.equal(t.couponDiscount, 2660)
  assert.equal(t.tax, 2155)
})

test('low stock report', () => {
  const store = sampleStore()
  assert.equal(lowStockReport(store, 6), 'POT-0001 Clay teapot available=2\nTEA-0002 Oolong 250g available=5')
})

test('returns go back to the main warehouse', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  for (const step of [placeOrder, payOrder, shipOrder, deliverOrder]) step(store, order.id)
  returnOrder(store, order.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(available(store, 'TEA-0002', 'WH-SZ-01'), 1)
  assert.equal(order.status, 'delivered')
  assert.throws(() => returnOrder(store, order.id, [{ sku: 'TEA-0002', qty: 2 }]), { code: 'E_ORDERS_002' })
  returnOrder(store, order.id, [{ sku: 'TEA-0002', qty: 1 }])
  assert.equal(order.status, 'returned')
})

test('cancelling a paid order releases its reservation', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'POT-0001', qty: 2 }])
  placeOrder(store, order.id)
  payOrder(store, order.id)
  cancelOrder(store, order.id)
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 2)
})

test('transfer moves available stock', () => {
  const store = sampleStore()
  transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-SZ-01', 10)
  assert.equal(available(store, 'CUP-0001', 'WH-SZ-01'), 13)
  assert.throws(() => transfer(store, 'CUP-0001', 'WH-SZ-01', 'WH-SZ-01', 1), { code: 'E_INVENTORY_003' })
})

test('report money format', () => {
  assert.equal(formatMoney(123456789), '1,234,567.89')
  assert.equal(formatMoney(5), '0.05')
  assert.equal(formatMoney(-150000), '-1,500.00')
})

test('damaged returns are counted, not restocked', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  for (const step of [placeOrder, payOrder, shipOrder, deliverOrder]) step(store, order.id)
  returnOrder(store, order.id, [{ sku: 'TEA-0002', qty: 2 }], { damaged: true })
  assert.equal(available(store, 'TEA-0002', 'WH-SZ-01'), 0)
  assert.equal(order.status, 'returned')
})

test('order notes', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0002', [{ sku: 'TEA-0001', qty: 1 }])
  placeOrder(store, order.id)
  payOrder(store, order.id)
  setNote(store, order.id, 'gift wrap')
  assert.equal(ordersReport(store), `${order.id} C0002 paid 57.70 note="gift wrap"`)
  assert.throws(() => setNote(store, order.id, 'x'.repeat(201)), { code: 'E_ORDERS_003' })
})

test('orders report uses the report money format', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'POT-0001', qty: 2 }])
  placeOrder(store, order.id)
  payOrder(store, order.id)
  assert.equal(ordersReport(store), `${order.id} C0001 paid 337.08`)
})

test('legacy catalog import', async () => {
  const { importCatalogCsv } = await import('../src/importer.js')
  const store = sampleStore()
  const r = importCatalogCsv(store, 'sku,name,category,price,weight,status\nTEA-0001,"Green, new",tea,"¥1,050.00",0.3kg,\nbad,x,tea,1,1,\n')
  assert.deepEqual(r, { added: 0, updated: 1, skipped: [{ line: 3, reason: 'bad_sku' }] })
  assert.equal(store.items.get('TEA-0001').unitPrice, 105000)
})

test('audit trail for transfers and notes', () => {
  const store = sampleStore()
  transfer(store, 'CUP-0001', 'WH-CD-03', 'WH-SZ-01', 2)
  assert.equal(store.audit.at(-1).event, 'inventory.transfer')
})

test('partial shipments', async () => {
  const { shipLines } = await import('../src/orders.js')
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'CUP-0001', qty: 6 }])
  placeOrder(store, order.id)
  payOrder(store, order.id)
  shipLines(store, order.id, [{ sku: 'CUP-0001', qty: 2 }])
  assert.equal(order.status, 'partially_shipped')
  assert.throws(() => cancelOrder(store, order.id))
  shipOrder(store, order.id)
  assert.equal(order.status, 'shipped')
  assert.equal(store.stock.get('CUP-0001@WH-CD-03').onHand, 24)
})

test('unpaid orders expire after 30 minutes', async () => {
  const { expireUnpaid } = await import('../src/orders.js')
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'POT-0001', qty: 2 }])
  placeOrder(store, order.id)
  const t = Date.now() + 3_600_000
  store.now = () => new Date(t)
  assert.deepEqual(expireUnpaid(store), [order.id])
  assert.equal(available(store, 'POT-0001', 'WH-BJ-02'), 2)
})

test('daily report uses Beijing business days', async () => {
  const { dailyReport } = await import('../src/report.js')
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0001', qty: 1 }])
  placeOrder(store, order.id)
  store.now = () => new Date('2026-11-30T16:30:00Z')
  payOrder(store, order.id)
  assert.equal(dailyReport(store, '2026-12-01'), `${order.id} C0001 58.88\nTOTAL 1 58.88`)
})

test('points on delivery, reversed on full return', () => {
  const store = sampleStore()
  const order = createOrder(store, 'C0001', [{ sku: 'TEA-0002', qty: 2 }])
  for (const step of [placeOrder, payOrder, shipOrder, deliverOrder]) step(store, order.id)
  assert.equal(store.customers.get('C0001').points, 13)
  returnOrder(store, order.id, [{ sku: 'TEA-0002', qty: 2 }])
  assert.equal(store.customers.get('C0001').points, 0)
})
