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
 *
 * Optional rewrites for routing DSH's Anthropic-format requests through a third-party gateway
 * (e.g. OpenCode Go's /anthropic endpoint), applied before forwarding and reflected in the log:
 *   WIRE_STRIP_DSH=1         drop the body's `dsh_*` metadata fields (non-model fields that only
 *                            DeepSeek's own endpoint accepts; gateways reject them)
 *   WIRE_MODEL_MAP='{"a":"b"}' rename the requested model
 *   WIRE_SESSION_HEADER=name  send the DSH session id under this header (stable per conversation,
 *                            for gateways that route and cache by it, e.g. x-opencode-session)
 * WIRE_NO_BODIES=1 keeps only index.jsonl: full bodies of a long run reach several MB per request.
 * WIRE_RETRY_429=N retries a rate-limited (429) request up to N times with backoff (15 s doubling, at
 * most 2 min), logged to retries.jsonl; a spent plan quota ("quota has been exhausted") is passed through.
 * WIRE_RETRY_NET=N retries a request whose upstream connection fails before any response (fetch
 * throws: DNS, connect, TLS) up to N times with the same backoff, also logged to retries.jsonl. Failures
 * after the response has started streaming are not retried, unless WIRE_RETRY_STREAM is set.
 * WIRE_RETRY_STREAM=N buffers a successful streamed model response and passes it on only once it is
 * complete (Anthropic: message_stop; OpenAI-compatible: data: [DONE]), sending SSE comment heartbeats
 * every 10 s meanwhile (DSH's idle watchdog counts them). A stream cut before the end is re-requested
 * up to N times with the same backoff (logged to retries.jsonl), so a dropped connection mid-answer no
 * longer fails the agent's turn. The client then receives the answer in one piece instead of streamed.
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
const stripDsh = process.env.WIRE_STRIP_DSH === '1'
const modelMap = process.env.WIRE_MODEL_MAP ? JSON.parse(process.env.WIRE_MODEL_MAP) : {}
const sessionHeader = process.env.WIRE_SESSION_HEADER
const bodies = process.env.WIRE_NO_BODIES !== '1'
const retry429 = Number(process.env.WIRE_RETRY_429 ?? 0)
const retryNet = Number(process.env.WIRE_RETRY_NET ?? 0)
const retryStream = Number(process.env.WIRE_RETRY_STREAM ?? 0)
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
    // OpenAI-compatible streams (pi-ai routes such as Qwen): usage arrives on the last chunk.
    if (event.object === 'chat.completion.chunk') { if (event.usage) Object.assign(usage, event.usage); stop = event.choices?.[0]?.finish_reason ?? stop }
    if (event.type === 'content_block_start') blocks.push(event.content_block?.type === 'tool_use' ? `tool_use:${event.content_block.name}` : event.content_block?.type)
  }
  return { usage, stop, blocks }
}

