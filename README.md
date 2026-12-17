# Sigaret Pack archive (Astro + shadcn/ui)

Local duplicate of the original project, rebuilt as an Astro app with React islands and shadcn/ui (Radix, style `radix-nova`). Nothing here is deployed; the original folder `Sigaret Project` and the live Worker stay as they are.

## Astro layout

| Path | What |
|---|---|
| `src/pages/index.astro` | page shell, renders `<App client:only="react" />` |
| `src/layouts/Layout.astro` | HTML head, fonts, dark class script |
| `src/components/App.tsx` | state, API calls, dialogs, toasts |
| `src/components/Header.tsx` | brand, layout ToggleGroup, order Select, Visitor/Admin Button, Add Button |
| `src/components/PackStageCanvas` logic in `src/lib/stage.ts` | Three.js r128 stage (row/grid, hover/flip, draft opacity) |
| `src/components/PackPanel.tsx` | details Sheet (right on desktop, bottom on mobile) |
| `src/components/AddWizard.tsx` | six-step add wizard Dialog with drafts |
| `src/components/EditPackDialog.tsx` | edit Dialog (fields, six slots, dims, gallery) |
| `src/components/CropEditor.tsx` | full-screen crop + orientation check |
| `src/components/ui/*` | shadcn/ui components (button, dialog, sheet, select, toggle-group, badge, progress, alert, input, label, textarea, sonner) |
| `src/lib/packs.ts` | types, color analysis, dims, blob helpers |
| `src/lib/api.ts` | `/api` client, owner/admin tokens, hydration |
| `src/lib/crop.ts` | corner auto-detect, perspective warp, orientation overlay |
| `src/lib/stage.ts` | Three.js scene, layout, pointer/wheel, animation loop |
| `src/styles/global.css` | Tailwind v4 + shadcn tokens mapped to the archive palette and fonts |
| `worker/index.js` | unchanged Cloudflare Worker (D1 + R2 + assets binding) |
| `legacy/pack-archive.html` | the previous single-file app, for reference |

## Run locally

```bash
export PATH="$HOME/.local/bin:$PATH"
cd ~/Downloads/"Sigaret Project Astro"
npm install
npm run build                       # outputs dist/
wrangler d1 migrations apply sigaret-db --local
CLOUDFLARE_ACCOUNT_ID=99ab71a2432ef800b58f52c16bbf56bf wrangler dev --port 8787 --local
```

Open http://localhost:8787. `wrangler.jsonc` now points `assets.directory` at `./dist` and `main` at `worker/index.js`. `npm run dev` starts Astro dev on 4321 and proxies `/api` and `/img` to a worker running on 8787.

## Original project notes

# Sigaret Pack archive

A WebGL gallery of cigarette pack designs. The page is static HTML; packs live in Cloudflare D1 and their images in R2, served through one Worker.

- Live: https://sigaret.tommaso-99a.workers.dev
- Worker: `sigaret`, account Tommaso (`99ab71a2432ef800b58f52c16bbf56bf`)
- D1: `sigaret-db` (binding `DB`)
- R2: `sigaret` bucket (binding `BUCKET`), images under `packs/<id>/`
- Static assets: `public/` (binding `ASSETS`)

## Files

| Path | What |
|---|---|
| `public/index.html` | the archive app (single file, storage talks to `/api` and `/img`) |
| `public/vendor/three.min.js` | Three.js r128, self-hosted |
| `src/index.js` | Worker: `/api/packs`, `/api/session`, `/img/packs/<id>/<file>` |
| `migrations/0001_init.sql` | D1 schema (`packs` table) |
| `wrangler.jsonc` | bindings, assets, account id |
| `.dev.vars` | local `ADMIN_TOKEN` for `wrangler dev` (gitignored) |

## Who can do what

**Everyone** who opens the link can browse and add packs. Adding a pack needs no token and no account. When a pack is created, the Worker generates a random owner token for it (48 hex chars), stores only its SHA-256 hash in D1 (`packs.owner_hash`) and returns the token once in the POST response. The browser keeps tokens in its own localStorage as `pa.owned` (a map of pack id to token), so they never leave the device they were created on.

