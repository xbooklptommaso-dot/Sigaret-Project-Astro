export const FACE_SLOTS = ["front", "back", "left", "right", "top", "bottom"] as const;
export type FaceSlot = (typeof FACE_SLOTS)[number];

export const FACE_LABEL: Record<FaceSlot, string> = {
  front: "Front",
  back: "Back",
  left: "Left side",
  right: "Right side",
  top: "Top",
  bottom: "Bottom",
};

export const FACE_TIP: Record<FaceSlot, string> = {
  front: "The front of the pack. It becomes the main face of the 3D box.",
  back: "The back of the pack, usually the warning side. Keep it upright.",
  left: "The left side, with the front edge of the pack on the right.",
  right: "The right side, with the front edge of the pack on the left.",
  top: "The top of the pack, with the front edge at the bottom.",
  bottom: "The bottom of the pack, with the front edge at the top.",
};

export type Dims = { h: number; w: number; d: number; est?: boolean };
export type ManualDims = { h: number; w: number; d: number };

export interface RemoteImages {
  front: string | null;
  back: string | null;
  left: string | null;
  right: string | null;
  top: string | null;
  bottom: string | null;
  gallery: string[];
}

export interface ServerPack {
  id: string;
  name: string;
  nameZh: string;
  year: string;
  origin: string;
  story: string;
  dims: Dims;
  manual: ManualDims;
  colors: string[];
  sortHue: number;
  added: number;
  updated: number;
  images: RemoteImages;
}

export interface Pack {
  id: string;
  name: string;
  nameZh: string;
  year: string;
  origin: string;
  story: string;
  dims: Dims;
  manual: ManualDims;
  colors: string[];
  sortHue: number;
  added: number;
  front: Blob;
  back: Blob | null;
  left: Blob | null;
  right: Blob | null;
  top: Blob | null;
  bottom: Blob | null;
  gallery: Blob[];
  images: RemoteImages;
  wr: number;
  dr: number;
}

export interface PackFields {
  name: string;
  nameZh?: string;
  year?: string;
  origin?: string;
  story?: string;
  dims: Dims;
  manual?: ManualDims;
  colors: string[];
  sortHue: number;
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function isDraft(p: Pick<Pack, "images">): boolean {
  return FACE_SLOTS.some((k) => !p.images[k]);
}

export function sidesCount(p: Pick<Pack, "images">): number {
  return FACE_SLOTS.filter((k) => p.images[k]).length;
}

export function applyDims(p: Pack): Pack {
  p.wr = clamp(p.dims.w / p.dims.h, 0.25, 1.2);
  p.dr = clamp(p.dims.d / p.dims.h, 0.1, 0.6);
  return p;
}

// Real size. Height is assumed (88 mm, or 95 mm for slim packs) unless measured, since an image has no scale.
export function computeDims(fa: number, sa: number | null, man: ManualDims): Dims {
  let h = man.h, w = man.w, d = man.d;
  let est = false;
  if (!h && !w) {
    h = fa >= 0.58 ? 88 : 95;
    w = h * fa;
    est = true;
  } else if (!h) h = w / fa;
  else if (!w) w = h * fa;
  if (!d) {
    d = sa ? h * sa : 21;
    if (!sa) est = true;
  }
  return { h: +h.toFixed(1), w: +w.toFixed(1), d: +d.toFixed(1), est };
}

export function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0;
  const s = mx === mn ? 0 : l > 0.5 ? (mx - mn) / (2 - mx - mn) : (mx - mn) / (mx + mn);
  const d = mx - mn;
  if (d) {
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function hex(r: number, g: number, b: number) {
  return "#" + [r, g, b].map((v) => ("0" + Math.round(v).toString(16)).slice(-2)).join("");
}

export function analyze(img: CanvasImageSource & { width?: number; height?: number }): { colors: string[]; sortHue: number } {
  const w = 28, h = 44;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img as CanvasImageSource, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const buckets: Record<number, { w: number; c: number; r: number; g: number; b: number }> = {};
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    const k = ((r >> 5) << 6) | ((gg >> 5) << 3) | (b >> 5);
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    const sat = mx ? (mx - mn) / mx : 0;
    const e = buckets[k] || (buckets[k] = { w: 0, c: 0, r: 0, g: 0, b: 0 });
    e.w += 1 + sat * 1.5;
    e.c++;
    e.r += r;
    e.g += gg;
    e.b += b;
  }
  const list = Object.keys(buckets)
    .map((k) => buckets[+k])
    .sort((a, b) => b.w - a.w);
  const picked: [number, number, number][] = [];
  list.forEach((e) => {
    if (picked.length >= 4) return;
    const c3: [number, number, number] = [e.r / e.c, e.g / e.c, e.b / e.c];
    const far = picked.every((p) => Math.hypot(p[0] - c3[0], p[1] - c3[1], p[2] - c3[2]) > 70);
    if (far) picked.push(c3);
  });
  let sortHue = 0, lead: [number, number, number] | null = null;
  picked.forEach((p) => {
    const hsl = rgb2hsl(p[0], p[1], p[2]);
    if (!lead && hsl[1] > 0.18) lead = hsl;
  });
  if (lead) sortHue = (lead as [number, number, number])[0];
  else {
    const hs = rgb2hsl(picked[0][0], picked[0][1], picked[0][2]);
    sortHue = 400 + (1 - hs[2]) * 100;
  }
  return { colors: picked.map((p) => hex(p[0], p[1], p[2])), sortHue };
}

export function cssMix(a: string, b: string, t: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const o: number[] = [];
  [16, 8, 0].forEach((s) => {
    o.push(Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t));
  });
  return hex(o[0], o[1], o[2]);
}

