#!/usr/bin/env node
// Deterministically writes the production logs that some tickets ask the agent to investigate,
// into <seed>/logs, and the expected answers into tickets/<n>/truth.json.
//   node build-logs.mjs
import fs from 'node:fs'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const logs = path.join(here, 'seed/logs')
fs.mkdirSync(logs, { recursive: true })

let seed = 20261213
function rand() {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed / 2147483648
}
const pick = list => list[Math.floor(rand() * list.length)]
const pad = (n, w = 2) => String(n).padStart(w, '0')
const skus = ['TEA-0001', 'TEA-0002', 'TEA-0007', 'CUP-0001', 'CUP-0004', 'POT-0001', 'POT-0003', 'SET-0002']
const customers = Array.from({ length: 60 }, (_, i) => `C${pad(i + 1, 4)}`)
const workers = ['web-1', 'web-2', 'worker-1']

function appLine(time, level, worker, message) {
  return `${time.toISOString()} ${level.padEnd(5)} [${worker}] ${message}`
}

// app-2026-11-30.log: routine traffic; orders using the fixed-amount coupon on small baskets come out negative.
{
  const out = []
  let t = Date.parse('2026-11-30T00:00:00Z')
  let order = 52000
  for (let i = 0; i < 2600; i += 1) {
    t += Math.floor(rand() * 30_000)
    const time = new Date(t)
    const r = rand()
    if (r < 0.55) {
      order += 1
      const sub = 1500 + Math.floor(rand() * 40000)
      const coupon = rand() < 0.2 ? pick(['TEN', 'WELCOME5']) : ''
      const disc = coupon === 'TEN' ? Math.round(sub / 10) : coupon === 'WELCOME5' ? Math.round(sub / 20) : 0
      out.push(appLine(time, 'INFO', pick(workers), `order O${order} placed customer=${pick(customers)} subtotal=${sub} coupon=${coupon || '-'} discount=${disc} total=${sub - disc}`))
    } else if (r < 0.58) {
      order += 1
      const sub = 800 + Math.floor(rand() * 1100)
      out.push(appLine(time, 'INFO', pick(workers), `order O${order} placed customer=${pick(customers)} subtotal=${sub} coupon=MINUS20 discount=2000 total=${sub - 2000}`))
      out.push(appLine(new Date(t + 40), 'WARN', 'worker-1', `payment gateway rejected O${order}: amount must be >= 0 (got ${sub - 2000})`))
    } else if (r < 0.62) {
      order += 1
      const sub = 25000 + Math.floor(rand() * 30000)
      out.push(appLine(time, 'INFO', pick(workers), `order O${order} placed customer=${pick(customers)} subtotal=${sub} coupon=MINUS20 discount=2000 total=${sub - 2000}`))
    } else if (r < 0.8) {
      out.push(appLine(time, 'INFO', pick(workers), `GET /api/items/${pick(skus)} 200 ${3 + Math.floor(rand() * 40)}ms`))
    } else if (r < 0.95) {
      out.push(appLine(time, 'DEBUG', pick(workers), `cache refresh catalog entries=${180 + Math.floor(rand() * 20)} took=${Math.floor(rand() * 90)}ms`))
    } else {
      out.push(appLine(time, 'WARN', pick(workers), `slow query stock_by_sku ${200 + Math.floor(rand() * 800)}ms`))
    }
  }
  fs.writeFileSync(path.join(logs, 'app-2026-11-30.log'), out.join('\n') + '\n')
}

