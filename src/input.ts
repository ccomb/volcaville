import type { Intent } from './player.ts';

/** Keyboard, mouse and touch, turned into intents and named actions.
 * Moving goes by key position (WASD, ZQSD and arrows alike), actions by the letter printed on the key. */
export class Input {
  /** Mouse or finger travel since last read, in pixels. */
  private dx = 0;
  private dy = 0;
  private readonly down = new Set<string>();
  private stick = { x: 0, y: 0 };
  private readonly held = new Set<string>();
  /** False while a panel is open: keys then belong to it. */
  active = false;
  readonly touch = matchMedia('(pointer: coarse)').matches;
  private readonly view: HTMLElement;

  constructor(view: HTMLElement, act: (action: string) => void) {
    this.view = view;
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { act('escape'); return; }
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      if (typing) return;
      if (this.active) {
        this.down.add(e.code);
        // Or the letter that opens the search would be its first one.
        if (/^(Arrow|Space|Tab|Key)/.test(e.code)) e.preventDefault();
      }
      if (!e.repeat) act(e.key.toLowerCase());
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());

    // Pointer lock where the browser grants it, dragging where it does not.
    let drag: { x: number; y: number; far: number } | null = null;
    view.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (document.pointerLockElement === view) { act('click'); return; }
      drag = { x: e.clientX, y: e.clientY, far: 0 };
      this.lock();
    });
    addEventListener('mouseup', () => { drag = null; });
    addEventListener('mousemove', (e) => {
      if (!this.active) return;
      if (document.pointerLockElement === view) {
        // Some browsers report one huge jump on locking.
        if (Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) { this.dx += e.movementX; this.dy += e.movementY; }
      } else if (drag) {
        this.dx += e.clientX - drag.x; this.dy += e.clientY - drag.y;
        drag = { x: e.clientX, y: e.clientY, far: 0 };
      }
    });
    if (this.touch) this.fingers(view);
  }

  lock(): void {
    if (this.touch) return;
    // Refused within a second of Escape, or in an embedded page: dragging still works.
    try { void Promise.resolve(this.view.requestPointerLock()).catch(() => undefined); } catch { /* same */ }
  }
  /** From our own unlocking until the browser has done it: any other loss of the mouse is the visitor's Escape. */
  letting = false;
  unlock(): void { if (document.pointerLockElement) { this.letting = true; document.exitPointerLock(); } }

  /** On-screen button held down. */
  press(name: string, on: boolean): void { if (on) this.held.add(name); else this.held.delete(name); }

  private fingers(view: HTMLElement): void {
    const fingers = new Map<number, { x: number; y: number; x0: number; y0: number; moves: boolean }>();
    view.addEventListener('pointerdown', (e) => {
      if (this.active) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moves: e.clientX < innerWidth * 0.42 });
    });
    view.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (f.moves) {
        const clamp = (v: number): number => Math.max(-1, Math.min(1, v / 60));
        this.stick = { x: clamp(e.clientX - f.x0), y: clamp(e.clientY - f.y0) };
      } else { this.dx += (e.clientX - f.x) * 2.2; this.dy += (e.clientY - f.y) * 2.2; }
      f.x = e.clientX; f.y = e.clientY;
    });
    const end = (e: PointerEvent): void => {
      if (fingers.get(e.pointerId)?.moves) this.stick = { x: 0, y: 0 };
      fingers.delete(e.pointerId);
    };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
  }

  /** Look travel since the last call. */
  look(): { dx: number; dy: number } {
    const out = { dx: this.dx, dy: this.dy };
    this.dx = this.dy = 0;
    return this.active ? out : { dx: 0, dy: 0 };
  }

  intent(): Intent {
    if (!this.active) return { ahead: 0, side: 0, run: false, up: false };
    const on = (...codes: string[]): number => (codes.some((c) => this.down.has(c)) ? 1 : 0);
    return {
      ahead: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - this.stick.y,
      side: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.stick.x,
      run: on('ShiftLeft', 'ShiftRight') > 0 || Math.hypot(this.stick.x, this.stick.y) > 0.95,
      up: on('Space') > 0 || this.held.has('up'),
    };
  }
  release(): void { this.down.clear(); this.held.clear(); this.stick = { x: 0, y: 0 }; }
}
