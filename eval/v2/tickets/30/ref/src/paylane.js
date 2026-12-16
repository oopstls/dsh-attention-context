// PayLane payment gateway (docs/paylane-api.md).
import crypto from 'node:crypto'
import { codedError } from './errors.js'
import { audit } from './log.js'
import { getOrder, payOrder } from './orders.js'
import { orderTotals } from './pricing.js'

/** Request signature per "Request signing": sorted non-empty params, &key=secret, HMAC-SHA256, uppercase hex. */
export function sign(params, secret) {
  const canonical = Object.keys(params)
    .filter(k => k !== 'sign' && params[k] !== '' && params[k] !== null && params[k] !== undefined)
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&')
  return crypto.createHmac('sha256', secret).update(`${canonical}&key=${secret}`).digest('hex').toUpperCase()
}

/** Webhook check per "Webhooks": lowercase hex HMAC of `<timestamp>.<raw body>`, within 300 s of now. */
export function verifyWebhook(headers, rawBody, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const ts = headers['x-paylane-timestamp']
  const given = headers['x-paylane-signature']
  if (ts === undefined || given === undefined) return false
  if (Math.abs(nowSeconds - Number(ts)) > 300) return false
  const want = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex')
  return given === want
}

/**
 * Apply a verified webhook body. Each event id is processed once (later deliveries return false).
 * payment.succeeded pays a placed order whose total matches; refund.succeeded records a refund.
 */
export function handleWebhook(store, rawBody) {
  const event = JSON.parse(rawBody)
  store.webhookIds ??= []
  if (store.webhookIds.includes(event.id)) return false
  const order = store.orders.get(event.data?.order_id)
  if (!order) throw codedError('paylane', 1, `unknown order ${event.data?.order_id}`)
  if (event.type === 'payment.succeeded') {
    const total = orderTotals(store, order).total
    if (Number(event.data.amount) !== total) throw codedError('paylane', 2, `paid ${event.data.amount}, order total ${total}`)
    if (order.status === 'placed') payOrder(store, order.id)
  } else if (event.type === 'refund.succeeded') {
    order.refunds ??= []
    order.refunds.push({ amount: Number(event.data.refund_amount), at: store.now().toISOString() })
  }
  store.webhookIds.push(event.id)
  audit(store, 'paylane.webhook', { id: event.id, type: event.type, order: order.id })
  return true
}

/** Error codes the gateway says to retry with backoff ("Error codes" table). */
const RETRYABLE = new Set(['PL1003', 'PL1010', 'PL1011', 'PL1016', 'PL1018', 'PL1021', 'PL1028', 'PL1035', 'PL1042', 'PL1044', 'PL1045', 'PL1053', 'PL1055', 'PL1060'])

export function isRetryable(code) {
  return RETRYABLE.has(code)
}

const DAY = 86_400_000

/**
 * Ask PayLane for a refund, checked against its refund rules: the payment must have succeeded, at
 * least 100 fen, the total refunded never above the amount paid, at most 180 whole days after payment.
 */
export function requestRefund(store, id, amount) {
  const order = getOrder(store, id)
  const paid = order.history.find(h => h.status === 'paid')
  if (!paid) throw codedError('paylane', 3, `order ${id} has no successful payment`)
  const refunded = (order.refunds ?? []).reduce((n, r) => n + r.amount, 0)
  if (!Number.isInteger(amount) || amount < 100 || refunded + amount > orderTotals(store, order).total) {
    throw codedError('paylane', 4, `refund of ${amount} not allowed for ${id}`)
  }
  if (Math.floor((store.now().getTime() - Date.parse(paid.at)) / DAY) > 180) throw codedError('paylane', 5, `payment of ${id} is older than 180 days`)
  order.refunds ??= []
  const refund = { amount, at: store.now().toISOString(), requested: true }
  order.refunds.push(refund)
  audit(store, 'paylane.refund', { id, amount })
  return refund
}