http.createServer((req, res) => {
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', async () => {
    let body = Buffer.concat(chunks)
    const n = String(++seq).padStart(4, '0')
    let parsed
    try { parsed = JSON.parse(body.toString('utf8')) } catch { parsed = undefined }
    if (parsed !== null && typeof parsed === 'object' && (stripDsh || Object.keys(modelMap).length > 0)) {
      if (stripDsh) for (const key of Object.keys(parsed)) if (key.startsWith('dsh_')) delete parsed[key]
      if (typeof parsed.model === 'string' && modelMap[parsed.model]) parsed.model = modelMap[parsed.model]
      body = Buffer.from(JSON.stringify(parsed))
    }
    if (sessionHeader) req.headers[sessionHeader.toLowerCase()] = String(req.headers['x-deepseek-harness-session-id'] ?? `wire-${port}`)
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !SECRET.test(k)))
    const isMessages = req.method === 'POST' && /\/(?:messages|chat\/completions)$/.test(req.url ?? '')
    if (isMessages && bodies) fs.writeFileSync(path.join(dir, `${n}.request.json`), JSON.stringify({ url: req.url, headers, body: parsed ?? body.toString('utf8') }, null, 1))
    const started = Date.now()
    try {
      const fwdHeaders = { ...req.headers }
      delete fwdHeaders.host; delete fwdHeaders['content-length']; delete fwdHeaders.connection
      const fetchOnce = () => fetch(upstream + req.url, { method: req.method, headers: fwdHeaders, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, redirect: 'manual' })
      const send = async () => {
        for (let attempt = 0; ; attempt += 1) {
          try { return await fetchOnce() } catch (error) {
            if (attempt >= retryNet) throw error
            fs.appendFileSync(path.join(dir, 'retries.jsonl'), JSON.stringify({ n, netRetry: attempt + 1, time: new Date().toISOString(), detail: String(error.cause ?? error).slice(0, 200) }) + '\n')
            await new Promise(resolve => setTimeout(resolve, Math.min(120_000, 15_000 * 2 ** attempt)))
          }
        }
      }
      let response = await send()
      // Rate-limit 429s (e.g. the Model Studio token plan's "Allocated quota exceeded" throttle) are
      // retried here with backoff, since one unretried 429 fails the whole agent turn. A spent plan
      // quota (insufficient_quota) is passed through: waiting does not help.
      let retries = 0
      while (response.status === 429 && retries < retry429) {
        const detail = await response.text()
        // Model Studio labels its short-term token throttle `insufficient_quota` too ("Allocated quota
        // exceeded"); only "quota has been exhausted" means the plan quota is spent.
        if (/quota has been exhausted/i.test(detail)) { response = new Response(detail, { status: 429, headers: response.headers }); break }
        retries += 1
        fs.appendFileSync(path.join(dir, 'retries.jsonl'), JSON.stringify({ n, retry: retries, time: new Date().toISOString(), detail: detail.slice(0, 200) }) + '\n')
        await new Promise(resolve => setTimeout(resolve, Math.min(120_000, 15_000 * 2 ** (retries - 1))))
        response = await send()
      }
      const out = {}
      response.headers.forEach((v, k) => { if (!/^(content-encoding|content-length|transfer-encoding|connection)$/i.test(k)) out[k] = v })
      res.writeHead(response.status, out)
      let text = ''
      const streamed = /text\/event-stream/i.test(response.headers.get('content-type') ?? '')
      if (isMessages && response.ok && streamed && response.body && retryStream > 0) {
        const anthropic = /\/messages$/.test(req.url ?? '')
        const complete = t => anthropic ? /"type"\s*:\s*"message_stop"/.test(t) : /^data: \[DONE\]/m.test(t)
        res.flushHeaders()
        const beat = setInterval(() => res.write(': wire-proxy heartbeat\n\n'), 10_000)
        try {
          for (let attempt = 0; ; attempt += 1) {
            let buf = '', failure
            if (response.ok) {
              try {
                const decoder = new TextDecoder()
                for await (const chunk of response.body) buf += decoder.decode(chunk, { stream: true })
                if (!complete(buf)) failure = 'stream ended before its end marker'
              } catch (error) { failure = String(error.cause ?? error) }
            } else failure = `retry got HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`
            if (failure === undefined) { text = buf; break }
            if (attempt >= retryStream) {
              // Out of retries: hand over what the stream delivered (or an error event), so the client
              // reports the failure the way it would have without buffering.
              text = response.ok ? buf : anthropic
                ? `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'api_error', message: `wire-proxy: ${failure}` } })}\n\n`
                : `data: ${JSON.stringify({ error: { message: `wire-proxy: ${failure}` } })}\n\n`
              break
            }
            fs.appendFileSync(path.join(dir, 'retries.jsonl'), JSON.stringify({ n, streamRetry: attempt + 1, time: new Date().toISOString(), bytes: buf.length, detail: failure.slice(0, 200) }) + '\n')
            await new Promise(resolve => setTimeout(resolve, Math.min(120_000, 15_000 * 2 ** attempt)))
            try { response = await send() } catch (error) { response = new Response(String(error.cause ?? error), { status: 599 }) }
          }
        } finally { clearInterval(beat) }
        res.write(text)
      } else if (response.body) {
        const decoder = new TextDecoder()
        for await (const chunk of response.body) { res.write(chunk); if (isMessages) text += decoder.decode(chunk, { stream: true }) }
      }
      res.end()
      if (!isMessages) return
      if (bodies) fs.writeFileSync(path.join(dir, `${n}.response.sse`), text)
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
