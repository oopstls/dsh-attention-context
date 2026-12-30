import { strictEqual } from 'node:assert'
import { it } from 'node:test'
import { resolveQuote } from '../src/quotes.ts'

const excerpt = (text: string, lines: string) => resolveQuote([text], { step: 1, lines })

it('rejects duplicated, missing or out-of-order line numbers', () => {
  strictEqual(excerpt('40\tfoo\n40\tbar', '40'), undefined)
  strictEqual(excerpt('40\tfoo\n42\tbar', '40-42'), undefined)
  strictEqual(excerpt('41\tfoo\n40\tbar', '40-41'), undefined)
  strictEqual(excerpt('40\tfoo\n41\tbar\n41\tbaz', '40-41'), undefined)
})

it('does not splice two separated lines into a verbatim excerpt', () => {
  strictEqual(excerpt('40\tfoo\n70\tother\n41\tbar', '40-41'), undefined)
})

it('requires both endpoints of the requested range', () => {
  const text = '40\tfoo\n41\tbar'
  strictEqual(excerpt(text, '39-41'), undefined)
  strictEqual(excerpt(text, '40-42'), undefined)
  strictEqual(excerpt('one\ntwo', '2-3'), undefined)
  strictEqual(excerpt('one\ntwo', '0-1'), undefined)
})

it('keeps numbered lines verbatim even with a final newline', () => {
  const text = '   40\tfoo  \n   41\t  bar'
  strictEqual(excerpt(text, '40–41'), text)
  strictEqual(excerpt(text + '\n', '40–41'), text)
  strictEqual(excerpt('40\tfoo\r\n41\tbar\r\n', '40-41'), '40\tfoo\r\n41\tbar')
  strictEqual(excerpt('40\tfoo\r\n41\tbar\r\n', '40'), '40\tfoo')
})

it('counts plain lines from one without inventing a line after a final newline', () => {
  const text = 'one\n\nthree\n'
  strictEqual(excerpt(text, '2-3'), '\nthree')
  strictEqual(excerpt(text, '3-4'), undefined)
  strictEqual(excerpt(text, '4'), undefined)
})
