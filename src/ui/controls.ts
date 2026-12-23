/** Keyboard, mouse, touch and gamepad folded into one intent. Look deltas are in radians. */
export interface Intent { mx: number; my: number; yaw: number; pitch: number; brace: boolean; jump: boolean; hook: boolean; pause: boolean }
export class Controls {
  touch = matchMedia('(pointer: coarse)').matches; sens = 1; invert = false; toggleBrace = false; active = false;
  private keys = new Set<string>(); private yaw = 0; private pitch = 0; private taps = { jump: false, hook: false, pause: false }; private braceBtn = false; private latched = false; private mouseBrace = false; private locked = false; private lockedAt = -1e9;
  private stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }; private look = new Map<number, { x: number; y: number }>(); private pad = { jump: false, hook: false, pause: false }; onTouch: () => void = () => {};
  private canvas: HTMLElement; private root: HTMLElement; private knob: HTMLElement; private base: HTMLElement;
  constructor(canvas: HTMLElement, root: HTMLElement) {
    this.canvas = canvas; this.root = root; this.base = root.querySelector('.stick')!; this.knob = root.querySelector('.knob')!;
    addEventListener('keydown', (e) => {
      if (!this.active || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return; this.keys.add(e.code);
      if (e.code === 'Space') this.taps.jump = true; if (e.code === 'KeyE' || e.code === 'KeyF') this.taps.hook = true; if (e.code === 'Escape' || e.code === 'KeyP') this.taps.pause = true;
      if (this.toggleBrace && /Shift/.test(e.code)) this.latched = !this.latched;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.release());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active || this.touch) return;
      if (document.pointerLockElement !== canvas) { this.lock(); return; }
      if (e.button === 0) this.taps.hook = true; if (e.button === 2) { this.mouseBrace = true; if (this.toggleBrace) this.latched = !this.latched; }
    });
    addEventListener('mouseup', (e) => { if (e.button === 2) this.mouseBrace = false; }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { // Capturing the pointer can report the jump to its new position as movement. Drop that, and any later spike.
      if (performance.now() - this.lockedAt < 120 || Math.abs(e.movementX) + Math.abs(e.movementY) > 400) return;
      if (this.active && document.pointerLockElement === canvas) { this.yaw += e.movementX * 0.0023 * this.sens; this.pitch -= e.movementY * 0.0021 * this.sens * (this.invert ? -1 : 1); } });
    document.addEventListener('pointerlockchange', () => {
      // Only losing a lock we actually held means "pause"; our own releases arrive late and must be ignored.
      if (document.pointerLockElement) { this.locked = this.active; this.lockedAt = performance.now(); } else { if (this.locked && this.active && !this.touch) this.taps.pause = true; this.locked = false; }
    });
    const start = (e: TouchEvent) => {
      if (!this.active) return; if (!this.touch) { this.touch = true; this.onTouch(); } e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < innerWidth * 0.45 && this.stick.id < 0) { this.stick = { id: t.identifier, x0: t.clientX, y0: t.clientY, x: 0, y: 0 }; this.base.style.left = t.clientX + 'px'; this.base.style.top = t.clientY + 'px'; this.base.classList.add('on'); }
        else this.look.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
    };
    const move = (e: TouchEvent) => {
      if (!this.active) return; e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stick.id) { let x = (t.clientX - this.stick.x0) / 52, y = (t.clientY - this.stick.y0) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.stick.x = x; this.stick.y = -y; this.knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`; }
        const q = this.look.get(t.identifier); if (q) { this.yaw += (t.clientX - q.x) * 0.0062 * this.sens; this.pitch -= (t.clientY - q.y) * 0.0052 * this.sens * (this.invert ? -1 : 1); q.x = t.clientX; q.y = t.clientY; }
      }
    };
    const end = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) { if (t.identifier === this.stick.id) { this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }; this.knob.style.transform = ''; this.base.classList.remove('on'); } this.look.delete(t.identifier); } };
    canvas.addEventListener('touchstart', start, { passive: false }); canvas.addEventListener('touchmove', move, { passive: false }); canvas.addEventListener('touchend', end); canvas.addEventListener('touchcancel', end);
    // Buttons also steer the camera when dragged, so the right thumb never has to lift.
    for (const b of Array.from(root.querySelectorAll<HTMLElement>('[data-act]'))) {
      const act = b.dataset.act!; let last: { x: number; y: number } | null = null;
      b.addEventListener('touchstart', (e) => { e.preventDefault(); b.classList.add('on'); const t = e.changedTouches[0]!; last = { x: t.clientX, y: t.clientY }; if (act === 'jump') this.taps.jump = true; if (act === 'hook') this.taps.hook = true; if (act === 'brace') { this.braceBtn = true; if (this.toggleBrace) this.latched = !this.latched; } }, { passive: false });
      b.addEventListener('touchmove', (e) => { e.preventDefault(); const t = e.changedTouches[0]!; if (last) { this.yaw += (t.clientX - last.x) * 0.006 * this.sens; this.pitch -= (t.clientY - last.y) * 0.005 * this.sens * (this.invert ? -1 : 1); last = { x: t.clientX, y: t.clientY }; } }, { passive: false });
      const off = () => { b.classList.remove('on'); last = null; if (act === 'brace') this.braceBtn = false; }; b.addEventListener('touchend', off); b.addEventListener('touchcancel', off);
    }
  }
  lock(): void { if (!this.touch) try { const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}); } catch { /* not available */ } }
  enable(on: boolean): void { this.active = on; this.root.classList.toggle('show', on && this.touch); if (on) this.locked = !!document.pointerLockElement; else { this.locked = false; this.release(); if (document.pointerLockElement) document.exitPointerLock(); } }
  release(): void { this.keys.clear(); this.stick = { id: -1, x0: 0, y0: 0, x: 0, y: 0 }; this.look.clear(); this.braceBtn = this.latched = this.mouseBrace = false; this.taps = { jump: false, hook: false, pause: false }; this.knob.style.transform = ''; this.base.classList.remove('on'); }
  read(dt: number): Intent {
    const k = (...c: string[]) => c.some((q) => this.keys.has(q)); let mx = Number(k('KeyD', 'ArrowRight')) - Number(k('KeyA', 'ArrowLeft')), my = Number(k('KeyW', 'ArrowUp')) - Number(k('KeyS', 'ArrowDown'));
    if (this.stick.id >= 0) { mx = this.stick.x; my = this.stick.y; }
    let brace = this.toggleBrace ? this.latched : k('ShiftLeft', 'ShiftRight') || this.mouseBrace || this.braceBtn;
    const g = navigator.getGamepads?.().find((q) => q?.connected && q.mapping === 'standard');
    if (g) {
      const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v); if (dz(g.axes[0]!) || dz(g.axes[1]!)) { mx = dz(g.axes[0]!); my = -dz(g.axes[1]!); }
      this.yaw += dz(g.axes[2]!) * 2.8 * dt * this.sens; this.pitch -= dz(g.axes[3]!) * 2 * dt * this.sens * (this.invert ? -1 : 1); brace ||= g.buttons[4]!.pressed || g.buttons[6]!.pressed;
      const now = { jump: g.buttons[0]!.pressed, hook: g.buttons[5]!.pressed || g.buttons[7]!.pressed, pause: g.buttons[9]!.pressed }; for (const b of ['jump', 'hook', 'pause'] as const) if (now[b] && !this.pad[b]) this.taps[b] = true; this.pad = now;
    }
    const out = { mx, my, yaw: this.yaw, pitch: this.pitch, brace, ...this.taps }; this.yaw = this.pitch = 0; this.taps = { jump: false, hook: false, pause: false }; return out;
  }
}
