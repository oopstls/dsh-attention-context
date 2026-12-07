#!/usr/bin/env node
/**
 * Request-recording proxy for verification against a real model.
 *
 *   node scripts/wire-proxy.mjs <log-dir> [port] [upstream]
 *
 * Point DSH at it with DEEPSEEK_BASE_URL=http://127.0.0.1:<port>/anthropic. Every request is
 * forwarded unchanged to <upstream> (default https://api.deepseek.com) and recorded as
 *   <log-dir>/NNNN.request.json   the exact JSON body the model received (+ non-secret headers)
 *   <log-dir>/NNNN.response.sse   the raw streamed response
 *   <log-dir>/index.jsonl         one summary line per request: usage as the provider reported it
 * Authorization / x-api-key headers are never written anywhere.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const [dir, portArg, upstreamArg] = process.argv.slice(2)
if (!dir) { console.error('usage: wire-proxy.mjs <log-dir> [port] [upstream]'); process.exit(2) }
const port = Number(portArg ?? 8787)
const upstream = (upstreamArg ?? 'https://api.deepseek.com').replace(/\/+$/, '')
fs.mkdirSync(dir, { recursive: true })
const SECRET = /^(authorization|x-api-key|cookie|proxy-authorization)$/i
// Continue after the highest number already used: counting the request files instead (as before) reused
// numbers after a restart, because requests that are not /messages calls take a number but write no file.
const indexFile = path.join(dir, 'index.jsonl')
let seq = Math.max(0,
  ...fs.readdirSync(dir).map(f => /^(\d+)\./.exec(f)?.[1]).filter(Boolean).map(Number),
  ...(fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8').split('\n').map(l => /"n":"(\d+)"/.exec(l)?.[1]).filter(Boolean).map(Number) : []))

function usageOf(sse) {
  const usage = {}
  let stop
  const blocks = []
  for (const line of sse.split('\n')) {
    if (!line.startsWith('data:')) continue
    let event
    try { event = JSON.parse(line.slice(5)) } catch { continue }
    if (event.type === 'message_start') Object.assign(usage, event.message?.usage)
    if (event.type === 'message_delta') { Object.assign(usage, event.usage); stop = event.delta?.stop_reason }
    if (event.type === 'content_block_start') blocks.push(event.content_block?.type === 'tool_use' ? `tool_use:${event.content_block.name}` : event.content_block?.type)
  }
  return { usage, stop, blocks }
}

http.createServer((req, res) => {
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', async () => {
    const body = Buffer.concat(chunks)
    const n = String(++seq).padStart(4, '0')
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !SECRET.test(k)))
    let parsed
    try { parsed = JSON.parse(body.toString('utf8')) } catch { parsed = undefined }
    const isMessages = req.method === 'POST' && /\/messages$/.test(req.url ?? '')
    if (isMessages) fs.writeFileSync(path.join(dir, `${n}.request.json`), JSON.stringify({ url: req.url, headers, body: parsed ?? body.toString('utf8') }, null, 1))
    const started = Date.now()
    try {
      const fwdHeaders = { ...req.headers }
      delete fwdHeaders.host; delete fwdHeaders['content-length']; delete fwdHeaders.connection
      const response = await fetch(upstream + req.url, { method: req.method, headers: fwdHeaders, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, redirect: 'manual' })
      const out = {}
      response.headers.forEach((v, k) => { if (!/^(content-encoding|content-length|transfer-encoding|connection)$/i.test(k)) out[k] = v })
      res.writeHead(response.status, out)
      let text = ''
      if (response.body) {
        const decoder = new TextDecoder()
        for await (const chunk of response.body) { res.write(chunk); if (isMessages) text += decoder.decode(chunk, { stream: true }) }
      }
      res.end()
      if (!isMessages) return
      fs.writeFileSync(path.join(dir, `${n}.response.sse`), text)
      const { usage, stop, blocks } = response.ok ? usageOf(text) : { usage: {}, stop: `http ${response.status}`, blocks: [] }
      const b = typeof parsed === 'object' ? parsed : {}
      const system = Array.isArray(b.system) ? b.system.map(s => s.text ?? '').join('') : String(b.system ?? '')
      fs.appendFileSync(path.join(dir, 'index.jsonl'), JSON.stringify({
        n, ms: Date.now() - started, status: response.status,
        session: headers['x-deepseek-harness-session-id'], compact: headers['x-deepseek-harness-compact'],
        model: b.model, messages: b.messages?.length, tools: b.tools?.map(t => t.name), systemChars: system.length,
        bodyBytes: body.length, usage, stop, blocks,
      }) + '\n')
    } catch (error) {
      fs.appendFileSync(path.join(dir, 'index.jsonl'), JSON.stringify({ n, error: String(error) }) + '\n')
      if (!res.headersSent) res.writeHead(502)
      res.end(String(error))
    }
  })
}).listen(port, '127.0.0.1', () => console.error(`wire-proxy on http://127.0.0.1:${port} -> ${upstream}, logging to ${dir}`))
