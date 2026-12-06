// Minimal TypeScript loader for the evaluation scripts and tests: resolves @deepseek-ai/* through
// tsconfig.base.json paths to source files and transpiles .ts on load. No build, no pnpm scripts.
import { resolveAlias } from './paths.mjs'
import { pathToFileURL, fileURLToPath } from 'node:url'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { root } from './paths.mjs'
// TypeScript comes from the repository's own node_modules.
const ts = createRequire(root + '/package.json')('typescript')
const SHIM = new URL('./vitest-shim.mjs', import.meta.url).href
export async function resolve(spec, context, next) {
  if (spec === 'vitest') return { url: SHIM, shortCircuit: true }
  if (spec.startsWith('@deepseek-ai/')) {
    const f = resolveAlias(spec)
    if (f) return { url: pathToFileURL(f).href, shortCircuit: true, format: 'module' }
  }
  try { return await next(spec, context) } catch (e) {
    // extensionless relative import fallback
    if (spec.startsWith('.') && context.parentURL) {
      const base = new URL(spec, context.parentURL)
      for (const c of ['.ts', '/index.ts']) { const u = new URL(base.href + c); if (fs.existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true } }
    }
    throw e
  }
}
export async function load(url, context, next) {
  if (/\.[cm]?tsx?$/.test(url.split('?')[0])) {
    const file = fileURLToPath(url)
    const src = fs.readFileSync(file, 'utf8')
    const out = ts.transpileModule(src, { fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext, jsx: file.endsWith('x') ? ts.JsxEmit.ReactJSX : undefined,
      verbatimModuleSyntax: false, inlineSourceMap: true, rewriteRelativeImportExtensions: false, allowImportingTsExtensions: true } })
    return { format: 'module', source: out.outputText, shortCircuit: true }
  }
  return next(url, context)
}
