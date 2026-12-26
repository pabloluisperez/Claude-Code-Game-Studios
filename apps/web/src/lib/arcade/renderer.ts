/**
 * PixiJS 8 renderer for the arcade match (ADR-034). Pure top-down, pitch drawn
 * vertically: engine x (length) → screen y, engine y (width) → screen x.
 *
 * View A (flip=false): screen = (y, L - x)  → home attacks UP in the 1st half.
 * View B (flip=true):  screen = (W - y, x)  → away attacks UP in the 1st half.
 * Both are pure rotations (no mirroring). input.ts must use the same `flip`.
 */
import { Application, Color, Container, Graphics, GraphicsContext, Text } from 'pixi.js';
import type { ArcadePlayer, ArcadeState, PlayerAction } from '@smt/shared/sim/arcade/index';
import { PITCH_LENGTH as L, PITCH_WIDTH as W, GOAL_WIDTH, GOAL_DEPTH, BOX_DEPTH, SIX_DEPTH } from '@smt/shared/sim/arcade/index';

const GOAL_Y = W / 2;
const POST_LO = GOAL_Y - GOAL_WIDTH / 2;
const POST_HI = GOAL_Y + GOAL_WIDTH / 2;
const MARGIN = 6; // grass drawn beyond the touchlines
const SCALE_UP = 1.9; // players are drawn bigger than life so they read well
const BALL_R = 0.32;

/** Which view the human sees: away-controlled matches are rotated 180°. */
export const viewFlipFor = (humanSide: 'home' | 'away' | null): boolean => humanSide === 'away';

type Pose = 'run0' | 'run1' | 'run2' | 'run3' | 'slide' | 'down' | 'dive' | 'celebrate';
const POSES: Pose[] = ['run0', 'run1', 'run2', 'run3', 'slide', 'down', 'dive', 'celebrate'];
const SKIN = 0xe9b88f;

function drawPose(pose: Pose, primary: number, secondary: number, glove: number): GraphicsContext {
  const c = new GraphicsContext();
  const legs = (fwdL: number, fwdR: number, len = 0.22) => {
    c.roundRect(-0.2, fwdL - len, 0.15, len * 2, 0.06).fill(secondary);
    c.roundRect(0.05, fwdR - len, 0.15, len * 2, 0.06).fill(secondary);
    c.circle(-0.125, fwdL - len, 0.075).fill(0x222222); // boots
    c.circle(0.125, fwdR - len, 0.075).fill(0x222222);
  };
  const torso = (rx = 0.38, ry = 0.24) => {
    // Shirt reads as the team colour from above: wide shoulders, dark outline
    // for contrast on grass, secondary-colour collar stripe.
    c.ellipse(0, 0, rx, ry).fill(primary);
    c.ellipse(0, 0, rx, ry).stroke({ width: 0.05, color: 0x0b1320, alpha: 0.85 });
    c.rect(-rx * 0.55, ry * 0.25, rx * 1.1, 0.05).fill(secondary);
  };
  switch (pose) {
    case 'run0': case 'run1': case 'run2': case 'run3': {
      const s = pose === 'run0' ? 0.2 : pose === 'run2' ? -0.2 : 0;
      legs(-s + 0.05, s + 0.05);
      torso();
      c.circle(-0.4, -s * 0.5, 0.075).fill(SKIN);
      c.circle(0.4, s * 0.5, 0.075).fill(SKIN);
      c.circle(0, -0.05, 0.12).fill(0x3a2a1e);
      break;
    }
    case 'slide':
      c.roundRect(-0.2, -0.95, 0.15, 0.7, 0.06).fill(secondary);
      c.roundRect(0.05, -0.95, 0.15, 0.7, 0.06).fill(secondary);
      c.circle(-0.125, -0.95, 0.08).fill(0x222222);
      c.circle(0.125, -0.95, 0.08).fill(0x222222);
      torso(0.32, 0.38);
      c.circle(0, 0.3, 0.12).fill(0x3a2a1e);
      break;
    case 'down':
      c.ellipse(0, 0, 0.55, 0.22).fill(primary);
      c.roundRect(0.4, -0.18, 0.5, 0.15, 0.06).fill(secondary);
      c.roundRect(0.4, 0.03, 0.5, 0.15, 0.06).fill(secondary);
      c.circle(-0.55, 0, 0.12).fill(0x3a2a1e);
      c.circle(-0.1, -0.3, 0.08).fill(SKIN);
      c.circle(0.1, 0.3, 0.08).fill(SKIN);
      break;
    case 'dive':
      c.roundRect(-0.15, 0.1, 0.12, 0.55, 0.05).fill(secondary);
      c.roundRect(0.03, 0.1, 0.12, 0.55, 0.05).fill(secondary);
      torso(0.28, 0.4);
      c.circle(-0.2, -0.7, 0.12).fill(glove);
      c.circle(0.2, -0.7, 0.12).fill(glove);
      c.circle(0, -0.38, 0.12).fill(0x3a2a1e);
      break;
    case 'celebrate':
      legs(0.05, 0.05);
      torso();
      c.circle(-0.55, -0.25, 0.1).fill(SKIN);
      c.circle(0.55, -0.25, 0.1).fill(SKIN);
      c.circle(0, -0.05, 0.12).fill(0x3a2a1e);
      break;
  }
  return c;
}

