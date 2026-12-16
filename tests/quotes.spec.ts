import { describe, expect, it } from 'vitest'
import { MAX_QUOTES, parseQuotes, resolveQuote, withExcerpts } from '../src/quotes.ts'
import { parseTidyAnswer } from '../src/tidy.ts'
import { records, requestText, run } from './fixture.ts'
import type { ScriptStep } from './fixture.ts'

const bash = (command: string): ScriptStep => ({ tool: 'bash', args: { command } })

describe('quote locators', () => {
  const plain = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].join('\n')
  const numbered = ['    40\tfunction a() {', '    41\t  return 1', '    42\t}', '    43\t', '    44\tfunction b() {'].join('\n')

  it('parses locators and skips malformed ones', () => {
    expect(parseQuotes([{ step: 3, lines: '2-4' }, { step: 'x', lines: '1' }, { step: 4 }, { step: 5, call: 2, start: 'a', end: 'b' }]))
      .toEqual([{ step: 3, call: undefined, lines: '2-4', start: undefined, end: undefined }, { step: 5, call: 2, lines: undefined, start: 'a', end: 'b' }])
    expect(parseQuotes(Array.from({ length: 9 }, () => ({ step: 1, lines: '1' }))).length).toBe(MAX_QUOTES)
    const [p] = parseTidyAnswer('{"blocks":[{"from":1,"to":2,"title":"t","decision":"fold","summary":"s","quotes":[{"step":2,"lines":"1-2"}]}]}')
    expect(p!.quotes).toEqual([{ step: 2, call: undefined, lines: '1-2', start: undefined, end: undefined }])
  })

  it('resolves lines by position, or by the numbers the result shows', () => {
    expect(resolveQuote([plain], { step: 1, lines: '2-3' })).toBe('beta\ngamma')
    expect(resolveQuote([numbered], { step: 1, lines: '41-42' })).toBe('    41\t  return 1\n    42\t}')
    expect(resolveQuote([plain], { step: 1, lines: '9-12' })).toBeUndefined()
  })

  it('resolves anchors only when they match exactly one place', () => {
    expect(resolveQuote([plain], { step: 1, start: 'beta', end: 'delta' })).toBe('beta\ngamma\ndelta')
    expect(resolveQuote([plain], { step: 1, start: 'gam' })).toBe('gamma')
    expect(resolveQuote(['x a x a'], { step: 1, start: 'a', end: 'x' })).toBeUndefined()
    // Without a call index, a locator that matches in two results of the step is ambiguous.
    expect(resolveQuote([plain, plain], { step: 1, start: 'beta' })).toBeUndefined()
    expect(resolveQuote([plain, 'other'], { step: 1, call: 1, start: 'beta' })).toBe('beta')
  })

  it('appends excerpts to keep within the size limit', () => {
    expect(withExcerpts('k', [])).toBe('k')
    expect(withExcerpts(undefined, [{ label: 'step 2', text: 'code' }])).toBe('Excerpts:\n--- step 2 (verbatim) ---\ncode')
    expect(withExcerpts('k', [{ label: 'a', text: 'x'.repeat(9000) }])).toBe('k')
  })

  it('lands a fold whose placeholder carries the quoted text from the originals', async () => {
    const { ctx, adapter, agent, events, service } = await run([
      bash('cat config'), bash('cat notes'), bash('cat more'), bash('cat rest'), { text: 'done' },
    ], {
      outputChars: 2500,
      config: { backgroundTidy: true, tidyEveryTokens: 1500, idleTidyTokens: 0 },
      tidyAnswer: '{"blocks":[{"from":1,"to":2,"title":"reads","decision":"fold","summary":"read config and notes","keep":"k1","quotes":[{"step":1,"start":"ok cat config","end":"xxxx"},{"step":2,"start":"nowhere"},{"step":5,"lines":"1"}]}]}',
      // Resolving quotes reads the originals back, so let the tidy settle before the session ends.
      setup: (inner) => {
        inner.on('agent/pre-step', async ({ agent: subject }, next) => {
          if (inner.attentionContext.state(subject.session).steps.length === 4) await inner.attentionContext.tidySettled(subject.session)
          return next()
        }, { prepend: true })
      },
    })
    try {
      await service.tidySettled(agent.session)
      const state = service.state(agent.session)
      const block = state.order.map(id => state.blocks[id]!).find(b => b.from === 1 && b.to === 2)!
      expect(block.status).toBe('folded')
      const text = requestText(adapter.requests.at(-1)!)
      // requestText is JSON, so newlines appear escaped.
      expect(text).toContain('Keep: k1\\nExcerpts:\\n--- step 1 · bash cat config (verbatim) ---\\nok cat config xxxx\\nActivity')
      expect(text).not.toContain('nowhere')
      expect(records(events, 'plugin:attention-context/tidy-result').length).toBeGreaterThan(0)
    } finally { await ctx.fiber.dispose() }
  })
})
