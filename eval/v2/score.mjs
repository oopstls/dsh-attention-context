#!/usr/bin/env node
// Hidden-test scoring for eval v2 (Stockroom).
//
//   node score.mjs <workspace> <k>            score a workspace after ticket k: JSON on stdout
//   node score.mjs --check-refs [N]           validate the reference solutions of tickets 1..N
//
// A workspace after ticket k is scored on the hidden tests of every ticket <= k that is still active
// (a ticket's tests are dropped once a later ticket <= k lists it in "supersedes"). Each test case
// counts once. Tests run in a throwaway copy with the hidden files under .hidden/, so the
// workspace itself is never changed.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const ticketsDir = path.join(here, 'tickets')

export function tickets() {
  return fs.readdirSync(ticketsDir).filter(d => /^\d\d$/.test(d) && fs.existsSync(path.join(ticketsDir, d, 'meta.json'))).sort().map(id => {
    const dir = path.join(ticketsDir, id)
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'))
    return { id, n: Number(id), dir, meta, prompt: fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8').trim() }
  })
}

/** Ticket ids whose tests are active after ticket k. */
export function activeAfter(all, k) {
  const upTo = all.filter(t => t.n <= k)
  const gone = new Set(upTo.flatMap(t => t.meta.supersedes ?? []))
  return upTo.filter(t => !gone.has(t.id))
}

const SKIP = /[/\\](node_modules|\.git|\.hidden)([/\\]|$)/

function copyTree(from, to) {
  fs.cpSync(from, to, { recursive: true, filter: p => !SKIP.test(p.slice(from.length)) })
}

/** Run the given tickets' hidden tests in a copy of ws; returns per-test results. */
export function runHidden(ws, active) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v2score-'))
  try {
    copyTree(ws, tmp)
    const hidden = path.join(tmp, '.hidden')
    fs.mkdirSync(hidden)
    fs.copyFileSync(path.join(here, 'hidden/_fx.js'), path.join(hidden, '_fx.js'))
    const files = []
    for (const t of active) {
      const testDir = path.join(t.dir, 'tests')
      for (const f of fs.readdirSync(testDir)) {
        fs.copyFileSync(path.join(testDir, f), path.join(hidden, f))
        if (f.endsWith('.test.js')) files.push(path.join('.hidden', f))
      }
    }
    if (files.length === 0) return []
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-timeout=20000', ...files], { cwd: tmp, encoding: 'utf8', timeout: 120_000 })
    return parseTap(r.stdout ?? '')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

// node --test TAP: each test file is a top-level "# Subtest: <file>" whose children are the cases.
// Only leaf cases count; a file that fails to load yields one failing case named after the file.
function parseTap(text) {
  const results = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)(ok|not ok) \d+ - (.+?)(?: # .*)?$/.exec(lines[i])
    if (!m) continue
    const name = m[3]
    const isFile = name.startsWith('.hidden/') || name.endsWith('.test.js')
    if (isFile) {
      // A file-level line: count it only when it failed without any case results (load error).
      if (m[2] === 'not ok' && !results.some(r => r.file === name)) results.push({ file: name, name: `${name} (load)`, ok: false })
      continue
    }
    results.push({ file: currentFile(lines, i), name, ok: m[2] === 'ok' })
  }
  return results
}

function currentFile(lines, i) {
  for (let j = i; j >= 0; j -= 1) {
    const m = /^# Subtest: (.+\.test\.js)$/.exec(lines[j].trim())
    if (m) return m[1]
  }
  return '?'
}

export function scoreWorkspace(ws, k) {
  const all = tickets()
  const active = activeAfter(all, k)
  const ran = runHidden(ws, active)
  // The denominator is fixed: every case the reference solution has (tickets/<n>/cases.json). A case
  // that did not run (its file failed to load, or it was never reached) counts as failed.
  const results = []
  for (const t of active) {
    const casesFile = path.join(t.dir, 'cases.json')
    const expected = fs.existsSync(casesFile) ? JSON.parse(fs.readFileSync(casesFile, 'utf8')) : null
    const mine = ran.filter(r => (/t(\d\d)/.exec(r.name)?.[1] ?? /t(\d\d)/.exec(r.file)?.[1]) === t.id)
    if (!expected) { results.push(...mine.map(r => ({ ...r, ticket: t.id }))); continue }
    for (const name of expected) results.push({ ticket: t.id, name, ok: mine.some(r => r.name === name && r.ok) })
  }
  const byTicket = {}
  for (const r of results) {
    byTicket[r.ticket] ??= { pass: 0, total: 0, failed: [] }
    byTicket[r.ticket].total += 1
    if (r.ok) byTicket[r.ticket].pass += 1
    else byTicket[r.ticket].failed.push(r.name)
  }
  const dep = new Set(all.flatMap(t => t.meta.contextDep ?? []))
  const depResults = results.filter(r => dep.has(r.name))
  return {
    k,
    pass: results.filter(r => r.ok).length,
    total: results.length,
    contextDep: { pass: depResults.filter(r => r.ok).length, total: depResults.length },
    byTicket,
  }
}

function checkRefs(limit) {
  const all = tickets().filter(t => t.n <= limit)
  const seed = path.join(here, 'seed')
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'v2ref-'))
  copyTree(seed, state)
  execFileSync('git', ['init', '-q'], { cwd: state })
  let ok = true
  for (const t of all) {
    // The new ticket's tests must fail on the state before it.
    const before = runHidden(state, [t])
    const failingBefore = before.filter(r => !r.ok).length
    const ref = path.join(t.dir, 'ref')
    if (fs.existsSync(ref)) fs.cpSync(ref, state, { recursive: true })
    const deleted = path.join(t.dir, 'ref.deleted')
    if (fs.existsSync(deleted)) for (const f of fs.readFileSync(deleted, 'utf8').split('\n').filter(Boolean)) fs.rmSync(path.join(state, f), { force: true })
    const visible = spawnSync('npm', ['test', '--silent'], { cwd: state, encoding: 'utf8' })
    // Every case of this ticket, passing or not, is part of the fixed denominator; the reference
    // solution must pass all of them.
    const own = runHidden(state, [t])
    fs.writeFileSync(path.join(t.dir, 'cases.json'), JSON.stringify(own.map(r => r.name), null, 1) + '\n')
    const ownFailing = own.filter(r => !r.ok).map(r => r.name)
    const s = scoreWorkspace(state, t.n)
    const line = `ticket ${t.id}: hidden ${s.pass}/${s.total}, new tests failing before ${failingBefore}/${before.length}, visible tests ${visible.status === 0 ? 'pass' : 'FAIL'}`
    console.log(line)
    if (s.pass !== s.total || ownFailing.length > 0 || failingBefore === 0 || visible.status !== 0) {
      if (ownFailing.length > 0) console.log(`  reference fails its own cases: ${ownFailing.join('; ')}`)
      ok = false
      for (const [id, v] of Object.entries(s.byTicket)) if (v.failed.length) console.log(`  t${id} failing: ${v.failed.join('; ')}`)
      if (visible.status !== 0) console.log(visible.stdout.split('\n').filter(l => /not ok|Error/.test(l)).slice(0, 8).join('\n'))
    }
  }
  fs.rmSync(state, { recursive: true, force: true })
  console.log(ok ? 'all reference states pass' : 'REFERENCE CHECK FAILED')
  process.exit(ok ? 0 : 1)
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [a, b] = process.argv.slice(2)
  if (a === '--check-refs') checkRefs(Number(b ?? 99))
  else console.log(JSON.stringify(scoreWorkspace(path.resolve(a), Number(b)), null, 1))
}
