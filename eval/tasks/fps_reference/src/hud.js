// Ironhold: HUD layout and drawing.
import { HUD_COLOR, HUD_FONT, HUD_LOW_HEALTH_BELOW, HUD_LOW_HEALTH_COLOR, INK, KEY_SHAPES, LAUNCHER_AIM_RANGE, MINIMAP, WEAPONS, CELL } from './config.js'
import { hitscan } from './weapons.js'

export function hudLayout(width, height) {
  const { corner, size, margin } = MINIMAP
  const x = corner.endsWith('right') ? width - margin - size : margin
  const y = corner.startsWith('bottom') ? height - margin - size : margin
  return { minimap: { x, y, w: size, h: size }, crosshair: { x: width / 2, y: height / 2 }, health: { x: 24, y: height - 24 }, armor: { x: 200, y: height - 24 }, ammo: { x: width - 260, y: height - 24 }, keys: { x: width - 330, y: height - 30 }, messages: { x: width / 2, y: 60 } }
}

export function crosshairTarget(game) {
  const p = game.player
  if (!p || !p.alive) return null
  const range = p.weapon === 'launcher' ? LAUNCHER_AIM_RANGE : WEAPONS[p.weapon].range
  return hitscan(p.x, p.z, p.yaw, range, game.isSolid, game.enemies).enemy
}

function shape(ctx, kind, x, y, r, color) {
  ctx.fillStyle = color; ctx.beginPath()
  if (kind === 'triangle') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath() } else ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

export function drawHud(ctx, game, layout, now = 0) {
  const { width, height } = ctx.canvas
  ctx.clearRect(0, 0, width, height)
  const p = game.player
  if (!p) return
  if (p.hurt > 0) { ctx.fillStyle = `rgba(200,40,40,${p.hurt})`; ctx.fillRect(0, 0, width, height) }
  ctx.fillStyle = 'rgba(11,14,20,0.55)'; ctx.fillRect(0, height - 52, width, 52)
  ctx.font = HUD_FONT; ctx.textBaseline = 'middle'
  const low = p.health < HUD_LOW_HEALTH_BELOW
  ctx.fillStyle = low ? (Math.floor(now * 4) % 2 ? HUD_LOW_HEALTH_COLOR : 'rgba(11,14,20,0)') : HUD_COLOR
  ctx.fillText(`HEALTH ${p.health}`, layout.health.x, layout.health.y)
  ctx.fillStyle = HUD_COLOR
  ctx.fillText(`ARMOR ${p.armor}`, layout.armor.x, layout.armor.y)
  ctx.fillText(`${p.weapon.toUpperCase()} ${p.ammo[WEAPONS[p.weapon].ammo]}`, layout.ammo.x, layout.ammo.y)
  if (p.keys.red) shape(ctx, KEY_SHAPES.red, layout.keys.x, layout.keys.y + 6, 9, '#E2483D')
  if (p.keys.yellow) shape(ctx, KEY_SHAPES.yellow, layout.keys.x + 26, layout.keys.y + 6, 9, '#F2C641')
  const target = crosshairTarget(game)
  const cx = layout.crosshair.x, cy = layout.crosshair.y
  ctx.fillStyle = target ? '#FF3B30' : '#F4F4F4'
  if (game.settings.crosshair === 'dot') ctx.fillRect(cx - 2, cy - 2, 4, 4)
  else { ctx.fillRect(cx - 10, cy - 1, 20, 3); ctx.fillRect(cx - 1, cy - 10, 3, 20) }
  const m = layout.minimap, s = m.w / Math.max(game.level.width, game.level.height)
  ctx.fillStyle = 'rgba(11,14,20,0.7)'; ctx.fillRect(m.x, m.y, m.w, m.h)
  for (const key of game.seen) {
    const [c, r] = key.split(',').map(Number), cell = game.level.cells[r][c]
    ctx.fillStyle = cell.type === 'wall' ? '#8C96A8' : cell.type === 'door' ? '#C08A4A' : cell.type === 'exit' ? '#3FC46A' : '#2B3140'
    ctx.fillRect(m.x + c * s, m.y + r * s, s, s)
  }
  ctx.fillStyle = HUD_COLOR
  ctx.beginPath(); ctx.arc(m.x + p.x / CELL * s, m.y + p.z / CELL * s, 3, 0, Math.PI * 2); ctx.fill()
  ctx.font = '18px monospace'; ctx.textAlign = 'center'
  game.messages.forEach((msg, i) => ctx.fillText(msg.text, layout.messages.x, layout.messages.y + i * 22))
  ctx.textAlign = 'left'
  if (game.state !== 'playing') {
    ctx.fillStyle = 'rgba(11,14,20,0.8)'; ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = HUD_COLOR; ctx.textAlign = 'center'; ctx.font = 'bold 48px monospace'
    const title = { title: 'IRONHOLD', dead: 'YOU DIED', complete: 'LEVEL COMPLETE', victory: 'VICTORY' }[game.state] ?? ''
    ctx.fillText(title, width / 2, height / 2 - 30)
    ctx.font = '20px monospace'
    ctx.fillText(game.state === 'dead' ? 'Press Enter to restart' : 'Press Enter', width / 2, height / 2 + 20)
    ctx.textAlign = 'left'
  }
  void INK
}
