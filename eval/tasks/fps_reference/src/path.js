// Ironhold: A* pathfinding on the level grid.
export function findPath(level, from, to, passable) {
  const key = (c, r) => r * level.width + c
  const h = (c, r) => Math.abs(c - to[0]) + Math.abs(r - to[1])
  if (!passable(to[0], to[1]) && !(from[0] === to[0] && from[1] === to[1])) return null
  const open = [[h(from[0], from[1]), 0, from[0], from[1]]]
  const g = new Map([[key(from[0], from[1]), 0]]), prev = new Map()
  while (open.length > 0) {
    open.sort((a, b) => a[0] - b[0] || b[1] - a[1])
    const [, gc, c, r] = open.shift()
    if (c === to[0] && r === to[1]) {
      const out = [[c, r]]
      let k = key(c, r)
      while (prev.has(k)) { const p = prev.get(k); out.unshift(p); k = key(p[0], p[1]) }
      return out
    }
    if (gc > g.get(key(c, r))) continue
    for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nc = c + dc, nr = r + dr
      if (nc < 0 || nr < 0 || nc >= level.width || nr >= level.height || !passable(nc, nr)) continue
      const ng = gc + 1, k = key(nc, nr)
      if (ng < (g.get(k) ?? Infinity)) { g.set(k, ng); prev.set(k, [c, r]); open.push([ng + h(nc, nr), ng, nc, nr]) }
    }
  }
  return null
}
