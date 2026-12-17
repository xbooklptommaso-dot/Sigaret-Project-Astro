import {
  FACE_SLOTS,
  type FaceSlot,
  type Pack,
  type ServerPack,
  type PackFields,
  type RemoteImages,
  applyDims,
  blobToImage,
  computeDims,
  imageSize,
} from "./packs";

export const store = {
  get(key: string, fallback = ""): string {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {}
  },
};

let adminValidated = false;
export function setAdminValidated(v: boolean) {
  adminValidated = v;
}

export function ownedMap(): Record<string, string> {
  try {
    const v = JSON.parse(store.get("pa.owned", "{}"));
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
export function ownedToken(id: string): string {
  return ownedMap()[id] || "";
}
export function saveOwned(id: string, token: string) {
  if (!token) return;
  const m = ownedMap();
  m[id] = token;
  store.set("pa.owned", JSON.stringify(m));
}
export function forgetOwned(id: string) {
  const m = ownedMap();
  if (m[id]) {
    delete m[id];
    store.set("pa.owned", JSON.stringify(m));
  }
}

export function authHeaders(): Record<string, string> {
  const t = store.get("pa.token");
  return t ? { authorization: "Bearer " + t } : {};
}

export function packHeaders(id: string): Record<string, string> {
  const t = (adminValidated ? store.get("pa.token") : "") || ownedToken(id);
  return t ? { authorization: "Bearer " + t } : {};
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiJson<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers = { ...authHeaders(), ...((opts.headers as Record<string, string>) || {}) };
  const res = await fetch(path, { ...opts, headers });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.error || "HTTP " + res.status, res.status);
  return body as T;
}

export function imageUrl(id: string, name: string) {
  return "/img/packs/" + encodeURIComponent(id) + "/" + name.split("/").map(encodeURIComponent).join("/");
}

async function fetchBlob(url: string, headers: Record<string, string> = {}): Promise<Blob> {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error("Image could not be loaded");
  return res.blob();
}

export function normalizeImages(raw: Partial<RemoteImages> | undefined): RemoteImages {
  const imgs: RemoteImages = {
    front: null,
    back: null,
    left: null,
    right: null,
    top: null,
    bottom: null,
    gallery: [],
  };
  if (raw) {
    for (const k of FACE_SLOTS) {
      const v = (raw as any)[k];
      if (typeof v === "string") imgs[k] = v;
    }
    if (Array.isArray(raw.gallery)) imgs.gallery = raw.gallery.filter((n: unknown) => typeof n === "string") as string[];
  }
  return imgs;
}

export async function hydrate(rec: ServerPack): Promise<Pack> {
  const images = normalizeImages(rec.images);
  const headers = packHeaders(rec.id);
  const faceBlobs = await Promise.all(
    FACE_SLOTS.map((k) => (images[k] ? fetchBlob(imageUrl(rec.id, images[k]!), headers) : Promise.resolve(null)))
  );
  const [front, back, left, right, top, bottom] = faceBlobs;
  if (!front) throw new Error("Missing front image");
  const gallery = await Promise.all(images.gallery.map((n) => fetchBlob(imageUrl(rec.id, n), headers)));
  const pack: Pack = {
    id: rec.id,
    name: rec.name,
    nameZh: rec.nameZh || "",
    year: rec.year || "",
    origin: rec.origin || "",
    story: rec.story || "",
    dims: rec.dims,
    manual: rec.manual || { h: 0, w: 0, d: 0 },
    colors: rec.colors || [],
    sortHue: rec.sortHue || 0,
    added: rec.added,
    front,
    back,
    left,
    right,
    top,
    bottom,
    gallery,
    images,
    wr: 0.6,
    dr: 0.25,
  };
  if (!pack.dims || !pack.dims.h) {
    const im = await blobToImage(front);
    const sz = imageSize(im);
    pack.dims = computeDims(sz[0] / sz[1], null, { h: 0, w: 0, d: 0 });
  }
  applyDims(pack);
  return pack;
}

// Complete packs come from the public list; owned drafts that the list hides are fetched one by one.
export async function apiList(): Promise<Pack[]> {
  const body = await apiJson<{ packs: ServerPack[] }>("/api/packs");
  const packs = body.packs || [];
  const listed = new Set(packs.map((p) => p.id));
  const draftIds = Object.keys(ownedMap()).filter((id) => !listed.has(id));
  const extra = await Promise.all(
    draftIds.map((id) =>
      apiJson<{ pack: ServerPack }>("/api/packs/" + encodeURIComponent(id), { headers: packHeaders(id) })
        .then((b) => b.pack)
        .catch((e) => {
          if (e instanceof ApiError && e.status === 404) forgetOwned(id);
          return null;
        })
    )
  );
  const recs = packs.concat(extra.filter((x): x is ServerPack => !!x));
  const hydrated = await Promise.all(
    recs.map((rec) =>
      hydrate(rec).catch(() => {
        return null;
      })
    )
  );
  return hydrated.filter((p): p is Pack => !!p);
}

export async function apiDelete(id: string): Promise<void> {
  await apiJson("/api/packs/" + encodeURIComponent(id), { method: "DELETE", headers: packHeaders(id) });
  forgetOwned(id);
}

export async function apiSession(token?: string): Promise<{ write: boolean }> {
  const headers: Record<string, string> = token ? { authorization: "Bearer " + token } : authHeaders();
  const res = await fetch("/api/session", { headers });
  if (!res.ok) return { write: false };
  return res.json();
}

function buildForm(fields: PackFields, files: Partial<Record<FaceSlot, Blob>>, keep?: any, galleryNew: Blob[] = []) {
  const fd = new FormData();
  fd.append("data", JSON.stringify(fields));
  for (const k of FACE_SLOTS) {
    const b = files[k];
    if (b) fd.append(k, b, k + ".jpg");
  }
  for (const b of galleryNew) fd.append("gallery", b, "gallery.jpg");
  if (keep) fd.append("keep", JSON.stringify(keep));
  return fd;
}

export async function apiCreate(
  fields: PackFields,
  files: Partial<Record<FaceSlot, Blob>>,
  gallery: Blob[] = []
): Promise<{ pack: ServerPack; ownerToken: string }> {
  const body = await apiJson<{ pack: ServerPack; ownerToken: string }>("/api/packs", {
    method: "POST",
    body: buildForm(fields, files, undefined, gallery),
  });
  if (body.ownerToken) saveOwned(body.pack.id, body.ownerToken);
  return body;
}

export async function apiUpdate(
  id: string,
  fields: PackFields,
  files: Partial<Record<FaceSlot, Blob>>,
  keep: { faces: Partial<Record<FaceSlot, string | null>>; gallery: string[] },
  galleryNew: Blob[] = []
): Promise<{ pack: ServerPack }> {
  const keepJson = { ...keep.faces, gallery: keep.gallery };
  const body = await apiJson<{ pack: ServerPack }>("/api/packs/" + encodeURIComponent(id), {
    method: "PUT",
    body: buildForm(fields, files, keepJson, galleryNew),
    headers: packHeaders(id),
  });
  return body;
}
