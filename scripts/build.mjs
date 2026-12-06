#!/usr/bin/env node
/**
 * Compile src/*.ts to lib/*.js (types stripped, relative imports rewritten to .js), clean
 * stale build outputs, verify peerDependencies, and validate client.js syntax.
 *
 * No bundling and no type checking: `npm run typecheck` checks types.
 * TypeScript is taken from this directory's node_modules or DSH_ROOT (default ../deepseek-harness).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bases = [root, process.env.DSH_ROOT, resolve(root, '../deepseek-harness'), resolve(root, '../dsh')].filter(Boolean)
let ts
for (const base of bases) {
  try { ts = createRequire(join(base, 'package.json'))('typescript'); break } catch { /* try the next location */ }
}
if (!ts) throw new Error('typescript not found: run scripts/link-dsh.sh or set DSH_ROOT')

const srcDir = join(root, 'src')
const libDir = join(root, 'lib')
mkdirSync(libDir, { recursive: true })

const srcFiles = readdirSync(srcDir).filter(name => name.endsWith('.ts')).sort()
const expectedJs = new Set(srcFiles.map(name => name.replace(/\.ts$/u, '.js')))

// Remove stale compiled files whose source was removed or renamed.
for (const existing of readdirSync(libDir)) {
  if (existing.endsWith('.js') && !expectedJs.has(existing)) rmSync(join(libDir, existing))
}

for (const file of srcFiles) {
  const { outputText } = ts.transpileModule(readFileSync(join(srcDir, file), 'utf8'), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023,
      verbatimModuleSyntax: true, rewriteRelativeImportExtensions: true, removeComments: false,
    },
  })
  writeFileSync(join(libDir, file.replace(/\.ts$/u, '.js')), outputText)
}

// Every package the compiled plugin imports must be a declared peer: DSH supplies its own copy of a
// package to a locally installed plugin only when the plugin's manifest lists it.
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const peers = new Set(Object.keys(pkg.peerDependencies ?? {}))
const missing = new Set()
for (const file of readdirSync(libDir).filter(name => name.endsWith('.js'))) {
  for (const [, name] of readFileSync(join(libDir, file), 'utf8').matchAll(/from '([^.'][^']*)'/gu)) {
    if (!name.startsWith('node:') && !peers.has(name)) missing.add(name)
  }
}
if (missing.size > 0) throw new Error(`imported but not in peerDependencies: ${[...missing].join(', ')}`)

// Validate client.js syntax and check that it does not import forbidden Harness client packages.
const clientPath = join(root, 'client.js')
if (existsSync(clientPath)) {
  execFileSync(process.execPath, ['--check', clientPath], { stdio: 'inherit' })
  const clientSrc = readFileSync(clientPath, 'utf8')
  const forbidden = [...clientSrc.matchAll(/require\(\s*['"](@deepseek-ai\/[^'"]+)['"]\s*\)/gu)].map(m => m[1])
  if (forbidden.length > 0) {
    throw new Error(`client.js must not runtime-require Harness client packages: ${forbidden.join(', ')}`)
  }
}

console.log(`built ${srcFiles.length} modules into lib/ with TypeScript ${ts.version}`)
