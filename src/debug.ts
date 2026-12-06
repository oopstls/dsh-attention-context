/**
 * Structured single-line debug tracing for attention-context.
 * Enabled via `config.debug: true` or `DSH_ATTENTION_CONTEXT_DEBUG=1`.
 *
 * @module dsh-attention-context/debug
 */

interface LoggerLike {
  info(message: string): void
}

/** Whether debug tracing is enabled by config or environment. */
export function isDebugEnabled(configDebug: boolean): boolean {
  if (configDebug) return true
  const raw = (process.env['DSH_ATTENTION_CONTEXT_DEBUG'] ?? process.env['DSH_CONTEXT_BLOCKS_DEBUG'])?.trim().toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on'
}

/** Format one field value concisely for single-line logs. */
function formatValue(value: unknown): string {
  if (typeof value === 'string') return /\s/u.test(value) ? JSON.stringify(value) : value
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  if (typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `[${value.map(formatValue).join(',')}]`
  return JSON.stringify(value)
}

/** Emit one structured `[attention-context]` trace line when debug mode is on. */
export function debugTrace(logger: LoggerLike, enabled: boolean, event: string, fields: Record<string, unknown>): void {
  if (!enabled) return
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${formatValue(value)}`)
  logger.info(`[attention-context] ${event}${parts.length === 0 ? '' : ` ${parts.join(' ')}`}`)
}
