#!/usr/bin/env node
/**
 * Strict TypeScript check for src/, tests/, and eval/ against a deepseek-harness checkout.
 *
 * Unlike the old shell pipeline (which swallowed exit codes with `|| true` and stripped
 * multi-line diagnostic continuations), this groups tsc diagnostics by file, ignores
 * diagnostics originating strictly inside DSH_ROOT, prints every diagnostic line belonging
 * to this package in full, and exits non-zero whenever this package has any type error.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dshRoot = resolve(process.env.DSH_ROOT ?? join(here, '../deepseek-harness'))
const tscBin = join(dshRoot, 'node_modules/typescript/bin/tsc')
const tmpDir = mkdtempSync(join(tmpdir(), 'attention-context-tc-'))
const configPath = join(tmpDir, 'tsconfig.json')

try {
  writeFileSync(configPath, JSON.stringify({
    extends: join(dshRoot, 'tsconfig.base.json'),
    compilerOptions: {
      noEmit: true,
      composite: false,
      incremental: false,
      declaration: false,
      declarationMap: false,
      rootDir: '/',
      types: ['node'],
      typeRoots: [join(dshRoot, 'node_modules/@types')],
    },
    include: [
      join(here, 'src/**/*.ts'),
      join(here, 'tests/**/*.ts'),
      join(here, 'eval/**/*.ts'),
    ],
    // Run directories hold frozen plugin builds (copies of src/) that would redeclare the module augmentations.
    exclude: [join(here, 'eval/results/**')],
  }, null, 2))

  const run = spawnSync(process.execPath, [tscBin, '-p', configPath, '--pretty', 'false'], {
    cwd: here,
    encoding: 'utf8',
    maxBuffer: 1 << 24,
  })
  if (run.error) throw run.error

  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`
  const ownDiagnostics = []
  let keepCurrent = false
  for (const line of output.split('\n')) {
    if (line.length === 0) continue
    // A top-level tsc diagnostic begins with `<path>(<line>,<col>): error TS...` or `error TS...`.
    const fileMatch = /^([^(]+)\(\d+,\d+\): (?:error|warning) TS\d+:/u.exec(line)
    if (fileMatch) {
      const diagPath = resolve(here, fileMatch[1].trim())
      keepCurrent = diagPath.startsWith(`${here}/`) || diagPath === here
      if (keepCurrent) ownDiagnostics.push(line)
      continue
    }
    if (/^(?:error|warning) TS\d+:/u.test(line)) {
      keepCurrent = true
      ownDiagnostics.push(line)
      continue
    }
    // Continuation line of the preceding diagnostic (indented explanation).
    if (keepCurrent) ownDiagnostics.push(line)
  }

  if (ownDiagnostics.length > 0) {
    process.stderr.write(`${ownDiagnostics.join('\n')}\n`)
    process.exit(1)
  }
  console.log('typecheck passed (0 errors in src/, tests/, eval/)')
} finally {
  rmSync(tmpDir, { recursive: true, force: true })
}
