// Text reports.
import { formatMoney } from './money.js'
import { orderTotals } from './pricing.js'
import { getItem, listItems } from './catalog.js'
import { totalAvailable } from './inventory.js'

/** One line per order in the given statuses, sorted by id: "<id> <customerId> <status> <total>[ note="<note>"]". */
export function ordersReport(store, statuses = ['paid', 'shipped', 'delivered']) {
  return [...store.orders.values()]
    .filter(order => statuses.includes(order.status))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(order => `${order.id} ${order.customerId} ${order.status} ${formatMoney(orderTotals(store, order).total)}${order.note ? ` note="${order.note}"` : ''}`)
    .join('\n')
}

/** Stock table: "<sku> <warehouse> onHand=<n> reserved=<n> damaged=<n>", sorted by sku then warehouse. */
export function stockReport(store) {
  return [...store.stock]
    .map(([key, value]) => {
      const [sku, warehouse] = key.split('@')
      return { sku, warehouse, ...value }
    })
    .sort((a, b) => a.sku.localeCompare(b.sku) || a.warehouse.localeCompare(b.warehouse))
    .map(row => `${row.sku} ${row.warehouse} onHand=${row.onHand} reserved=${row.reserved} damaged=${row.damaged ?? 0}`)
    .join('\n')
}

/**
 * Active items whose available stock (all warehouses, net of reservations) is below threshold,
 * lowest first, ties by sku: "<sku> <name> available=<n>".
 */
export function lowStockReport(store, threshold) {
  return listItems(store, { activeOnly: true })
    .map(item => ({ item, n: totalAvailable(store, item.sku) }))
    .filter(row => row.n < threshold)
    .sort((a, b) => a.n - b.n || a.item.sku.localeCompare(b.item.sku))
    .map(row => `${row.item.sku} ${row.item.name} available=${row.n}`)
    .join('\n')
}

const PAID_OR_LATER = ['paid', 'partially_shipped', 'shipped', 'delivered', 'returned']

/**
 * Monthly sales by category for orders paid in business month "YYYY-MM" (Beijing time, by payment),
 * cancelled orders excluded. CSV with header "category,orders,units,revenue"; revenue is the line
 * subtotals (no discounts, tax or shipping), quoted, in report money format; highest revenue first.
 */
export function monthlySalesCsv(store, month) {
  const rows = new Map()
  for (const order of store.orders.values()) {
    if (!PAID_OR_LATER.includes(order.status)) continue
    const paid = order.history.find(h => h.status === 'paid')
    if (!paid || businessDate(paid.at).slice(0, 7) !== month) continue
    const seen = new Set()
    for (const line of order.lines) {
      const item = getItem(store, line.sku)
      const row = rows.get(item.category) ?? { category: item.category, orders: 0, units: 0, revenue: 0 }
      if (!seen.has(item.category)) row.orders += 1
      seen.add(item.category)
      row.units += line.qty
      row.revenue += item.unitPrice * line.qty
      rows.set(item.category, row)
    }
  }
  const body = [...rows.values()]
    .sort((a, b) => b.revenue - a.revenue || a.category.localeCompare(b.category))
    .map(r => `${r.category},${r.orders},${r.units},"${formatMoney(r.revenue)}"`)
  return ['category,orders,units,revenue', ...body].join('\n')
}

/** Statement for one customer: every order that is neither draft nor cancelled, then the sum. */
export function customerStatement(store, customerId) {
  const mine = [...store.orders.values()]
    .filter(order => order.customerId === customerId && order.status !== 'draft' && order.status !== 'cancelled')
    .sort((a, b) => a.id.localeCompare(b.id))
  let sum = 0
  const lines = mine.map(order => {
    const total = orderTotals(store, order).total
    sum += total
    return `${order.id} ${order.status} ${formatMoney(total)}`
  })
  return [...lines, `TOTAL ${formatMoney(sum)}`].join('\n')
}

/** Business date (Beijing time, UTC+8) of an ISO timestamp: "YYYY-MM-DD". */
export function businessDate(iso) {
  return new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 10)
}

/**
 * Orders paid on business day `date` (cancelled ones excluded), by payment time then id:
 * "<id> <customerId> <total>", then "TOTAL <count> <sum>".
 */
export function dailyReport(store, date) {
  const rows = []
  for (const order of store.orders.values()) {
    if (!PAID_OR_LATER.includes(order.status)) continue
    const paid = order.history.find(h => h.status === 'paid')
    if (!paid || businessDate(paid.at) !== date) continue
    rows.push({ order, at: paid.at, total: orderTotals(store, order).total })
  }
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.order.id.localeCompare(b.order.id))
  const sum = rows.reduce((n, r) => n + r.total, 0)
  return [...rows.map(r => `${r.order.id} ${r.order.customerId} ${formatMoney(r.total)}`), `TOTAL ${rows.length} ${formatMoney(sum)}`].join('\n')
}
