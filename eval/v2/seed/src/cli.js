#!/usr/bin/env node
// Small command line over a JSON data file.
//   node src/cli.js <data.json> stock
//   node src/cli.js <data.json> orders
//   node src/cli.js <data.json> receive <sku> <warehouse> <qty>
import { loadStore, saveStore } from './store.js'
import { ordersReport, stockReport } from './report.js'
import { receive } from './inventory.js'

const [file, command, ...args] = process.argv.slice(2)
if (!file || !command) {
  console.error('usage: cli.js <data.json> <stock|orders|receive> [...]')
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
  default:
    console.error(`unknown command ${command}`)
    process.exit(2)
}
