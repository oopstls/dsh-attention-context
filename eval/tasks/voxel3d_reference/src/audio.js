// Voxelvale: synthesized sounds (Web Audio, no files), scaled by the volume setting.
import { BLOCKS } from './blocks.js'

const MATERIAL = (name) => /glass|ice/.test(name) ? 'glass' : /log|timber|leaves/.test(name) ? 'wood' : /sand|gravel|ash/.test(name) ? 'sand' : /snow/.test(name) ? 'snow' : /grass|dirt|mud|clay|flower|tall/.test(name) ? 'grass' : 'stone'
const TONE = { grass: [900, 0.08], stone: [300, 0.07], sand: [1600, 0.09], wood: [500, 0.08], snow: [2400, 0.07], glass: [3200, 0.12] }

export function createAudio(volume) {
  let ac = null, noise = null
  function unlock() {
    if (ac || typeof AudioContext === 'undefined') return
    try { ac = new AudioContext() } catch { ac = null; return }
    noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate)
    const d = noise.getChannelData(0)
    let s = 7
    for (let i = 0; i < d.length; i += 1) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1 }
  }
  function burst(freq, len, gain) {
    const v = volume()
    if (!ac || v <= 0) return
    const src = ac.createBufferSource(); src.buffer = noise
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2
    const g = ac.createGain(); g.gain.setValueAtTime(gain * v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + len)
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start(); src.stop(ac.currentTime + len)
  }
  function tone(freq, len, gain) {
    const v = volume()
    if (!ac || v <= 0) return
    const o = ac.createOscillator(); o.frequency.value = freq
    const g = ac.createGain(); g.gain.setValueAtTime(gain * v, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + len)
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + len)
  }
  function play(ev) {
    if (!ac) return
    const name = ev.block !== undefined ? BLOCKS[ev.block]?.name ?? 'stone' : 'stone'
    const [freq, len] = TONE[MATERIAL(name)]
    if (ev.type === 'break') burst(freq, len * 2, 0.5)
    else if (ev.type === 'place') burst(freq * 0.7, len, 0.4)
    else if (ev.type === 'step') burst(freq, len * 0.6, 0.15)
    else if (ev.type === 'splash') burst(700, 0.4, 0.5)
    else if (ev.type === 'call') tone(ev.freq ?? 300, 0.2, 0.2)
  }
  return { unlock, play }
}