const num = (css: string): number => new Color(css).toNumber();
const poseOf = (a: PlayerAction, frame: number): Pose => (a === 'run' ? (`run${frame}` as Pose) : a);

export class ArcadeRenderer {
  private app: Application | null = null;
  private world = new Container();
  private playersLayer = new Container();
  private marker = new Container();
  private mini = new Container();
  private miniDots: Graphics[] = [];
  private miniBall = new Graphics();
  private miniCtl = new Graphics();
  private miniBg = new Graphics();
  private sprites: { box: Container; shadow: Graphics; body: Graphics; phase: number; pose: Pose | '' }[] = [];
  private ball = new Graphics();
  private ballShadow = new Graphics();
  private ring = new Graphics();
  private arrow = new Graphics();
  private label: Text | null = null;
  private labelFor: string | null = null;
  private cam = { x: W / 2, y: L / 2, init: false };
  private ppm = 20;
  private lastT = 0;
  private miniScale = 1;
  private contexts = new Map<string, Record<Pose, GraphicsContext>>();
  private ro: ResizeObserver | null = null;
  private ready = false;
  private el: HTMLElement | null = null;

  constructor(private flip = false) {}

  /** World (engine metres) → screen-space metres. */
  private px(x: number, y: number): number { return this.flip ? W - y : y; }
  private py(x: number, y: number): number { return this.flip ? x : L - x; }

  async init(container: HTMLElement): Promise<void> {
    this.el = container;
    const app = new Application();
    await app.init({
      resizeTo: container,
      antialias: true,
      background: 0x2f7d32,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      autoStart: false, // we drive rendering from render()
    });
    app.ticker.stop();
    container.appendChild(app.canvas);
    app.canvas.style.touchAction = 'none';
    this.app = app;
    this.playersLayer.sortableChildren = true;
    this.world.addChild(this.drawPitch(), this.playersLayer);
    this.ballShadow.ellipse(0, 0, BALL_R, BALL_R * 0.8).fill({ color: 0x000000, alpha: 0.4 });
    this.ball.circle(0, 0, BALL_R).fill(0xffffff).stroke({ width: 0.05, color: 0x222222 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.ball.circle(Math.cos(a) * BALL_R * 0.55, Math.sin(a) * BALL_R * 0.55, BALL_R * 0.2).fill(0x222222);
    }
    this.playersLayer.addChild(this.ballShadow, this.ball);
    this.ring.circle(0, 0, 1).stroke({ width: 0.14, color: 0xfacc15 });
    this.arrow.poly([-6, 0, 6, 0, 0, 10]).fill(0xfacc15).stroke({ width: 1, color: 0x000000 });
    this.label = new Text({ text: '', style: { fontFamily: 'system-ui, sans-serif', fontSize: 12, fontWeight: '700', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } } });
    this.label.anchor.set(0.5, 0);
    this.marker.addChild(this.ring, this.arrow, this.label);
    this.marker.visible = false;
    app.stage.addChild(this.world, this.marker, this.mini);
    this.buildMini();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(container);
    this.layout();
    this.ready = true;
  }

