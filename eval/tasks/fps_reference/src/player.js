// Ironhold: the player: creation, turning and movement.
import { MOUSE_SENSITIVITY, PITCH_LIMIT_DEG, PLAYER_RADIUS, SPRINT_SPEED, START_AMMO, TURN_SPEED, WALK_SPEED } from './config.js'
import { clamp, wrapAngle } from './math.js'
import { moveCircle } from './collision.js'

export function createPlayer(spawn) {
  return { x: spawn.x, z: spawn.z, yaw: spawn.yaw, pitch: 0, health: 100, armor: 0, ammo: { ...START_AMMO }, weapons: ['pistol'], weapon: 'pistol', keys: { red: false, yellow: false }, alive: true, cooldown: 0 }
}

export function updatePlayer(player, input, dt, isSolid, settings) {
  if (!player.alive) return
  const sens = settings?.sensitivity ?? MOUSE_SENSITIVITY
  const inv = settings?.invertY ? -1 : 1
  player.yaw = wrapAngle(player.yaw + ((input.turnRight ? 1 : 0) - (input.turnLeft ? 1 : 0)) * TURN_SPEED * dt + (input.lookX ?? 0) * sens)
  const lim = PITCH_LIMIT_DEG * Math.PI / 180
  player.pitch = clamp(player.pitch - (input.lookY ?? 0) * sens * inv, -lim, lim)
  const f = (input.forward ? 1 : 0) - (input.back ? 1 : 0), s = (input.right ? 1 : 0) - (input.left ? 1 : 0)
  let wx = Math.sin(player.yaw) * f + Math.cos(player.yaw) * s, wz = -Math.cos(player.yaw) * f + Math.sin(player.yaw) * s
  const l = Math.hypot(wx, wz)
  if (l === 0) return
  wx /= l; wz /= l
  const speed = input.sprint ? SPRINT_SPEED : WALK_SPEED
  const p = moveCircle(player.x, player.z, wx * speed * dt, wz * speed * dt, PLAYER_RADIUS, isSolid)
  player.x = p.x; player.z = p.z
}
