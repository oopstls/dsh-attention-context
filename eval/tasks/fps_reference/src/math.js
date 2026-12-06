// Ironhold: vector and matrix helpers.
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const length = a => Math.hypot(a[0], a[1], a[2])
export function normalize(a) { const l = length(a); return l === 0 ? [0, 0, 0] : scale(a, 1 / l) }
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const lerp = (a, b, t) => a + (b - a) * t
export function wrapAngle(a) { let r = a % (2 * Math.PI); if (r <= -Math.PI) r += 2 * Math.PI; if (r > Math.PI) r -= 2 * Math.PI; return r }
export function identity() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m }
export function multiply(a, b) {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
    let s = 0
    for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k]
    o[c * 4 + r] = s
  }
  return o
}
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16)
  o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far)
  return o
}
function rotY(t) { const m = identity(), c = Math.cos(t), s = Math.sin(t); m[0] = c; m[8] = s; m[2] = -s; m[10] = c; return m }
function rotX(t) { const m = identity(), c = Math.cos(t), s = Math.sin(t); m[5] = c; m[9] = -s; m[6] = s; m[10] = c; return m }
function translate(x, y, z) { const m = identity(); m[12] = x; m[13] = y; m[14] = z; return m }
export function viewMatrix(x, y, z, yaw, pitch) { return multiply(rotX(-pitch), multiply(rotY(yaw), translate(-x, -y, -z))) }
export function transformPoint(m, p) {
  const [x, y, z] = p
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w]
}
