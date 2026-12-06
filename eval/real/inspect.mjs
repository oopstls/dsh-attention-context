#!/usr/bin/env node
// Summarize what a real model received, from a wire-proxy log directory.
//   node inspect.mjs <wire-dir>            one line per request + plugin artefacts seen in it
//   node inspect.mjs <wire-dir> <n> [full] the messages of request n, rendered (clipped unless "full")
import fs from 'node:fs'
import path from 'node:path'
const [dir, which, full] = process.argv.slice(2)
const files = fs.readdirSync(dir).filter(f => f.endsWith('.request.json')).sort()
const usage = new Map(fs.existsSync(path.join(dir, 'index.jsonl'))
  ? fs.readFileSync(path.join(dir, 'index.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.n, r]) : [])
const textOf = c => typeof c === 'string' ? c : c.type === 'text' ? c.text : c.type === 'tool_use' ? `→ ${c.name}(${JSON.stringify(c.input)})` : c.type === 'tool_result' ? (Array.isArray(c.content) ? c.content.map(textOf).join('\n') : String(c.content ?? '')) : c.type === 'thinking' ? '' : `[${c.type}]`
const blocksOf = m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]
function kind(body) {
  const last = body.messages?.at(-1)
  const t = last ? blocksOf(last).map(textOf).join('') : ''
  if (t.includes('acting as the attention-context tidier') || t.includes('acting as the context tidier')) return 'TIDY'
  if (t.includes('acting as the attention-context compactor') || t.includes('acting as the context compactor')) return 'BLOCK-COMPACT'
  if (t.includes('acting as a compaction engine')) return 'HOST-COMPACT'
  if (!body.tools?.length) return 'aux'
  return 'main'
}
function markers(body) {
  const found = []
  for (const m of body.messages ?? []) for (const c of blocksOf(m)) {
    const t = textOf(c)
    for (const re of [/\[(Folded|Compacted) block (B\d+)[^\]]*\]/g, /\[Collapsed [^\]]*\]/g, /part \d+\/\d+: continued/g]) for (const x of t.matchAll(re)) found.push(x[0].slice(0, 60))
    if (/^(A background pass|These stretches look|While the session was idle|The context reached its limit|B\d+ .* was not folded)/m.test(t) && m.role === 'user') found.push('NOTICE:' + t.split('\n')[0].slice(0, 70))
    if (/<summary>|compact/i.test(t) && m.role === 'user' && /summary of the conversation|conversation so far/i.test(t)) found.push('BASIC-COMPACT?')
  }
  return found
}
if (which === undefined) {
  console.log('n     kind          msgs  chars    in   cache   out  stop        markers')
  for (const f of files) {
    const n = f.slice(0, 4)
    const { body } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    const u = usage.get(n)?.usage ?? {}
    const chars = (body.messages ?? []).reduce((s, m) => s + blocksOf(m).map(textOf).join('').length, 0)
    console.log(`${n}  ${kind(body).padEnd(13)} ${String(body.messages?.length ?? 0).padStart(4)} ${String(chars).padStart(6)} ${String(u.input_tokens ?? '').padStart(5)} ${String(u.cache_read_input_tokens ?? '').padStart(6)} ${String(u.output_tokens ?? '').padStart(5)}  ${String(usage.get(n)?.stop ?? '').padEnd(10)}  ${[...new Set(markers(body))].join(' | ')}`)
  }
} else {
  const f = files.find(x => x.startsWith(which.padStart(4, '0')))
  const { body } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
  const clip = s => full ? s : s.length > 700 ? `${s.slice(0, 500)} …[${s.length} chars]… ${s.slice(-150)}` : s
  body.messages.forEach((m, i) => console.log(`--- #${i} ${m.role}\n${clip(blocksOf(m).map(textOf).filter(Boolean).join('\n'))}`))
}
