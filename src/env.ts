/**
 * Environment observation, two sources:
 *
 * - tool effects: a state-changing effect read off each successful tool call
 *   (a written file, a package install, a VCS or process command). Derived in
 *   the projection from logged `tool/call` arguments, so it is always present
 *   and replayable, but it only sees what the call's arguments say.
 * - probes: named snapshot functions run before every step. A changed
 *   snapshot is logged as a `plugin:attention-context/env` record; a block's
 *   environment diff is the difference between the snapshot before its first
 *   step and the snapshot after its last one. The built-in `git` probe
 *   snapshots `git status --porcelain` and `HEAD` of the session directory.
 *
 * @module dsh-attention-context/env
 */

import { execFile } from 'node:child_process'
import type { Session } from '@deepseek-ai/dsh-session'

/** Kind of state a tool call changed. */
export type EffectKind = 'file' | 'packages' | 'vcs' | 'env' | 'process'

/** One observed effect of a successful tool call. */
export interface ToolEffect {
  readonly kind: EffectKind
  /** The path written, or the state-changing command segment. */
  readonly what: string
}

/** One probe snapshot: named line sets. */
export type EnvSnapshot = Record<string, string[]>

/** A snapshot function; rejects or returns `undefined` when it has nothing to say. */
export type EnvProbe = (session: Session, signal: AbortSignal) => Promise<EnvSnapshot | undefined>

const FILE_TOOLS = /(^|_)(write|edit|create|apply_patch|patch|multi_edit|str_replace)(_|$)/iu
const PATH_KEYS = ['file_path', 'path', 'filename', 'target_file']

const COMMAND_EFFECTS: readonly (readonly [EffectKind, RegExp])[] = [
  ['packages', /^(?:sudo\s+)?(?:(?:python3?\s+-m\s+)?pip3?|uv(?:\s+pip)?|npm|pnpm|yarn|bun|apt|apt-get|brew|cargo|conda|mamba|gem|poetry|go)\s+(?:install|add|remove|uninstall|update|upgrade|i|ci|sync|get)\b/u],
  ['vcs', /^git\s+(?:checkout|switch|reset|stash|apply|am|commit|merge|rebase|clean|restore|pull|cherry-pick|revert|init|clone|mv|rm)\b/u],
  ['env', /^(?:export\s+\w+=|unset\s+\w+|source\s+\S+|\.\s+\S+|nvm\s+use|pyenv\s+\w+|conda\s+activate)/u],
  ['process', /^(?:sudo\s+)?(?:kill|pkill|killall|systemctl|service|docker|docker-compose|nohup)\b/u],
  ['file', /^(?:sudo\s+)?(?:rm|mv|cp|mkdir|touch|chmod|chown|ln|tee|patch|unzip|tar\s+-?x\w*|sed\s+-i|truncate)\b/u],
]

/** Most characters kept of one effect. */
const EFFECT_CHARS = 120
/** Most effects kept per call. */
const MAX_EFFECTS_PER_CALL = 4

function clipText(text: string): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return flat.length <= EFFECT_CHARS ? flat : `${flat.slice(0, EFFECT_CHARS - 1)}…`
}

/** Blank every character but newlines, keeping offsets. */
const blank = (text: string): string => text.replace(/[^\n]/gu, '_')

/**
 * The command with heredoc bodies and the insides of quoted strings blanked, same length, so
 * that `>`, `;` or `|` in inline code (`node -e "…a > b…"`, `python - <<'EOF'`) is not read as
 * shell syntax. Offsets line up with the original.
 */
function maskShell(command: string): string {
  const heredocs = command.replace(/<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n([\s\S]*?)(?:^[ \t]*\2[ \t]*$|(?![\s\S]))/gmu, (whole: string, _quote: string, _tag: string, body: string) => {
    const start = whole.indexOf('\n') + 1
    return `${whole.slice(0, start)}${blank(body)}${whole.slice(start + body.length)}`
  })
  return heredocs.replace(/'[^']*'|"(?:[^"\\]|\\[\s\S])*"/gu, quoted => `${quoted[0]}${quoted.slice(1, -1).replace(/[\s\S]/gu, '_')}${quoted.at(-1)}`)
}

/**
 * State-changing effects a command line names, one per `;`/`&&`/`||`/`|`/newline segment.
 * Separators and redirects inside quoted strings or heredoc bodies do not count.
 * @param command - a shell command line.
 * @returns the effects, in order, capped.
 */
