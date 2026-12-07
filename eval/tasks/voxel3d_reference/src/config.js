// Voxelvale: tunable numbers (reference implementation, state after the last turn).
export const CHUNK = 16
export const HEIGHT = 128
export const SEA_LEVEL = 52
export const RENDER_DISTANCE = 8
export const UNLOAD_MARGIN = 2
export const FRAME_BUDGET_MS = 9
export const REACH = 6
export const EYE = 1.62
export const PLAYER_W = 0.6
export const PLAYER_H = 1.8
export const WALK = 4.3
export const SPRINT = 5.6
export const GRAVITY = 32
export const JUMP = 9
export const TERMINAL = 60
export const FLY = 10
export const SWIM_UP = 3
export const WATER_GRAVITY = 0.25
export const WATER_SPEED = 0.6
export const SENSITIVITY = 0.0025
export const PITCH_LIMIT = 89 * Math.PI / 180
export const FOV = 70
export const DAY_LENGTH_S = 1200
export const START_TIME = 0.3
export const NIGHT_LIGHT = 0.2
export const TORCH_LIGHT = 14
export const LIGHT_FALLOFF = 0.8
export const FLOW_TICK = 0.25
export const FLOW_RANGE = 7
export const STACK = 64
export const AUTOSAVE_S = 30
export const SIM_STEP = 1 / 60
export const SHADOW_SIZE = 2048
export const SHADOW_RANGE = 64
export const SHADOW_STRENGTH = 0.45
export const CLOUD_Y = 118
export const CLOUD_SPEED = 1
export const CLOUD_COVER = 0.4
export const FOG_START = 0.6
export const SKY_NOON_ZENITH = '#3E78D6'
export const SKY_NOON_HORIZON = '#B8D4F0'
export const SKY_NIGHT_ZENITH = '#060B1E'
export const SKY_NIGHT_HORIZON = '#1A2440'
export const SKY_SUNSET = '#F07A3A'
export const WATER_TINT = '#2E6FB7'
export const WATER_ALPHA = 0.65
export const HUD_INK = '#20232A'
export const HUD_SELECT = '#F2C14E'
export const CROSSHAIR = { size: 18, thick: 2, color: '#FFFFFF', outline: '#20232A' }
export const HOTBAR = { slot: 44, margin: 10, alpha: 0.7, border: 3 }
export const MESSAGE_S = 2
export const MOB_MAX = 12
export const MOB_SPAWN_MIN = 24
export const MOB_SPAWN_MAX = 64
export const MOB_DESPAWN = 96
export const MOB_SPEED = 1.5
export const MOB_WANDER = 8
export const WEATHER_CLEAR = [300, 600]
export const WEATHER_WET = [120, 300]
export const WEATHER_RADIUS = 20
export const WEATHER_DARKEN = 0.7
export const TOWER_REGION = 128
export const DEFAULT_SEED = 1337
export const SAVE_VERSION = 2
export const BREAK_TIMES = {
  dirt: 0.6, sand: 0.6, gravel: 0.6, clay: 0.6, mud: 0.6, grass: 0.6, ash: 0.6,
  snow: 0.3, oak_leaves: 0.3, spruce_leaves: 0.3,
  oak_log: 1.5, spruce_log: 1.5, timber: 1.5, cactus: 0.6,
  stone: 2.5, rubble: 2.5, brick: 2.5, sandstone: 2.5, coal_ore: 2.5, iron_ore: 2.5, gold_ore: 2.5, basalt: 2.5,
  glass: 0.2, ice: 0.2, torch: 0.2, tall_grass: 0, flower_red: 0, flower_yellow: 0,
}
export const SURVIVAL_START = [['torch', 16], ['timber', 32], ['glass', 16]]
export const CREATIVE_HOTBAR = ['rubble', 'timber', 'brick', 'glass', 'stone', 'dirt', 'sand', 'torch', 'water']
