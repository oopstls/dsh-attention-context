/**
 * Verbatim excerpts kept in a fold, chosen by locator.
 *
 * Instead of writing exact text out (output tokens), the tidy model points at it: a tool result of a
 * step plus a line range or a start/end anchor. The harness copies the text from the originals and
 * appends it to the fold's `keep` field, so later work can use it without re-reading the source.
 * A locator that does not resolve to exactly one span is dropped; the summary still stands.
 *
 * @module dsh-attention-context/quotes
 */

/** Where an excerpt is: the `call`-th tool result (1-based, default 1) of `step`, then lines or anchors. */
export interface QuoteLocator {
  readonly step: number
  readonly call?: number | undefined
  /** "A-B": line numbers as the result shows them (cat -n / read-tool numbering), else counted from 1. */
  readonly lines?: string | undefined
  /** Exact text where the excerpt begins (included). */
  readonly start?: string | undefined
  /** Exact text where the excerpt ends (included), searched after `start`. */
  readonly end?: string | undefined
}

/** Most excerpts one fold keeps, and their size limits. */
export const MAX_QUOTES = 4
export const MAX_QUOTE_LINES = 80
export const MAX_QUOTE_CHARS = 4000
export const MAX_QUOTES_CHARS = 8000

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined)
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined)

/** Read the `quotes` array of a tidy proposal; malformed entries are skipped. */
export function parseQuotes(raw: unknown): QuoteLocator[] {
  if (!Array.isArray(raw)) return []
  const out: QuoteLocator[] = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue
    const r = entry as Record<string, unknown>
    const step = int(r['step'])
    if (step === undefined) continue
    const lines = str(r['lines']) ?? (typeof r['lines'] === 'number' ? String(r['lines']) : undefined)
    const start = str(r['start'])
    if (lines === undefined && start === undefined) continue
    out.push({ step, call: int(r['call']), lines, start, end: str(r['end']) })
    if (out.length >= MAX_QUOTES) break
  }
  return out
}

const NUMBERED = /^\s*(\d+)(?:\t|→|\||:\s|\s{2,})/u

/** Text lines with the numbers a reader sees: the result's own prefixes when it has them, else 1..n. */
function numbered(text: string): { n: number; line: string }[] {
  // A terminating newline is not another result line and must not dilute the prefix ratio.
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const prefixed = lines.filter(line => NUMBERED.test(line)).length
  const own = lines.length > 0 && prefixed / lines.length >= 0.8
  return lines.map((line, i) => ({ n: own ? Number(NUMBERED.exec(line)?.[1] ?? Number.NaN) : i + 1, line }))
}

/**
 * Resolve one locator against the tool-result texts of its step (in call order).
 * @returns the excerpt, or `undefined` when it does not resolve to exactly one span.
 */
export function resolveQuote(results: readonly string[], quote: QuoteLocator): string | undefined {
  const candidates = quote.call !== undefined ? [results[quote.call - 1]] : results.length === 1 ? [results[0]] : results
  const found: string[] = []
  for (const text of candidates) {
    if (text === undefined) continue
    const hit = quote.lines !== undefined ? byLines(text, quote.lines) : byAnchors(text, quote.start!, quote.end)
    if (hit !== undefined) found.push(hit)
  }
  if (found.length !== 1) return undefined
  const lines = found[0]!.split('\n')
  if (lines.length > MAX_QUOTE_LINES || found[0]!.length > MAX_QUOTE_CHARS) return undefined
  return found[0]
}

function byLines(text: string, spec: string): string | undefined {
  const m = /^\s*(\d+)\s*(?:[-–,:]\s*(\d+))?\s*$/u.exec(spec)
  if (!m) return undefined
  const a = Number(m[1])
  const b = m[2] === undefined ? a : Number(m[2])
  const count = b - a + 1
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || count < 1 || count > MAX_QUOTE_LINES) return undefined
  const picked: string[] = []
  for (const { n, line } of numbered(text)) {
    if (n >= a && n <= b) {
      // Keep checking after the end of the span: a later duplicate makes it ambiguous.
      if (n !== a + picked.length) return undefined
      picked.push(line)
    } else if (picked.length > 0 && picked.length < count) {
      return undefined
    }
  }
  // Preserve internal CRLFs without leaving half a line break at the end.
  return picked.length === count ? picked.join('\n').replace(/\r$/u, '') : undefined
}

function byAnchors(text: string, start: string, end?: string): string | undefined {
  const at = text.indexOf(start)
  if (at < 0 || text.indexOf(start, at + 1) >= 0) return undefined
  if (end === undefined) {
    const eol = text.indexOf('\n', at)
    return text.slice(at, eol < 0 ? undefined : eol)
  }
  const stop = text.indexOf(end, at + start.length)
  if (stop < 0) return undefined
  return text.slice(at, stop + end.length)
}

/** Append resolved excerpts to a fold's keep text, within the total size limit. */
export function withExcerpts(keep: string | undefined, excerpts: readonly { label: string; text: string }[]): string | undefined {
  if (excerpts.length === 0) return keep
  const parts: string[] = []
  let used = 0
  for (const e of excerpts) {
    if (used + e.text.length > MAX_QUOTES_CHARS) break
    used += e.text.length
    parts.push(`--- ${e.label} (verbatim) ---\n${e.text}`)
  }
  if (parts.length === 0) return keep
  return [keep, 'Excerpts:', ...parts].filter((p): p is string => p !== undefined).join('\n')
}
