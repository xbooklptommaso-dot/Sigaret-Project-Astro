import type { FaceSlot } from "./packs";
import { clamp } from "./packs";

export type Pt = [number, number];
export type Quad = [Pt, Pt, Pt, Pt];

export function isTouchUI(): boolean {
  return typeof window !== "undefined" && (matchMedia("(pointer: coarse)").matches || innerWidth <= 760);
}

export function loadImgEl(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(u);
      res(im);
    };
    im.onerror = () => {
      URL.revokeObjectURL(u);
      rej(new Error("That image could not be opened."));
    };
    im.src = u;
  });
}

export function canvasFrom(img: HTMLImageElement, max: number): HTMLCanvasElement {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const sc = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * sc));
  c.height = Math.max(1, Math.round(h * sc));
  c.getContext("2d", { willReadFrequently: true })!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export function insetQuad(c: { width: number; height: number }, f: number): Quad {
  const w = c.width, h = c.height;
  return [
    [w * f, h * f],
    [w * (1 - f), h * f],
    [w * (1 - f), h * (1 - f)],
    [w * f, h * (1 - f)],
  ];
}

export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i], n = q[(i + 1) % 4];
    a += p[0] * n[1] - n[0] * p[1];
  }
  return a / 2;
}

export function isConvex(q: Quad): boolean {
  let sg = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-6) return false;
    if (!sg) sg = cr > 0 ? 1 : -1;
    else if ((cr > 0 ? 1 : -1) !== sg) return false;
  }
  return true;
}

// Finds the pack by comparing every pixel with the colour of the photo's border, then takes the
// four extreme points of the biggest blob. Works for a pack on a plain surface; otherwise adjust by hand.
export function autoQuad(src: HTMLCanvasElement): Quad | null {
  const sc = Math.min(1, 320 / Math.max(src.width, src.height));
  const w = Math.max(8, Math.round(src.width * sc)), h = Math.max(8, Math.round(src.height * sc));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const n = w * h;
  const bw = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const R: number[] = [], G: number[] = [], B: number[] = [];
  let x: number, y: number, p: number, k: number, kx: number, ky: number;
  for (y = 0; y < h; y++)
    for (x = 0; x < w; x++)
      if (x < bw || y < bw || x >= w - bw || y >= h - bw) {
        const i = (y * w + x) * 4;
        R.push(d[i]);
        G.push(d[i + 1]);
        B.push(d[i + 2]);
      }
  function med(a: number[]) {
    a.sort((u, v) => u - v);
    return a[a.length >> 1];
  }
  const br = med(R), bg = med(G), bb = med(B);
  const dist = new Float32Array(n);
  const hist: number[] = [];
  let t: number;
  for (t = 0; t < 256; t++) hist.push(0);
  for (p = 0; p < n; p++) {
    const j = p * 4;
    const dd = Math.sqrt((d[j] - br) ** 2 + (d[j + 1] - bg) ** 2 + (d[j + 2] - bb) ** 2);
    dist[p] = dd;
    hist[Math.min(255, Math.round((dd * 255) / 441))]++;
  }
  let sum = 0, sB = 0, wB = 0, best = 0, thr = 20;
  for (t = 0; t < 256; t++) sum += t * hist[t];
  for (t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) {
      best = v;
      thr = t;
    }
  }
  thr = (Math.max(thr, 14) * 441) / 255;
  const mask = new Uint8Array(n);
  for (p = 0; p < n; p++) mask[p] = dist[p] > thr ? 1 : 0;
  const seen = new Uint8Array(n);
  let stack: number[] = [];
  function pushBg(px: number, py: number) {
    const q = py * w + px;
    if (!mask[q] && !seen[q]) {
      seen[q] = 1;
      stack.push(q);
    }
  }
  for (x = 0; x < w; x++) {
    pushBg(x, 0);
    pushBg(x, h - 1);
  }
  for (y = 0; y < h; y++) {
    pushBg(0, y);
    pushBg(w - 1, y);
  }
  while (stack.length) {
    k = stack.pop()!;
    kx = k % w;
    ky = (k / w) | 0;
    if (kx > 0) pushBg(kx - 1, ky);
    if (kx < w - 1) pushBg(kx + 1, ky);
    if (ky > 0) pushBg(kx, ky - 1);
    if (ky < h - 1) pushBg(kx, ky + 1);
  }
  for (p = 0; p < n; p++) if (!mask[p] && !seen[p]) mask[p] = 1;
  const lab = new Int32Array(n);
  let bestN = 0, bestL = 0, L = 0;
  function fillLab(q: number) {
    if (mask[q] && !lab[q]) {
      lab[q] = L;
      stack.push(q);
    }
  }
  for (p = 0; p < n; p++) {
    if (!mask[p] || lab[p]) continue;
    L++;
    let cnt = 0;
    stack = [];
    fillLab(p);
    while (stack.length) {
      k = stack.pop()!;
      cnt++;
      kx = k % w;
      ky = (k / w) | 0;
      if (kx > 0) fillLab(k - 1);
      if (kx < w - 1) fillLab(k + 1);
      if (ky > 0) fillLab(k - w);
      if (ky < h - 1) fillLab(k + w);
    }
    if (cnt > bestN) {
      bestN = cnt;
      bestL = L;
    }
  }
  if (bestN < n * 0.1) return null;
  let mnS = 1e9, mxS = -1e9, mnD = 1e9, mxD = -1e9;
  let TL: Pt = [0, 0], BR: Pt = [0, 0], TR: Pt = [0, 0], BL: Pt = [0, 0];
  for (y = 0; y < h; y++)
    for (x = 0; x < w; x++)
      if (lab[y * w + x] === bestL) {
        const sm = x + y, df = x - y;
        if (sm < mnS) {
          mnS = sm;
          TL = [x, y];
        }
        if (sm > mxS) {
          mxS = sm;
          BR = [x + 1, y + 1];
        }
        if (df > mxD) {
          mxD = df;
          TR = [x + 1, y];
        }
        if (df < mnD) {
          mnD = df;
          BL = [x, y + 1];
        }
      }
  const q = [TL, TR, BR, BL].map((pt) => [pt[0] / sc, pt[1] / sc]) as Quad;
  if (!isConvex(q) || Math.abs(quadArea(q)) < src.width * src.height * 0.12) return null;
  return q;
}

