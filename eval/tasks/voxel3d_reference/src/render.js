// Voxelvale: WebGL2 renderer (world, water with planar reflections, sun shadows, sky, clouds, entities).
import * as C from './config.js'
import { ATLAS_SIZE } from './textures.js'
import { STRIDE } from './mesher.js'
import { perspective, ortho, mul, lookDir, invert, forward, hexRgb, frustum, boxVisible, norm } from './math.js'

const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUv; layout(location=2) in vec4 aLight; layout(location=3) in vec4 aTint;
uniform mat4 uViewProj; uniform vec3 uOrigin; uniform float uTime; uniform float uWave;
out vec2 vUv; out vec4 vLight; out vec3 vTint; out vec3 vWorld; flat out int vFace; out float vFlag;
void main() {
  vec3 p = uOrigin + aPos / 16.0;
  float flag = aTint.a * 255.0;
  if (uWave > 0.5 && flag > 0.5) p.y += sin(uTime * 1.6 + p.x * 0.9 + p.z * 0.6) * 0.035 + sin(uTime * 2.3 - p.x * 0.4 + p.z * 1.1) * 0.025 - 0.05;
  vWorld = p; vUv = aUv / 16.0 / ${ATLAS_SIZE}.0; vLight = aLight; vTint = aTint.rgb; vFace = int(aLight.w * 255.0 + 0.5); vFlag = flag;
  gl_Position = uViewProj * vec4(p, 1.0);
}`
const COMMON = `
const vec3 N[7] = vec3[7](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1), vec3(0,1,0));
const float SH[7] = float[7](0.82, 0.82, 1.0, 0.55, 0.9, 0.9, 0.95);
uniform vec3 uSunDir; uniform float uDirect; uniform float uDaylight; uniform vec3 uFogColor; uniform vec2 uFog; uniform vec3 uCam;
uniform float uShadowOn; uniform mat4 uShadowMat; uniform highp sampler2DShadow uShadow;
float shadowAt(vec3 w, vec3 n) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sp = uShadowMat * vec4(w + n * 0.04, 1.0);
  vec3 sc = sp.xyz / sp.w * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float s = 0.0; vec2 texel = vec2(1.0 / ${C.SHADOW_SIZE}.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture(uShadow, vec3(sc.xy + vec2(x, y) * texel, sc.z - 0.0012));
  float edge = smoothstep(0.42, 0.5, max(abs(sc.x - 0.5), abs(sc.y - 0.5)));
  return mix(s / 9.0, 1.0, edge);
}
vec3 lightFor(float skyL, float blkL, vec3 n, bool plant, vec3 w) {
  float sky = pow(${C.LIGHT_FALLOFF}, 15.0 - skyL);
  float blk = blkL > 0.01 ? pow(${C.LIGHT_FALLOFF}, 15.0 - blkL) : 0.0;
  float ndl = plant ? 0.75 : max(dot(n, uSunDir), 0.0);
  float sh = ndl > 0.0 ? shadowAt(w, n) : 1.0;
  float skyTerm = sky * uDaylight * (${C.SHADOW_STRENGTH} + ${(1 - C.SHADOW_STRENGTH).toFixed(3)} * ndl * sh * uDirect);
  return max(vec3(skyTerm), blk * vec3(1.0, 0.86, 0.66));
}
vec3 fogged(vec3 c, vec3 w) { return mix(c, uFogColor, smoothstep(uFog.x, uFog.y, length(w.xz - uCam.xz))); }
`
const WORLD_FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec4 vLight; in vec3 vTint; in vec3 vWorld; flat in int vFace; in float vFlag;
uniform sampler2D uAtlas; uniform float uClip; uniform float uClipY;
${COMMON}
out vec4 o;
void main() {
  if (uClip > 0.5 && vWorld.y < uClipY) discard;
  vec4 t = texture(uAtlas, vUv);
  if (t.a < 0.5) discard;
  vec3 base = t.rgb * vTint;
  if (vFlag > 2.5) { o = vec4(fogged(base * (vUv.y * ${ATLAS_SIZE}.0 - floor(vUv.y * ${ATLAS_SIZE}.0 / 16.0) * 16.0 < 6.0 ? 1.0 : 0.6 + 0.4 * max(uDaylight, pow(0.8, 15.0 - vLight.g * 15.0))), vWorld), 1.0); return; }
  vec3 n = N[vFace];
  vec3 l = lightFor(vLight.r * 15.0, vLight.g * 15.0, n, vFace == 6, vWorld);
  float ao = mix(0.5, 1.0, vLight.b);
  o = vec4(fogged(base * l * SH[vFace] * ao, vWorld), 1.0);
}`
const WATER_FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec4 vLight; in vec3 vTint; in vec3 vWorld; flat in int vFace; in float vFlag;
uniform sampler2D uRefl; uniform float uReflOn; uniform vec2 uViewport; uniform float uWaterY; uniform float uTime;
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uTint; uniform float uAlpha;
${COMMON}
out vec4 o;
void main() {
  vec3 n = N[vFace];
  bool top = vFace == 2;
  if (top) {
    vec2 q = vWorld.xz;
    n = normalize(vec3(sin(q.x * 1.3 + uTime * 1.7) * 0.06 + sin(q.y * 2.1 - uTime * 1.1) * 0.04, 1.0, cos(q.y * 1.5 + uTime * 1.3) * 0.06 + cos(q.x * 1.9 + uTime * 0.9) * 0.04));
  }
  vec3 v = normalize(uCam - vWorld);
  float cosT = clamp(abs(dot(v, top ? vec3(0, 1, 0) : N[vFace])), 0.0, 1.0);
  float fres = 0.2 + 0.7 * pow(1.0 - cosT, 5.0);
  vec3 refl;
  if (top && uReflOn > 0.5 && abs(vWorld.y - uWaterY) < 0.25) {
    refl = texture(uRefl, gl_FragCoord.xy / uViewport + n.xz * 0.03).rgb;
  } else {
    vec3 r = reflect(-v, n);
    refl = mix(uHorizon, uZenith, clamp(r.y, 0.0, 1.0));
  }
  vec3 l = lightFor(vLight.r * 15.0, vLight.g * 15.0, top ? vec3(0, 1, 0) : N[vFace], false, vWorld);
  vec3 tex = texture(uAtlasW, vUv).rgb;
  vec3 c = mix(uTint * tex * l * 1.15, refl * max(l, vec3(0.25)), top ? fres : fres * 0.5);
  o = vec4(fogged(c, vWorld), mix(uAlpha, 0.92, top ? fres * 0.6 : 0.0));
}`.replace('uniform sampler2D uRefl;', 'uniform sampler2D uRefl; uniform sampler2D uAtlasW;')
const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUv; layout(location=3) in vec4 aTint;
uniform mat4 uViewProj; uniform vec3 uOrigin; out vec2 vUv;
void main() { vUv = aUv / 16.0 / ${ATLAS_SIZE}.0; gl_Position = uViewProj * vec4(uOrigin + aPos / 16.0, 1.0); }`
const SHADOW_FS = `#version 300 es
precision mediump float; in vec2 vUv; uniform sampler2D uAtlas; out vec4 o;
void main() { if (texture(uAtlas, vUv).a < 0.5) discard; o = vec4(1); }`
const SKY_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
out vec2 vNdc; void main() { vNdc = P[gl_VertexID]; gl_Position = vec4(P[gl_VertexID], 0.9999, 1); }`
const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc; uniform mat4 uInvViewProj; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunset; uniform vec3 uSunDir;
uniform float uSunsetAmt; uniform float uStars; uniform float uSunVis; uniform float uMoonVis; out vec4 o;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec4 a = uInvViewProj * vec4(vNdc, -1, 1), b = uInvViewProj * vec4(vNdc, 1, 1);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uZenith, pow(up, 0.6));
  vec2 sh = normalize(uSunDir.xz + 1e-5), dh = normalize(d.xz + 1e-5);
  float side = max(dot(sh, dh), 0.0);
  c = mix(c, uSunset, uSunsetAmt * pow(side, 3.0) * (1.0 - smoothstep(0.0, 0.45, up)));
  float sd = dot(d, uSunDir);
  c += vec3(1.0, 0.85, 0.55) * pow(max(sd, 0.0), 300.0) * 0.6 * uSunVis;
  if (sd > 0.9992) c = mix(c, vec3(1.0, 0.97, 0.85), uSunVis);
  if (-sd > 0.9994) c = mix(c, vec3(0.86, 0.88, 0.95), uMoonVis);
  if (uStars > 0.01 && d.y > 0.0) { vec3 q = floor(d * 220.0); float s = h3(q); if (s > 0.9975) c += vec3(0.85, 0.88, 1.0) * uStars * (s - 0.9975) * 400.0; }
  if (d.y < 0.0) c = mix(uHorizon, uHorizon * 0.8, clamp(-d.y * 3.0, 0.0, 1.0));
  o = vec4(c, 1);
}`
const BOX_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv; layout(location=3) in vec3 aInst;
uniform mat4 uViewProj; uniform mat4 uModel; uniform vec3 uInstScale; uniform float uInstanced;
out vec3 vN; out vec2 vUv; out vec3 vWorld;
void main() {
  vec4 w = uInstanced > 0.5 ? vec4(aInst + aPos * uInstScale, 1.0) : uModel * vec4(aPos, 1.0);
  vWorld = w.xyz; vN = normalize(mat3(uModel) * aNrm); if (uInstanced > 0.5) vN = aNrm; vUv = aUv;
  gl_Position = uViewProj * w;
}`
const BOX_FS = `#version 300 es
precision highp float;
in vec3 vN; in vec2 vUv; in vec3 vWorld;
uniform vec4 uColor; uniform vec4 uUvRect; uniform sampler2D uAtlas; uniform float uLit; uniform float uFade; uniform float uShade;
${COMMON}
out vec4 o;
void main() {
  vec4 c = uColor;
  if (uUvRect.z > 0.0) { vec4 t = texture(uAtlas, (uUvRect.xy + vUv * uUvRect.zw) / ${ATLAS_SIZE}.0); if (t.a < 0.5) discard; c *= t; }
  vec3 rgb = c.rgb;
  float shade = vN.y > 0.5 ? 1.0 : vN.y < -0.5 ? 0.6 : abs(vN.x) > 0.5 ? 0.82 : 0.9;
  if (uShade > 0.5) shade = vN.y > 0.5 ? 1.0 : vN.y < -0.5 ? 0.7 : 0.85;
  if (uLit > 0.5) rgb *= lightFor(uLit * 15.0, 0.0, vN, false, vWorld) * shade; else rgb *= shade;
  float a = c.a;
  if (uFade > 0.0) a *= 1.0 - smoothstep(uFade * 0.6, uFade, length(vWorld.xz - uCam.xz));
  o = vec4(fogged(rgb, vWorld), a);
}`
const LINE_VS = `#version 300 es
layout(location=0) in vec3 aPos; uniform mat4 uViewProj; void main() { gl_Position = uViewProj * vec4(aPos, 1.0); gl_PointSize = 3.0; }`
const LINE_FS = `#version 300 es
precision mediump float; uniform vec4 uColor; out vec4 o; void main() { o = uColor; }`

function compile(gl, vs, fs) {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`)
    gl.attachShader(p, s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(p)}`)
  const u = {}
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < n; i += 1) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name) }
  return { p, u }
}

function cubeGeometry() {
  // 24 vertices: position (0..1), normal, uv
  const faces = [
    [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 0]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0], [-1, 0, 0]],
    [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0], [0, 1, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0, -1, 0]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, -1]],
  ]
  const v = [], idx = []
  faces.forEach((f, i) => {
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]]
    for (let k = 0; k < 4; k += 1) v.push(f[k][0] - 0.5, f[k][1] - 0.5, f[k][2] - 0.5, ...f[4], ...uv[k])
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
  })
  return { v: new Float32Array(v), i: new Uint16Array(idx) }
}

/** Create the renderer for a canvas. */
export function createRenderer(canvas, atlasPixels) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false })
  if (!gl) throw new Error('WebGL2 is not available')
  const world = compile(gl, WORLD_VS, WORLD_FS)
  const water = compile(gl, WORLD_VS, WATER_FS)
  const shadow = compile(gl, SHADOW_VS, SHADOW_FS)
  const sky = compile(gl, SKY_VS, SKY_FS)
  const box = compile(gl, BOX_VS, BOX_FS)
  const line = compile(gl, LINE_VS, LINE_FS)

  const atlas = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, atlas)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS_SIZE, ATLAS_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlasPixels)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  // shadow map
  const shadowTex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, shadowTex)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, C.SHADOW_SIZE, C.SHADOW_SIZE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const shadowFbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0)
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  // reflection target (resized with the canvas)
  const refl = { fbo: gl.createFramebuffer(), tex: gl.createTexture(), depth: gl.createRenderbuffer(), w: 0, h: 0 }
  function sizeReflection(w, h) {
    if (refl.w === w && refl.h === h) return
    refl.w = w; refl.h = h
    gl.bindTexture(gl.TEXTURE_2D, refl.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindRenderbuffer(gl.RENDERBUFFER, refl.depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, refl.fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, refl.tex, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, refl.depth)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // unit cube for boxes, instanced clouds
  const cube = cubeGeometry()
  const cubeVao = gl.createVertexArray()
  gl.bindVertexArray(cubeVao)
  const cubeVbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cubeVbo); gl.bufferData(gl.ARRAY_BUFFER, cube.v, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0)
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12)
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24)
  const instVbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instVbo)
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 12, 0); gl.vertexAttribDivisor(3, 1)
  const cubeIbo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, cubeIbo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cube.i, gl.STATIC_DRAW)
  gl.bindVertexArray(null)

  const lineVao = gl.createVertexArray(), lineVbo = gl.createBuffer()
  gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0)
  gl.bindVertexArray(null)
  const emptyVao = gl.createVertexArray()

  const meshes = new Map()
  const stats = { drawCalls: 0, triangles: 0 }

  function makeVao(part) {
    if (part.count === 0) return null
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, part.vertices, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, STRIDE, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, false, STRIDE, 6)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 10)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, STRIDE, 14)
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    return { vao, vbo, ibo, count: part.count }
  }
  function freePart(p) { if (p) { gl.deleteVertexArray(p.vao); gl.deleteBuffer(p.vbo); gl.deleteBuffer(p.ibo) } }

  function upload(key, cx, cz, mesh) {
    const old = meshes.get(key)
    if (old) { freePart(old.solid); freePart(old.water) }
    meshes.set(key, { cx, cz, solid: makeVao(mesh.solid), water: makeVao(mesh.water) })
  }
  function free(key) { const m = meshes.get(key); if (m) { freePart(m.solid); freePart(m.water); meshes.delete(key) } }

  function setCommon(prog, f) {
    const u = prog.u
    gl.uniform3fv(u.uSunDir, f.lightDir); gl.uniform1f(u.uDirect, f.direct); gl.uniform1f(u.uDaylight, f.daylight)
    gl.uniform3fv(u.uFogColor, f.fogColor); gl.uniform2f(u.uFog, f.fogStart, f.fogEnd); gl.uniform3fv(u.uCam, f.eye)
    gl.uniform1f(u.uShadowOn, f.shadowOn ? 1 : 0); gl.uniformMatrix4fv(u.uShadowMat, false, f.shadowMat)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(u.uShadow, 1)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlas)
    if (u.uAtlas) gl.uniform1i(u.uAtlas, 0)
  }

  function drawChunks(prog, vp, which, planes, f, opts = {}) {
    gl.useProgram(prog.p)
    gl.uniformMatrix4fv(prog.u.uViewProj, false, vp)
    if (prog.u.uTime) gl.uniform1f(prog.u.uTime, f.clock)
    if (prog.u.uWave) gl.uniform1f(prog.u.uWave, which === 'water' ? 1 : 0)
    if (prog.u.uClip) { gl.uniform1f(prog.u.uClip, opts.clip ? 1 : 0); gl.uniform1f(prog.u.uClipY, opts.clipY ?? 0) }
    const list = []
    for (const m of meshes.values()) {
      const part = m[which]
      if (!part) continue
      const x0 = m.cx * C.CHUNK, z0 = m.cz * C.CHUNK
      if (opts.range !== undefined && (Math.abs(x0 + 8 - f.eye[0]) > opts.range + 8 || Math.abs(z0 + 8 - f.eye[2]) > opts.range + 8)) continue
      if (planes && !boxVisible(planes, x0, 0, z0, x0 + C.CHUNK, C.HEIGHT, z0 + C.CHUNK)) continue
      list.push([m, part, (x0 + 8 - f.eye[0]) ** 2 + (z0 + 8 - f.eye[2]) ** 2])
    }
    if (which === 'water') list.sort((a, b) => b[2] - a[2])
    for (const [m, part] of list) {
      gl.uniform3f(prog.u.uOrigin, m.cx * C.CHUNK, 0, m.cz * C.CHUNK)
      gl.bindVertexArray(part.vao)
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0)
      stats.drawCalls += 1; stats.triangles += part.count / 3
    }
    gl.bindVertexArray(null)
    return list.length
  }

  function drawSky(vp, f) {
    gl.useProgram(sky.p)
    gl.uniformMatrix4fv(sky.u.uInvViewProj, false, invert(vp))
    gl.uniform3fv(sky.u.uZenith, f.zenith); gl.uniform3fv(sky.u.uHorizon, f.horizon); gl.uniform3fv(sky.u.uSunset, f.sunset)
    gl.uniform3fv(sky.u.uSunDir, f.sunDir); gl.uniform1f(sky.u.uSunsetAmt, f.sunsetAmt); gl.uniform1f(sky.u.uStars, f.stars)
    gl.uniform1f(sky.u.uSunVis, f.sunVis); gl.uniform1f(sky.u.uMoonVis, f.moonVis)
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); stats.drawCalls += 1
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST)
  }

  function drawBoxes(vp, f, boxes) {
    if (boxes.length === 0) return
    gl.useProgram(box.p); setCommon(box, f)
    gl.uniformMatrix4fv(box.u.uViewProj, false, vp); gl.uniform1f(box.u.uInstanced, 0); gl.uniform1f(box.u.uFade, 0)
    gl.bindVertexArray(cubeVao)
    for (const b of boxes) {
      gl.uniformMatrix4fv(box.u.uModel, false, b.model)
      gl.uniform4fv(box.u.uColor, b.color ?? [1, 1, 1, 1])
      gl.uniform4fv(box.u.uUvRect, b.uv ?? [0, 0, 0, 0])
      gl.uniform1f(box.u.uLit, b.lit ?? 1); gl.uniform1f(box.u.uShade, b.shade ? 1 : 0)
      gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0); stats.drawCalls += 1; stats.triangles += 12
    }
    gl.bindVertexArray(null)
  }

  function drawClouds(vp, f) {
    if (!f.clouds || f.clouds.length === 0) return
    gl.useProgram(box.p); setCommon(box, f)
    gl.uniformMatrix4fv(box.u.uViewProj, false, vp); gl.uniform1f(box.u.uInstanced, 1)
    gl.uniform3f(box.u.uInstScale, 12, 4, 12)
    gl.uniform4fv(box.u.uColor, [...f.cloudColor, 0.88]); gl.uniform4fv(box.u.uUvRect, [0, 0, 0, 0]); gl.uniform1f(box.u.uLit, 0); gl.uniform1f(box.u.uShade, 1)
    gl.uniform1f(box.u.uFade, 260)
    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo); gl.bufferData(gl.ARRAY_BUFFER, f.clouds, gl.DYNAMIC_DRAW)
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false)
    gl.bindVertexArray(cubeVao)
    gl.drawElementsInstanced(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0, f.clouds.length / 3); stats.drawCalls += 1; stats.triangles += 12 * f.clouds.length / 3
    gl.bindVertexArray(null); gl.depthMask(true); gl.disable(gl.BLEND)
  }

  function drawLines(vp, pts, color, mode) {
    if (pts.length === 0) return
    gl.useProgram(line.p); gl.uniformMatrix4fv(line.u.uViewProj, false, vp); gl.uniform4fv(line.u.uColor, color)
    gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineVbo); gl.bufferData(gl.ARRAY_BUFFER, pts, gl.DYNAMIC_DRAW)
    gl.drawArrays(mode ?? gl.LINES, 0, pts.length / 3); stats.drawCalls += 1
    gl.bindVertexArray(null)
  }

  /** Draw one frame. `f` describes the camera, sky, light and the dynamic things to draw. */
  function frame(f) {
    stats.drawCalls = 0; stats.triangles = 0
    const w = canvas.width, h = canvas.height
    const proj = perspective(f.fov, w / h, 0.05, 1000)
    const fwd = forward(f.yaw, f.pitch)
    const view = lookDir(f.eye, fwd)
    const vp = mul(proj, view)
    const planes = frustum(vp)
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK)

    // 1. shadow map
    f.shadowMat = new Float32Array(16)
    if (f.shadowOn) {
      const R = C.SHADOW_RANGE, texel = (2 * R) / C.SHADOW_SIZE
      const ld = f.lightDir
      const lview = lookDir([0, 0, 0], [-ld[0], -ld[1], -ld[2]], Math.abs(ld[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0])
      // centre in light space, snapped to texels (no shimmering)
      const c = [f.eye[0], f.eye[1], f.eye[2]]
      const lc = [lview[0] * c[0] + lview[4] * c[1] + lview[8] * c[2], lview[1] * c[0] + lview[5] * c[1] + lview[9] * c[2], lview[2] * c[0] + lview[6] * c[1] + lview[10] * c[2]]
      const sx = Math.round(lc[0] / texel) * texel, sy = Math.round(lc[1] / texel) * texel
      const lproj = ortho(sx - R, sx + R, sy - R, sy + R, -lc[2] - 200, -lc[2] + 200)
      const lvp = mul(lproj, lview)
      f.shadowMat = lvp
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
      gl.viewport(0, 0, C.SHADOW_SIZE, C.SHADOW_SIZE)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3)
      gl.useProgram(shadow.p)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.uniform1i(shadow.u.uAtlas, 0)
      drawChunks(shadow, lvp, 'solid', frustum(lvp), f, { range: R + 16 })
      gl.disable(gl.POLYGON_OFFSET_FILL)
      gl.enable(gl.CULL_FACE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }

    // 2. reflection
    let reflOn = false
    if (f.reflections && !f.underwater) {
      const wy = f.waterY
      let any = false
      for (const m of meshes.values()) if (m.water && boxVisible(planes, m.cx * 16, 0, m.cz * 16, m.cx * 16 + 16, C.HEIGHT, m.cz * 16 + 16)) { any = true; break }
      if (any && f.eye[1] > wy) {
        reflOn = true
        sizeReflection(Math.max(1, w >> 1), Math.max(1, h >> 1))
        const mirror = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * wy, 0, 1])
        const mvp = mul(vp, mirror)
        gl.bindFramebuffer(gl.FRAMEBUFFER, refl.fbo)
        gl.viewport(0, 0, refl.w, refl.h)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        drawSky(mvp, f)
        gl.frontFace(gl.CW)
        gl.useProgram(world.p); setCommon(world, { ...f, shadowOn: false })
        drawChunks(world, mvp, 'solid', frustum(mvp), f, { clip: true, clipY: wy - 0.02, range: 160 })
        gl.frontFace(gl.CCW)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      }
    }

    // 3. main pass
    gl.viewport(0, 0, w, h)
    gl.clearColor(f.fogColor[0], f.fogColor[1], f.fogColor[2], 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    drawSky(vp, f)
    gl.useProgram(world.p); setCommon(world, f)
    gl.disable(gl.CULL_FACE)
    drawChunks(world, vp, 'solid', planes, f, {})
    gl.enable(gl.CULL_FACE)
    drawBoxes(vp, f, f.boxes ?? [])
    if (f.outline) drawLines(vp, f.outline, [0.08, 0.09, 0.11, 1], gl.LINES)
    if (f.crack) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -2); drawBoxes(vp, f, [f.crack]); gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND) }
    drawClouds(vp, f)
    // water
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE)
    gl.useProgram(water.p); setCommon(water, f)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, refl.tex); gl.uniform1i(water.u.uRefl, 2)
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(water.u.uAtlasW, 0)
    gl.uniform1f(water.u.uReflOn, reflOn ? 1 : 0); gl.uniform2f(water.u.uViewport, w, h); gl.uniform1f(water.u.uWaterY, f.waterY)
    gl.uniform3fv(water.u.uZenith, f.zenith); gl.uniform3fv(water.u.uHorizon, f.horizon); gl.uniform3fv(water.u.uTint, f.waterTint); gl.uniform1f(water.u.uAlpha, f.waterAlpha)
    drawChunks(water, vp, 'water', planes, f, {})
    gl.depthMask(true); gl.enable(gl.CULL_FACE)
    if (f.precip && f.precip.length) drawLines(vp, f.precip, f.precipColor, f.precipMode === 'snow' ? gl.POINTS : gl.LINES)
    if (f.particles && f.particles.length) drawBoxes(vp, f, f.particles)
    gl.disable(gl.BLEND)
    // held item on top
    if (f.held) {
      gl.clear(gl.DEPTH_BUFFER_BIT)
      const hp = perspective(70, w / h, 0.01, 10)
      drawBoxes(hp, { ...f, shadowOn: false, fogStart: 1e9, fogEnd: 2e9, eye: [0, 0, 0] }, [f.held])
    }
    return { reflOn }
  }

  return { gl, frame, upload, free, stats, meshes }
}
