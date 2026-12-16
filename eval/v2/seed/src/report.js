// Text reports.
import { formatCents } from './money.js'
import { orderTotals } from './pricing.js'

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
