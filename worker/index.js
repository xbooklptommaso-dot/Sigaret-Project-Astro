// Sigaret pack archive API. D1 holds pack metadata, R2 holds image bytes.
// Write routes require "Authorization: Bearer <ADMIN_TOKEN>". Reads and images are public.

const FACE_SLOTS = ["front", "back", "left", "right", "top", "bottom"];
const FACE_NAME = /^(front|back|left|right|top|bottom)-[0-9a-f]{8}\.(jpg|png|webp)$/;
const GALLERY_NAME = /^gallery\/\d+-[0-9a-f]{8}\.(jpg|png|webp)$/;
const MAX_FILE = 15 * 1024 * 1024;
const MAX_TOTAL = 80 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function fail(status, message) {
  return json({ error: message }, status);
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

function hex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

async function digestHex(str) {
  return hex(await sha256(new TextEncoder().encode(str)));
}

async function hash8(buf) {
  return hex(await sha256(buf).then((d) => d.slice(0, 4)));
}

function sameHash(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bearerToken(request) {
  const m = /^Bearer\s+(.+)$/.exec(request.headers.get("authorization") || "");
  return m ? m[1].trim() : null;
}

async function isAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return false;
  const tok = bearerToken(request);
  if (!tok) return false;
  return sameHash(await digestHex(tok), await digestHex(env.ADMIN_TOKEN));
}

// An uploader gets a secret token when the pack is created; its hash is stored on the row.
// The admin token and the uploader token of that pack are the only credentials that may edit it.
async function canManagePack(request, env, row) {
  if (await isAdmin(request, env)) return true;
  if (!row || !row.owner_hash) return false;
  const tok = bearerToken(request);
  if (!tok) return false;
  return sameHash(await digestHex(tok), row.owner_hash);
}

function newOwnerToken() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return hex(b);
}

function mediaType(file) {
  const t = (file.type || "").toLowerCase();
  if (t === "image/png") return "image/png";
  if (t === "image/webp") return "image/webp";
  if (t === "image/jpeg" || t === "image/jpg") return "image/jpeg";
  return null;
}

function extFor(type) {
  return type === "image/png" ? ".png" : type === "image/webp" ? ".webp" : ".jpg";
}

function parseMeta(form) {
  let d;
  try {
    d = JSON.parse(form.get("data") || "{}");
  } catch {
    throw new HttpError(400, "Invalid pack data");
  }
  const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const num = (v) => (typeof v === "number" && isFinite(v) && v > 0 ? +v.toFixed(1) : 0);
  const name = str(d.name, 200);
  if (!name) throw new HttpError(400, "A pack needs a name");
  const colors = Array.isArray(d.colors)
    ? d.colors.filter((c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 8)
    : [];
  const dims = d.dims || {};
  const manual = d.manual || {};
  return {
    name,
    nameZh: str(d.nameZh, 200),
    year: str(d.year, 200),
    origin: str(d.origin, 200),
    story: str(d.story, 20000),
    dims_h: num(dims.h),
    dims_w: num(dims.w),
    dims_d: num(dims.d),
    dims_est: dims.est ? 1 : 0,
    manual_h: num(manual.h),
    manual_w: num(manual.w),
    manual_d: num(manual.d),
    colors: JSON.stringify(colors),
    sortHue: typeof d.sortHue === "number" && isFinite(d.sortHue) ? d.sortHue : 0,
  };
}

function rowToPack(row) {
  let colors = [];
  try {
    colors = JSON.parse(row.colors);
  } catch {}
  const images = { front: null, back: null, left: null, right: null, top: null, bottom: null, gallery: [] };
  try {
    const im = JSON.parse(row.images || "{}");
    for (const k of FACE_SLOTS) if (typeof im[k] === "string") images[k] = im[k];
    if (Array.isArray(im.gallery)) images.gallery = im.gallery.filter((n) => typeof n === "string");
  } catch {}
  return {
    id: row.id,
    name: row.name,
    nameZh: row.name_zh,
    year: row.year,
    origin: row.origin,
    story: row.story,
    dims: { h: row.dims_h, w: row.dims_w, d: row.dims_d, est: !!row.dims_est },
    manual: { h: row.manual_h, w: row.manual_w, d: row.manual_d },
    colors,
    sortHue: row.sort_hue,
    added: row.added,
    updated: row.updated,
    images,
  };
}

// A pack is a draft while any of its six faces is missing. Drafts are listed only for their uploader.
function isDraftImages(images) {
  return FACE_SLOTS.some((k) => !images[k]);
}

function collectFiles(form) {
  let total = 0;
  const check = (f) => {
    if (!f || typeof f === "string") return null;
    if (!f.size) return null;
    if (!mediaType(f)) throw new HttpError(400, "Only JPEG, PNG or WebP images are accepted");
    if (f.size > MAX_FILE) throw new HttpError(413, "An image is larger than 15 MB");
    total += f.size;
    if (total > MAX_TOTAL) throw new HttpError(413, "The upload is too large");
    return f;
  };
  const faces = {};
  for (const slot of FACE_SLOTS) faces[slot] = check(form.get(slot));
  const gallery = form
    .getAll("gallery")
    .map(check)
    .filter(Boolean);
  return { faces, gallery };
}

async function storeNew(env, id, base, file) {
  const buf = await file.arrayBuffer();
  const type = mediaType(file);
  const name = base + "-" + (await hash8(buf)) + extFor(type);
  await env.BUCKET.put(
    "packs/" + id + "/" + name,
    buf,
    { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } }
  );
  return name;
}

