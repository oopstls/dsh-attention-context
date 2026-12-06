// Ironhold: particle effects (pure simulation).
const KINDS = { spark: [8, 0.3, 4], smoke: [6, 1.0, 0.8], explosion: [24, 0.8, 7], muzzle: [1, 0.05, 0] }
export function createEffects(rng) {
  const fx = {
    particles: [],
    spawn(kind, x, y, z) {
      const [n, life, speed] = KINDS[kind]
      for (let i = 0; i < n; i += 1) {
        const a = rng() * Math.PI * 2, b = (rng() - 0.5) * Math.PI
        fx.particles.push({ kind, x, y, z, vx: Math.cos(a) * Math.cos(b) * speed, vy: Math.sin(b) * speed + (kind === 'smoke' ? 0.8 : 0), vz: Math.sin(a) * Math.cos(b) * speed, life, maxLife: life })
      }
    },
    update(dt) {
      for (const p of fx.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt }
      fx.particles = fx.particles.filter(p => p.life > 0)
    },
  }
  return fx
}
