// Build an alias resolver from tsconfig.base.json paths (JSONC).
import fs from 'node:fs'; import path from 'node:path'
import { fileURLToPath } from 'node:url'
// The deepseek-harness checkout this plugin runs against: DSH_ROOT, or a sibling directory.
const here = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.resolve(here, '../..')
const candidates = [process.env.DSH_ROOT, path.resolve(pluginRoot, '../deepseek-harness'), path.resolve(pluginRoot, '../dsh')]
export const root = candidates.find(dir => dir && fs.existsSync(path.join(dir, 'tsconfig.base.json')))
if (!root) throw new Error('deepseek-harness checkout not found: set DSH_ROOT to its path (looked for ../deepseek-harness and ../dsh)')
const raw = fs.readFileSync(path.join(root,'tsconfig.base.json'),'utf8')
const json = JSON.parse(raw.replace(/\/\/[^\n]*/g,'').replace(/,(\s*[}\]])/g,'$1'))
export const paths = json.compilerOptions.paths
const dirIndex = new Map()
for (const g of fs.readdirSync(path.join(root,'packages'))) {
  const gp = path.join(root,'packages',g); if (!fs.statSync(gp).isDirectory()) continue
  for (const p of fs.readdirSync(gp)) { const pj = path.join(gp,p,'package.json'); if (fs.existsSync(pj)) { const n = JSON.parse(fs.readFileSync(pj,'utf8')).name; dirIndex.set(n, path.join(gp,p)) } }
}
for (const p of fs.readdirSync(path.join(root,'vendor'))) { const pj = path.join(root,'vendor',p,'package.json'); if (fs.existsSync(pj)) dirIndex.set(JSON.parse(fs.readFileSync(pj,'utf8')).name, path.join(root,'vendor',p)) }
function fileOf(p) {
  for (const c of [p, p+'.ts', p+'.tsx', path.join(p,'index.ts'), path.join(p,'index.tsx')]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c
  return undefined
}
export function resolveAlias(spec) {
  if (!spec.startsWith('@deepseek-ai/')) return undefined
  for (const [k, v] of Object.entries(paths)) {
    if (k.includes('*')) { const pre = k.slice(0,k.indexOf('*')), post = k.slice(k.indexOf('*')+1)
      if (spec.startsWith(pre) && spec.endsWith(post) && spec.length >= pre.length+post.length) { const mid = spec.slice(pre.length, spec.length-post.length); const f = fileOf(path.join(root, v[0].replace('*', mid))); if (f) return f } }
    else if (k === spec) { const f = fileOf(path.join(root, v[0])); if (f) return f }
  }
  // fallback: package dir + exports
  const m = spec.match(/^(@deepseek-ai\/[^/]+)(\/.*)?$/); const dir = dirIndex.get(m[1]); if (!dir) return undefined
  const sub = m[2] ?? ''
  if (sub === '') return fileOf(path.join(dir,'src','index'))
  if (sub.startsWith('/src/')) return fileOf(path.join(dir, sub))
  return fileOf(path.join(dir,'src', sub.slice(1))) ?? fileOf(path.join(dir, sub.slice(1)))
}
export { dirIndex }