export function homog(q: Quad, W: number, H: number): number[] | null {
  const dst: Pt[] = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = dst[i][0], y = dst[i][1], u = q[i][0], v = q[i][1];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let pv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[pv][c])) pv = r;
    const tmp = A[c];
    A[c] = A[pv];
    A[pv] = tmp;
    const dv = A[c][c];
    if (Math.abs(dv) < 1e-12) return null;
    for (let j = c; j < 9; j++) A[c][j] /= dv;
    for (let r = 0; r < 8; r++)
      if (r !== c) {
        const f = A[r][c];
        if (f) for (let j = c; j < 9; j++) A[r][j] -= f * A[c][j];
      }
  }
  return A.map((row) => row[8]);
}

export function warp(img: ImageData, sw: number, sh: number, q: Quad, W: number, H: number): ImageData | null {
  const h = homog(q, W, H);
  if (!h) return null;
  const out = new ImageData(W, H);
  const o = out.data, s = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const X = x + 0.5, Y = y + 0.5, dn = h[6] * X + h[7] * Y + 1;
      const u = clamp((h[0] * X + h[1] * Y + h[2]) / dn - 0.5, 0, sw - 1.001);
      const v = clamp((h[3] * X + h[4] * Y + h[5]) / dn - 0.5, 0, sh - 1.001);
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const a = (y0 * sw + x0) * 4, b = a + 4, c = a + sw * 4, d = c + 4, i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) o[i + k] = (s[a + k] * (1 - fx) + s[b + k] * fx) * (1 - fy) + (s[c + k] * (1 - fx) + s[d + k] * fx) * fy;
      o[i + 3] = 255;
    }
  return out;
}

export function outSize(q: Quad): { w: number; h: number } {
  const L = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return { w: (L(q[0], q[1]) + L(q[3], q[2])) / 2, h: (L(q[0], q[3]) + L(q[1], q[2])) / 2 };
}

// Default orientation: front, back and sides come out tall, top and bottom wide. Rotate turns the result a quarter turn.
export function orientQuad(q: Quad, kind: FaceSlot): Quad {
  const wantWide = kind === "top" || kind === "bottom";
  const sz = outSize(q);
  return (sz.w > sz.h) === wantWide ? q : [q[3], q[0], q[1], q[2]];
}

// On a phone held upright a landscape photo is turned by default so it fills the screen while cropping.
export function prepareSource(img: HTMLImageElement): HTMLCanvasElement {
  let src = canvasFrom(img, 2200);
  if (typeof window !== "undefined" && innerWidth <= 760 && innerHeight > innerWidth && src.width > src.height) {
    const rot = document.createElement("canvas");
    rot.width = src.height;
    rot.height = src.width;
    const g = rot.getContext("2d")!;
    g.translate(rot.width / 2, rot.height / 2);
    g.rotate(Math.PI / 2);
    g.drawImage(src, -src.width / 2, -src.height / 2);
    src = rot;
  }
  return src;
}