export function commandEffects(command: string): ToolEffect[] {
  const effects: ToolEffect[] = []
  const masked = maskShell(command)
  const bounds: [number, number][] = []
  let start = 0
  for (const separator of masked.matchAll(/&&|\|\||[;\n|]/gu)) {
    bounds.push([start, separator.index])
    start = separator.index + separator[0].length
  }
  bounds.push([start, masked.length])
  for (const [from, to] of bounds) {
    const raw = masked.slice(from, to)
    const lead = /^\s*(?:\w+=\S*\s+)*/u.exec(raw)![0].length
    const end = raw.trimEnd().length
    if (end <= lead) continue
    const shape = raw.slice(lead, end)
    const text = command.slice(from + lead, from + end)
    const match = COMMAND_EFFECTS.find(([, pattern]) => pattern.test(shape))
    if (match !== undefined) effects.push({ kind: match[0], what: clipText(text) })
    else if (/(?:^|[^>&\d])>{1,2}\s*[^\s&>]/u.test(shape) && !/>{1,2}\s*\/dev\/null/u.test(shape)) {
      effects.push({ kind: 'file', what: clipText(text) })
    }
    if (effects.length >= MAX_EFFECTS_PER_CALL) break
  }
  return effects
}

/**
 * Effects of one tool call, read off its logged arguments.
 * @param name - tool name.
 * @param rawArguments - the logged JSON argument string.
 * @returns the effects; empty for read-only calls and unparseable arguments.
 */
export function toolEffects(name: string, rawArguments: string): ToolEffect[] {
  let parsed: unknown
  try { parsed = JSON.parse(rawArguments) } catch { return [] }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const record = parsed as Record<string, unknown>
  if (FILE_TOOLS.test(name)) {
    for (const key of PATH_KEYS) {
      const value = record[key]
      if (typeof value === 'string' && value.length > 0) return [{ kind: 'file', what: clipText(`${name} ${value}`) }]
    }
    // A patch names its files in its body; any other `*_write`-style tool without a path argument
    // (todo_write, memory_write) changes no workspace file.
    return /patch/iu.test(name) ? [{ kind: 'file', what: name }] : []
  }
  const command = record['command'] ?? record['cmd']
  return typeof command === 'string' ? commandEffects(command) : []
}

/**
 * Line-level difference of two snapshots.
 * @param before - snapshot before the block; `undefined` when none was taken.
 * @param after - snapshot after the block.
 * @returns `+`/`-` prefixed lines per probe key, omitting unchanged keys.
 */
export function diffSnapshots(before: EnvSnapshot | undefined, after: EnvSnapshot | undefined): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
    const old = new Set(before?.[key] ?? [])
    const now = new Set(after?.[key] ?? [])
    const lines = [
      ...[...now].filter(line => !old.has(line)).map(line => `+${line}`),
      ...[...old].filter(line => !now.has(line)).map(line => `-${line}`),
    ]
    if (lines.length > 0) result[key] = lines
  }
  return result
}

/** Most lines kept per snapshot key. */
export const SNAPSHOT_LINES = 60
/** Most characters kept per snapshot line. */
const SNAPSHOT_LINE_CHARS = 160

/**
 * Bound a snapshot before it enters the log.
 * @param snapshot - a probe result.
 * @returns the snapshot with capped keys, lines and line length.
 */
export function boundSnapshot(snapshot: EnvSnapshot): EnvSnapshot {
  return Object.fromEntries(Object.entries(snapshot).slice(0, 8).map(([key, lines]) => [
    key,
    lines.slice(0, SNAPSHOT_LINES).map(line => (line.length <= SNAPSHOT_LINE_CHARS ? line : `${line.slice(0, SNAPSHOT_LINE_CHARS - 1)}…`)),
  ]))
}

function git(cwd: string, args: string[], signal: AbortSignal): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, signal, timeout: 3000, maxBuffer: 1 << 20, windowsHide: true }, (error, stdout) => {
      resolve(error === null ? stdout : undefined)
    })
  })
}

/**
 * Built-in probe: working-tree status and `HEAD` of the session directory.
 * Says nothing outside a git work tree.
 */
export const gitProbe: EnvProbe = async (session, signal) => {
  const cwd = session.header.cwd
  if (cwd === undefined) return undefined
  const [status, head] = await Promise.all([
    git(cwd, ['status', '--porcelain', '--untracked-files=all'], signal),
    git(cwd, ['rev-parse', '--short', 'HEAD'], signal),
  ])
  if (status === undefined) return undefined
  return {
    'git status': status.split('\n').filter(line => line.length > 0),
    ...head === undefined ? {} : { 'git HEAD': [head.trim()] },
  }
}
