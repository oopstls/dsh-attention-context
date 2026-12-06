// Ironhold: WebGL2 renderer: level mesh, doors, sprites, lighting and fog.
import { CELL, EYE_HEIGHT, FAR, FOV_DEG, INK_RGB, LAMP_INTENSITY, MAX_LIGHTS, NEAR, WALL_HEIGHT } from '../config.js'
import { perspective, viewMatrix } from '../math.js'
import { buildLevelMesh } from './geometry.js'
import { lightsFromLevel, nearestLights } from '../lighting.js'
import { createProgram, createTexture } from './gl.js'
import { cellAt } from '../level.js'

const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; in vec4 aCol;
uniform mat4 uProj, uView;
out vec3 vPos; out vec2 vUV; out vec4 vCol;
void main() { vPos = aPos; vUV = aUV; vCol = aCol; gl_Position = uProj * uView * vec4(aPos, 1.0); }`
const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec2 vUV; in vec4 vCol;
uniform sampler2D uTex; uniform vec3 uCam, uSky, uInk; uniform vec2 uFog; uniform float uAmbient, uIntensity;
uniform vec4 uLights[${MAX_LIGHTS}]; uniform int uNumLights;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV) * vCol;
  if (t.a < 0.5) discard;
  float l = uAmbient;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) { if (i >= uNumLights) break; float k = max(0.0, 1.0 - distance(vPos, uLights[i].xyz) / uLights[i].w); l += uIntensity * k * k; }
  vec3 c = t.rgb * min(l, 1.5);
  c = mix(c, uSky, clamp((distance(vPos, uCam) - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0));
  outColor = vec4(max(c, uInk), 1.0);
}`

function spriteAtlas() {
  const c = new OffscreenCanvas(256, 64), g = c.getContext('2d')
  const draw = (i, fn) => { g.save(); g.translate(i * 32, 0); fn(); g.restore() }
  const body = (col, head) => { g.fillStyle = col; g.fillRect(9, 20, 14, 30); g.fillStyle = head; g.fillRect(11, 8, 10, 12); g.fillStyle = '#F2E6C8'; g.fillRect(13, 12, 2, 2); g.fillRect(17, 12, 2, 2) }
  draw(0, () => body('#6B7A3A', '#C9A27E'))                       // grunt
  draw(1, () => { g.fillStyle = '#5C6470'; g.fillRect(6, 24, 20, 26); g.fillStyle = '#E2483D'; g.fillRect(12, 30, 8, 6) }) // warden
  draw(2, () => body('#8E3B2E', '#D08B5B'))                       // charger
  draw(3, () => { g.fillStyle = '#F4F4F4'; g.fillRect(8, 40, 16, 10); g.fillStyle = '#E2483D'; g.fillRect(14, 41, 4, 8); g.fillRect(10, 43, 12, 4) }) // health
  draw(4, () => { g.fillStyle = '#3F7FD0'; g.fillRect(8, 38, 16, 12) }) // armor
  draw(5, () => { g.fillStyle = '#C9A227'; g.fillRect(9, 40, 14, 10) }) // ammo
  draw(6, () => { g.fillStyle = '#E2483D'; g.fillRect(10, 42, 12, 6) }) // red key
  draw(7, () => { g.fillStyle = '#F2C641'; g.fillRect(10, 42, 12, 6) }) // yellow key
  return g.getImageData(0, 0, 256, 64).data
}
const SPRITE = { grunt: 0, warden: 1, charger: 2, health: 3, armor: 4, bullets: 5, shells: 5, rockets: 5, redkey: 6, yellowkey: 7, shotgun: 5, launcher: 5, rocket: 6, bolt: 6 }