export function smallImageData(src: HTMLCanvasElement): { data: ImageData; k: number } {
  const k = Math.min(1, 700 / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(src.width * k));
  c.height = Math.max(1, Math.round(src.height * k));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, c.width, c.height);
  return { data: g.getImageData(0, 0, c.width, c.height), k };
}

export function cropToCanvas(src: HTMLCanvasElement, quad: Quad): HTMLCanvasElement {
  const sz = outSize(quad);
  const sc = Math.min(1, 1400 / Math.max(sz.h, sz.w));
  const W = Math.max(32, Math.round(sz.w * sc)), H = Math.max(32, Math.round(sz.h * sc));
  const data = src.getContext("2d")!.getImageData(0, 0, src.width, src.height);
  const out = warp(data, src.width, src.height, quad, W, H);
  if (!out) throw new Error("Those corners do not make a four-sided shape. Move them apart.");
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  c.getContext("2d")!.putImageData(out, 0, 0);
  return c;
}

export function orientCanvasFor(src: HTMLCanvasElement, rot: number): HTMLCanvasElement {
  const r = ((rot % 4) + 4) % 4;
  if (!r) return src;
  const c = document.createElement("canvas");
  if (r === 2) {
    c.width = src.width;
    c.height = src.height;
  } else {
    c.width = src.height;
    c.height = src.width;
  }
  const g = c.getContext("2d")!;
  g.translate(c.width / 2, c.height / 2);
  g.rotate((r * Math.PI) / 2);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

export const ORIENT_HINTS: Record<FaceSlot, string> = {
  front: "Check the lid of the pack is up. If the side is sideways or upside down, tap Rotate 90°.",
  back: "Check the top of the pack is up. If the side is sideways or upside down, tap Rotate 90°.",
  left: "Top of the pack up, front edge of the pack on the right, where FRONT is marked.",
  right: "Top of the pack up, front edge of the pack on the left, where FRONT is marked.",
  top: "The top face of the pack, with the front edge at the bottom, where FRONT EDGE is marked.",
  bottom: "The bottom face of the pack, with the front edge at the top, where FRONT EDGE is marked.",
};

export function drawOrientOverlay(g: CanvasRenderingContext2D, w: number, h: number, kind: FaceSlot) {
  const cs = getComputedStyle(document.documentElement);
  const accent = cs.getPropertyValue("--primary").trim() || "#a8322b";
  const accentFg = cs.getPropertyValue("--primary-foreground").trim() || "#ffffff";
  g.save();
  g.fillStyle = "rgba(255,255,255,0.10)";
  g.fillRect(0, 0, w, h);
  g.setLineDash([6, 5]);
  g.lineWidth = 2;
  g.strokeStyle = accent;
  g.strokeRect(1, 1, w - 2, h - 2);
  g.setLineDash([]);
  const band = (x: number, y: number, bw: number, bh: number, label: string, vertical = false) => {
    g.globalAlpha = 0.9;
    g.fillStyle = accent;
    g.fillRect(x, y, bw, bh);
    g.globalAlpha = 1;
    g.fillStyle = accentFg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const fs = Math.max(10, Math.min(vertical ? bw * 0.46 : bh * 0.48, 17));
    g.font = '600 ' + fs + 'px "IBM Plex Mono", monospace';
    if (vertical) {
      g.save();
      g.translate(x + bw / 2, y + bh / 2);
      g.rotate(-Math.PI / 2);
      g.fillText(label, 0, 0);
      g.restore();
    } else g.fillText(label, x + bw / 2, y + bh / 2);
  };
  if (kind === "top" || kind === "bottom") {
    const bh = Math.max(22, Math.min(h * 0.12, 46));
    if (kind === "top") band(0, h - bh, w, bh, "FRONT EDGE");
    else band(0, 0, w, bh, "FRONT EDGE");
  } else if (kind === "left" || kind === "right") {
    const bw = Math.max(24, Math.min(w * 0.16, 48));
    const th = Math.max(20, Math.min(h * 0.075, 38));
    if (kind === "left") band(w - bw, 0, bw, h, "FRONT", true);
    else band(0, 0, bw, h, "FRONT", true);
    band(0, 0, w, th, "TOP");
  } else {
    const bh2 = Math.max(22, Math.min(h * 0.085, 42));
    band(0, 0, w, bh2, "TOP");
  }
  g.restore();
}

export function blobFromCanvas(canvas: HTMLCanvasElement, type = "image/jpeg", q = 0.92): Promise<Blob> {
  return new Promise((res) => canvas.toBlob((b) => res(b!), type, q));
}
