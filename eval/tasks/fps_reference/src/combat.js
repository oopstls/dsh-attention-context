// Ironhold: damage and pickups.
import { ARMOR_ABSORB, PICKUPS } from './config.js'

export function applyDamage(target, amount) {
  let absorbed = 0
  if (typeof target.armor === 'number') { absorbed = Math.min(target.armor, Math.floor(amount * ARMOR_ABSORB)); target.armor -= absorbed }
  const taken = amount - absorbed
  target.health -= taken
  let killed = false
  if (target.health <= 0) { target.health = 0; if (target.alive !== false) killed = true; target.alive = false }
  return { absorbed, taken, killed }
}

export function applyPickup(player, type) {
  if (type === 'health' || type === 'armor') {
    const { amount, cap } = PICKUPS[type]
    if (player[type] >= cap) return false
    player[type] = Math.min(cap, player[type] + amount); return true
  }
  if (type === 'bullets' || type === 'shells' || type === 'rockets') {
    const { amount, cap } = PICKUPS[type]
    if (player.ammo[type] >= cap) return false
    player.ammo[type] = Math.min(cap, player.ammo[type] + amount); return true
  }
  if (type === 'redkey' || type === 'yellowkey') { const k = type === 'redkey' ? 'red' : 'yellow'; if (player.keys[k]) return false; player.keys[k] = true; return true }
  if (type === 'shotgun' || type === 'launcher') {
    if (!player.weapons.includes(type)) player.weapons.push(type)
    const ammo = type === 'shotgun' ? 'shells' : 'rockets'
    player.ammo[ammo] = Math.min(PICKUPS[ammo].cap, player.ammo[ammo] + (type === 'shotgun' ? 8 : 4))
    return true
  }
  return false
}
