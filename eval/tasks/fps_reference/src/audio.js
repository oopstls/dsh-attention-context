// Ironhold: synthesized sound effects.
import { SOUNDS } from './config.js'
export const effectiveGain = (settings, name) => (settings?.volume ?? 0) * (SOUNDS[name]?.gain ?? 0)
export function createAudio() {
  let ctx = null
  return {
    play(name, settings) {
      const gain = effectiveGain(settings, name)
      if (gain <= 0 || typeof AudioContext === 'undefined') return
      ctx ??= new AudioContext()
      const s = SOUNDS[name], o = ctx.createOscillator(), g = ctx.createGain()
      o.type = name === 'explosion' || name === 'shotgun' ? 'sawtooth' : 'square'
      o.frequency.value = s.freq; g.gain.value = gain * 0.2
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + s.dur)
      o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + s.dur)
    },
  }
}
