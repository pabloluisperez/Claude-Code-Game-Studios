/**
 * Keyboard + Gamepad + touch → engine INPUT mask.
 *
 * The pitch is drawn vertically (see renderer.ts), so screen directions are
 * translated to engine axes. flip=false (view A): screen up = +x (RIGHT),
 * down = LEFT, screen right = +y (DOWN), screen left = UP. flip=true (view B)
 * is the 180° rotation of that.
 */
import { INPUT } from '@smt/shared/sim/arcade/index';

export interface ArcadeInput {
  /** Sample the current mask (call exactly once per engine step). */
  mask(): number;
  /** Touch UI hooks (stick in -1..1 screen coords, y down). */
  setStick(dx: number, dy: number): void;
  setButton(b: 'pass' | 'shoot' | 'sprint', down: boolean): void;
  /** Rotate the screen→engine mapping (view turns at half-time so the human always attacks up). */
  setFlip(f: boolean): void;
  destroy(): void;
}

const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'KeyX', 'KeyJ', 'Space', 'KeyZ', 'KeyK', 'ShiftLeft', 'ShiftRight', 'KeyL',
]);

export function screenToMask(up: boolean, down: boolean, left: boolean, right: boolean, flip: boolean): number {
  let m = 0;
  if (!flip) {
    if (up) m |= INPUT.RIGHT;
    if (down) m |= INPUT.LEFT;
    if (right) m |= INPUT.DOWN;
    if (left) m |= INPUT.UP;
  } else {
    if (up) m |= INPUT.LEFT;
    if (down) m |= INPUT.RIGHT;
    if (right) m |= INPUT.UP;
    if (left) m |= INPUT.DOWN;
  }
  return m;
}

export function createInput(_target: HTMLElement | Window, initialFlip = false): ArcadeInput {
  let flip = initialFlip;
  const keys = new Set<string>();
  const touch = { dx: 0, dy: 0, pass: false, shoot: false, sprint: false };

  const onDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    if (GAME_KEYS.has(e.code)) {
      e.preventDefault(); // no page scroll / no space-clicks-focused-button
      keys.add(e.code);
    }
  };
  const onUp = (e: KeyboardEvent) => {
    if (GAME_KEYS.has(e.code)) { e.preventDefault(); keys.delete(e.code); }
  };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onDown, { capture: true });
  window.addEventListener('keyup', onUp, { capture: true });
  window.addEventListener('blur', onBlur);

  const has = (...c: string[]) => c.some((k) => keys.has(k));
  const DEAD = 0.35;
  const STICK_DEAD = 0.22;

  return {
    mask() {
      let up = has('ArrowUp', 'KeyW');
      let down = has('ArrowDown', 'KeyS');
      let left = has('ArrowLeft', 'KeyA');
      let right = has('ArrowRight', 'KeyD');
      let pass = has('KeyX', 'KeyJ', 'Space') || touch.pass;
      let shoot = has('KeyZ', 'KeyK') || touch.shoot;
      let sprint = has('ShiftLeft', 'ShiftRight', 'KeyL') || touch.sprint;
      // Virtual stick: 8-way by angle (45° sectors) so a gentle diagonal push
      // reliably gives a diagonal, not a single axis.
      if (Math.hypot(touch.dx, touch.dy) > STICK_DEAD) {
        const oct = Math.round(Math.atan2(touch.dy, touch.dx) / (Math.PI / 4)) & 7; // 0 = right, 2 = down
        if (oct === 7 || oct === 0 || oct === 1) right = true;
        if (oct === 1 || oct === 2 || oct === 3) down = true;
        if (oct === 3 || oct === 4 || oct === 5) left = true;
        if (oct === 5 || oct === 6 || oct === 7) up = true;
      }
      const pad = typeof navigator !== 'undefined' && navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
      if (pad) {
        const ax = pad.axes[0] ?? 0;
        const ay = pad.axes[1] ?? 0;
        const b = (i: number) => !!pad.buttons[i]?.pressed;
        if (ay < -DEAD || b(12)) up = true;
        if (ay > DEAD || b(13)) down = true;
        if (ax < -DEAD || b(14)) left = true;
        if (ax > DEAD || b(15)) right = true;
        if (b(0)) pass = true;
        if (b(1) || b(2)) shoot = true;
        if (b(7) || b(5)) sprint = true;
      }
      if (up && down) up = down = false;
      if (left && right) left = right = false;
      return screenToMask(up, down, left, right, flip) | (pass ? INPUT.PASS : 0) | (shoot ? INPUT.SHOOT : 0) | (sprint ? INPUT.SPRINT : 0);
    },
    setStick(dx, dy) { touch.dx = dx; touch.dy = dy; },
    setFlip(f) { flip = f; },
    setButton(b, down) { touch[b] = down; },
    destroy() {
      window.removeEventListener('keydown', onDown, { capture: true });
      window.removeEventListener('keyup', onUp, { capture: true });
      window.removeEventListener('blur', onBlur);
    },
  };
}
