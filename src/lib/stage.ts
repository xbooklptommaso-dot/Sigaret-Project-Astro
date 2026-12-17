// @ts-nocheck
import * as THREE from "three";
import { clamp, isDraft, blobToImage, cssMix, imageSize, type Pack, type FaceSlot } from "./packs";

const GH = 320;
const TAU = Math.PI * 2;

interface StageCallbacks {
  onHover(pack: Pack | null): void;
  onSelect(id: string | null): void;
  onFlip(back: boolean): void;
}

interface Obj {
  pack: Pack;
  k: number;
  mesh: any;
  mats: any[];
  fresh: boolean;
  hv: number;
  fy: number;
  op: number;
  to: number;
  rotY: number;
  rotX: number;
  vyaw: number;
  vpitch: number;
  spinTo: number | null;
  px: number;
  py: number;
  pz: number;
  ps: number;
  tx: number;
  ty: number;
  tz: number;
  ts: number;
  tex: Promise<any> | null;
  geo: any;
}

function lin(hexStr: string, target: string, t: number) {
  return new THREE.Color(cssMix(hexStr, target, t)).convertSRGBToLinear();
}

export class PackStage {
  canvas: HTMLCanvasElement;
  cb: StageCallbacks;
  renderer: any;
  scene: any;
  camera: any;
  maxAniso = 8;
  reduce = false;
  objs: Record<string, Obj> = {};
  visiblePacks: Pack[] = [];
  rank = new Map<string, number>();
  mode: "row" | "grid" = "row";
  selectedId: string | null = null;
  selectedObj: Obj | null = null;
  hovered: Obj | null = null;
  K = 1;
  lastChange = 0;
  vw = 0;
  vh = 0;
  rowScroll = 0;
  rowTarget = 0;
  gridScroll = 0;
  gridTarget = 0;
  gridMax = 0;
  ptr = { x: 0, y: 0, nx: 0, ny: 0, inside: false, down: false, type: "mouse", sx: 0, sy: 0, lx: 0, ly: 0, moved: false, vx: 0, vy: 0 };
  par = { x: 0, y: 0 };
  last = 0;
  raf = 0;
  lastBack = false;
  destroyed = false;
  boundHandlers: Array<[EventTarget, string, any, any?]> = [];

