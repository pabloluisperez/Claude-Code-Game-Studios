/**
 * Pixel-art pitch surface for the arcade renderer (ADR-034): mowing pattern
 * ("corte") + grass grain + wear (bald soil, dry turf, tufts) baked into one
 * canvas texture, drawn under the white lines with nearest-neighbour scaling.
 *
 * Wear concentrates where real pitches suffer — goalmouths, penalty spots,
 * the centre circle, the linesman's runs — and grows outward with `wear`.
 * Soil edges are dithered and broken by surviving grass tufts so worn areas
 * read as trampled earth rather than painted blobs.
 */
import { Texture } from 'pixi.js';

export type MowingPattern = 'bands' | 'wide' | 'checks' | 'diagonal' | 'circles' | 'lengthwise';
export const MOWING_PATTERNS: readonly MowingPattern[] = ['bands', 'wide', 'checks', 'diagonal', 'circles', 'lengthwise'];

/** Metres per texel. */
export const PITCH_MPP = 0.25;

const GRASS_LIGHT = [92, 158, 49];
const GRASS_DARK = [80, 143, 42];
const DRY = [158, 154, 76];
const SOIL = [[124, 92, 56], [109, 79, 46], [139, 106, 66], [96, 70, 41]];

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0,1) at metre coordinates with cell size `cell`. */
function noise(x: number, y: number, cell: number, seed: number): number {
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed);
  const b = hash(x0 + 1, y0, seed);
  const c = hash(x0, y0 + 1, seed);
  const d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const blend = (a: number[], b: number[], t: number): number[] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];

/** 1 inside an ellipse centred at (cx, cy) fading to 0 at its edge. */
function zone(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
  return d >= 1 ? 0 : 1 - d * d;
}

export interface PitchTextureOptions {
  /** Pitch width/length in metres (screen x/y) and the apron drawn around it. */
  width: number;
  length: number;
  sideApron: number;
  endApron: number;
  /** 0 = immaculate, 1 = ruined. */
  wear: number;
  pattern: MowingPattern;
  seed: number;
}

/** Bake the surface. Texture covers [-sideApron, width+sideApron] × [-endApron, length+endApron]. */
export function buildPitchTexture(o: PitchTextureOptions): Texture {
  const tw = Math.ceil((o.width + 2 * o.sideApron) / PITCH_MPP);
  const th = Math.ceil((o.length + 2 * o.endApron) / PITCH_MPP);
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(tw, th);
  const W = o.width;
  const L = o.length;
  const wear = Math.max(0, Math.min(1, o.wear));
  // Stripe contrast fades as the pitch is neglected; colours dry out.
  const contrast = 1 - wear * 0.5;
  const light = blend(GRASS_LIGHT, DRY, wear * 0.45);
  const dark = blend(light, blend(GRASS_DARK, DRY, wear * 0.45), contrast);

  for (let py = 0; py < th; py++) {
    for (let px = 0; px < tw; px++) {
      const x = px * PITCH_MPP - o.sideApron; // screen metres
      const y = py * PITCH_MPP - o.endApron;
      // Mowing pattern.
      let stripe: number;
      switch (o.pattern) {
        case 'wide': stripe = Math.floor(y / (L / 10)) & 1; break;
        case 'checks': stripe = (Math.floor(x / (W / 8)) + Math.floor(y / (L / 12))) & 1; break;
        case 'diagonal': stripe = Math.floor((x + y) / 7) & 1; break;
        case 'circles': {
          const r = Math.hypot(x - W / 2, y - L / 2);
          stripe = r < 40 ? Math.floor(r / 4.5) & 1 : Math.floor(y / (L / 20)) & 1;
          break;
        }
        case 'lengthwise': stripe = Math.floor(x / (W / 10)) & 1; break;
        default: stripe = Math.floor(y / (L / 20)) & 1;
      }
      let col = stripe ? dark : light;
      // Grass grain: sparse lighter/darker blades.
      const g = hash(px, py, o.seed);
      if (g < 0.06) col = blend(col, [40, 90, 30], 0.35);
      else if (g > 0.95) col = blend(col, [190, 210, 120], 0.18);

      if (wear > 0.04) {
        // Where the pitch suffers most.
        // Worn zones grow with neglect: a tired pitch has bald goalmouths, a
        // ruined one is bare from the six-yard box to the penalty spot.
        const gr = 0.45 + wear * 0.75;
        // Domain warp so worn areas have ragged, organic outlines (not discs).
        const wx = x + (noise(x, y, 5, o.seed + 11) - 0.5) * 7;
        const wy = y + (noise(x, y, 5, o.seed + 13) - 0.5) * 7;
        const hot = Math.max(
          zone(wx, wy, W / 2, 3, 9 * gr, 7 * gr),
          zone(wx, wy, W / 2, L - 3, 9 * gr, 7 * gr),
          0.7 * zone(wx, wy, W / 2, 11, 3 * gr, 2.6 * gr),
          0.7 * zone(wx, wy, W / 2, L - 11, 3 * gr, 2.6 * gr),
          0.7 * zone(wx, wy, W / 2, L / 2, 9 * gr, 8 * gr),
          0.4 * zone(wx, wy, 1.5, L / 2, 2.5, L * 0.45), // linesman runs
          0.4 * zone(wx, wy, W - 1.5, L / 2, 2.5, L * 0.45),
        );
        const n = noise(x, y, 2.2, o.seed) * 0.5 + noise(x, y, 0.8, o.seed + 7) * 0.3 + noise(x, y, 6, o.seed + 17) * 0.2;
        const v = (hot * (0.5 + wear * 0.7) + wear * 0.25) * (0.45 + n * 0.9);
        const dryT = 0.38 - wear * 0.1;
        const soilT = 0.62 - wear * 0.12;
        // Stochastic edge: earth and surviving grass mix where wear fades out.
        const soilP = Math.max(0, Math.min(1, (v - (soilT - 0.08)) / 0.16));
        if (hash(px, py, o.seed + 9) < soilP) {
          // Bare earth, with a few surviving tufts.
          if (hash(px, py, o.seed + 3) < 0.07 && v < soilT + 0.2) col = blend(dark, DRY, 0.4);
          else col = SOIL[Math.floor(hash(px >> 1, py >> 1, o.seed + 5) * SOIL.length)]!;
        } else if (v > dryT) {
          col = blend(col, DRY, Math.min(0.85, (v - dryT) / (soilT - dryT)));
        }
      }
      const i = (py * tw + px) * 4;
      img.data[i] = col[0]!;
      img.data[i + 1] = col[1]!;
      img.data[i + 2] = col[2]!;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = Texture.from(canvas);
  t.source.scaleMode = 'nearest';
  return t;
}

/** Deterministic pattern for a club (groundsmen have habits). */
export function mowingFor(clubId: string): MowingPattern {
  let h = 0x811c9dc5;
  for (let i = 0; i < clubId.length; i++) { h ^= clubId.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return MOWING_PATTERNS[h % MOWING_PATTERNS.length]!;
}
