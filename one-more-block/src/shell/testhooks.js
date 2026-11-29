// window.__game: hooks for automated playtests (DESIGN.md 8.6). All game logic stays in the shell
// and the pure core; this file only wires the hooks to functions main.js hands over.
export function installTestHooks(api) {
  window.__game = {
    ready: api.ready,
    snapshot: api.snapshot,
    start: api.start,
    setManual: api.setManual,
    setInput: api.setInput,
    clearInput: api.clearInput,
    step: api.step,
    teleport: api.teleport,
    botClimb: api.botClimb,
    tower: api.tower,
    solve: api.solve,
    build: api.build,
    setDusk: api.setDusk,
    setQuality: api.setQuality,
    render: api.render,
    storage: api.storage,
    showScreen: api.showScreen,
    drawCalls: api.drawCalls,
    look: api.look,
    touchUI: api.touchUI,
  };
  return window.__game;
}