async function createPack(request, env) {
  const form = await request.formData();
  const meta = parseMeta(form);
  const { faces, gallery } = collectFiles(form);
  if (!faces.front) throw new HttpError(400, "A front image is required");

  const id = crypto.randomUUID();
  const ownerToken = newOwnerToken();
  const ownerHash = await digestHex(ownerToken);
  const images = { front: null, back: null, left: null, right: null, top: null, bottom: null, gallery: [] };
  const written = [];
  try {
    for (const slot of FACE_SLOTS) {
      if (faces[slot]) {
        images[slot] = await storeNew(env, id, slot, faces[slot]);
        written.push(images[slot]);
      }
    }
    for (let i = 0; i < gallery.length; i++) {
      const n = await storeNew(env, id, "gallery/" + i, gallery[i]);
      images.gallery.push(n);
      written.push(n);
    }
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO packs (id, name, name_zh, year, origin, story, dims_h, dims_w, dims_d, dims_est,
         manual_h, manual_w, manual_d, colors, sort_hue, images, owner_hash, added, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        meta.name,
        meta.nameZh,
        meta.year,
        meta.origin,
        meta.story,
        meta.dims_h,
        meta.dims_w,
        meta.dims_d,
        meta.dims_est,
        meta.manual_h,
        meta.manual_w,
        meta.manual_d,
        meta.colors,
        meta.sortHue,
        JSON.stringify(images),
        ownerHash,
        now,
        now
      )
      .run();
  } catch (e) {
    for (const n of written) await env.BUCKET.delete("packs/" + id + "/" + n).catch(() => {});
    throw e;
  }
  const row = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
  return json({ pack: rowToPack(row), ownerToken }, 201);
}

function keptName(map, slot) {
  if (!map || typeof map[slot] !== "string") return null;
  return FACE_NAME.test(map[slot]) && map[slot].startsWith(slot + "-") ? map[slot] : null;
}

