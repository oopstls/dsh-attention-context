// Money is always an integer number of cents. Never store floats.

/** Round a cent amount to an integer, halves away from zero. */
export function roundCents(value) {
  const sign = value < 0 ? -1 : 1
  return sign * Math.round(Math.abs(value) + 1e-9)
}

/** Apply a percentage (e.g. 5 for 5%) to a cent amount and round. */
export function percentOf(cents, percent) {
  return roundCents((cents * percent) / 100)
}

/** Format cents as a plain decimal string: 123456 -> "1234.56". */
export function formatCents(cents) {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Parse "12.30" or "12" into cents. */
export function parseCents(text) {
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).trim())
  if (!m) throw new Error(`not a money amount: ${text}`)
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '0').padEnd(2, '0'))
  return m[1] ? -cents : cents
}

/** Report format for money: two decimals with thousands separators, 123456789 -> "1,234,567.89". */
export function formatMoney(cents) {
  const [whole, frac] = formatCents(Math.abs(cents)).split('.')
  return `${cents < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
}