  constructor(canvas: HTMLCanvasElement, cb: StageCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.setClearColor(0x000000, 0);
    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 10, 9000);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const key = new THREE.DirectionalLight(0xffffff, 0.45);
    key.position.set(-300, 500, 800);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.15);
    rim.position.set(500, -200, -400);
    this.scene.add(rim);
    this.listen();
    this.resize();
    const loop = (t: number) => {
      if (this.destroyed) return;
      this.frame(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private on(target: EventTarget, ev: string, fn: any, opts?: any) {
    target.addEventListener(ev, fn, opts);
    this.boundHandlers.push([target, ev, fn, opts]);
  }

  private listen() {
    const c = this.canvas;
    this.on(c, "pointerdown", (e: PointerEvent) => {
      this.ptr.down = true;
      this.ptr.moved = false;
      this.ptr.sx = this.ptr.lx = e.clientX;
      this.ptr.sy = this.ptr.ly = e.clientY;
      this.ptr.vx = this.ptr.vy = 0;
      this.ptr.type = e.pointerType;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {}
    });
    this.on(c, "pointermove", (e: PointerEvent) => {
      this.ptr.x = e.clientX;
      this.ptr.y = e.clientY;
      this.ptr.inside = true;
      this.ptr.type = e.pointerType;
      this.ptr.nx = (e.clientX / this.vw) * 2 - 1;
      this.ptr.ny = (e.clientY / this.vh) * 2 - 1;
      if (!this.ptr.down) return;
      const dx = e.clientX - this.ptr.lx, dy = e.clientY - this.ptr.ly;
      this.ptr.lx = e.clientX;
      this.ptr.ly = e.clientY;
      if (!this.ptr.moved && Math.hypot(e.clientX - this.ptr.sx, e.clientY - this.ptr.sy) > 6) {
        this.ptr.moved = true;
        c.classList.add("drag");
      }
      if (this.ptr.moved && this.selectedObj) {
        const so = this.selectedObj;
        so.spinTo = null;
        so.rotY += dx * 0.011;
        so.rotX = clamp(so.rotX + dy * 0.011, -1.3, 1.3);
        so.vyaw = so.vyaw * 0.5 + dx * 0.011 * 0.5;
        so.vpitch = so.vpitch * 0.5 + dy * 0.011 * 0.5;
      } else if (this.ptr.moved) {
        if (this.mode === "row") {
          this.rowTarget -= dx;
          this.ptr.vx = this.ptr.vx * 0.6 - dx * 0.4;
        } else {
          this.gridTarget = clamp(this.gridTarget - dy, 0, this.gridMax);
          this.ptr.vy = this.ptr.vy * 0.6 - dy * 0.4;
        }
      }
    });
    const pointerEnd = (e: PointerEvent) => {
      if (!this.ptr.down) return;
      this.ptr.down = false;
      c.classList.remove("drag");
      if (this.ptr.moved) {
        if (!this.selectedObj) {
          if (this.mode === "row") this.rowTarget += this.ptr.vx * 10;
          else this.gridTarget = clamp(this.gridTarget + this.ptr.vy * 10, 0, this.gridMax);
        }
        return;
      }
      if (e.type === "pointercancel") return;
      const o = this.pickAt(e.clientX, e.clientY);
      if (this.selectedObj) {
        if (o === this.selectedObj) this.flip();
        else this.cb.onSelect(null);
      } else if (o) this.cb.onSelect(o.pack.id);
    };
    this.on(c, "pointerup", pointerEnd);
    this.on(c, "pointercancel", pointerEnd);
    this.on(c, "pointerleave", () => {
      if (!this.ptr.down) this.ptr.inside = false;
    });
    this.on(
      window,
      "wheel",
      (e: WheelEvent) => {
        if (e.target !== c) return;
        e.preventDefault();
        if (this.selectedObj) return;
        let d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (e.deltaMode === 1) d *= 32;
        if (this.mode === "row") this.rowTarget += d;
        else this.gridTarget = clamp(this.gridTarget + d, 0, this.gridMax);
      },
      { passive: false }
    );
    this.on(window, "resize", () => this.resize());
    this.on(window, "keydown", (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "ArrowRight") this.step(1);
      if (e.key === "ArrowLeft") this.step(-1);
    });
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    for (const [target, ev, fn, opts] of this.boundHandlers) target.removeEventListener(ev, fn, opts);
    Object.keys(this.objs).forEach((id) => this.killObj(this.objs[id]));
    this.renderer.dispose();
  }

  private toCover(src: Blob | HTMLCanvasElement, ratio: number): Promise<HTMLCanvasElement> {
    const p: Promise<any> = src instanceof Blob ? blobToImage(src) : Promise.resolve(src);
    return p.then((img) => {
      const H = 1024;
      const W = Math.max(16, Math.round(H * ratio));
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, W, H);
      const s = imageSize(img);
      const sc = Math.max(W / s[0], H / s[1]);
      g.drawImage(img, (W - s[0] * sc) / 2, (H - s[1] * sc) / 2, s[0] * sc, s[1] * sc);
      return c;
    });
  }

  private blankBack(p: Pack): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 819;
    const g = c.getContext("2d");
    g.fillStyle = cssMix(p.colors[0] || "#888888", "#000000", 0.25);
    g.fillRect(0, 0, 512, 819);
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.font = '500 22px "IBM Plex Mono", monospace';
    g.textAlign = "center";
    g.fillText("BACK NOT ADDED YET", 256, 410);
    return c;
  }

  private mkTex(c: HTMLCanvasElement) {
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = this.maxAniso;
    return t;
  }

  private ensureTex(p: Pack): Promise<any> {
    const cached = (p as any).__texP as Promise<any> | undefined;
    if (cached) return cached;
    const rl = p.left, rr = p.right, ro = p.wr / p.dr;
    const texP = Promise.all([
      this.toCover(p.front, p.wr),
      this.toCover(p.back || this.blankBack(p), p.wr),
      rl ? this.toCover(rl, p.dr) : null,
      rr ? this.toCover(rr, p.dr) : null,
      p.top ? this.toCover(p.top, ro) : null,
      p.bottom ? this.toCover(p.bottom, ro) : null,
    ]).then((cs: any[]) => {
      const m = (c: HTMLCanvasElement | null) => (c ? this.mkTex(c) : null);
      return { front: this.mkTex(cs[0]), back: this.mkTex(cs[1]), left: m(cs[2]), right: m(cs[3]), top: m(cs[4]), bottom: m(cs[5]) };
    });
    (p as any).__texP = texP;
    return texP;
  }

  private makeObj(p: Pack, k: number): Obj {
    const base = p.colors[0] || "#888888";
    const side = lin(base, "#000000", 0.15), cap = lin(base, "#ffffff", 0.5);
    const mats = [side, side, cap, cap, null, null].map((c) => {
      const m = new THREE.MeshPhongMaterial({ shininess: 38, specular: 0x333333 });
      if (c) m.color.copy(c);
      else m.color.setHex(0xdddddd);
      return m;
    });
    const geo = new THREE.BoxGeometry(GH * p.wr, GH, GH * p.dr);
    const mesh = new THREE.Mesh(geo, mats);
    const o: Obj = {
      pack: p, k, mesh, mats, fresh: true, hv: 0, fy: 0, op: 0, to: 1,
      rotY: 0, rotX: 0, vyaw: 0, vpitch: 0, spinTo: null,
      px: 0, py: 0, pz: 0, ps: 1, tx: 0, ty: 0, tz: 0, ts: 1, tex: null, geo,
    };
    mesh.userData.obj = o;
    mesh.visible = false;
    this.scene.add(mesh);
    this.ensureTex(p).then((t) => {
      mats[4].map = t.front;
      mats[5].map = t.back;
      mats[4].color.setHex(0xffffff);
      mats[5].color.setHex(0xffffff);
      mats[4].needsUpdate = mats[5].needsUpdate = true;
      ([["right", 0], ["left", 1], ["top", 2], ["bottom", 3]] as const).forEach(([slot, idx]) => {
        if (t[slot]) {
          mats[idx].map = t[slot];
          mats[idx].color.setHex(0xffffff);
          mats[idx].needsUpdate = true;
        }
      });
    });
    return o;
  }

  private dropPackTex(p: Pack) {
    const texP = (p as any).__texP;
    if (!texP) return;
    (p as any).__texP = null;
    texP.then((t: any) => ["front", "back", "left", "right", "top", "bottom"].forEach((k) => t[k]?.dispose())).catch(() => {});
  }

  private killObj(o: Obj) {
    this.scene.remove(o.mesh);
    o.mats.forEach((m) => m.dispose());
    o.geo?.dispose();
  }

  private rowMetrics() {
    const H = clamp(this.vh * 0.5, 220, 460), s = H / GH;
    const cx: number[] = [];
    let T = 0, maxA = 0;
    this.visiblePacks.forEach((p) => {
      const a = H * p.wr + H * 0.22;
      cx.push(T + a / 2);
      T += a;
      if (a > maxA) maxA = a;
    });
    if (!T) T = 1;
    const k = Math.max(1, Math.ceil((this.vw + maxA * 3) / T));
    return { H, s, cx, T, K: k, P: k * T };
  }

  private gridMetrics() {
    const n = this.visiblePacks.length, H = clamp(this.vh * 0.3, 150, 260);
    let maxWr = 0.4;
    this.visiblePacks.forEach((p) => {
      if (p.wr > maxWr) maxWr = p.wr;
    });
    const pw = H * maxWr, cw = pw * 1.7, ch = H * 1.35;
    const cols = Math.max(1, Math.floor((this.vw - 48) / cw));
    const rows = Math.ceil(n / cols), top = 96;
    return { H, cw, ch, cols, rows, top, contentH: top + rows * ch + 80 };
  }

  private ensureMeshes() {
    this.K = this.rowMetrics().K;
    const want: Record<string, [Pack, number]> = {};
    this.visiblePacks.forEach((p) => {
      for (let k = 0; k < this.K; k++) want[p.id + ":" + k] = [p, k];
    });
    Object.keys(this.objs).forEach((id) => {
      const o = this.objs[id];
      if (!want[id] || o.pack !== want[id][0]) {
        this.killObj(o);
        delete this.objs[id];
        if (!this.visiblePacks.includes(o.pack)) this.dropPackTex(o.pack);
      }
    });
    Object.keys(want).forEach((id) => {
      if (!this.objs[id]) this.objs[id] = this.makeObj(want[id][0], want[id][1]);
    });
    if (this.selectedId) {
      const first = this.objs[this.selectedId + ":0"] || null;
      if (first !== this.selectedObj) this.selectedObj = first;
    } else this.selectedObj = null;
  }

  setData(packs: Pack[], mode: "row" | "grid", order: "added" | "hue", selectedId: string | null) {
    const list = packs.slice();
    if (order === "hue") list.sort((a, b) => a.sortHue - b.sortHue);
    else list.sort((a, b) => a.added - b.added);
    this.rank = new Map();
    list.forEach((p, i) => this.rank.set(p.id, i));
    this.visiblePacks = list;
    const prevMode = this.mode;
    this.mode = mode;
    const prevSelected = this.selectedId;
    this.selectedId = selectedId && list.some((p) => p.id === selectedId) ? selectedId : null;
    this.ensureMeshes();
    // Entering selection
    if (this.selectedId && (this.selectedId !== prevSelected || mode !== prevMode)) {
      const o = this.selectedObj;
      if (o) {
        this.hovered = null;
        this.cb.onHover(null);
        o.rotY = o.fy;
        o.rotX = 0;
        o.fy = 0;
        o.vyaw = o.vpitch = 0;
        o.spinTo = null;
        this.lastBack = false;
        this.cb.onFlip(false);
        if (this.mode === "row") {
          const rm = this.rowMetrics();
          const r = this.rank.get(o.pack.id) ?? 0;
          this.rowScroll = this.rowTarget = o.k * rm.T + rm.cx[r];
        }
      }
    }
    if (!this.selectedId && prevSelected) {
      const so = this.objs[prevSelected + ":0"];
      if (so) {
        so.rotY = so.rotY - Math.round(so.rotY / TAU) * TAU;
        so.spinTo = null;
        so.vyaw = so.vpitch = 0;
      }
    }
    if (mode !== prevMode) {
      this.gridTarget = this.gridScroll = 0;
    }
    this.lastChange = performance.now();
  }

  private pickAt(x: number, y: number): Obj | null {
    const wx = x - this.vw / 2, wy = this.vh / 2 - y;
    let best: Obj | null = null, bd = Infinity;
    Object.keys(this.objs).forEach((id) => {
      const o = this.objs[id];
      if (o.to < 0.5 || o.op < 0.3 || (this.selectedObj && o !== this.selectedObj)) return;
      const hw = (GH * o.pack.wr * o.ts) / 2, hh = (GH * o.ts) / 2;
      if (Math.abs(wx - o.tx) <= hw && Math.abs(wy - o.ty) <= hh) {
        const d = Math.abs(wx - o.tx);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
    });
    return best;
  }

  flip() {
    const o = this.selectedObj;
    if (!o) return;
    o.vyaw = o.vpitch = 0;
    const f = Math.round(o.rotY / Math.PI);
    o.spinTo = (o.rotY >= f * Math.PI ? f + 1 : f - 1) * Math.PI;
  }

  private step(d: number) {
    const n = this.visiblePacks.length, sel = this.selectedObj;
    if (!sel || n < 2) return;
    const r = this.rank.get(sel.pack.id) ?? 0;
    const p = this.visiblePacks[(r + d + n) % n];
    this.cb.onSelect(p.id);
  }

  private resize() {
    this.vw = innerWidth;
    this.vh = innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.vw, this.vh, false);
    this.camera.aspect = this.vw / this.vh;
    this.camera.position.z = this.vh / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.updateProjectionMatrix();
    this.ensureMeshes();
    this.lastChange = performance.now();
  }

  private selTarget(wr: number) {
    wr = Math.max(wr, 0.4);
    if (this.vw > 760) {
      const pw = Math.min(460, this.vw), leftW = this.vw - pw;
      return { x: -pw / 2, y: -4, h: Math.min(this.vh * 0.66, (leftW * 0.75) / wr) };
    }
    const topH = this.vh * 0.44;
    return { x: 0, y: this.vh / 2 - topH / 2 - 14, h: Math.min(topH * 0.74, (this.vw * 0.6) / wr) };
  }

  private layout() {
    const rm = this.rowMetrics(), gm = this.gridMetrics();
    const sel = this.selectedObj;
    const st = sel ? this.selTarget(sel.pack.wr) : null;
    this.gridMax = Math.max(0, gm.contentH - this.vh);
    Object.keys(this.objs).forEach((id) => {
      const o = this.objs[id];
      const r = this.rank.get(o.pack.id) ?? 0;
      let tx = 0, ty = 0, ts = 1, tz = 0, to = 1;
      if (this.mode === "row") {
        const x0 = o.k * rm.T + rm.cx[r];
        let x = (((x0 - this.rowScroll) % rm.P) + rm.P) % rm.P;
        if (x >= rm.P / 2) x -= rm.P;
        tx = x;
        ty = -6;
        ts = rm.s;
      } else {
        const col = r % gm.cols, row = Math.floor(r / gm.cols);
        tx = (col + 0.5 - gm.cols / 2) * gm.cw;
        ty = this.vh / 2 - gm.top - gm.ch * (row + 0.5) + this.gridScroll;
        ts = gm.H / GH;
        if (o.k > 0) to = 0;
      }
      if (sel && st) {
        if (o === sel) {
          tx = st.x;
          ty = st.y;
          ts = st.h / GH;
          tz = 100;
        } else to = 0;
      }
      o.tx = tx;
      o.ty = ty;
      o.ts = ts;
      o.tz = tz;
      o.to = to;
    });
  }

  private damp(a: number, b: number, rate: number, dt: number) {
    return this.reduce ? b : a + (b - a) * (1 - Math.exp(-rate * dt));
  }

  private frame(t: number) {
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    const sel = this.selectedObj;
    const now = performance.now();
    const settled = now - this.lastChange > 800;
    this.rowScroll = this.damp(this.rowScroll, this.rowTarget, 9, dt);
    this.gridTarget = clamp(this.gridTarget, 0, this.gridMax);
    this.gridScroll = this.damp(this.gridScroll, this.gridTarget, 9, dt);
    this.par.x = this.damp(this.par.x, this.ptr.type === "mouse" && this.ptr.inside ? this.ptr.nx : 0, 4, dt);
    this.par.y = this.damp(this.par.y, this.ptr.type === "mouse" && this.ptr.inside ? this.ptr.ny : 0, 4, dt);
    this.layout();

    const cand = this.ptr.type === "mouse" && this.ptr.inside && !this.ptr.down ? this.pickAt(this.ptr.x, this.ptr.y) : null;
    const newHover = sel ? null : cand;
    if (newHover !== this.hovered) {
      this.hovered = newHover;
      this.cb.onHover(this.hovered ? this.hovered.pack : null);
    }
    this.canvas.classList.toggle("hot", !!this.hovered);

    Object.keys(this.objs).forEach((id) => {
      const o = this.objs[id];
      const isSel = o === sel, hov = o === this.hovered;
      if (o.fresh) {
        o.px = o.tx;
        o.py = o.ty;
        o.pz = o.tz;
        o.ps = o.ts;
        o.fresh = false;
      }
      o.hv = this.damp(o.hv, hov ? 1 : 0, 12, dt);
      o.fy = this.damp(o.fy, !isSel && hov ? Math.PI : 0, 7, dt);
      if (isSel) {
        if (o.spinTo !== null) {
          o.rotY = this.damp(o.rotY, o.spinTo, 7, dt);
          o.rotX = this.damp(o.rotX, 0, 7, dt);
          if (Math.abs(o.rotY - o.spinTo) < 0.002) {
            o.rotY = o.spinTo;
            o.spinTo = null;
          }
        } else if (!this.ptr.down) {
          o.rotY += o.vyaw * dt * 60;
          o.rotX = clamp(o.rotX + o.vpitch * dt * 60, -1.3, 1.3);
          const dec = Math.exp(-3 * dt);
          o.vyaw *= dec;
          o.vpitch *= dec;
        }
        const back = Math.cos(o.rotY) < 0;
        if (back !== this.lastBack) {
          this.lastBack = back;
          this.cb.onFlip(back);
        }
      } else {
        o.rotY = this.damp(o.rotY, 0, 7, dt);
        o.rotX = this.damp(o.rotX, 0, 7, dt);
      }
      const snapX = this.mode === "row" && !sel && settled;
      o.px = snapX ? o.tx : this.damp(o.px, o.tx, 6, dt);
      o.py = this.damp(o.py, o.ty, 6, dt);
      o.pz = this.damp(o.pz, o.tz, 6, dt);
      o.ps = this.damp(o.ps, o.ts, 6, dt);
      o.op = this.damp(o.op, o.to * (isDraft(o.pack) && !isSel ? 0.42 : 1), 8, dt);
      const m = o.mesh;
      m.visible = o.op > 0.01;
      if (!m.visible) return;
      const amp = isSel ? 0.03 : 0.05;
      const r = this.rank.get(o.pack.id) ?? 0;
      const idle = this.reduce ? 0 : Math.sin((t / 1000) * 0.7 + o.k * 1.7 + r) * amp;
      m.position.set(o.px, o.py, o.pz + o.hv * 60);
      m.rotation.set(
        -0.06 - this.par.y * 0.14 * (isSel ? 0.3 : 1) + o.rotX,
        -0.3 + o.fy + o.rotY + this.par.x * 0.2 * (isSel ? 0.3 : 1) + idle,
        0
      );
      m.scale.setScalar(o.ps * (1 + 0.05 * o.hv));
      const tr = o.op < 0.995;
      for (let i = 0; i < 6; i++) {
        o.mats[i].opacity = o.op;
        o.mats[i].transparent = tr;
      }
    });
    this.renderer.render(this.scene, this.camera);
  }
}
