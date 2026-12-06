/**
 * Evaluation tool plugin: a real `bash` and `write_file` rooted in the
 * episode workspace. Loaded by name from the evaluation `cordis.yml`; the
 * native-backed DSH shell tools need addons this environment does not ship.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'eval-tools'
export const inject = ['tools']

/** Config: the workspace directory and the output cap. */
export interface Config { workspace: string; maxOutputChars?: number }

const TEXT = {
  schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', required: true } } },
  render: (_args: unknown, value: { text: string }) => [{ type: 'text' as const, text: value.text }],
} as const

/** Register the two workspace tools. */
export function apply(ctx: Context, config: Config): void {
  const cap = config.maxOutputChars ?? Number(process.env.EVAL_MAX_OUTPUT_CHARS ?? 40000)
  ctx.tools.register(defineTool({
    name: 'bash',
    description: 'Run a bash command in the task workspace (the working directory). Returns stdout and stderr; a non-zero exit is an error. Output is truncated in the middle when long.',
    parameters: { command: { type: 'string', required: true, description: 'The command line.' } },
    output: TEXT,
    isConcurrencySafe: () => false,
    execute: (args) => {
      const run = spawnSync('bash', ['-c', args.command], { cwd: config.workspace, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 << 20 })
      let output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trimEnd()
      if (output.length > cap) output = `${output.slice(0, cap * 0.6)}\n[… ${output.length - cap} characters omitted …]\n${output.slice(-cap * 0.4)}`
      const status = run.status ?? (run.error === undefined ? 0 : 124)
      if (status !== 0) throw new Error(`${output}\nExit code: ${status}`)
      return Promise.resolve({ text: output.length === 0 ? '(no output)' : output })
    },
  }))
  ctx.tools.register(defineTool({
    name: 'write_file',
    description: 'Create or overwrite a file in the task workspace with the given content.',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Path relative to the workspace.' },
      content: { type: 'string', required: true, description: 'Full file content.' },
    },
    output: TEXT,
    isConcurrencySafe: () => false,
    execute: (args) => {
      const target = resolve(config.workspace, args.file_path)
      if (!target.startsWith(resolve(config.workspace))) throw new Error('path escapes the workspace')
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, args.content)
      return Promise.resolve({ text: `wrote ${args.file_path} (${args.content.length} characters)` })
    },
  }))
}
