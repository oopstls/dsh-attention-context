#!/usr/bin/env node
// Anonymised contact sheets for rating game builds by eye without knowing the arm.
//   node blind-sheets.mjs <out-dir> <run-dir>...      (each run holding showcase/ from showcase.mjs)
// Each run gets a random letter; <out-dir>/key.json maps letters to runs (open it only after rating).
// Writes <out-dir>/view-<name>.png (one tile per run for that fixed view), play-<letter>.png (six frames
// of the recorded play session), and play-<letter>.mp4 (the video itself).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'

const [outArg, ...runArgs] = process.argv.slice(2)
const out = path.resolve(outArg)
fs.mkdirSync(out, { recursive: true })
const runs = runArgs.map(r => path.resolve(r)).filter(r => fs.existsSync(path.join(r, 'showcase', 'showcase.json')))
const order = runs.map(r => [crypto.randomInt(1 << 30), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r)
const letters = Object.fromEntries(order.map((r, i) => [String.fromCharCode(65 + i), r]))
fs.writeFileSync(path.join(out, 'key.json'), JSON.stringify(Object.fromEntries(Object.entries(letters).map(([l, r]) => [l, path.basename(r)])), null, 1))
const sheet = path.join(path.dirname(new URL(import.meta.url).pathname), 'contact-sheet.mjs')
const views = [...new Set(order.flatMap(r => fs.readdirSync(path.join(r, 'showcase')).filter(f => /^view-.*\.png$/u.test(f))))].sort()
for (const v of views) {
  const items = Object.entries(letters).map(([l, r]) => [l, path.join(r, 'showcase', v)]).filter(([, f]) => fs.existsSync(f)).map(([l, f]) => `${l}=${f}`)
  execFileSync('node', [sheet, path.join(out, v), '3', ...items])
}
for (const [l, r] of Object.entries(letters)) {
  const mp4 = path.join(r, 'showcase', 'play.mp4')
  if (!fs.existsSync(mp4)) continue
  fs.copyFileSync(mp4, path.join(out, `play-${l}.mp4`))
  const tmp = fs.mkdtempSync(path.join(out, '.frames-'))
  const items = []
  for (const t of [2, 4, 6, 8, 11, 13]) {
    const f = path.join(tmp, `f${t}.png`)
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', mp4, '-frames:v', '1', f]); if (fs.existsSync(f)) items.push(`${l} ${t}s=${f}`) } catch { /* shorter video */ }
  }
  if (items.length) execFileSync('node', [sheet, path.join(out, `play-${l}.png`), '3', ...items])
  fs.rmSync(tmp, { recursive: true })
}
console.log(`${Object.keys(letters).length} runs, ${views.length} views -> ${out} (key in key.json)`)