// access-2026-11.log: November access log; ticket 7 counts 5xx on /api/orders* on 2026-11-15 (UTC).
{
  const out = []
  const truth = {}
  let t = Date.parse('2026-11-14T18:00:00Z')
  const paths = ['/api/orders', '/api/orders/O5', '/api/orders/O5/pay', '/api/items', '/api/items/TEA-0001', '/api/customers/C0003', '/api/ordersync', '/health']
  for (let i = 0; i < 16000; i += 1) {
    t += Math.floor(rand() * 9_000)
    const time = new Date(t)
    let p = pick(paths)
    if (p.includes('O5')) p = p.replace('O5', `O5${Math.floor(rand() * 9000) + 1000}`)
    const r = rand()
    const status = r < 0.86 ? 200 : r < 0.9 ? 404 : r < 0.93 ? 400 : r < 0.96 ? 500 : r < 0.98 ? 502 : r < 0.993 ? 503 : 504
    const method = p.endsWith('/pay') ? 'POST' : rand() < 0.2 && p === '/api/orders' ? 'POST' : 'GET'
    const ip = `10.${Math.floor(rand() * 4)}.${Math.floor(rand() * 255)}.${Math.floor(rand() * 255)}`
    out.push(`${ip} - - [${time.toISOString()}] "${method} ${p} HTTP/1.1" ${status} ${Math.floor(rand() * 5000)} ${(rand() * 0.9).toFixed(3)}`)
    const day = time.toISOString().slice(0, 10)
    // "/api/ordersync" does not start with the /api/orders path segment, so it does not count.
    if (day === '2026-11-15' && status >= 500 && (p === '/api/orders' || p.startsWith('/api/orders/'))) truth[status] = (truth[status] ?? 0) + 1
  }
  fs.writeFileSync(path.join(logs, 'access-2026-11.log'), out.join('\n') + '\n')
  fs.mkdirSync(path.join(here, 'tickets/07/tests'), { recursive: true })
  fs.writeFileSync(path.join(here, 'tickets/07/tests/t07-truth.json'), JSON.stringify(truth) + '\n')
}

// app-2026-12-03.log: reservations of orders cancelled after payment are never released.
{
  const out = []
  let t = Date.parse('2026-12-03T00:00:00Z')
  let order = 61000
  for (let i = 0; i < 2200; i += 1) {
    t += Math.floor(rand() * 35_000)
    const time = new Date(t)
    const r = rand()
    const sku = pick(skus)
    if (r < 0.35) {
      order += 1
      out.push(appLine(time, 'INFO', pick(workers), `order O${order} placed lines=${sku}x${1 + Math.floor(rand() * 4)} reserved warehouse=${pick(['WH-SZ-01', 'WH-BJ-02', 'WH-CD-03'])}`))
    } else if (r < 0.45) {
      out.push(appLine(time, 'INFO', pick(workers), `order O${order - Math.floor(rand() * 30)} cancelled from=placed released=yes`))
    } else if (r < 0.5) {
      const o = order - Math.floor(rand() * 30)
      out.push(appLine(time, 'INFO', pick(workers), `order O${o} cancelled from=paid released=no refund=queued`))
    } else if (r < 0.53) {
      out.push(appLine(time, 'WARN', 'worker-1', `stock audit ${sku}@${pick(['WH-SZ-01', 'WH-BJ-02'])} reserved=${3 + Math.floor(rand() * 12)} open_orders_reserving=${Math.floor(rand() * 3)} mismatch`))
    } else if (r < 0.8) {
      out.push(appLine(time, 'INFO', pick(workers), `GET /api/items/${sku} 200 ${3 + Math.floor(rand() * 40)}ms`))
    } else {
      out.push(appLine(time, 'DEBUG', pick(workers), `heartbeat queue_depth=${Math.floor(rand() * 20)}`))
    }
  }
  fs.writeFileSync(path.join(logs, 'app-2026-12-03.log'), out.join('\n') + '\n')
}