async function updatePack(request, env, id) {
  const row = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Pack not found");
  if (!(await canManagePack(request, env, row))) {
    return fail(403, "Only the person who uploaded this pack can edit it");
  }
  const existing = rowToPack(row).images;
  const form = await request.formData();
  const meta = parseMeta(form);
  const { faces, gallery } = collectFiles(form);

  let keep = {};
  try {
    keep = JSON.parse(form.get("keep") || "{}") || {};
  } catch {}

  const images = { front: null, back: null, left: null, right: null, top: null, bottom: null, gallery: [] };
  const uploaded = [];
  try {
    for (const slot of FACE_SLOTS) {
      if (faces[slot]) {
        images[slot] = await storeNew(env, id, slot, faces[slot]);
        uploaded.push(images[slot]);
      } else {
        const k = keptName(keep, slot);
        images[slot] = k && existing[slot] === k ? k : null;
      }
    }
    const keptGal = Array.isArray(keep.gallery)
      ? keep.gallery.filter((n) => typeof n === "string" && GALLERY_NAME.test(n) && existing.gallery.includes(n))
      : [];
    images.gallery = keptGal.slice();
    const usedNames = new Set(images.gallery);
    let nextIdx = keptGal.length;
    for (let i = 0; i < gallery.length; i++) {
      let n;
      do {
        n = await storeNew(env, id, "gallery/" + nextIdx, gallery[i]);
        nextIdx++;
      } while (usedNames.has(n));
      images.gallery.push(n);
      usedNames.add(n);
      uploaded.push(n);
    }
    if (!images.front) throw new HttpError(400, "A front image is required");

    await env.DB.prepare(
      `UPDATE packs SET name = ?, name_zh = ?, year = ?, origin = ?, story = ?, dims_h = ?, dims_w = ?, dims_d = ?,
         dims_est = ?, manual_h = ?, manual_w = ?, manual_d = ?, colors = ?, sort_hue = ?, images = ?, updated = ?
       WHERE id = ?`
    )
      .bind(
        meta.name,
        meta.nameZh,
        meta.year,
        meta.origin,
        meta.story,
        meta.dims_h,
        meta.dims_w,
        meta.dims_d,
        meta.dims_est,
        meta.manual_h,
        meta.manual_w,
        meta.manual_d,
        meta.colors,
        meta.sortHue,
        JSON.stringify(images),
        Date.now(),
        id
      )
      .run();
  } catch (e) {
    for (const n of uploaded) await env.BUCKET.delete("packs/" + id + "/" + n).catch(() => {});
    throw e;
  }

  // Remove objects the new record no longer references.
  const before = new Set([...FACE_SLOTS.map((k) => existing[k]), ...existing.gallery].filter(Boolean));
  const after = new Set([...FACE_SLOTS.map((k) => images[k]), ...images.gallery].filter(Boolean));
  for (const n of before) if (!after.has(n)) await env.BUCKET.delete("packs/" + id + "/" + n).catch(() => {});

  const fresh = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
  return json({ pack: rowToPack(fresh) });
}

async function deletePack(request, env, id) {
  const row = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
  if (!row) return fail(404, "Pack not found");
  if (!(await canManagePack(request, env, row))) {
    return fail(403, "Only the person who uploaded this pack can delete it");
  }
  await env.DB.prepare("DELETE FROM packs WHERE id = ?").bind(id).run();
  let cursor;
  do {
    const list = await env.BUCKET.list({ prefix: "packs/" + id + "/", cursor });
    const keys = (list.objects || []).map((o) => o.key);
    if (keys.length) await env.BUCKET.delete(keys);
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  return json({ ok: true });
}

async function serveImage(request, env, id, rest) {
  if (!FACE_NAME.test(rest) && !GALLERY_NAME.test(rest)) return new Response("Not found", { status: 404 });
  const row = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
  if (!row) return new Response("Not found", { status: 404 });
  const packImages = rowToPack(row).images;
  if (isDraftImages(packImages) && !(await canManagePack(request, env, row))) {
    return new Response("Not found", { status: 404 });
  }
  const key = "packs/" + id + "/" + rest;
  const obj = await env.BUCKET.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const etag = obj.httpEtag || '"' + obj.etag + '"';
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { etag } });
  }
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", etag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path === "/api/session" && method === "GET") {
        return json({ write: await isAdmin(request, env) });
      }

      if (path === "/api/packs") {
        if (method === "GET") {
          const { results } = await env.DB.prepare("SELECT * FROM packs ORDER BY added ASC").all();
          return json({ packs: (results || []).map(rowToPack).filter((p) => !isDraftImages(p.images)) });
        }
        if (method === "POST") {
          return await createPack(request, env);
        }
        return fail(405, "Method not allowed");
      }

      if (path.startsWith("/api/packs/")) {
        const id = decodeURIComponent(path.slice("/api/packs/".length));
        if (!id || id.includes("/")) return fail(404, "Not found");
        if (method === "GET") {
          const row = await env.DB.prepare("SELECT * FROM packs WHERE id = ?").bind(id).first();
          if (!row) return fail(404, "Pack not found");
          const pack = rowToPack(row);
          if (isDraftImages(pack.images) && !(await canManagePack(request, env, row))) return fail(404, "Pack not found");
          return json({ pack });
        }
        if (method === "PUT") {
          return await updatePack(request, env, id);
        }
        if (method === "DELETE") {
          return await deletePack(request, env, id);
        }
        return fail(405, "Method not allowed");
      }

      if (path.startsWith("/img/packs/") && method === "GET") {
        const parts = path.slice("/img/packs/".length).split("/");
        const id = decodeURIComponent(parts.shift() || "");
        const rest = parts.map(decodeURIComponent).join("/");
        if (!id || !rest) return new Response("Not found", { status: 404 });
        return await serveImage(request, env, id, rest);
      }

      return env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.message);
      return fail(500, "Server error: " + (e && e.message ? e.message : "unknown"));
    }
  },
};
