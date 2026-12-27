/**
 * PixiJS 8 renderer for the arcade match (ADR-034). Classic 16-bit overhead
 * football look: positions are top-down, figures are upright pixel sprites
 * seen from a high 3/4 camera, ball height lifts the ball off its shadow,
 * goals are drawn in perspective and the pitch is ringed by boards and stands.
 *
 * Pitch drawn vertically: engine x (length) → screen y, engine y (width) → screen x.
 * View A (flip=false): screen = (y, L - x)  → home attacks UP in the 1st half.
 * View B (flip=true):  screen = (W - y, x)  → away attacks UP in the 1st half.
 * The static scenery is point-symmetric in screen space, so flipping only
 * changes entity transforms. input.ts must use the same `flip`.
 *
 * Rendering is interpolated between the last two engine ticks (`capture()`
 * before each step, `render(state, alpha)`), so motion is smooth on any
 * display refresh rate.
 */
import { Application, Color, Container, Graphics, Sprite, Text, TilingSprite, type Texture } from 'pixi.js';
import type { ArcadePlayer, ArcadeState } from '@smt/shared/sim/arcade/index';
import { PITCH_LENGTH as L, PITCH_WIDTH as W, GOAL_WIDTH, GOAL_DEPTH, GOAL_HEIGHT, BOX_DEPTH, SIX_DEPTH, attackGoalX } from '@smt/shared/sim/arcade/index';
import { buildCrowdTexture, buildPlayerFrames, lookFor, type Facing, type FrameKey } from './sprites';
import { buildPitchTexture, mowingFor, MOWING_PATTERNS, PITCH_MPP, type MowingPattern } from './pitch-texture';

const GOAL_Y = W / 2;
const POST_LO = GOAL_Y - GOAL_WIDTH / 2;
const POST_HI = GOAL_Y + GOAL_WIDTH / 2;
/** Metres per sprite pixel (figures are drawn bigger than life so they read). */
const PX = 0.17;
/** Screen-up offset per metre of height (3/4 camera). */
const ZK = 0.9;
const BALL_R = 0.26;
/** Metres the camera frames ahead of the team in possession. */
const CAMERA_LEAD = 7;
// Scenery (metres beyond the lines)
const SIDE_GRASS = 4;
const END_GRASS = 5;
const BOARD = 1.1;
const STAND = 18;
const CAM_SIDE = SIDE_GRASS + BOARD + 5;
const CAM_END = END_GRASS + BOARD + 6;


const LINE = 0xf4f4ee;

/** Which view the human sees: away-controlled matches are rotated 180°. */
export const viewFlipFor = (humanSide: 'home' | 'away' | null): boolean => humanSide === 'away';

const num = (css: string): number => new Color(css).toNumber();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface PlayerSprite {
  id: string;
  sprite: Sprite;
  shadow: Graphics;
  frames: Record<FrameKey, Texture>;
  destroy: () => void;
  phase: number;
}

export class ArcadeRenderer {
  private app: Application | null = null;
  private world = new Container();
  private layer = new Container();
  private marker = new Container();
  private mini = new Container();
  private miniDots: Graphics[] = [];
  private miniBall = new Graphics();
  private miniCtl = new Graphics();
  private miniBg = new Graphics();
  private sprites: PlayerSprite[] = [];
  private ball = new Graphics();
  private ballShadow = new Graphics();
  private ring = new Graphics();
  /** Pass receiver preview: ring at the feet + edge arrow when off-screen. */
  private recvRing = new Graphics();
  private recvArrow = new Graphics();
  private recvTag = new Graphics();
  private arrow = new Graphics();
  private label: Text | null = null;
  private labelFor: string | null = null;
  private cam = { x: W / 2, y: L / 2, init: false };
  private ppm = 20;
  private lastT = 0;
  private miniScale = 1;
  private crowd: Texture | null = null;
  private ro: ResizeObserver | null = null;
  private ready = false;
  // Interpolation: positions at the previous engine tick.
  private prevTick = -1;
  private prev: number[] = [];

