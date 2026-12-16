#!/usr/bin/env node
// Small command line over a JSON data file.
//   node src/cli.js <data.json> stock
//   node src/cli.js <data.json> orders
//   node src/cli.js <data.json> receive <sku> <warehouse> <qty>
//   node src/cli.js <data.json> statement <customerId>
//   node src/cli.js <data.json> daily <YYYY-MM-DD>
//   node src/cli.js <data.json> import <catalog.csv>
//   node src/cli.js <data.json> expire [minutes]
import fs from 'node:fs'
import { loadStore, saveStore } from './store.js'
import { customerStatement, dailyReport, ordersReport, stockReport } from './report.js'
import { receive } from './inventory.js'
import { importCatalogCsv } from './importer.js'
import { expireUnpaid } from './orders.js'

const [file, command, ...args] = process.argv.slice(2)
if (!file || !command) {
  console.error('usage: cli.js <data.json> <stock|orders|receive|statement|daily|import|expire> [...]')
  process.exit(2)
}
const store = loadStore(file)
switch (command) {
  case 'stock':
    console.log(stockReport(store))
    break
  case 'orders':
    console.log(ordersReport(store))
    break
  case 'receive': {
    const [sku, warehouse, qty] = args
    receive(store, sku, warehouse, Number(qty))
    saveStore(store, file)
    console.log(`received ${qty} ${sku} into ${warehouse}`)
    break
  }
  case 'statement':
    console.log(customerStatement(store, args[0]))
    break
  case 'daily':
    console.log(dailyReport(store, args[0]))
    break
  case 'import': {
    const r = importCatalogCsv(store, fs.readFileSync(args[0], 'utf8'))
    saveStore(store, file)
    console.log(`added ${r.added} updated ${r.updated} skipped ${r.skipped.length}`)
    break
  }
  case 'expire': {
    const ids = expireUnpaid(store, args[0] === undefined ? 30 : Number(args[0]))
    saveStore(store, file)
    console.log(ids.length === 0 ? 'none' : ids.join('\n'))
    break
  }
  default:
    console.error(`unknown command ${command}`)
    process.exit(2)
}
