// @ts-nocheck
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ORIENT_HINTS,
  autoQuad,
  blobFromCanvas,
  cropToCanvas,
  drawOrientOverlay,
  insetQuad,
  isConvex,
  isTouchUI,
  loadImgEl,
  orientCanvasFor,
  orientQuad,
  outSize,
  prepareSource,
  smallImageData,
  warp,
} from "@/lib/crop";
import { clamp, type FaceSlot } from "@/lib/packs";
import { useIsMobile } from "@/hooks";

interface Props {
  file: Blob;
  kind: FaceSlot;
  label: string;
  onDone: (blob: Blob) => void;
  onCancel: () => void;
}

export function CropEditor({ file, kind, label, onDone, onCancel }: Props) {
  const narrow = useIsMobile();
  const [stage, setStage] = useState<"crop" | "orient">("crop");
  const [rot, setRot] = useState(0);
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const stageBoxRef = useRef<HTMLDivElement>(null);
  const orientBoxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const prevRef = useRef<HTMLCanvasElement>(null);
  const orientRef = useRef<HTMLCanvasElement>(null);

  const srcRef = useRef<HTMLCanvasElement | null>(null);
  const smallRef = useRef<{ data: ImageData; k: number } | null>(null);
  const quadRef = useRef<any>(null);
  const activeRef = useRef(-1);
  const padRef = useRef(14);
  const scRef = useRef(1);
  const iwRef = useRef(0);
  const ihRef = useRef(0);
  const dprRef = useRef(1);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef(stage);
  const rotRef = useRef(rot);
  const rafRef = useRef(0);
  stageRef.current = stage;
  rotRef.current = rot;

  const layoutCrop = useCallback(() => {
    const src = srcRef.current, st = stageBoxRef.current, cv = canvasRef.current;
    if (!src || !st || !cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const touch = isTouchUI();
    const pad = touch ? 30 : 14;
    padRef.current = pad;
    const sc = Math.min(Math.max(40, st.clientWidth - 2 * pad) / src.width, Math.max(40, st.clientHeight - 2 * pad) / src.height);
    scRef.current = sc;
    const iw = Math.max(40, Math.round(src.width * sc)), ih = Math.max(40, Math.round(src.height * sc));
    iwRef.current = iw;
    ihRef.current = ih;
    const cw = iw + 2 * pad, ch = ih + 2 * pad;
    cv.style.width = cw + "px";
    cv.style.height = ch + "px";
    cv.width = Math.round(cw * dpr);
    cv.height = Math.round(ch * dpr);
    dprRef.current = dpr;
  }, []);

  const drawCrop = useCallback(() => {
    const src = srcRef.current, cv = canvasRef.current, quad = quadRef.current;
    if (!src || !cv || !quad) return;
    const g = cv.getContext("2d")!;
    const sc = scRef.current, pad = padRef.current, iw = iwRef.current, ih = ihRef.current, dpr = dprRef.current;
    const touch = isTouchUI();
    const q = quad.map((p: number[]) => [p[0] * sc + pad, p[1] * sc + pad]);
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#a8322b";
    const cw = cv.width / dpr, ch = cv.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    g.drawImage(src, pad, pad, iw, ih);
    g.save();
    g.beginPath();
    g.rect(pad, pad, iw, ih);
    g.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]);
    g.closePath();
    g.fillStyle = "rgba(0,0,0,0.5)";
    g.fill("evenodd");
    g.restore();
    g.beginPath();
    g.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]);
    g.closePath();
    g.lineWidth = 2;
    g.strokeStyle = accent;
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = "rgba(255,255,255,0.45)";
    [1 / 3, 2 / 3].forEach((t) => {
      const a = [q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t];
      const b = [q[3][0] + (q[2][0] - q[3][0]) * t, q[3][1] + (q[2][1] - q[3][1]) * t];
      const c = [q[0][0] + (q[3][0] - q[0][0]) * t, q[0][1] + (q[3][1] - q[0][1]) * t];
      const d = [q[1][0] + (q[2][0] - q[1][0]) * t, q[1][1] + (q[2][1] - q[1][1]) * t];
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.moveTo(c[0], c[1]);
      g.lineTo(d[0], d[1]);
      g.stroke();
    });
    const hr = touch ? 17 : 13;
    q.forEach((p: number[], idx: number) => {
      g.beginPath();
      g.arc(p[0], p[1], hr, 0, Math.PI * 2);
      g.fillStyle = idx === activeRef.current ? accent : "rgba(255,255,255,0.92)";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = accent;
      g.stroke();
      g.beginPath();
      g.arc(p[0], p[1], hr * 0.32, 0, Math.PI * 2);
      g.fillStyle = idx === activeRef.current ? "rgba(255,255,255,0.9)" : accent;
      g.fill();
    });
    // loupe
    const lp = loupeRef.current;
    if (lp) {
      const ai = activeRef.current;
      if (ai >= 0) {
        lp.hidden = false;
        const P = quad[ai];
        const lg = lp.getContext("2d")!;
        lg.fillStyle = "#000";
        lg.fillRect(0, 0, 96, 96);
        lg.drawImage(src, P[0] - 24, P[1] - 24, 48, 48, 0, 0, 96, 96);
        lg.strokeStyle = "rgba(255,255,255,0.9)";
        lg.lineWidth = 1;
        lg.beginPath();
        lg.moveTo(48, 0);
        lg.lineTo(48, 96);
        lg.moveTo(0, 48);
        lg.lineTo(96, 48);
        lg.stroke();
      } else lp.hidden = true;
    }
    // preview + info
    const small = smallRef.current;
    const pv = prevRef.current;
    if (small && pv) {
      const sz = outSize(quad);
      const ratio = sz.w / Math.max(1, sz.h);
      let PW: number, PH: number;
      if (ratio >= 1) {
        PW = 220;
        PH = Math.max(8, Math.round(220 / ratio));
      } else {
        PH = 220;
        PW = Math.max(8, Math.round(220 * ratio));
      }
      const out = warp(small.data, small.data.width, small.data.height, quad.map((p: number[]) => [p[0] * small.k, p[1] * small.k]), PW, PH);
      pv.width = PW;
      pv.height = PH;
      if (out) pv.getContext("2d")!.putImageData(out, 0, 0);
      const txt = "Width to height " + ratio.toFixed(2) + " · about " + Math.round(sz.w) + " × " + Math.round(sz.h) + " px";
      setInfo((prev) => (prev === txt ? prev : txt));
    }
  }, []);

  const scheduleDraw = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      drawCrop();
    });
  }, [drawCrop]);

  const drawOrient = useCallback(() => {
    const crop = cropCanvasRef.current;
    const box = orientBoxRef.current, cv = orientRef.current;
    if (!crop || !box || !cv) return;
    const src = orientCanvasFor(crop, rotRef.current || 0);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const boxW = Math.max(80, box.clientWidth - 16), boxH = Math.max(80, box.clientHeight - 16);
    const sc = Math.min(boxW / src.width, boxH / src.height);
    const w = Math.max(40, Math.round(src.width * sc)), h = Math.max(40, Math.round(src.height * sc));
    cv.style.width = w + "px";
    cv.style.height = h + "px";
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.drawImage(src, 0, 0, w, h);
    drawOrientOverlay(g, w, h, kind);
  }, [kind]);

  // init per file
  useEffect(() => {
    let cancelled = false;
    setStage("crop");
    setRot(0);
    setInfo("");
    activeRef.current = -1;
    loadImgEl(file)
      .then((img) => {
        if (cancelled) return;
        const src = prepareSource(img);
        srcRef.current = src;
        smallRef.current = smallImageData(src);
        quadRef.current = orientQuad(autoQuad(src) || (insetQuad(src, 0.06) as any), kind);
        requestAnimationFrame(() => {
          layoutCrop();
          scheduleDraw();
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [file, kind, layoutCrop, scheduleDraw]);

  // redraw crop when returning from orientation / resizing
  useEffect(() => {
    if (stage !== "crop") return;
    const src = srcRef.current;
    if (!src) return;
    layoutCrop();
    scheduleDraw();
  }, [stage, narrow, layoutCrop, scheduleDraw]);

  useEffect(() => {
    if (stage !== "orient") return;
    const id = requestAnimationFrame(drawOrient);
    return () => cancelAnimationFrame(id);
  }, [stage, rot, narrow, drawOrient]);

  useEffect(() => {
    const onResize = () => {
      if (stageRef.current === "orient") drawOrient();
      else {
        layoutCrop();
        scheduleDraw();
      }
    };
    window.addEventListener("resize", onResize);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [drawOrient, layoutCrop, onCancel, scheduleDraw]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!quadRef.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const pad = padRef.current;
    const x = e.clientX - r.left - pad, y = e.clientY - r.top - pad;
    let bi = -1;
    let bd = isTouchUI() ? 48 : 36;
    quadRef.current.forEach((p: number[], i: number) => {
      const dd = Math.hypot(p[0] * scRef.current - x, p[1] * scRef.current - y);
      if (dd < bd) {
        bd = dd;
        bi = i;
      }
    });
    if (bi < 0) return;
    activeRef.current = bi;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    e.preventDefault();
    scheduleDraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!quadRef.current || activeRef.current < 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const pad = padRef.current;
    const src = srcRef.current;
    if (!src) return;
    quadRef.current[activeRef.current] = [
      clamp((e.clientX - r.left - pad) / scRef.current, 0, src.width),
      clamp((e.clientY - r.top - pad) / scRef.current, 0, src.height),
    ];
    scheduleDraw();
  };

  const release = () => {
    activeRef.current = -1;
    scheduleDraw();
  };

  const applyCrop = () => {
    const src = srcRef.current;
    if (!src || !quadRef.current) return;
    if (!isConvex(quadRef.current)) {
      setInfo("Corners cross over: put them in the order top left, top right, bottom right, bottom left.");
      return;
    }
    try {
      cropCanvasRef.current = cropToCanvas(src, quadRef.current);
      setRot(0);
      setStage("orient");
    } catch {
      scheduleDraw();
    }
  };

  const confirmOrient = async () => {
    if (!cropCanvasRef.current || busy) return;
    setBusy(true);
    const out = orientCanvasFor(cropCanvasRef.current, rot);
    const blob = await blobFromCanvas(out);
    setBusy(false);
    onDone(blob);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col gap-2 bg-background px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-[calc(env(safe-area-inset-top)+10px)] md:gap-2.5 md:p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Crop and straighten: ${label.toLowerCase()}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight md:text-xl">
          {stage === "crop" ? `Crop and straighten: ${label.toLowerCase()}` : `Check orientation: ${label.toLowerCase()}`}
        </h2>
      </div>

      {stage === "crop" ? (
        <>
          <p className="hidden text-muted-foreground md:block">Drag the four dots onto the corners of the pack. The preview shows the straightened result.</p>
          <div className="flex min-h-0 flex-1 flex-col gap-2 md:flex-row md:gap-4">
            <div ref={stageBoxRef} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg border bg-muted">
              <canvas
                ref={canvasRef}
                className="crop-canvas"
                aria-label="Photo with four draggable corners"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={release}
                onPointerCancel={release}
              />
              <canvas ref={loupeRef} width={96} height={96} hidden className="pointer-events-none absolute left-2 top-2 h-24 w-24 rounded-full border-2 border-primary bg-black" />
            </div>
            <aside className="flex shrink-0 flex-col gap-2 md:w-[260px] md:gap-2.5">
              <div className="hidden h-[280px] min-h-0 place-items-center rounded-lg border bg-muted p-2 md:grid">
                <canvas ref={prevRef} aria-label="Straightened preview" className="max-h-full max-w-full" />
              </div>
              <p className="min-h-4 text-center text-xs text-muted-foreground md:text-left">{info}</p>
              <div className="flex w-full gap-2">
                <Button
                  variant="outline"
                  className="h-11 flex-1 md:h-8"
                  onClick={() => {
                    const src = srcRef.current;
                    if (!src) return;
                    const q = autoQuad(src);
                    if (q) quadRef.current = orientQuad(q, kind);
                    scheduleDraw();
                  }}
                >
                  Auto-detect
                </Button>
                <Button
                  variant="outline"
                  className="h-11 flex-1 md:h-8"
                  onClick={() => {
                    const src = srcRef.current;
                    if (!src) return;
                    quadRef.current = orientQuad(insetQuad(src, 0.06) as any, kind);
                    scheduleDraw();
                  }}
                >
                  Reset
                </Button>
                {!narrow && (
                  <Button
                    variant="outline"
                    className="h-8 flex-1"
                    onClick={() => {
                      const q = quadRef.current;
                      if (!q) return;
                      quadRef.current = [q[3], q[0], q[1], q[2]];
                      scheduleDraw();
                    }}
                  >
                    Rotate
                  </Button>
                )}
              </div>
              <div className="flex w-full gap-2">
                <Button variant="outline" className="h-12 flex-1 md:h-8" onClick={onCancel}>
                  Cancel
                </Button>
                <Button className="h-12 flex-[2] text-base font-medium md:h-8 md:flex-1 md:text-sm" onClick={applyCrop}>
                  Use this crop
                </Button>
              </div>
            </aside>
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          <p className="text-primary text-xs font-medium">Check the orientation</p>
          <div ref={orientBoxRef} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-lg border bg-muted">
            <canvas ref={orientRef} aria-label="Cropped side with an orientation guide" />
          </div>
          <p className="max-w-[60ch] text-xs text-muted-foreground md:text-sm">{ORIENT_HINTS[kind]}</p>
          <div className="flex flex-col gap-2 md:flex-row">
            <Button variant="outline" className="order-2 h-12 w-full md:order-1 md:h-8 md:w-auto md:flex-1" onClick={() => setStage("crop")}>
              Back to crop
            </Button>
            <Button variant="outline" className="order-1 h-12 w-full md:order-2 md:h-8 md:w-auto md:flex-1" onClick={() => setRot((r) => (r + 1) % 4)}>
              Rotate 90°
            </Button>
            <Button className="order-3 h-14 w-full text-base font-medium md:order-3 md:h-8 md:w-auto md:flex-1 md:text-sm" onClick={confirmOrient} disabled={busy}>
              {busy ? "Saving…" : "Looks right"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
