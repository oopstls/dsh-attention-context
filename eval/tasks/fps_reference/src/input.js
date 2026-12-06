// Ironhold: keyboard and mouse input.
export function createInput(target) {
  const state = { forward: false, back: false, left: false, right: false, sprint: false, turnLeft: false, turnRight: false, lookX: 0, lookY: 0, fire: false, use: false, weapon: null }
  const keys = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right', ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ShiftLeft: 'sprint', ShiftRight: 'sprint', ControlLeft: 'fire', ControlRight: 'fire' }
  const listeners = { key: [] }
  addEventListener('keydown', (e) => {
    if (keys[e.code]) state[keys[e.code]] = true
    if (e.code === 'KeyE') state.use = true
    if (/^Digit[1-3]$/u.test(e.code)) state.weapon = Number(e.code.slice(5))
    for (const fn of listeners.key) fn(e.code)
  })
  addEventListener('keyup', (e) => { if (keys[e.code]) state[keys[e.code]] = false })
  target.addEventListener('mousedown', (e) => { if (e.button === 0) state.fire = true; if (document.pointerLockElement !== target) target.requestPointerLock?.()?.catch?.(() => {}) })
  addEventListener('mouseup', (e) => { if (e.button === 0) state.fire = false })
  addEventListener('mousemove', (e) => { if (document.pointerLockElement === target) { state.lookX += e.movementX; state.lookY += e.movementY } })
  return {
    state,
    onKey(fn) { listeners.key.push(fn) },
    consumeLook() { const l = { lookX: state.lookX, lookY: state.lookY }; state.lookX = 0; state.lookY = 0; return l },
    afterStep() { state.use = false; state.weapon = null },
  }
}
