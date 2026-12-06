import { describe as d, it as i, before, after, beforeEach as be, afterEach as ae } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual, inspect } from 'node:util'
export const describe = (n, f) => d(n, f)
export const it = (n, f, t) => i(n, typeof t === 'number' ? { timeout: t } : {}, f)
it.skip = (n, f) => i(n, { skip: true }, f)
it.only = it
describe.skip = (n, f) => d(n, { skip: true }, f)
export const test = it
export const beforeAll = before, afterAll = after, beforeEach = be, afterEach = ae
function matchObject(actual, expected) {
  if (expected instanceof RegExp) return typeof actual === 'string' && expected.test(actual)
  if (expected && typeof expected === 'object' && expected.__asym) return expected.check(actual)
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, k) => matchObject(actual[k], e))
  if (expected && typeof expected === 'object') return actual != null && typeof actual === 'object' && Object.keys(expected).every(k => matchObject(actual[k], expected[k]))
  return Object.is(actual, expected)
}
function eq(a, b) {
  if (b && typeof b === 'object' && b.__asym) return b.check(a)
  if (Array.isArray(b)) return Array.isArray(a) && a.length === b.length && b.every((x, k) => eq(a[k], x))
  if (b && typeof b === 'object' && !(b instanceof Date) && Object.getPrototypeOf(b) === Object.prototype) {
    if (!a || typeof a !== 'object') return false
    const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined)
    return ka.length === kb.length && kb.every(k => eq(a[k], b[k]))
  }
  return isDeepStrictEqual(a, b)
}
function make(actual, negate = false) {
  const check = (ok, msg) => { if (negate ? ok : !ok) throw new assert.AssertionError({ message: (negate ? 'NOT ' : '') + msg }) }
  const m = {
    toBe: e => check(Object.is(actual, e), `expected ${inspect(actual)} to be ${inspect(e)}`),
    toEqual: e => check(eq(actual, e), `expected ${inspect(actual, { depth: 6 })} to equal ${inspect(e, { depth: 6 })}`),
    toStrictEqual: e => check(isDeepStrictEqual(actual, e), `expected strict equal ${inspect(actual)} ${inspect(e)}`),
    toMatchObject: e => check(matchObject(actual, e), `expected ${inspect(actual, { depth: 6 })} to match ${inspect(e, { depth: 6 })}`),
    toContain: e => check(typeof actual === 'string' ? actual.includes(e) : [...actual].some(x => Object.is(x, e)), `expected ${inspect(actual, { depth: 3 }).slice(0, 2000)} to contain ${inspect(e)}`),
    toContainEqual: e => check([...actual].some(x => eq(x, e)), `expected to contain equal ${inspect(e)}`),
    toHaveLength: n => check(actual?.length === n, `expected length ${actual?.length} to be ${n}`),
    toBeDefined: () => check(actual !== undefined, 'expected defined'),
    toBeUndefined: () => check(actual === undefined, `expected undefined, got ${inspect(actual)}`),
    toBeNull: () => check(actual === null, `expected null, got ${inspect(actual)}`),
    toBeTruthy: () => check(!!actual, `expected truthy, got ${inspect(actual)}`),
    toBeFalsy: () => check(!actual, `expected falsy, got ${inspect(actual)}`),
    toBeGreaterThan: n => check(actual > n, `expected ${actual} > ${n}`),
    toBeGreaterThanOrEqual: n => check(actual >= n, `expected ${actual} >= ${n}`),
    toBeLessThan: n => check(actual < n, `expected ${actual} < ${n}`),
    toBeLessThanOrEqual: n => check(actual <= n, `expected ${actual} <= ${n}`),
    toBeInstanceOf: c => check(actual instanceof c, `expected instance of ${c?.name}`),
    toMatch: r => check(typeof r === 'string' ? actual.includes(r) : r.test(actual), `expected ${inspect(actual)} to match ${r}`),
    toThrow: e => { let thrown; try { actual() } catch (x) { thrown = x }
      const ok = thrown !== undefined && (e === undefined || (e instanceof RegExp ? e.test(String(thrown?.message ?? thrown)) : typeof e === 'string' ? String(thrown?.message).includes(e) : typeof e === 'function' ? thrown instanceof e : true))
      check(ok, `expected throw ${e ?? ''}, got ${inspect(thrown)}`) },
  }
  return m
}
export function expect(actual) {
  const m = make(actual); m.not = make(actual, true)
  m.resolves = new Proxy({}, { get: (_, k) => async (...a) => make(await actual)[k](...a) })
  m.rejects = new Proxy({}, { get: (_, k) => async (...a) => { let err, ok = false; try { await actual } catch (x) { err = x; ok = true }
    if (!ok) throw new assert.AssertionError({ message: 'expected rejection' })
    if (k === 'toThrow') { const e = a[0]; const pass = e === undefined || (e instanceof RegExp ? e.test(String(err?.message ?? err)) : typeof e === 'string' ? String(err?.message).includes(e) : typeof e === 'function' ? err instanceof e : true); if (!pass) throw new assert.AssertionError({ message: `rejection ${inspect(err)} does not match ${e}` }); return }
    return make(err)[k](...a) } })
  return m
}
const asym = check => ({ __asym: true, check })
expect.objectContaining = o => asym(a => matchObject(a, o))
expect.arrayContaining = arr => asym(a => Array.isArray(a) && arr.every(e => a.some(x => eq(x, e))))
expect.stringContaining = s => asym(a => typeof a === 'string' && a.includes(s))
expect.stringMatching = r => asym(a => typeof a === 'string' && r.test(a))
expect.any = C => asym(a => a != null && (a.constructor === C || a instanceof C || (C === String && typeof a === 'string') || (C === Number && typeof a === 'number')))
expect.anything = () => asym(a => a != null)
export const vi = { fn: (impl = () => undefined) => { const f = (...a) => { f.mock.calls.push(a); return impl(...a) }; f.mock = { calls: [] }; return f } }
const fmt = (n, args) => { let k = 0; return n.replace(/%[sdijo#$]/g, () => String(args[k++])).replace(/\$(\w+)/g, (_, p) => String(args[0]?.[p])) }
it.each = cases => (n, f, t) => { for (const c of cases) { const args = Array.isArray(c) ? c : [c]; it(fmt(n, args), () => f(...args), t) } }
describe.each = cases => (n, f) => { for (const c of cases) { const args = Array.isArray(c) ? c : [c]; describe(fmt(n, args), () => f(...args)) } }
test.each = it.each