**Editing and deleting** a pack requires either that pack's owner token or the admin token. The Worker checks both on every PUT/DELETE and answers 403 otherwise. In the UI, a visitor sees `Edit` and `Delete` only on packs they uploaded; on anyone else's pack those buttons are hidden and a small line says "Uploaded by a visitor. Only the uploader can edit or delete it."

**Admin mode** is Tommaso's master key. Click the `Visitor` button in the header, paste the admin token, and it becomes `Admin` with the indicator dot in the accent colour. That browser can then edit and delete every pack, and the admin token is sent instead of the per-pack token. Choosing `Lock (remove token)` drops back to Visitor; packs uploaded from that browser are still editable through their own owner tokens.

Limits worth knowing: clearing site data or using a different browser loses the local owner tokens, so those packs can only be edited by the admin after that. There are no user accounts and no recovery beyond the admin token.

**Drafts.** A pack with fewer than six faces is a draft. Drafts are excluded from `GET /api/packs`, `GET /api/packs/:id` returns them only to the uploader (or admin), and their images are only served to the uploader. In the UI the uploader sees a draft in the grid and row views with reduced opacity (0.42) and a `Draft · N of 6 sides` label in the panel; everyone else never receives it.

**Add pack wizard.** `Add pack` opens a full-screen, mobile-first wizard: an intro explaining the six sides, then one step per side (front required, back, left, right, top, bottom) with `Take photo` (camera), `Upload from library` and, after the front, `Skip this side`. The front step shows an example photo (Liqun, CC0, `public/assets/example-front.jpg`). Each confirmed photo is saved immediately as a draft after the first side, so skipping or closing never loses work. After step 6 a finish screen lists captured/missing sides and asks for the name; saving publishes a pack once all six sides exist, otherwise leaves it as a draft. Missing sides can be added later with `Edit`.

**Photo editor.** Crop is full-screen on phones with larger corner handles (17 px, 48 px hit radius) and a 30 px touch margin. On a phone held upright, a landscape photo is turned 90° by default when the editor opens, so the picture fills the screen; the Rotate button is hidden there because turning the side happens after the crop. After `Use this crop` it shows an orientation check: the straightened side with a translucent guide overlay (TOP band, FRONT edge bar for the sides, FRONT EDGE bar for top/bottom) and `Rotate 90°` until the side is oriented correctly, then `Looks right`. On desktop the crop stage keeps its Rotate button and never pre-rotates the photo.

The admin token lives in `.dev.vars` on disk. Change it with:

```bash
printf '%s' "new-token" | wrangler secret put ADMIN_TOKEN
```

then update `.dev.vars` to match.

## Commands

Wrangler lives at `~/.local/bin`; in non-interactive shells run `export PATH="$HOME/.local/bin:$PATH"` first.

```bash
export CLOUDFLARE_ACCOUNT_ID=99ab71a2432ef800b58f52c16bbf56bf

wrangler dev --port 8787          # local D1 + R2
wrangler deploy                   # ship Worker + assets
wrangler d1 migrations apply sigaret-db --local
wrangler d1 migrations apply sigaret-db --remote
```

## API

| Method | Path | Auth | Does |
|---|---|---|---|
| GET | `/api/packs` | no | list packs, metadata and image names (owner hash is never returned) |
| POST | `/api/packs` | no | multipart: `data` JSON + `front`, `back`, `left`, `right`, `top`, `bottom`, `gallery` files. Returns `{ pack, ownerToken }` |
| PUT | `/api/packs/:id` | owner token or admin | multipart: `data`, optional new files, `keep` JSON listing kept image names |
| DELETE | `/api/packs/:id` | owner token or admin | removes the row and every R2 object under `packs/<id>/` |
| GET | `/api/session` | token header | `{ write: true/false }`, true only for the admin token |
| GET | `/img/packs/:id/<file>` | no | image bytes from R2, ETag + immutable cache |

Image names carry a content hash (`front-662b7bea.jpg`), so a replaced image gets a new URL and old cached copies can never conflict.
