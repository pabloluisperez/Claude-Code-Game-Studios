/**
 * Deterministic math helpers for the arcade engine.
 *
 * DETERMINISM RULE (ADR-034): only +, -, *, /, Math.sqrt, Math.abs, Math.min,
 * Math.max, Math.floor, Math.round, Math.imul are allowed in the engine. They
 * are exactly specified by IEEE-754 / ECMAScript, so browser and server agree
 * bit-for-bit. Math.sin/cos/atan2/pow/exp/log are implementation-approximated
 * and FORBIDDEN (a test greps the engine sources for them).
 */

/** FNV-1a 32-bit hash of a string → uint32 seed. */
export function hashSeed(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * mulberry32 step. State is a uint32 stored on the match state so the stream
 * is serialisable. Returns [value in [0,1), nextState].
 */
export function rngNext(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [v, s];
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const len = (x: number, y: number): number => Math.sqrt(x * x + y * y);
export const dist = (ax: number, ay: number, bx: number, by: number): number => len(bx - ax, by - ay);

/** Normalise (x,y); returns [0,0] for a zero vector. */
export function norm(x: number, y: number): [number, number] {
  const l = Math.sqrt(x * x + y * y);
  return l > 1e-9 ? [x / l, y / l] : [0, 0];
}

/**
 * Rotate a vector by a SMALL angle (radians, |a| ≲ 0.6) using Taylor series —
 * deterministic replacement for sin/cos. Error < 0.2% at 0.6 rad.
 */
export function rotateSmall(x: number, y: number, a: number): [number, number] {
  const a2 = a * a;
  const c = 1 - a2 / 2 + (a2 * a2) / 24;
  const s = a - (a * a2) / 6 + (a * a2 * a2) / 120;
  return [x * c - y * s, x * s + y * c];
}