  constructor(private flip = false, ambience?: { crowd: number; pitch: number; mowing?: string }, homeClubId = '') {
    this.crowdFill = Math.max(0.03, Math.min(1, ambience?.crowd ?? 0.7));
    this.wear = Math.max(0, Math.min(1, 1 - (ambience?.pitch ?? 0.8)));
    const m = ambience?.mowing as MowingPattern | undefined;
    this.mowing = m && MOWING_PATTERNS.includes(m) ? m : mowingFor(homeClubId);
    this.surfaceSeed = homeClubId.length * 7919 + 13;
  }

  private mowing: MowingPattern;
  private surfaceSeed: number;
  private surface: Texture | null = null;

  /** Stands fill (attendance) and pitch wear (1 − surface quality), 0..1. */
  private crowdFill: number;
  private wear: number;

  /** Turn the view 180° (scenery is point-symmetric, so only entity transforms change). */
  setFlip(f: boolean): void {
    if (f !== this.flip) { this.flip = f; this.cam.init = false; this.prevTick = -1; }
  }

  /** World (engine metres) → screen-space metres. */
  private px(x: number, y: number): number { return this.flip ? W - y : y; }
  private py(x: number, _y: number): number { return this.flip ? x : L - x; }

  async init(container: HTMLElement): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: container,
      antialias: false,
      background: 0x262a33,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      autoStart: false, // we drive rendering from render()
    });
    app.ticker.stop();
    container.appendChild(app.canvas);
    app.canvas.style.touchAction = 'none';
    app.canvas.style.imageRendering = 'pixelated';
    this.app = app;
    this.crowd = buildCrowdTexture(7, this.crowdFill);
    this.layer.sortableChildren = true;
    this.world.addChild(this.drawScenery(), this.drawPitch(), this.layer);
    this.drawGoals();
    this.ballShadow.ellipse(0, 0, BALL_R * 1.1, BALL_R * 0.6).fill({ color: 0x000000, alpha: 0.35 });
    this.ball.circle(0, 0, BALL_R).fill(0xffffff).stroke({ width: 0.06, color: 0x1a1a1a });
    this.ball.rect(-0.08, -0.08, 0.12, 0.12).fill(0x1a1a1a);
    this.ball.rect(0.06, 0.04, 0.08, 0.08).fill(0x1a1a1a);
    this.layer.addChild(this.ballShadow, this.ball);
    this.ring.ellipse(0, 0, 1, 0.55).stroke({ width: 0.12, color: 0xfacc15 });
    this.arrow.poly([-6, 0, 6, 0, 0, 9]).fill(0xfacc15).stroke({ width: 1.5, color: 0x000000 });
    this.label = new Text({ text: '', style: { fontFamily: 'ui-monospace, monospace', fontSize: 12, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } } });
    this.label.anchor.set(0.5, 0);
    this.marker.addChild(this.arrow, this.label);
    this.marker.visible = false;
    this.ring.visible = false;
    this.layer.addChild(this.ring);
    this.recvRing.ellipse(0, 0, 1, 0.55).fill({ color: 0x38bdf8, alpha: 0.25 }).stroke({ width: 0.2, color: 0x38bdf8 });
    this.recvRing.visible = false;
    this.recvTag.poly([-0.45, -4.3, 0.45, -4.3, 0, -3.6]).fill(0x38bdf8).stroke({ width: 0.08, color: 0x0b1320 });
    this.recvTag.visible = false;
    this.layer.addChild(this.recvRing, this.recvTag);
    this.recvArrow.poly([0, -11, 9, 7, -9, 7]).fill(0x38bdf8).stroke({ width: 2, color: 0x0b1320 });
    this.recvArrow.visible = false;
    app.stage.addChild(this.world, this.marker, this.recvArrow, this.mini);
    this.mini.addChild(this.miniBg);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(container);
    this.layout();
    this.ready = true;
  }

  private layout(): void {
    if (!this.app) return;
    this.app.resize(); // container size changed (e.g. fullscreen) without a window resize
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // ~34 m along the direction of play, ≥ ~30 m across: close, readable framing
    // on landscape desktops and portrait phones alike.
    // Wide enough to see passing options: ~44 m along play, ≥ ~38 m across.
    this.ppm = Math.max(4, Math.min(h / 44, w / 38));
    this.world.scale.set(this.ppm);
    const mw = w < 500 ? 62 : 80;
    this.miniScale = mw / W;
    this.mini.position.set(w - mw - 8, 8);
    this.drawMiniBg();
  }

  private framesFor(state: ArcadeState, p: ArcadePlayer): { frames: Record<FrameKey, Texture>; destroy: () => void; shirt: number } {
    const team = state.config[p.side];
    const gk = p.index === 0;
    const shirt = gk ? (p.side === 'home' ? 0x22a34a : 0xf08a1c) : num(team.kitPrimary);
    const trim = gk ? 0x111827 : num(team.kitSecondary);
    const look = lookFor(p.id);
    const built = buildPlayerFrames({
      hair: look.hair, skin: look.skin, shirt, trim, shorts: gk ? 0x1f2937 : trim, socks: shirt, boots: 0x111111, gloves: 0xfde047,
    });
    return { ...built, shirt };
  }

  private buildSprites(state: ArcadeState): void {
    for (const p of state.players) {
      const { frames, destroy, shirt } = this.framesFor(state, p);
      const sprite = new Sprite(frames.down0);
      sprite.anchor.set(0.5, 0.94);
      sprite.scale.set(PX);
      const shadow = new Graphics().ellipse(0.12, 0.05, 0.55, 0.26).fill({ color: 0x000000, alpha: 0.3 });
      this.layer.addChild(shadow, sprite);
      this.sprites.push({ id: p.id, sprite, shadow, frames, destroy, phase: (p.index * 0.37) % 1 });
      const dot = new Graphics().circle(0, 0, 1.6).fill(shirt).stroke({ width: 0.6, color: 0x000000, alpha: 0.7 });
      this.miniDots.push(dot);
      this.mini.addChild(dot);
    }
    this.mini.addChild(this.miniCtl, this.miniBall);
    this.miniBall.circle(0, 0, 1.4).fill(0xffffff);
    this.miniCtl.circle(0, 0, 3.4).stroke({ width: 0.9, color: 0xfacc15 });
  }

  private drawMiniBg(): void {
    const s = this.miniScale;
    this.miniBg.clear().rect(0, 0, W * s, L * s).fill({ color: 0x14532d, alpha: 0.72 }).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
    this.miniBg.moveTo(0, (L / 2) * s).lineTo(W * s, (L / 2) * s).stroke({ width: 1, color: 0xffffff, alpha: 0.5 });
    this.miniBg.circle((W / 2) * s, (L / 2) * s, 9.15 * s).stroke({ width: 1, color: 0xffffff, alpha: 0.4 });
  }

  /** Remember current positions; call right before each engine step. */
  capture(state: ArcadeState): void {
    const a = this.prev;
    let o = 0;
    for (const p of state.players) { a[o++] = p.x; a[o++] = p.y; }
    a[o++] = state.ball.x; a[o++] = state.ball.y; a[o++] = state.ball.z;
    this.prevTick = state.tick;
  }

  /** Draw `state`; `alpha` (0..1) blends from the captured previous tick. */
  render(state: ArcadeState, alpha = 1, receiverId: string | null = null, controlledId?: string | null): void {
    if (!this.ready || !this.app) return;
    if (this.sprites.length === 0) this.buildSprites(state);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000 || 0.016);
    this.lastT = now;
    const interp = this.prevTick >= 0 && state.tick === this.prevTick + 1;
    const a = this.prev;
    // Interpolated engine coords (teleports > 3 m are not smoothed).
    const ip = (cur: number, pi: number) => {
      if (!interp) return cur;
      const pv = a[pi]!;
      return Math.abs(cur - pv) > 3 ? cur : lerp(pv, cur, alpha);
    };
    const n = state.players.length;
    const b = state.ball;
    const ballX = ip(b.x, n * 2);
    const ballY = ip(b.y, n * 2 + 1);
    const ballZ = ip(b.z, n * 2 + 2);

    // Camera: follow the ball with look-ahead, smoothed, clamped to the scenery.
    const bx = this.px(ballX, ballY);
    const by = this.py(ballX, ballY);
    const lax = this.px(ballX + b.vx * 0.3, ballY + b.vy * 0.3) - bx;
    const lay = this.py(ballX + b.vx * 0.3, ballY + b.vy * 0.3) - by;
    const lm = Math.hypot(lax, lay);
    const k = lm > 7 ? 7 / lm : 1;
    const tx = bx + lax * k;
    // Lead the play: frame more of the pitch ahead of the team on the ball.
    const owner = b.owner ? state.players.find((p) => p.id === b.owner) : undefined;
    let lead = 0;
    if (owner) {
      const gx = attackGoalX(state, owner.side);
      lead = Math.sign(this.py(gx, GOAL_Y) - by) * CAMERA_LEAD;
    }
    const ty = by + lay * k - 1.2 + lead; // aim slightly above the ball: figures extend upward
    const sw = this.app.screen.width / this.ppm;
    const sh = this.app.screen.height / this.ppm;
    const clampAxis = (c: number, half: number, lo: number, hi: number) =>
      half * 2 >= hi - lo ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, c));
    const cx = clampAxis(tx, sw / 2, -CAM_SIDE, W + CAM_SIDE);
    const cy = clampAxis(ty, sh / 2, -CAM_END, L + CAM_END);
    if (!this.cam.init) { this.cam.x = cx; this.cam.y = cy; this.cam.init = true; }
    else {
      const ca = 1 - Math.exp(-dt * 4.5);
      this.cam.x += (cx - this.cam.x) * ca;
      this.cam.y += (cy - this.cam.y) * ca;
    }
    this.world.position.set(Math.round(this.app.screen.width / 2 - this.cam.x * this.ppm), Math.round(this.app.screen.height / 2 - this.cam.y * this.ppm));

    // Players
    const t = now / 1000;
    for (let i = 0; i < n; i++) {
      const p = state.players[i]!;
      const s = this.sprites[i]!;
      if (s.id !== p.id) {
        // Substitution: new face on the same slot.
        const f = this.framesFor(state, p);
        s.sprite.texture = f.frames.down0;
        s.destroy();
        s.frames = f.frames;
        s.destroy = f.destroy;
        s.id = p.id;
      }
      s.sprite.visible = s.shadow.visible = !p.sentOff;
      if (p.sentOff) continue;
      const wx = ip(p.x, i * 2);
      const wy = ip(p.y, i * 2 + 1);
      const x = this.px(wx, wy);
      const y = this.py(wx, wy);
      const speed = Math.hypot(p.vx, p.vy);
      const lying = p.action === 'slide' || p.action === 'dive' || p.action === 'down';
      const dirx = lying ? p.ax || p.fx : p.fx;
      const diry = lying ? p.ay || p.fy : p.fy;
      const sx = this.flip ? -diry : diry; // facing in screen space
      const sy = this.flip ? dirx : -dirx;
      let frame: FrameKey;
      let mirror = false;
      let rot = 0;
      if (lying) {
        frame = p.action === 'slide' ? 'slide' : p.action === 'dive' ? 'dive' : 'lying';
        mirror = sx < 0;
        const ang = mirror ? Math.atan2(-sy, -sx) : Math.atan2(sy, sx);
        // Keep lying figures mostly horizontal; tilt a little toward the direction.
        rot = Math.max(-0.6, Math.min(0.6, ang));
        s.sprite.anchor.set(0.5, 0.7);
      } else {
        s.sprite.anchor.set(0.5, 0.94);
        if (p.action === 'celebrate') {
          frame = Math.sin(t * 10 + i) > 0 ? 'celebrate0' : 'celebrate1';
        } else {
          let facing: Facing;
          // 8 directions: pure side / up / down, and three-quarter diagonals.
          const ax = Math.abs(sx);
          const ay = Math.abs(sy);
          if (ay < ax * 0.41) { facing = 'side'; mirror = sx < 0; }
          else if (ax < ay * 0.41) facing = sy < 0 ? 'up' : 'down';
          else { facing = sy < 0 ? 'uside' : 'dside'; mirror = sx < 0; }
          s.phase += speed * dt * 1.15;
          const f = speed < 0.5 ? 0 : (Math.floor(s.phase * 2) & 3) as 0 | 1 | 2 | 3;
          frame = `${facing}${f}` as FrameKey;
        }
      }
      const tex = s.frames[frame];
      if (s.sprite.texture !== tex) s.sprite.texture = tex;
      s.sprite.scale.set(mirror ? -PX : PX, PX);
      s.sprite.rotation = rot;
      const hop = p.action === 'celebrate' ? Math.abs(Math.sin(t * 9 + i)) * 0.35 : 0;
      s.sprite.position.set(x, y - hop);
      s.shadow.position.set(x, y);
      s.sprite.zIndex = y;
      s.shadow.zIndex = y - 0.6;
    }

    // Ball: height lifts the sprite off its shadow; the shadow shrinks as it rises.
    this.ballShadow.position.set(bx + ballZ * 0.15, by);
    this.ballShadow.scale.set(Math.max(0.45, 1 - ballZ * 0.07));
    this.ballShadow.alpha = Math.max(0.3, 1 - ballZ * 0.1);
    this.ball.position.set(bx, by - BALL_R - ballZ * ZK);
    this.ball.scale.set(1 + ballZ * 0.05);
    this.ball.rotation = Math.round((ballX + ballY) * 2) * (Math.PI / 2);
    this.ball.zIndex = by + 0.05 + (ballZ > GOAL_HEIGHT ? 500 : 0);
    this.ballShadow.zIndex = by - 0.65;

    // Controlled player: ring at the feet (world), arrow + name above (screen).
    const cid = controlledId !== undefined ? controlledId : state.ctl[state.config.humanSide === 'away' ? 'away' : 'home'].id;
    const ctl = cid ? state.players.find((p) => p.id === cid) : undefined;
    const ci = ctl ? state.players.indexOf(ctl) : -1;
    const show = !!ctl && !ctl.sentOff;
    this.marker.visible = this.ring.visible = show;
    if (ctl && show) {
      const wx = ip(ctl.x, ci * 2);
      const wy = ip(ctl.y, ci * 2 + 1);
      const x = this.px(wx, wy);
      const y = this.py(wx, wy);
      this.ring.position.set(x, y);
      this.ring.scale.set(0.8 * (1 + Math.sin(t * 6) * 0.06));
      this.ring.zIndex = y - 0.7;
      if (this.labelFor !== ctl.id && this.label) {
        this.label.text = `${ctl.number} ${ctl.name.split(' ').slice(-1)[0] ?? ''}`;
        this.labelFor = ctl.id;
      }
      const sx = this.world.position.x + x * this.ppm;
      const sy = this.world.position.y + y * this.ppm;
      this.arrow.position.set(sx, sy - this.ppm * 2.9 - 10 + Math.sin(t * 7) * 2);
      this.label?.position.set(sx, sy + this.ppm * 0.45);
    }

    // Pass receiver preview (who a pass would go to right now).
    const ri = receiverId ? state.players.findIndex((p) => p.id === receiverId) : -1;
    this.recvRing.visible = this.recvArrow.visible = this.recvTag.visible = false;
    if (ri >= 0) {
      const rp = state.players[ri]!;
      const x = this.px(ip(rp.x, ri * 2), ip(rp.y, ri * 2 + 1));
      const y = this.py(ip(rp.x, ri * 2), ip(rp.y, ri * 2 + 1));
      this.recvRing.visible = true;
      this.recvRing.position.set(x, y);
      this.recvRing.scale.set(0.85 + Math.sin(t * 8) * 0.05);
      this.recvRing.zIndex = y - 0.7;
      this.recvTag.visible = true;
      this.recvTag.position.set(x, y + Math.sin(t * 7) * 0.15);
      this.recvTag.zIndex = 10_000; // always above heads
      // Off-screen: arrow on the screen edge pointing at the receiver.
      const sx = this.world.position.x + x * this.ppm;
      const sy = this.world.position.y + y * this.ppm;
      const W2 = this.app.screen.width;
      const H2 = this.app.screen.height;
      if (sx < 0 || sy < 0 || sx > W2 || sy > H2) {
        const cx2 = W2 / 2;
        const cy2 = H2 / 2;
        const dx = sx - cx2;
        const dy = sy - cy2;
        const f = Math.min((cx2 - 24) / Math.max(1, Math.abs(dx)), (cy2 - 24) / Math.max(1, Math.abs(dy)));
        this.recvArrow.visible = true;
        this.recvArrow.position.set(cx2 + dx * f, cy2 + dy * f);
        this.recvArrow.rotation = Math.atan2(dy, dx) + Math.PI / 2;
      }
    }

    // Minimap
    const ms = this.miniScale;
    for (let i = 0; i < n; i++) {
      const p = state.players[i]!;
      const d = this.miniDots[i]!;
      d.visible = !p.sentOff;
      d.position.set(this.px(p.x, p.y) * ms, this.py(p.x, p.y) * ms);
    }
    this.miniBall.position.set(bx * ms, by * ms);
    this.miniCtl.visible = show;
    if (ctl) this.miniCtl.position.set(this.px(ctl.x, ctl.y) * ms, this.py(ctl.x, ctl.y) * ms);

    this.app.render();
  }

  destroy(): void {
    this.ready = false;
    this.ro?.disconnect();
    this.ro = null;
    for (const s of this.sprites) s.destroy();
    this.sprites = [];
    this.miniDots = [];
    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }
    this.crowd?.destroy(true);
    this.crowd = null;
    this.surface?.destroy(true);
    this.surface = null;
  }

  // ── Static scenery (screen-space metres; identical for both flips) ─────────

  private drawScenery(): Container {
    const c = new Container();
    const g = new Graphics();
    // Running track / surround, then grass apron with mowing stripes.
    const x0 = -SIDE_GRASS - BOARD - STAND;
    const y0 = -END_GRASS - BOARD - STAND;
    g.rect(x0, y0, W - 2 * x0, L - 2 * y0).fill(0x262a33);
    // Grass: baked pixel surface (mowing pattern + wear), see pitch-texture.ts.
    this.surface = buildPitchTexture({ width: W, length: L, sideApron: SIDE_GRASS, endApron: END_GRASS, wear: this.wear, pattern: this.mowing, seed: this.surfaceSeed });
    const turf = new Sprite(this.surface);
    turf.position.set(-SIDE_GRASS, -END_GRASS);
    turf.scale.set(PITCH_MPP);
    c.addChild(g, turf);
    // Stands with crowd (tiled pixel texture), four sides.
    if (this.crowd) {
      const tile = (x: number, y: number, w: number, h: number) => {
        const ts = new TilingSprite({ texture: this.crowd!, width: w / PX, height: h / PX });
        ts.position.set(x, y);
        ts.scale.set(PX);
        c.addChild(ts);
      };
      tile(x0, y0, W - 2 * x0, STAND);
      tile(x0, L + END_GRASS + BOARD, W - 2 * x0, STAND);
      tile(x0, -END_GRASS - BOARD, STAND, L + 2 * (END_GRASS + BOARD));
      tile(W + SIDE_GRASS + BOARD, -END_GRASS - BOARD, STAND, L + 2 * (END_GRASS + BOARD));
    }
    // Advertising boards (original fictitious sponsors).
    const SPONSORS = ['CASCADA FC', 'TOTAL SOCCER', 'LIGA ARCADE', 'GOL!', 'MANAGER 26', 'CANTERA'];
    const COLORS = [0xd62828, 0x1d4ed8, 0xf2c230, 0x111827, 0x16a34a, 0xf4f4ee];
    const boards = new Graphics();
    c.addChild(boards);
    const panel = 7;
    const strip = (horizontal: boolean, fixed: number, from: number, to: number, seed: number) => {
      let i = seed;
      for (let v = from; v < to; v += panel, i++) {
        const len = Math.min(panel - 0.15, to - v);
        const col = COLORS[i % COLORS.length]!;
        const fg = col === 0xf4f4ee || col === 0xf2c230 ? 0x111827 : 0xffffff;
        if (horizontal) boards.rect(v, fixed, len, BOARD).fill(col);
        else boards.rect(fixed, v, BOARD, len).fill(col);
        const txt = new Text({ text: SPONSORS[i % SPONSORS.length]!, style: { fontFamily: 'ui-monospace, monospace', fontSize: 40, fontWeight: '900', fill: fg } });
        txt.anchor.set(0.5);
        const sc = Math.min((BOARD * 0.72) / 40, (len * 0.85) / Math.max(1, txt.width));
        txt.scale.set(sc);
        if (horizontal) txt.position.set(v + len / 2, fixed + BOARD / 2);
        else { txt.position.set(fixed + BOARD / 2, v + len / 2); txt.rotation = fixed < 0 ? -Math.PI / 2 : Math.PI / 2; }
        c.addChild(txt);
      }
    };
    strip(true, -END_GRASS - BOARD, -SIDE_GRASS, W + SIDE_GRASS, 0);
    strip(true, L + END_GRASS, -SIDE_GRASS, W + SIDE_GRASS, 3);
    strip(false, -SIDE_GRASS - BOARD, -END_GRASS - BOARD, L + END_GRASS + BOARD, 1);
    strip(false, W + SIDE_GRASS, -END_GRASS - BOARD, L + END_GRASS + BOARD, 4);
    // Corner flags.
    for (const [fx, fy] of [[0, 0], [W, 0], [0, L], [W, L]] as const) {
      boards.rect(fx - 0.04, fy - 1.6, 0.08, 1.6).fill(0xeeeeee);
      boards.poly([fx + 0.04, fy - 1.6, fx + 0.7, fy - 1.4, fx + 0.04, fy - 1.15]).fill(0xd62828);
    }
    return c;
  }

  private drawPitch(): Graphics {
    const g = new Graphics();
    const stroke = { width: 0.14, color: LINE, alpha: 1 - this.wear * 0.4 };
    const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 32) => {
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke(stroke);
    };
    g.rect(0, 0, W, L).stroke(stroke);
    g.moveTo(0, L / 2).lineTo(W, L / 2).stroke(stroke);
    arc(W / 2, L / 2, 9.15, 0, Math.PI * 2, 48);
    g.circle(W / 2, L / 2, 0.25).fill(LINE);
    const boxHalf = BOX_DEPTH + 3.65;
    const sixHalf = GOAL_WIDTH / 2 + SIX_DEPTH;
    g.rect(W / 2 - boxHalf, 0, boxHalf * 2, BOX_DEPTH).stroke(stroke);
    g.rect(W / 2 - boxHalf, L - BOX_DEPTH, boxHalf * 2, BOX_DEPTH).stroke(stroke);
    g.rect(W / 2 - sixHalf, 0, sixHalf * 2, SIX_DEPTH).stroke(stroke);
    g.rect(W / 2 - sixHalf, L - SIX_DEPTH, sixHalf * 2, SIX_DEPTH).stroke(stroke);
    g.circle(W / 2, 11, 0.22).fill(LINE);
    g.circle(W / 2, L - 11, 0.22).fill(LINE);
    const phi = Math.acos((BOX_DEPTH - 11) / 9.15);
    arc(W / 2, 11, 9.15, Math.PI / 2 - phi, Math.PI / 2 + phi);
    arc(W / 2, L - 11, 9.15, -Math.PI / 2 - phi, -Math.PI / 2 + phi);
    arc(0, 0, 1, 0, Math.PI / 2, 8);
    arc(W, 0, 1, Math.PI / 2, Math.PI, 8);
    arc(0, L, 1, -Math.PI / 2, 0, 8);
    arc(W, L, 1, Math.PI, Math.PI * 1.5, 8);
    return g;
  }

  /**
   * Goals in 3/4 perspective, depth-sorted with the players: the far (top)
   * goal's net sits behind everyone and its frame in front of the net; the
   * near (bottom) goal's frame covers players in front of it and its net
   * covers players inside it.
   */
  private drawGoals(): void {
    const H = GOAL_HEIGHT * ZK;
    const D = GOAL_DEPTH * 0.8;
    const net = { width: 0.05, color: 0xffffff, alpha: 0.55 };
    const post = { width: 0.16, color: 0xffffff };
    // Top goal (line at screen y = 0, net extends up).
    const topNet = new Graphics();
    topNet.rect(POST_LO, -D - H, GOAL_WIDTH, D + H).fill({ color: 0x1b2a1b, alpha: 0.35 });
    for (let x = POST_LO; x <= POST_HI + 0.01; x += 0.4) topNet.moveTo(x, -D - H).lineTo(x, -H * 0.05);
    for (let y = -D - H; y <= 0.01; y += 0.4) topNet.moveTo(POST_LO, y).lineTo(POST_HI, y);
    topNet.stroke(net);
    topNet.zIndex = -D;
    const topFrame = new Graphics();
    topFrame.moveTo(POST_LO, 0).lineTo(POST_LO, -H).lineTo(POST_HI, -H).lineTo(POST_HI, 0).stroke(post);
    topFrame.moveTo(POST_LO, -H).lineTo(POST_LO, -H - D).lineTo(POST_HI, -H - D).lineTo(POST_HI, -H).stroke({ width: 0.08, color: 0xdddddd });
    topFrame.zIndex = -0.01;
    // Bottom goal (line at screen y = L, net extends down toward the camera).
    const botFrame = new Graphics();
    botFrame.moveTo(POST_LO, L).lineTo(POST_LO, L - H).lineTo(POST_HI, L - H).lineTo(POST_HI, L).stroke(post);
    botFrame.zIndex = L + 0.01;
    const botNet = new Graphics();
    // Roof (crossbar → back bar) and back net (back bar → ground), drawn over players inside.
    botNet.poly([POST_LO, L - H, POST_HI, L - H, POST_HI, L + D - H * 0.85, POST_LO, L + D - H * 0.85]).fill({ color: 0xffffff, alpha: 0.12 });
    botNet.rect(POST_LO, L + D - H * 0.85, GOAL_WIDTH, H * 0.85).fill({ color: 0xffffff, alpha: 0.1 });
    for (let x = POST_LO; x <= POST_HI + 0.01; x += 0.4) botNet.moveTo(x, L - H).lineTo(x, L + D);
    for (let y = L - H; y <= L + D + 0.01; y += 0.4) botNet.moveTo(POST_LO, y).lineTo(POST_HI, y);
    botNet.stroke(net);
    botNet.moveTo(POST_LO, L + D - H * 0.85).lineTo(POST_HI, L + D - H * 0.85).stroke({ width: 0.08, color: 0xdddddd });
    botNet.zIndex = L + D;
    this.layer.addChild(topNet, topFrame, botFrame, botNet);
  }
}

export type { ArcadePlayer };
