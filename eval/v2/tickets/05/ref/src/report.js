// Text reports.
import { formatCents } from './money.js'
import { orderTotals } from './pricing.js'
import { listItems } from './catalog.js'
import { totalAvailable } from './inventory.js'

/** One line per order in the given statuses, sorted by id: "<id> <customerId> <status> <total>". */
export function ordersReport(store, statuses = ['paid', 'shipped', 'delivered']) {
  return [...store.orders.values()]
    .filter(order => statuses.includes(order.status))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(order => `${order.id} ${order.customerId} ${order.status} ${formatCents(orderTotals(store, order).total)}`)
    .join('\n')
}

/** Stock table: "<sku> <warehouse> onHand=<n> reserved=<n>", sorted by sku then warehouse. */
export function stockReport(store) {
  return [...store.stock]
    .map(([key, value]) => {
      const [sku, warehouse] = key.split('@')
      return { sku, warehouse, ...value }
    })
    .sort((a, b) => a.sku.localeCompare(b.sku) || a.warehouse.localeCompare(b.warehouse))
    .map(row => `${row.sku} ${row.warehouse} onHand=${row.onHand} reserved=${row.reserved}`)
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
