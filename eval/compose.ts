/**
 * Compose a real DSH runtime for evaluation through the Cordis Loader and a
 * `cordis.yml`, the same mechanism `dsh` profiles use. Every plugin is loaded
 * by package name; nothing is mounted by hand.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'

/** One `cordis.yml` entry. */
export interface Entry { name: string; config?: Record<string, unknown> }

/** Core runtime every arm shares: the sdk-minimal spine without native-backed tools and persistence. */
export const BASE: Entry[] = [
  { name: '@deepseek-ai/dsh-llm' },
  { name: '@deepseek-ai/dsh-session' },
  { name: '@deepseek-ai/dsh-session-projection' },
  { name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: 'You are a coding agent working in a sandbox workspace through the bash tool.' } },
  { name: '@deepseek-ai/dsh-tools' },
  { name: '@deepseek-ai/dsh-tool-executor-native' },
  { name: '@deepseek-ai/dsh-agent' },
  { name: '@deepseek-ai/dsh-agent-loop', config: { agents: [] } },
  { name: '@deepseek-ai/dsh-token-meter' },
]

/**
 * Load a composition.
 * @param entries - plugin entries, in order.
 * @returns the root context once every entry has a live fiber.
 */
export async function compose(entries: Entry[]): Promise<Context> {
  const root = mkdtempSync(join(tmpdir(), 'cb-eval-'))
  const configPath = join(root, 'cordis.yml')
  writeFileSync(configPath, JSON.stringify(entries, null, 2)) // JSON is YAML
  const ctx = new Context()
  ctx.baseUrl = pathToFileURL(root).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  ctx.loader.internal = {
    version: 'v2',
    import: (specifier: string) => import(specifier),
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await ctx.loader.await()
  const unloaded = [...ctx.loader.entries()]
    .filter(entry => entry.fiber === undefined && !entry.disabled)
    .map(entry => entry.options.name)
  if (unloaded.length > 0) throw new Error(`composition entries did not load: ${unloaded.join(', ')}`)
  return ctx
}
