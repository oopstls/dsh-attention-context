#!/usr/bin/env node
// Labelled grid of screenshots, rendered to one PNG with headless Chromium.
//   node contact-sheet.mjs <out.png> <columns> <label>=<png> ...
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const [outArg, colsArg, ...items] = process.argv.slice(2)
const cells = items.map((item) => { const i = item.indexOf('='); return { label: item.slice(0, i), file: path.resolve(item.slice(i + 1)) } })
const cols = Number(colsArg)
const npx = path.join(os.homedir(), '.npm/_npx')
const dir = process.env.PLAYWRIGHT_DIR ?? fs.readdirSync(npx).map(d => path.join(npx, d, 'node_modules/playwright')).find(d => fs.existsSync(path.join(d, 'package.json')))
const { chromium } = createRequire(import.meta.url)(dir)
const html = `<!doctype html><html><body style="margin:0;background:#111;font:14px system-ui;color:#eee">
<div style="display:grid;grid-template-columns:repeat(${cols},480px);gap:6px;padding:6px">
${cells.map(c => `<figure style="margin:0"><img style="width:480px;display:block" src="data:image/png;base64,${fs.readFileSync(c.file).toString('base64')}"><figcaption style="padding:3px 2px">${c.label.replace(/</gu, '&lt;')}</figcaption></figure>`).join('')}
</div></body></html>`
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: cols * 486 + 6, height: 400 } })
await page.setContent(html)
await page.screenshot({ path: path.resolve(outArg), fullPage: true })
await browser.close()
console.log(outArg)