export function blobToImage(blob: Blob): Promise<HTMLImageElement | ImageBitmap> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob).catch(() => viaImg());
  }
  return viaImg();
  function viaImg(): Promise<HTMLImageElement> {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(u);
        res(im);
      };
      im.onerror = () => {
        URL.revokeObjectURL(u);
        rej(new Error("Image could not be read"));
      };
      im.src = u;
    });
  }
}

export function imageSize(img: HTMLImageElement | ImageBitmap): [number, number] {
  if ("naturalWidth" in img) return [img.naturalWidth || img.width, img.naturalHeight || img.height];
  return [img.width, img.height];
}

export function shrink(blob: Blob, max: number): Promise<Blob> {
  return blobToImage(blob).then((img) => {
    const s = imageSize(img);
    const sc = Math.min(1, max / Math.max(s[0], s[1]));
    if (sc === 1 && blob.size < 1500000) return blob;
    const c = document.createElement("canvas");
    c.width = Math.round(s[0] * sc);
    c.height = Math.round(s[1] * sc);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
    return new Promise<Blob>((res) => c.toBlob((b) => res(b || blob), "image/jpeg", 0.88));
  });
}

// Compute colors and dimensions from the available face blobs (at least front).
export async function computeMetaFromBlobs(
  faces: Partial<Record<FaceSlot, Blob>>,
  man: ManualDims = { h: 0, w: 0, d: 0 }
): Promise<{ dims: Dims; colors: string[]; sortHue: number }> {
  const frontImg = await blobToImage(faces.front!);
  const fs = imageSize(frontImg);
  const a = analyze(frontImg as CanvasImageSource & { width?: number });
  const fa = fs[0] / fs[1];
  const order: FaceSlot[] = ["left", "right", "top", "bottom"];
  const sizes = await Promise.all(
    order.map(async (k) => {
      if (!faces[k]) return null;
      const im = await blobToImage(faces[k]!);
      return imageSize(im);
    })
  );
  const sas: number[] = [];
  [0, 1].forEach((i) => {
    if (sizes[i]) sas.push(sizes[i]![0] / sizes[i]![1]);
  });
  if (!sas.length) {
    [2, 3].forEach((i) => {
      if (sizes[i]) sas.push((fa * sizes[i]![1]) / sizes[i]![0]);
    });
  }
  const sa = sas.length ? sas.reduce((x, y) => x + y, 0) / sas.length : null;
  return { dims: computeDims(fa, sa, man), colors: a.colors, sortHue: a.sortHue };
}
