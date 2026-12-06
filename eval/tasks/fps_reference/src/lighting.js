// Ironhold: lamp lights and fog.
import { LAMP_HEIGHT, LAMP_INTENSITY, LAMP_RADIUS, MAX_LIGHTS } from './config.js'

export function lightsFromLevel(level) {
  return level.entities.filter(e => e.type === 'lamp').map(e => ({ x: e.x, y: LAMP_HEIGHT, z: e.z, radius: LAMP_RADIUS, intensity: LAMP_INTENSITY }))
}
export function nearestLights(lights, x, y, z, n = MAX_LIGHTS) {
  return lights.map(l => [Math.hypot(l.x - x, l.y - y, l.z - z), l]).sort((a, b) => a[0] - b[0]).slice(0, n)
}
export function lightAt(lights, x, y, z, ambient) {
  let v = ambient
  for (const [d, l] of nearestLights(lights, x, y, z)) v += l.intensity * Math.max(0, 1 - d / l.radius) ** 2
  return Math.min(1.5, v)
}
export const fogFactor = (d, near, far) => Math.min(1, Math.max(0, (d - near) / (far - near)))
