// Keyboard and mouse input. Arrows pitch and roll, W/S work the throttle,
// A/D rudder, Shift or Space boosts, C brakes. Holding the mouse and
// dragging also steers, for pilots who prefer to fly with one hand.
export class Input {
  constructor(canvas, onAction) {
    this.keys = new Set();
    this.mouseSteer = { active: false, pitch: 0, roll: 0 };
    this.onAction = onAction;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) this.onAction(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    let dragStart = null;
    canvas.addEventListener('pointerdown', (e) => {
      dragStart = { x: e.clientX, y: e.clientY, moved: false };
      this.onAction('PointerDown', e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragStart) return;
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 7) dragStart.moved = true;
      if (dragStart.moved) {
        this.mouseSteer.active = true;
        this.mouseSteer.roll = Math.max(-1, Math.min(1, dx / 170));
        this.mouseSteer.pitch = Math.max(-1, Math.min(1, -dy / 170));
      }
    });
    const endDrag = (e) => {
      if (dragStart && !dragStart.moved) this.onAction('Click', e);
      dragStart = null;
      this.mouseSteer.active = false;
      this.mouseSteer.pitch = 0;
      this.mouseSteer.roll = 0;
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  read() {
    const k = (code) => this.keys.has(code);
    const pitch = (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0);
    const roll = (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0);
    return {
      pitch: this.mouseSteer.active ? this.mouseSteer.pitch : pitch,
      roll: this.mouseSteer.active ? this.mouseSteer.roll : roll,
      yaw: (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0),
      throttle: (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0),
      boost: k('ShiftLeft') || k('ShiftRight') || k('Space'),
      brake: k('KeyC') || k('ControlLeft') || k('ControlRight'),
    };
  }
}
