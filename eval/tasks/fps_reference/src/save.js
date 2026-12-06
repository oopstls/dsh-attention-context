// Ironhold: settings and progress saves.
import { FOV_DEG, MOUSE_SENSITIVITY, SAVE_VERSION, VOLUME } from './config.js'

const SETTINGS_KEY = 'ironhold.settings', SAVE_KEY = 'ironhold.save'
export const defaultSettings = () => ({ sensitivity: MOUSE_SENSITIVITY, fov: FOV_DEG, volume: VOLUME, invertY: false, crosshair: 'cross' })
export function loadSettings(storage) {
  try { const raw = storage?.getItem(SETTINGS_KEY); return { ...defaultSettings(), ...(raw ? JSON.parse(raw) : {}) } } catch { return defaultSettings() }
}
export function saveSettings(storage, settings) { storage?.setItem(SETTINGS_KEY, JSON.stringify(settings)) }
export function setSetting(storage, settings, key, value) { const next = { ...settings, [key]: value }; saveSettings(storage, next); return next }
export function saveProgress(storage, game, level = game.levelName) {
  const p = game.player
  storage.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, level, health: p.health, armor: p.armor, ammo: { ...p.ammo }, weapons: [...p.weapons], difficulty: game.difficulty }))
}
export function loadProgress(storage) {
  try {
    const raw = storage?.getItem(SAVE_KEY)
    if (!raw) return null
    const d = JSON.parse(raw)
    if (d.version === 1) return { ...d, difficulty: 'normal' }
    if (d.version === 2) return d
    return null
  } catch { return null }
}
export function applyProgress(game, data) {
  game.difficulty = data.difficulty ?? 'normal'
  game.start(data.level, { health: data.health, armor: data.armor, ammo: { ...data.ammo }, weapons: [...data.weapons] })
}
