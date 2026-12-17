CREATE TABLE IF NOT EXISTS packs (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  name_zh    TEXT NOT NULL DEFAULT '',
  year       TEXT NOT NULL DEFAULT '',
  origin     TEXT NOT NULL DEFAULT '',
  story      TEXT NOT NULL DEFAULT '',
  dims_h     REAL NOT NULL DEFAULT 0,
  dims_w     REAL NOT NULL DEFAULT 0,
  dims_d     REAL NOT NULL DEFAULT 0,
  dims_est   INTEGER NOT NULL DEFAULT 0,
  manual_h   REAL NOT NULL DEFAULT 0,
  manual_w   REAL NOT NULL DEFAULT 0,
  manual_d   REAL NOT NULL DEFAULT 0,
  colors     TEXT NOT NULL DEFAULT '[]',
  sort_hue   REAL NOT NULL DEFAULT 0,
  images     TEXT NOT NULL DEFAULT '{}',
  added      INTEGER NOT NULL,
  updated    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_packs_added ON packs(added);
