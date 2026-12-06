// Ironhold: tunable numbers and tables (reference solution, state after the last turn).
export const CELL = 2
export const WALL_HEIGHT = 3
export const EYE_HEIGHT = 1.6
export const PLAYER_RADIUS = 0.3
export const WALK_SPEED = 4
export const SPRINT_SPEED = 6.5
export const TURN_SPEED = 2.4
export const MOUSE_SENSITIVITY = 0.002
export const FOV_DEG = 90
export const NEAR = 0.05
export const FAR = 120
export const PITCH_LIMIT_DEG = 85
export const SIM_DT = 1 / 60
export const MAX_STEP = 0.1
export const LEVEL_ORDER = ['e1m1', 'e1m2', 'e1m3', 'e1m4']
export const AMBIENT = 0.2
export const LAMP_HEIGHT = 2.4
export const LAMP_RADIUS = 7
export const LAMP_INTENSITY = 0.9
export const MAX_LIGHTS = 8
export const INK = '#0B0E14'
export const INK_RGB = [11, 14, 20]
export const WEAPONS = {
  pistol: { ammo: 'bullets', damage: 12, pellets: 1, spreadDeg: 0, delay: 0.35, range: 60 },
  shotgun: { ammo: 'shells', damage: 7, pellets: 8, spreadDeg: 6, delay: 0.9, range: 30 },
  launcher: { ammo: 'rockets', damage: 80, splash: 60, pellets: 1, spreadDeg: 0, delay: 1.0, speed: 18, splashRadius: 2.5, lifetime: 4 },
}
export const WEAPON_ORDER = ['pistol', 'shotgun', 'launcher']
export const LAUNCHER_AIM_RANGE = 40
export const ENEMY_RADIUS = 0.4
export const ENEMY_TYPES = {
  grunt: { health: 60, speed: 2.2, attack: 'hitscan', damage: 8, range: 14, cooldown: 1.2, sight: 20, accuracy: 0.7 },
  warden: { health: 100, speed: 0, attack: 'projectile', damage: 15, range: 18, cooldown: 2.0, sight: 22, projectileSpeed: 10 },
  charger: { health: 40, speed: 4.5, attack: 'melee', damage: 15, range: 1.2, cooldown: 0.8, sight: 16 },
}
export const ALERT_RADIUS = 12
export const REPATH_INTERVAL = 0.5
export const ARMOR_ABSORB = 1 / 2
export const PICKUP_RADIUS = 0.7
export const PICKUPS = {
  health: { amount: 25, cap: 100 }, armor: { amount: 50, cap: 100 },
  bullets: { amount: 20, cap: 200 }, shells: { amount: 8, cap: 50 }, rockets: { amount: 4, cap: 25 },
}
export const DOOR_SPEED = 2
export const DOOR_OPEN_TIME = 4
export const USE_DISTANCE = 1.5
export const SEEN_RADIUS = 8
export const MINIMAP = { corner: 'top-right', size: 200, margin: 12 }
export const HUD_COLOR = '#7CFC9A'
export const HUD_LOW_HEALTH_COLOR = '#FF4D4D'
export const HUD_LOW_HEALTH_BELOW = 25
export const HUD_FONT = 'bold 20px monospace'
export const MESSAGE_TIME = 2
export const VOLUME = 0.8
export const SOUNDS = {
  pistol: { gain: 0.5, freq: 220, dur: 0.12 }, shotgun: { gain: 0.7, freq: 110, dur: 0.25 }, launcher: { gain: 0.6, freq: 80, dur: 0.3 },
  explosion: { gain: 0.9, freq: 50, dur: 0.6 }, hurt: { gain: 0.5, freq: 300, dur: 0.15 }, pickup: { gain: 0.4, freq: 880, dur: 0.1 },
  door: { gain: 0.4, freq: 140, dur: 0.4 }, enemy_alert: { gain: 0.4, freq: 440, dur: 0.2 }, enemy_death: { gain: 0.5, freq: 160, dur: 0.35 },
}
export const DIFFICULTY = { easy: { enemyDamage: 0.5, enemyHealth: 0.75 }, normal: { enemyDamage: 1, enemyHealth: 1 }, hard: { enemyDamage: 1.5, enemyHealth: 1.25 } }
export const KEY_SHAPES = { red: 'triangle', yellow: 'circle' }
export const SAVE_VERSION = 2
export const BENCH_GRUNTS = 30
export const START_AMMO = { bullets: 50, shells: 0, rockets: 0 }
