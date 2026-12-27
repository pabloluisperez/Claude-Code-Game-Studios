/**
 * Procedural pixel-art player sprites for the arcade renderer (ADR-034).
 *
 * Classic 16-bit overhead-football look, original art: small upright figures
 * seen from a high 3/4 camera, drawn from character grids and recoloured per
 * player (kit, skin, hair). Every frame gets an automatic 1px dark outline so
 * figures read on grass at any zoom. Textures use nearest-neighbour scaling.
 */
import { Rectangle, Texture } from 'pixi.js';

export type Facing = 'down' | 'up' | 'side' | 'dside' | 'uside';
export type FrameKey = `${Facing}${0 | 1 | 2 | 3}` | 'slide' | 'lying' | 'dive' | 'celebrate0' | 'celebrate1';

// Legend: h hair · s skin · P shirt · Q sleeves/trim · N back number · T shorts · k socks · b boots · g gloves
const TORSO_DOWN = [
  '...hhhh...',
  '..hhhhhh..',
  '..hssssh..',
  '..ssssss..',
  '...ssss...',
  '..QPPPPQ..',
  '.sQPPPPQs.',
  '.sPPPPPPs.',
  '..PPPPPP..',
  '..TTTTTT..',
  '..TTTTTT..',
];
const TORSO_UP = [
  '...hhhh...',
  '..hhhhhh..',
  '..hhhhhh..',
  '..hhhhhh..',
  '...ssss...',
  '..QPPPPQ..',
  '.sQPNNPQs.',
  '.sPPNNPPs.',
  '..PPPPPP..',
  '..TTTTTT..',
  '..TTTTTT..',
];
const TORSO_SIDE = [
  '...hhhh...',
  '..hhhhhs..',
  '..hhhsss..',
  '..hhssss..',
  '...sss....',
  '...QPPP...',
  '...QPPP...',
  '...sPPP...',
  '...PPPP...',
  '...TTTT...',
  '...TTTT...',
];
// Three-quarter views (facing right, mirrored for left): diagonal running.
const TORSO_DSIDE = [
  '...hhhh...',
  '..hhhhhh..',
  '..hhssss..',
  '..hsssss..',
  '...ssss...',
  '..QPPPPQ..',
  '..QPPPPPs.',
  '.sPPPPPPs.',
  '..PPPPPP..',
  '..TTTTTT..',
  '..TTTTTT..',
];
const TORSO_USIDE = [
  '...hhhh...',
  '..hhhhhh..',
  '..hhhhhh..',
  '..hhhhhs..',
  '...ssss...',
  '..QPPPPQ..',
  '.sQPNNPQ..',
  '.sPPNNPP..',
  '..PPPPPP..',
  '..TTTTTT..',
  '..TTTTTT..',
];
const LEGS_DIAG = [
  ['...ss.ss..', '...kk.kk..', '...kk.kk..', '...bb.bbb.', '..........'],
  ['..ss...ss.', '..kk...kk.', '.kk....kk.', '.bb.....bb', '..........'],
  ['...ss.ss..', '...kkkk...', '...kk.kk..', '..bb..bb..', '..........'],
  ['..ss...ss.', '..kk...kk.', '..kk...kk.', 'bb....bb..', '..........'],
];
// Legs (rows 11-15). Frames: 0 stand, 1 stride A, 2 passing, 3 stride B.
const LEGS_FRONT = [
  ['..ss..ss..', '..kk..kk..', '..kk..kk..', '..bb..bb..', '..........'],
  ['..ss..ss..', '..kk..kk..', '..kk..bb..', '..bb......', '..........'],
  ['..ss..ss..', '..kk..kk..', '..kk..kk..', '..bb..bb..', '..........'],
  ['..ss..ss..', '..kk..kk..', '..bb..kk..', '......bb..', '..........'],
];
const LEGS_SIDE = [
  ['....ss....', '....kk....', '....kk....', '....bbb...', '..........'],
  ['...s..s...', '..kk..kk..', '.kk....kk.', '.b......bb', '..........'],
  ['....ss....', '....kkk...', '....k.kk..', '...bb..b..', '..........'],
  ['...s..s...', '..kk..kk..', '.kk....kk.', 'bb......b.', '..........'],
];
const SLIDE = [
  '................',
  '................',
  '..hh............',
  '.hhss...........',
  '.hsssQPPP.......',
  '..ss.PPPPTTkkkb.',
  '.....PPPPTTkkkbb',
  '................',
];
const LYING = [
  '................',
  '................',
  '................',
  '.hh.sPPPPTTkkkb.',
  'hhss.PPPPTTkkkb.',
  '................',
  '................',
  '................',
];
const DIVE = [
  '................',
  '................',
  '..........hhh...',
  'bkkTTPPPPPPhss.g',
  'bkkTTPPPPPP.ssgg',
  '................',
  '................',
  '................',
];
const CELEBRATE = [
  [
    's..hhhh..s',
    's.hhhhhh.s',
    's.hssssh.s',
    'Q.ssssss.Q',
    'Q..ssss..Q',
    'QQPPPPPPQQ',
    '..PPPPPP..',
    '..PPPPPP..',
    '..PPPPPP..',
    '..TTTTTT..',
    '..TTTTTT..',
    ...LEGS_FRONT[0]!,
  ],
  [
    '...hhhh...',
    's.hhhhhh.s',
    's.hssssh.s',
    'Q.ssssss.Q',
    'Q..ssss..Q',
    'QQPPPPPPQQ',
    '..PPPPPP..',
    '..PPPPPP..',
    '..PPPPPP..',
    '..TTTTTT..',
    '..TTTTTT..',
    '..ss..ss..', '..kk..kk..', '..bb..bb..', '..........', '..........',
  ],
];