  private layout(): void {
    if (!this.app) return;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // Show ~34 m along the direction of play (screen height) and at least
    // ~30 m across, whichever is tighter — Sensible-like framing on both
    // landscape desktops and portrait phones.
    this.ppm = Math.max(4, Math.min(h / 34, w / 30));
    this.world.scale.set(this.ppm);
    const mw = w < 500 ? 62 : 80;
    this.miniScale = mw / W;
    this.mini.position.set(w - mw - 8, 8);
    this.drawMiniBg();
  }

  private ctxFor(primary: string, secondary: string, gk: boolean): Record<Pose, GraphicsContext> {
    const key = `${primary}|${secondary}|${gk}`;
    let r = this.contexts.get(key);
    if (!r) {
      r = {} as Record<Pose, GraphicsContext>;
      for (const p of POSES) r[p] = drawPose(p, num(primary), num(secondary), gk ? 0xfde047 : SKIN);
      this.contexts.set(key, r);
    }
    return r;
  }

  private buildSprites(state: ArcadeState): void {
    for (const p of state.players) {
      const team = state.config[p.side];
      const gk = p.role === 'GK';
      const primary = gk ? (p.side === 'home' ? '#16a34a' : '#f97316') : team.kitPrimary;
      const secondary = gk ? '#111827' : team.kitSecondary;
      const ctxs = this.ctxFor(primary, secondary, gk);
      const box = new Container();
      const shadow = new Graphics().ellipse(0.05, 0.08, 0.5 * SCALE_UP * 0.6, 0.35 * SCALE_UP * 0.6).fill({ color: 0x000000, alpha: 0.28 });
      const body = new Graphics(ctxs.run1);
      body.scale.set(SCALE_UP);
      box.addChild(body);
      this.playersLayer.addChild(shadow, box);
      this.sprites.push({ box, shadow, body, phase: 0, pose: '' });
      (box as Container & { _ctxs?: Record<Pose, GraphicsContext> })._ctxs = ctxs;
      const dot = new Graphics().circle(0, 0, 1.6).fill(gk ? num(primary) : num(team.kitPrimary)).stroke({ width: 0.6, color: 0x000000, alpha: 0.7 });
      this.miniDots.push(dot);
      this.mini.addChild(dot);
    }
    this.mini.addChild(this.miniCtl, this.miniBall);
    this.miniBall.circle(0, 0, 1.4).fill(0xffffff);
    this.miniCtl.circle(0, 0, 3.4).stroke({ width: 0.9, color: 0xfacc15 });
  }

  private buildMini(): void {
    this.mini.addChild(this.miniBg);
  }
  private drawMiniBg(): void {
    const s = this.miniScale;
    this.miniBg.clear().rect(0, 0, W * s, L * s).fill({ color: 0x14532d, alpha: 0.72 }).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
    this.miniBg.moveTo(0, (L / 2) * s).lineTo(W * s, (L / 2) * s).stroke({ width: 1, color: 0xffffff, alpha: 0.5 });
    this.miniBg.circle((W / 2) * s, (L / 2) * s, 9.15 * s).stroke({ width: 1, color: 0xffffff, alpha: 0.4 });
  }

  render(state: ArcadeState): void {
    if (!this.ready || !this.app) return;
    if (this.sprites.length === 0) this.buildSprites(state);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000 || 0.016);
    this.lastT = now;
    const b = state.ball;