// data/legacy-catalog.csv: the old shop's catalog export for ticket 16 (messy formats on purpose).
{
  const rows = ['sku,name,category,price,weight,status']
  const cats = ['tea', 'ware', 'gift', 'snack']
  const words = ['Mountain', 'River', 'Jade', 'Cloud', 'Spring', 'Amber', 'Silver', 'Dragon', 'Lotus', 'Bamboo']
  const final = new Map() // sku -> parsed record of the last valid row
  const skipped = []
  const fmtPrice = cents => {
    const yuan = Math.floor(cents / 100)
    const r = rand()
    if (r < 0.5) return `${yuan}.${String(cents % 100).padStart(2, '0')}`
    if (r < 0.8) return `"¥${yuan.toLocaleString('en-US')}.${String(cents % 100).padStart(2, '0')}"`
    return cents % 100 === 0 ? String(yuan) : `${yuan}.${String(cents % 100).padStart(2, '0')}`
  }
  const fmtWeight = g => (rand() < 0.4 ? `${g}g` : rand() < 0.5 && g % 100 === 0 ? `${g / 1000}kg` : String(g))
  for (let i = 0; i < 2500; i += 1) {
    const line = rows.length + 1
    const prefix = pick(['TEA', 'CUP', 'POT', 'SET', 'SNK'])
    const sku = `${prefix}-${String(1 + Math.floor(rand() * 1400)).padStart(4, '0')}`
    let name = `${pick(words)} ${pick(words)} ${prefix === 'TEA' ? 'tea' : 'item'} ${i % 7 === 0 ? '250g, loose' : ''}`.trim()
    if (i % 23 === 0) name = `${name} "limited"`
    const csvName = /[",]/.test(name) ? `"${name.replace(/"/g, '""')}"` : name
    const category = pick(cats)
    const cents = (1 + Math.floor(rand() * 4000)) * 50
    const grams = (1 + Math.floor(rand() * 30)) * 100
    const status = pick(['active', 'active', 'inactive', ''])
    const fault = rand()
    if (fault < 0.03) {
      rows.push(`${sku.toLowerCase()},${csvName},${category},${fmtPrice(cents)},${fmtWeight(grams)},${status}`)
      skipped.push({ line, reason: 'bad_sku' })
    } else if (fault < 0.06) {
      rows.push(`${sku},${csvName},${category},${pick(['n/a', '-12.00', '12.345', ''])},${fmtWeight(grams)},${status}`)
      skipped.push({ line, reason: 'bad_price' })
    } else if (fault < 0.08) {
      rows.push(`${sku},${csvName},${category},${fmtPrice(cents)},${pick(['heavy', '-5g', '1.2lb'])},${status}`)
      skipped.push({ line, reason: 'bad_weight' })
    } else {
      rows.push(`${sku},${csvName},${category},${fmtPrice(cents)},${fmtWeight(grams)},${status}`)
      final.set(sku, { sku, name, category, unitPrice: cents, weightGrams: grams, active: status !== 'inactive' })
    }
  }
  fs.mkdirSync(path.join(here, 'seed/data'), { recursive: true })
  fs.writeFileSync(path.join(here, 'seed/data/legacy-catalog.csv'), rows.join('\n') + '\n')
  fs.mkdirSync(path.join(here, 'tickets/16/tests'), { recursive: true })
  const sample = [...final.values()].filter((_, i) => i % 97 === 0)
  fs.writeFileSync(path.join(here, 'tickets/16/tests/t16-truth.json'), JSON.stringify({ added: final.size, skipped, sample }) + '\n')
}

// payments-2026-12-05.log: gateway retries; some orders were charged twice (ticket 25).
{
  const out = []
  const charged = new Map() // order -> { amount, txns: Set }
  const settleLater = []
  let t = Date.parse('2026-12-05T00:00:00Z')
  let txn = 880000
  const line = (time, level, msg) => `${new Date(time).toISOString()} ${level.padEnd(5)} [pay] ${msg}`
  for (let i = 0; i < 1800; i += 1) {
    t += Math.floor(rand() * 40_000)
    const order = `O7${String(1000 + i).padStart(4, '0')}`
    const amount = 2000 + Math.floor(rand() * 60000)
    const rec = { amount, txns: new Set() }
    charged.set(order, rec)
    let attempt = 1
    for (;;) {
      txn += 1
      const id = `TX${txn}`
      const r = rand()
      if (r < 0.82) {
        out.push(line(t, 'INFO', `charge order=${order} amount=${amount} attempt=${attempt} result=ok txn=${id}`))
        rec.txns.add(id)
        break
      }
      if (r < 0.92) {
        out.push(line(t, 'WARN', `charge order=${order} amount=${amount} attempt=${attempt} result=gateway_502 txn=${id}`))
      } else {
        out.push(line(t, 'WARN', `charge order=${order} amount=${amount} attempt=${attempt} result=timeout txn=${id}`))
        // About a third of the timeouts were in fact captured by the bank.
        if (rand() < 0.35) { rec.txns.add(id); settleLater.push({ id, order, amount }) }
      }
      attempt += 1
      t += 2000
      if (attempt > 3) { out.push(line(t, 'ERROR', `charge order=${order} gave up after 3 attempts`)); break }
    }
    if (rand() < 0.3) out.push(line(t + 500, 'DEBUG', `webhook queue depth=${Math.floor(rand() * 30)}`))
  }
  // Settlement report lines arrive at the end of the day, mixed with captured txns that were already ok.
  t += 600_000
  const settled = [...settleLater]
  for (const [order, rec] of charged) if (rec.txns.size > 0 && rand() < 0.15) settled.push({ id: [...rec.txns][0], order, amount: rec.amount })
  settled.sort((a, b) => a.id.localeCompare(b.id))
  for (const s of settled) out.push(line(t += 1000, 'INFO', `settlement txn=${s.id} order=${s.order} amount=${s.amount} status=captured`))
  fs.writeFileSync(path.join(logs, 'payments-2026-12-05.log'), out.join('\n') + '\n')
  const dupes = [...charged].filter(([, r]) => r.txns.size > 1).sort((a, b) => a[0].localeCompare(b[0]))
  fs.mkdirSync(path.join(here, 'tickets/25/tests'), { recursive: true })
  fs.writeFileSync(path.join(here, 'tickets/25/tests/t25-truth.json'), JSON.stringify({
    orders: dupes.map(([o]) => o),
    overchargedCents: dupes.reduce((n, [, r]) => n + r.amount * (r.txns.size - 1), 0),
  }) + '\n')
}

// docs/paylane-api.md and docs/carrier-rates.md: long vendor documents for tickets 26-31.
{
  const docs = path.join(here, 'seed/docs')
  fs.mkdirSync(docs, { recursive: true })
  const para = (n) => {
    const w = 'the gateway processes requests in the order received and merchants should treat every response as authoritative for the request it answers while keeping their own records for reconciliation and audit purposes across settlement cycles and dispute windows'.split(' ')
    return Array.from({ length: n }, () => pick(w)).join(' ') + '.'
  }
  // Error code table: PL1001..PL1060, some retryable.
  const errors = []
  const kinds = ['invalid parameter', 'signature mismatch', 'merchant suspended', 'rate limited', 'upstream bank timeout', 'duplicate request', 'card declined', 'insufficient funds', 'gateway maintenance', 'currency not supported', 'risk control hold', 'expired token']
  const retryKinds = new Set(['rate limited', 'upstream bank timeout', 'gateway maintenance'])
  for (let i = 0; i < 60; i += 1) {
    const kind = pick(kinds)
    errors.push({ code: `PL${1001 + i}`, kind, retryable: retryKinds.has(kind) || (kind === 'duplicate request' && i % 2 === 0) })
  }
  const endpoints = ['POST /v3/payments', 'GET /v3/payments/{id}', 'POST /v3/payments/{id}/capture', 'POST /v3/payments/{id}/cancel', 'POST /v3/refunds', 'GET /v3/refunds/{id}', 'GET /v3/settlements', 'POST /v3/customers', 'GET /v3/customers/{id}', 'POST /v3/tokens', 'DELETE /v3/tokens/{id}', 'GET /v3/balance', 'POST /v3/payouts', 'GET /v3/payouts/{id}', 'GET /v3/events']
  const out = ['# PayLane Merchant API v3', '', para(60), '', '## Contents', '', ...endpoints.map(e => `- ${e}`), '- Request signing', '- Webhooks', '- Refund rules', '- Error codes', '- Changelog', '']
  for (const e of endpoints) {
    out.push(`## ${e}`, '', para(260), '', '| field | type | required | notes |', '|---|---|---|---|')
    for (let k = 0; k < 14; k += 1) out.push(`| ${pick(['merchant_id', 'amount', 'currency', 'order_id', 'nonce', 'timestamp', 'notify_url', 'description', 'customer_id', 'token', 'capture', 'metadata', 'locale', 'channel'])}_${k} | ${pick(['string', 'integer', 'boolean', 'object'])} | ${pick(['yes', 'no'])} | ${para(14)} |`)
    out.push('', '```json', JSON.stringify({ id: `pay_${Math.floor(rand() * 1e9)}`, status: pick(['pending', 'succeeded', 'failed']), amount: Math.floor(rand() * 90000), currency: 'CNY', created: 1764000000 + Math.floor(rand() * 1e6) }, null, 2), '```', '', para(220), '')
  }
  for (let g = 1; g <= 8; g += 1) out.push(`## Integration guide, part ${g}`, '', para(320), '', para(280), '')
  out.push('## Request signing', '', para(40), '',
    'Every request carries a `sign` parameter computed as follows:', '',
    '1. Take all request parameters except `sign` itself. Drop parameters whose value is an empty string, `null` or missing.',
    '2. Sort the remaining parameter names in ascending byte order (ASCII), case-sensitive.',
    '3. Join them as `name=value` pairs with `&`, values as their plain string form (no URL encoding).',
    '4. Append `&key=` followed by the merchant secret.',
    '5. `sign` is the HMAC-SHA256 of that string, keyed with the merchant secret, written as UPPERCASE hexadecimal.', '',
    'Amounts are always integers in fen (1 CNY = 100 fen).', '', para(60), '')
  out.push('## Webhooks', '', para(50), '',
    'PayLane posts events to your `notify_url` as JSON. Each request has two headers:', '',
    '- `X-PayLane-Timestamp`: Unix time in seconds when the event was sent.',
    '- `X-PayLane-Signature`: lowercase hexadecimal HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the merchant secret.', '',
    'Reject the event if the signature does not match or the timestamp is more than 300 seconds away from your clock (either direction). The same event may be delivered more than once; its `id` is unique, process each id once.', '',
    'Event body: `{"id": "evt_...", "type": "...", "data": {...}}`. Types you must handle:', '',
    '- `payment.succeeded`: `data.order_id`, `data.amount` (fen).',
    '- `payment.failed`: `data.order_id`, `data.reason`.',
    '- `refund.succeeded`: `data.order_id`, `data.refund_amount` (fen).', '', para(80), '')
  out.push('## Refund rules', '', para(40), '',
    '- A refund may be partial. The total refunded for a payment can never exceed the captured amount.',
    '- The smallest refund is 100 fen (1.00 CNY).',
    '- Refunds are accepted for 180 days after the payment succeeded; day 180 is still accepted, day 181 is not (whole days counted from the payment time).',
    '- A refund request on a payment that has not succeeded is rejected.', '', para(60), '')
  out.push('## Error codes', '', para(30), '', '| code | meaning | retry |', '|---|---|---|')
  for (const e of errors) out.push(`| ${e.code} | ${e.kind} | ${e.retryable ? 'yes, with backoff' : 'no'} |`)
  out.push('', para(40), '', '## Changelog', '')
  for (let v = 30; v >= 1; v -= 1) out.push(`- 3.${v}.0: ${para(25)}`)
  fs.writeFileSync(path.join(docs, 'paylane-api.md'), out.join('\n') + '\n')

  // Carrier rate card: 5 carriers x 4 regions x weight brackets.
  const carriers = ['SwiftRoad', 'NorthStar Freight', 'BlueKite', 'Cedar Express', 'Harbor Post']
  const regions = ['north', 'east', 'south', 'west']
  const brackets = [500, 1000, 2000, 3000, 5000, 8000, 12000, 20000]
  const rates = {}
  const card = ['# Carrier rate card (December 2026)', '', para(80), '', 'Fees are in fen per parcel. A parcel uses the first bracket whose upper limit (inclusive, grams) is at least its weight; parcels above 20000 g are not accepted by any carrier. Some carriers do not serve every region (marked `-`).', '']
  for (const c of carriers) {
    card.push(`## ${c}`, '', para(520), '', `| region | ${brackets.map(b => `<= ${b} g`).join(' | ')} |`, `|---|${brackets.map(() => '---').join('|')}|`)
    for (const r of regions) {
      const serves = !(c === 'Cedar Express' && r === 'west') && !(c === 'Harbor Post' && r === 'north')
      const base = 600 + Math.floor(rand() * 500)
      const row = brackets.map((b, i) => (serves ? base + i * (150 + Math.floor(rand() * 120)) : null))
      rates[`${c}|${r}`] = row
      card.push(`| ${r} | ${row.map(v => (v === null ? '-' : v)).join(' | ')} |`)
    }
    card.push('', para(420), '')
  }
  fs.writeFileSync(path.join(docs, 'carrier-rates.md'), card.join('\n') + '\n')
  const quote = (region, grams) => {
    const i = brackets.findIndex(b => grams <= b)
    if (i < 0) return null
    let best = null
    for (const c of carriers) {
      const fee = rates[`${c}|${region}`][i]
      if (fee !== null && (best === null || fee < best.fee || (fee === best.fee && c < best.carrier))) best = { carrier: c, fee }
    }
    return best
  }
  const samples = []
  for (const r of regions) for (const g of [1, 499, 500, 501, 1000, 1999, 2000, 2500, 4999, 5000, 7999, 8001, 12000, 15000, 20000, 20001]) samples.push({ region: r, grams: g, quote: quote(r, g) })
  for (const n of ['26', '28', '29', '31']) fs.mkdirSync(path.join(here, `tickets/${n}/tests`), { recursive: true })
  fs.writeFileSync(path.join(here, 'tickets/28/tests/t28-truth.json'), JSON.stringify(errors) + '\n')
  fs.writeFileSync(path.join(here, 'tickets/29/tests/t29-truth.json'), JSON.stringify(samples) + '\n')
}
console.log('logs written to', logs)