export interface Palette {
  hair: number; skin: number; shirt: number; trim: number; shorts: number; socks: number; boots: number; gloves: number;
}

/** Upright frame: 10×16 grid padded to 12×18 for the outline. */
export const FRAME_W = 12;
export const FRAME_H = 18;
/** Lying frames: 16×8 padded to 18×10. */
export const WIDE_W = 18;
export const WIDE_H = 10;

const UPRIGHT: FrameKey[] = ['down0', 'down1', 'down2', 'down3', 'up0', 'up1', 'up2', 'up3', 'side0', 'side1', 'side2', 'side3', 'dside0', 'dside1', 'dside2', 'dside3', 'uside0', 'uside1', 'uside2', 'uside3', 'celebrate0', 'celebrate1'];
const WIDE: FrameKey[] = ['slide', 'lying', 'dive'];

function gridFor(k: FrameKey): string[] {
  if (k === 'slide') return SLIDE;
  if (k === 'lying') return LYING;
  if (k === 'dive') return DIVE;
  if (k === 'celebrate0') return CELEBRATE[0]!;
  if (k === 'celebrate1') return CELEBRATE[1]!;
  const f = Number(k.slice(-1));
  if (k.startsWith('dside')) return [...TORSO_DSIDE, ...LEGS_DIAG[f]!];
  if (k.startsWith('uside')) return [...TORSO_USIDE, ...LEGS_DIAG[f]!];
  if (k.startsWith('down')) return [...TORSO_DOWN, ...LEGS_FRONT[f]!];
  if (k.startsWith('up')) return [...TORSO_UP, ...LEGS_FRONT[f]!];
  return [...TORSO_SIDE, ...LEGS_SIDE[f]!];
}

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

function colorFor(ch: string, p: Palette): number | null {
  switch (ch) {
    case 'h': return p.hair;
    case 's': return p.skin;
    case 'P': return p.shirt;
    case 'Q': case 'N': return p.trim;
    case 'T': return p.shorts;
    case 'k': return p.socks;
    case 'b': return p.boots;
    case 'g': return p.gloves;
    default: return null;
  }
}

