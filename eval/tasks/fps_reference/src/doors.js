// Ironhold: doors, locks and keys.
import { DOOR_OPEN_TIME, DOOR_SPEED } from './config.js'

export function createDoors(level) {
  const doors = new Map()
  level.cells.forEach((row, r) => row.forEach((cell, c) => { if (cell.type === 'door') doors.set(`${c},${r}`, { col: c, row: r, lock: cell.lock, openness: 0, state: 'closed', timer: 0 }) }))
  return doors
}
export const isDoorSolid = door => door.openness < 0.95
export function useDoor(door, player) {
  if (door.lock && !player.keys[door.lock]) return 'locked'
  if (door.state === 'open' || door.state === 'opening') return 'already'
  door.state = 'opening'; return 'opened'
}
export function updateDoors(doors, dt, isOccupied) {
  for (const d of doors.values()) {
    if (d.state === 'opening') { d.openness = Math.min(1, d.openness + DOOR_SPEED * dt); if (d.openness >= 1) { d.state = 'open'; d.timer = DOOR_OPEN_TIME } }
    else if (d.state === 'open') { if (isOccupied(d.col, d.row)) d.timer = DOOR_OPEN_TIME; else { d.timer -= dt; if (d.timer <= 0) d.state = 'closing' } }
    else if (d.state === 'closing') {
      if (isOccupied(d.col, d.row)) { d.state = 'opening'; continue }
      d.openness = Math.max(0, d.openness - DOOR_SPEED * dt); if (d.openness <= 0) d.state = 'closed'
    }
  }
}