    // Camera: follow the ball with look-ahead, smoothed, clamped to the pitch.
    const bx = this.px(b.x, b.y);
    const by = this.py(b.x, b.y);
    const lax = this.px(b.x + b.vx * 0.3, b.y + b.vy * 0.3) - bx;
    const lay = this.py(b.x + b.vx * 0.3, b.y + b.vy * 0.3) - by;
    const lm = Math.hypot(lax, lay);
    const k = lm > 7 ? 7 / lm : 1;
    const tx = bx + lax * k;
    const ty = by + lay * k;
    const sw = this.app.screen.width / this.ppm;
    const sh = this.app.screen.height / this.ppm;
    const clampAxis = (c: number, half: number, lo: number, hi: number) =>
      half * 2 >= hi - lo ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, c));
    const cx = clampAxis(tx, sw / 2, -MARGIN + 2, W + MARGIN - 2);
    const cy = clampAxis(ty, sh / 2, -GOAL_DEPTH - 4, L + GOAL_DEPTH + 4);
    if (!this.cam.init) { this.cam.x = cx; this.cam.y = cy; this.cam.init = true; }
    else {
      const a = 1 - Math.exp(-dt * 5);
      this.cam.x += (cx - this.cam.x) * a;
      this.cam.y += (cy - this.cam.y) * a;
    }
    this.world.position.set(this.app.screen.width / 2 - this.cam.x * this.ppm, this.app.screen.height / 2 - this.cam.y * this.ppm);

    // Players
    const t = now / 1000;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i]!;
      const s = this.sprites[i]!;
      s.box.visible = s.shadow.visible = !p.sentOff;
      if (p.sentOff) continue;
      const x = this.px(p.x, p.y);
      const y = this.py(p.x, p.y);
      const speed = Math.hypot(p.vx, p.vy);
      s.phase += speed * dt * 0.75;
      const frame = Math.floor(s.phase * 2) & 3;
      const pose = poseOf(p.action, speed < 0.4 ? 1 : frame);
      if (pose !== s.pose) {
        s.body.context = (s.box as Container & { _ctxs: Record<Pose, GraphicsContext> })._ctxs[pose];
        s.pose = pose;
      }
      const dirx = p.action === 'slide' || p.action === 'dive' ? p.ax : p.fx;
      const diry = p.action === 'slide' || p.action === 'dive' ? p.ay : p.fy;
      const sx = this.flip ? -diry : diry;
      const sy = this.flip ? dirx : -dirx;
      s.box.rotation = Math.atan2(sx, -sy);
      s.box.position.set(x, y);
      const hop = p.action === 'celebrate' ? Math.abs(Math.sin(t * 9 + i)) * 0.35 : 0;
      s.body.position.y = -hop;
      s.shadow.position.set(x, y);
      s.box.zIndex = s.shadow.zIndex = y;
      s.shadow.zIndex = y - 0.5;
    }

    // Ball (height is shown by lifting the sprite and shrinking/fading the shadow)
    this.ballShadow.position.set(bx, by);
    const sc = Math.max(0.4, 1 - b.z * 0.06);
    this.ballShadow.scale.set(sc);
    this.ballShadow.alpha = Math.max(0.25, 1 - b.z * 0.12);
    this.ball.position.set(bx, by - b.z * 0.9);
    this.ball.scale.set(1 + b.z * 0.09);
    this.ball.rotation = (b.x + b.y) * 1.5;
    this.ball.zIndex = by + (b.z > 1.2 ? 1000 : 0.1);
    this.ballShadow.zIndex = by - 0.6;

    // Controlled player marker (screen space)
    const ctl = state.controlledId ? state.players.find((p) => p.id === state.controlledId) : undefined;
    this.marker.visible = !!ctl && !ctl.sentOff;
    if (ctl && !ctl.sentOff) {
      this.markPlayer(ctl, t);
      this.updateMarker(ctl, t);
    }

    // Minimap
    const ms = this.miniScale;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i]!;
      const d = this.miniDots[i]!;
      d.visible = !p.sentOff;
      d.position.set(this.px(p.x, p.y) * ms, this.py(p.x, p.y) * ms);
    }
    this.miniBall.position.set(bx * ms, by * ms);
    this.miniCtl.visible = !!ctl;
    if (ctl) this.miniCtl.position.set(this.px(ctl.x, ctl.y) * ms, this.py(ctl.x, ctl.y) * ms);

    this.app.render();
  }

  private markPlayer(p: ArcadePlayer, _t: number): void {
    if (this.labelFor !== p.id && this.label) {
      this.label.text = `${p.number} ${p.name.split(' ').slice(-1)[0] ?? ''}`;
      this.labelFor = p.id;
    }
  }

  private updateMarker(p: ArcadePlayer, t: number): void {
    const sx = this.world.position.x + this.px(p.x, p.y) * this.ppm;
    const sy = this.world.position.y + this.py(p.x, p.y) * this.ppm;
    const r = 0.95 * this.ppm * (1 + Math.sin(t * 6) * 0.05);
    this.ring.position.set(sx, sy);
    this.ring.scale.set(r);
    this.arrow.position.set(sx, sy - this.ppm * 1.7 - 12 + Math.sin(t * 7) * 3);
    this.label?.position.set(sx, sy + this.ppm * 1.05);
  }

  destroy(): void {
    this.ready = false;
    this.ro?.disconnect();
    this.ro = null;
    for (const r of this.contexts.values()) for (const c of Object.values(r)) c.destroy();
    this.contexts.clear();
    if (this.app) {
      this.app.destroy(true, { children: true });
      this.app = null;
    }
    this.sprites = [];
    this.miniDots = [];
  }

  // ── Static pitch ───────────────────────────────────────────────────────────

  private drawPitch(): Graphics {
    const g = new Graphics();
    const P = (x: number, y: number): [number, number] => [this.px(x, y), this.py(x, y)];
    const rect = (x1: number, y1: number, x2: number, y2: number) => {
      const [a, b] = P(x1, y1);
      const [c, d] = P(x2, y2);
      return g.rect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    };
    const line = (pts: [number, number][], close = false) => {
      pts.forEach(([x, y], i) => { const [a, b] = P(x, y); if (i === 0) g.moveTo(a, b); else g.lineTo(a, b); });
      if (close) g.closePath();
    };
    const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 32) => {
      const pts: [number, number][] = [];
      for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      line(pts);
    };
    // Stripes (bands across the pitch length)
    const bands = 15;
    const bw = L / bands;
    rect(-GOAL_DEPTH - MARGIN, -MARGIN, L + GOAL_DEPTH + MARGIN, W + MARGIN).fill(0x2f7d32);
    for (let i = -1; i <= bands; i += 2) {
      rect(Math.max(i * bw, -GOAL_DEPTH - MARGIN), -MARGIN, Math.min((i + 1) * bw, L + GOAL_DEPTH + MARGIN), W + MARGIN).fill(0x388e3c);
    }
    // Advertising/dark border beyond the grass is the canvas background; lines:
    const stroke = { width: 0.14, color: 0xffffff, alpha: 0.92 };
    rect(0, 0, L, W).stroke(stroke);
    line([[L / 2, 0], [L / 2, W]]); g.stroke(stroke);
    arc(L / 2, W / 2, 9.15, 0, Math.PI * 2, 48); g.stroke(stroke);
    g.circle(...P(L / 2, W / 2), 0.25).fill(0xffffff);
    for (const [xe, d] of [[0, 1], [L, -1]] as const) {
      rect(xe, W / 2 - BOX_DEPTH - 3.65, xe + d * BOX_DEPTH, W / 2 + BOX_DEPTH + 3.65).stroke(stroke);
      rect(xe, GOAL_Y - GOAL_WIDTH / 2 - SIX_DEPTH, xe + d * SIX_DEPTH, GOAL_Y + GOAL_WIDTH / 2 + SIX_DEPTH).stroke(stroke);
      g.circle(...P(xe + d * 11, GOAL_Y), 0.25).fill(0xffffff);
      const phi = Math.acos((BOX_DEPTH - 11) / 9.15);
      if (d === 1) arc(xe + 11, GOAL_Y, 9.15, -phi, phi); else arc(xe - 11, GOAL_Y, 9.15, Math.PI - phi, Math.PI + phi);
      g.stroke(stroke);
      // Goal: net beyond the line + posts
      const nx = xe - d * GOAL_DEPTH;
      rect(Math.min(xe, nx), POST_LO, Math.max(xe, nx), POST_HI).fill({ color: 0xffffff, alpha: 0.18 });
      for (let y = POST_LO; y <= POST_HI + 0.01; y += 0.5) { line([[xe, y], [nx, y]]); }
      for (let k = 0; k <= GOAL_DEPTH; k += 0.5) { line([[xe - d * k, POST_LO], [xe - d * k, POST_HI]]); }
      g.stroke({ width: 0.03, color: 0xffffff, alpha: 0.4 });
      line([[xe, POST_LO], [nx, POST_LO], [nx, POST_HI], [xe, POST_HI]]);
      g.stroke({ width: 0.12, color: 0xffffff });
      g.circle(...P(xe, POST_LO), 0.2).fill(0xffffff);
      g.circle(...P(xe, POST_HI), 0.2).fill(0xffffff);
    }
    // Corner arcs
    arc(0, 0, 1, 0, Math.PI / 2, 8); g.stroke(stroke);
    arc(0, W, 1, -Math.PI / 2, 0, 8); g.stroke(stroke);
    arc(L, 0, 1, Math.PI / 2, Math.PI, 8); g.stroke(stroke);
    arc(L, W, 1, Math.PI, Math.PI * 1.5, 8); g.stroke(stroke);
    return g;
  }
}