/** Paint one grid at (ox, oy) inside ctx with a 1px outline. */
function paint(ctx: CanvasRenderingContext2D, grid: string[], ox: number, oy: number, pal: Palette): void {
  const rows = grid.length;
  const cols = grid[0]!.length;
  const solid = (x: number, y: number) => y >= 0 && y < rows && x >= 0 && x < cols && grid[y]![x] !== '.';
  ctx.fillStyle = 'rgba(12,16,24,0.9)';
  for (let y = -1; y <= rows; y++) {
    for (let x = -1; x <= cols; x++) {
      if (solid(x, y)) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) ctx.fillRect(ox + 1 + x, oy + 1 + y, 1, 1);
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = colorFor(grid[y]![x]!, pal);
      if (c === null) continue;
      ctx.fillStyle = hex(c);
      ctx.fillRect(ox + 1 + x, oy + 1 + y, 1, 1);
    }
  }
}

/** Build every frame for one player palette as textures sharing one canvas source. */
export function buildPlayerFrames(pal: Palette): { frames: Record<FrameKey, Texture>; destroy: () => void } {
  const canvas = document.createElement('canvas');
  canvas.width = UPRIGHT.length * FRAME_W;
  canvas.height = FRAME_H + WIDE_H;
  const ctx = canvas.getContext('2d')!;
  UPRIGHT.forEach((k, i) => paint(ctx, gridFor(k), i * FRAME_W, 0, pal));
  WIDE.forEach((k, i) => paint(ctx, gridFor(k), i * WIDE_W, FRAME_H, pal));
  const base = Texture.from(canvas);
  base.source.scaleMode = 'nearest';
  const frames = {} as Record<FrameKey, Texture>;
  UPRIGHT.forEach((k, i) => { frames[k] = new Texture({ source: base.source, frame: new Rectangle(i * FRAME_W, 0, FRAME_W, FRAME_H) }); });
  WIDE.forEach((k, i) => { frames[k] = new Texture({ source: base.source, frame: new Rectangle(i * WIDE_W, FRAME_H, WIDE_W, WIDE_H) }); });
  return {
    frames,
    destroy: () => { for (const t of Object.values(frames)) t.destroy(); base.destroy(true); },
  };
}

const SKINS = [0xf1c79a, 0xe0ac69, 0xc68642, 0x8d5524, 0xf6d5b8];
const HAIRS = [0x2b1d0e, 0x5a3a1a, 0xd8b04a, 0x111111, 0x9c4a1a, 0x6b4a2a];

/** Deterministic skin/hair per player id (FNV-1a). */
export function lookFor(id: string): { skin: number; hair: number } {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return { skin: SKINS[h % SKINS.length]!, hair: HAIRS[(h >>> 8) % HAIRS.length]! };
}

/** Crowd texture: rows of fans on dark terraces, tiled across the stands. `fill` 0..1 = attendance. */
export function buildCrowdTexture(seed = 7, fill = 0.7): Texture {
  const w = 128;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  let r = seed >>> 0;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  const shirts = ['#d63b3b', '#f2f2f2', '#3b6fd6', '#f2c230', '#2e9e4f', '#d66a2e', '#8a3bd6', '#222222'];
  for (let y = 0; y < h; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? '#3a3f4a' : '#323641';
    ctx.fillRect(0, y, w, 4);
    for (let x = 0; x < w; x += 2) {
      if (rnd() > fill) continue; // empty seat (attendance)
      const skin = SKINS[Math.floor(rnd() * SKINS.length)]!;
      ctx.fillStyle = shirts[Math.floor(rnd() * shirts.length)]!;
      ctx.fillRect(x, y + 2, 2, 2);
      ctx.fillStyle = hex(skin);
      ctx.fillRect(x, y + 1, 1, 1);
      ctx.fillStyle = hex(HAIRS[Math.floor(rnd() * HAIRS.length)]!);
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const t = Texture.from(canvas);
  t.source.scaleMode = 'nearest';
  t.source.addressMode = 'repeat';
  return t;
}