export function createRenderer(canvas, atlas) {
  const gl = canvas.getContext('webgl2', { antialias: true })
  const prog = createProgram(gl, VS, FS)
  const tex = createTexture(gl, atlas.size, atlas.size, new Uint8Array(atlas.data.buffer))
  const sprites = createTexture(gl, 256, 64, new Uint8Array(spriteAtlas().buffer))
  const loc = n => gl.getUniformLocation(prog, n)
  const U = { proj: loc('uProj'), view: loc('uView'), tex: loc('uTex'), cam: loc('uCam'), sky: loc('uSky'), ink: loc('uInk'), fog: loc('uFog'), amb: loc('uAmbient'), int: loc('uIntensity'), lights: loc('uLights'), n: loc('uNumLights') }
  const makeVao = () => {
    const vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer()
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
    const attr = (name, size, off) => { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 36, off) }
    attr('aPos', 3, 0); attr('aUV', 2, 12); attr('aCol', 4, 20)
    return { vao, vbo, ibo, count: 0 }
  }
  const staticMesh = makeVao(), dynamic = makeVao()
  let level = null, lights = []
  const upload = (m, verts, idx, usage) => { gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo); gl.bufferData(gl.ARRAY_BUFFER, verts, usage); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, usage); m.count = idx.length }
  const verts = [], idx = []
  const quad = (corners, uv, col = [1, 1, 1, 1]) => {
    const base = verts.length / 9, [u0, v0, u1, v1] = uv
    const uvs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]
    corners.forEach((p, k) => verts.push(p[0], p[1], p[2], uvs[k][0], uvs[k][1], ...col))
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return {
    setLevel(l) {
      level = l; lights = lightsFromLevel(l)
      const mesh = buildLevelMesh(l, atlas), v = []
      for (let i = 0; i < mesh.positions.length / 3; i += 1) v.push(mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2], mesh.uvs[i * 2], mesh.uvs[i * 2 + 1], 1, 1, 1, 1)
      upload(staticMesh, new Float32Array(v), mesh.indices, gl.STATIC_DRAW)
    },
    draw(game, settings, shake = 0) {
      const p = game.player, W = canvas.width, H = canvas.height
      gl.viewport(0, 0, W, H)
      const sky = level.skyRGB
      gl.clearColor(sky[0], sky[1], sky[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE)
      gl.useProgram(prog)
      const fov = (settings?.fov ?? FOV_DEG) * Math.PI / 180
      gl.uniformMatrix4fv(U.proj, false, perspective(fov, W / H, NEAR, FAR))
      const ey = EYE_HEIGHT
      gl.uniformMatrix4fv(U.view, false, viewMatrix(p.x, ey, p.z, p.yaw, p.pitch))
      gl.uniform3f(U.cam, p.x, ey, p.z); gl.uniform3f(U.sky, ...sky); gl.uniform3f(U.ink, INK_RGB[0] / 255, INK_RGB[1] / 255, INK_RGB[2] / 255)
      gl.uniform2f(U.fog, level.fog.near, level.fog.far); gl.uniform1f(U.amb, level.ambient); gl.uniform1f(U.int, LAMP_INTENSITY)
      const near = nearestLights(lights, p.x, ey, p.z).map(([, l]) => l)
      const arr = new Float32Array(MAX_LIGHTS * 4); near.forEach((l, i) => arr.set([l.x, l.y, l.z, l.radius], i * 4))
      gl.uniform4fv(U.lights, arr); gl.uniform1i(U.n, near.length)
      gl.activeTexture(gl.TEXTURE0); gl.uniform1i(U.tex, 0)
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.bindVertexArray(staticMesh.vao); gl.drawElements(gl.TRIANGLES, staticMesh.count, gl.UNSIGNED_INT, 0)
      // doors: slabs across the cell, raised by openness
      verts.length = 0; idx.length = 0
      for (const d of game.doors.values()) {
        const tile = atlas.tiles[d.lock ? `door_${d.lock}` : 'door']
        const ew = cellAt(level, d.col - 1, d.row).type === 'wall' && cellAt(level, d.col + 1, d.row).type === 'wall'
        const cx = (d.col + 0.5) * CELL, cz = (d.row + 0.5) * CELL, y0 = d.openness * WALL_HEIGHT * 0.98, y1 = y0 + WALL_HEIGHT, h = CELL / 2, t = 0.1
        if (ew) { quad([[cx - h, y0, cz + t], [cx + h, y0, cz + t], [cx + h, y1, cz + t], [cx - h, y1, cz + t]], tile); quad([[cx + h, y0, cz - t], [cx - h, y0, cz - t], [cx - h, y1, cz - t], [cx + h, y1, cz - t]], tile) }
        else { quad([[cx + t, y0, cz + h], [cx + t, y0, cz - h], [cx + t, y1, cz - h], [cx + t, y1, cz + h]], tile); quad([[cx - t, y0, cz - h], [cx - t, y0, cz + h], [cx - t, y1, cz + h], [cx - t, y1, cz - h]], tile) }
      }
      if (idx.length) { upload(dynamic, new Float32Array(verts), new Uint32Array(idx), gl.DYNAMIC_DRAW); gl.drawElements(gl.TRIANGLES, dynamic.count, gl.UNSIGNED_INT, 0) }
      // sprites: one batch, camera-facing
      verts.length = 0; idx.length = 0
      const rx = Math.cos(p.yaw), rz = Math.sin(p.yaw)
      const sprite = (x, z, kind, w, hgt, y0 = 0, col) => {
        const i = SPRITE[kind] ?? 5, uv = [i * 32 / 256, 0, (i + 1) * 32 / 256, 1]
        quad([[x - rx * w, y0, z - rz * w], [x + rx * w, y0, z + rz * w], [x + rx * w, y0 + hgt, z + rz * w], [x - rx * w, y0 + hgt, z - rz * w]], uv, col)
      }
      for (const e of game.enemies) if (e.alive) sprite(e.x, e.z, e.type, 0.5, 2, 0, e.flash > 0 ? [2, 2, 2, 1] : [1, 1, 1, 1])
      else sprite(e.x, e.z, e.type, 0.5, 0.5, 0, [0.5, 0.45, 0.45, 1])
      for (const it of game.pickups) sprite(it.x, it.z, it.type, 0.5, 2)
      for (const pr of game.projectiles) sprite(pr.x, pr.z, pr.kind, 0.15, 0.3, 1.2, [2, 1.6, 0.6, 1])
      gl.disable(gl.CULL_FACE)
      gl.bindTexture(gl.TEXTURE_2D, sprites)
      if (idx.length) { upload(dynamic, new Float32Array(verts), new Uint32Array(idx), gl.DYNAMIC_DRAW); gl.drawElements(gl.TRIANGLES, dynamic.count, gl.UNSIGNED_INT, 0) }
    },
  }
}
