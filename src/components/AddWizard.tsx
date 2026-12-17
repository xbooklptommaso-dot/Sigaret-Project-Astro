import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CropEditor } from "@/components/CropEditor";
import { useBlobUrl } from "@/hooks";
import { apiCreate, apiUpdate, normalizeImages } from "@/lib/api";
import {
  FACE_LABEL,
  FACE_SLOTS,
  FACE_TIP,
  computeMetaFromBlobs,
  type FaceSlot,
  type PackFields,
  type RemoteImages,
} from "@/lib/packs";

const EMPTY_REMOTE: RemoteImages = { front: null, back: null, left: null, right: null, top: null, bottom: null, gallery: [] };

function BlobImg({ blob, alt, className }: { blob: Blob; alt: string; className?: string }) {
  const url = useBlobUrl(blob);
  if (!url) return null;
  return <img src={url} alt={alt} className={className} />;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}

type View = "intro" | "side" | "finish";

export function AddWizard({ open, onOpenChange, onChanged }: Props) {
  const [view, setView] = useState<View>("intro");
  const [step, setStep] = useState(0);
  const [faces, setFaces] = useState<Partial<Record<FaceSlot, Blob>>>({});
  const [packId, setPackId] = useState<string | null>(null);
  const [name, setName] = useState("Untitled pack");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const [crop, setCrop] = useState<{ file: Blob; kind: FaceSlot } | null>(null);

  const facesRef = useRef<Partial<Record<FaceSlot, Blob>>>({});
  const pendingRef = useRef<Partial<Record<FaceSlot, boolean>>>({});
  const remoteRef = useRef<RemoteImages>(EMPTY_REMOTE);
  const packIdRef = useRef<string | null>(null);
  const nameRef = useRef("Untitled pack");
  const statusRef = useRef<"idle" | "saving" | "saved" | "error">("idle");
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingPickRef = useRef<FaceSlot | null>(null);
  const camInputRef = useRef<HTMLInputElement>(null);
  const libInputRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setView("intro");
    setStep(0);
    setFaces({});
    setPackId(null);
    setName("Untitled pack");
    setStatus("idle");
    setError("");
    setCrop(null);
    facesRef.current = {};
    pendingRef.current = {};
    remoteRef.current = EMPTY_REMOTE;
    packIdRef.current = null;
    nameRef.current = "Untitled pack";
    statusRef.current = "idle";
    saveChainRef.current = Promise.resolve();
  }, []);

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const setStat = (s: "idle" | "saving" | "saved" | "error", msg = "") => {
    statusRef.current = s;
    setStatus(s);
    setError(msg);
  };

  const queueSave = useCallback(
    (overrideName?: string): Promise<void> => {
      setStat("saving");
      const run = async () => {
        const latest = facesRef.current;
        if (!latest.front) return;
        const nm = overrideName !== undefined ? overrideName : nameRef.current;
        const meta = await computeMetaFromBlobs(latest);
        const fields: PackFields = {
          name: nm || "Untitled pack",
          nameZh: "",
          year: "",
          origin: "",
          story: "",
          dims: meta.dims,
          manual: { h: 0, w: 0, d: 0 },
          colors: meta.colors,
          sortHue: meta.sortHue,
        };
        let rec;
        if (!packIdRef.current) {
          const files: Partial<Record<FaceSlot, Blob>> = {};
          for (const k of FACE_SLOTS) if (latest[k]) files[k] = latest[k];
          const body = await apiCreate(fields, files);
          rec = body.pack;
          packIdRef.current = rec.id;
          setPackId(rec.id);
        } else {
          const newFiles: Partial<Record<FaceSlot, Blob>> = {};
          const keepFaces: Partial<Record<FaceSlot, string | null>> = {};
          for (const k of FACE_SLOTS) {
            if (pendingRef.current[k] && latest[k]) newFiles[k] = latest[k];
            keepFaces[k] = !pendingRef.current[k] && remoteRef.current[k] ? remoteRef.current[k] : null;
          }
          const body = await apiUpdate(packIdRef.current, fields, newFiles, { faces: keepFaces, gallery: remoteRef.current.gallery || [] });
          rec = body.pack;
        }
        remoteRef.current = normalizeImages(rec.images);
        pendingRef.current = {};
        setStat("saved");
        onChanged();
      };
      saveChainRef.current = saveChainRef.current
        .catch(() => {})
        .then(run)
        .catch((e) => {
          setStat("error", e?.message || "Could not save. Check the connection and try again.");
        });
      return saveChainRef.current;
    },
    [onChanged]
  );

  const closeNow = () => {
    saveChainRef.current
      .catch(() => {})
      .then(() => {
        onChanged();
        onOpenChange(false);
      });
  };

  const onFaceDone = (kind: FaceSlot, blob: Blob) => {
    setCrop(null);
    const next = { ...facesRef.current, [kind]: blob };
    facesRef.current = next;
    setFaces(next);
    pendingRef.current[kind] = true;
    queueSave();
  };

  const pick = (kind: FaceSlot, camera: boolean) => {
    pendingPickRef.current = kind;
    const inp = camera ? camInputRef.current : libInputRef.current;
    if (!inp) return;
    inp.value = "";
    inp.click();
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    const kind = pendingPickRef.current;
    pendingPickRef.current = null;
    e.target.value = "";
    if (!f || !kind) return;
    if (!f.type || !f.type.startsWith("image/")) return;
    setCrop({ file: f, kind });
  };

  const side = FACE_SLOTS[step];
  const has = !!(side && faces[side]);
  const last = step >= FACE_SLOTS.length - 1;

  const nextStep = () => {
    if (step >= FACE_SLOTS.length - 1) setView("finish");
    else setStep(step + 1);
  };

  const saveFinish = async () => {
    const n = name.trim();
    if (!n) {
      setStat("error", "Give the pack a name first.");
      return;
    }
    nameRef.current = n;
    await queueSave(n);
    if (statusRef.current === "saved") {
      onChanged();
      onOpenChange(false);
    }
  };

  const missing = FACE_SLOTS.filter((k) => !faces[k]);

  const statusBlock =
    status === "error" && error ? (
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertDescription className="flex flex-wrap items-center gap-2">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => queueSave()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    ) : status === "saving" ? (
      <p className="text-center text-xs text-muted-foreground">Saving…</p>
    ) : status === "saved" ? (
      <p className="text-center text-xs text-muted-foreground">
        {FACE_SLOTS.some((k) => !remoteRef.current[k]) ? "Saved as draft" : "Saved"}
      </p>
    ) : (
      <p className="min-h-4 text-center text-xs text-muted-foreground" />
    );

  const stepTitle = view === "intro" ? "Add a pack" : view === "finish" ? "Finish the pack" : FACE_LABEL[side];
  const stepLabel = view === "intro" ? "New pack" : view === "finish" ? "Almost done" : `Step ${step + 1} of ${FACE_SLOTS.length}`;

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : closeNow())}>
        <DialogContent
          showCloseButton={false}
          className="left-0 top-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 p-0 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[min(880px,100dvh)] sm:w-[min(520px,100%)] sm:max-w-[520px] sm:-translate-x-1/2 sm:-translate-y-1/2"
        >
          <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-[calc(env(safe-area-inset-top)+14px)] sm:px-5 sm:pt-5">
            <div>
              <p className="text-xs font-medium text-primary">{stepLabel}</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight">{stepTitle}</h2>
            </div>
            {view !== "intro" && (
              <Button variant="ghost" size="icon" onClick={closeNow} aria-label="Close">
                ✕
              </Button>
            )}
          </header>

          {view !== "intro" && (
            <div className="px-5 pb-3">
              <Progress value={((step + (view === "finish" ? 1 : has ? 1 : 0)) / FACE_SLOTS.length) * 100} className="h-1" />
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-3">
            {view === "intro" && (
              <>
                <p className="max-w-[46ch] text-base font-medium">
                  A pack has six sides: front, back, left, right, top and bottom.
                </p>
                <p className="max-w-[46ch] text-sm">
                  Photograph each side flat and square-on. You can skip a side for now: the pack is saved as a draft, visible only to you in the grid, until every side is in.
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {FACE_SLOTS.map((k) => (
                    <Badge key={k} variant="outline" className="h-8 justify-start px-2 text-muted-foreground">
                      {FACE_LABEL[k]}
                    </Badge>
                  ))}
                </div>
              </>
            )}

            {view === "side" && (
              <>
                <p className="max-w-[46ch] text-base font-medium">{FACE_TIP[side]}</p>
                {!has && side === "front" && (
                  <figure className="m-0 flex flex-col gap-1.5">
                    <img
                      src="/assets/example-front.jpg"
                      alt="Example: a Liqun pack photographed flat and square-on"
                      className="block max-h-[30vh] w-full rounded-lg border bg-muted object-contain sm:max-h-[34vh]"
                    />
                    <figcaption className="text-xs text-muted-foreground">
                      Example: lay the pack flat, square-on, plain background, the whole pack in the frame.
                    </figcaption>
                  </figure>
                )}
                {has && (
                  <div className="grid max-h-[42vh] min-h-[28vh] place-items-center overflow-hidden rounded-lg border bg-muted p-2 sm:min-h-[180px]">
                    <BlobImg blob={faces[side]!} alt={`${FACE_LABEL[side]} preview`} className="block max-h-[40vh] max-w-full object-contain" />
                  </div>
                )}
                {side === "front" && !has && <p className="text-xs text-muted-foreground">The front is required: it becomes the face of the pack.</p>}
                {statusBlock}
              </>
            )}

            {view === "finish" && (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {FACE_SLOTS.map((k) => {
                    const ok = !!faces[k];
                    return (
                      <Badge
                        key={k}
                        variant="outline"
                        className={
                          "h-8 justify-between px-2 " +
                          (ok ? "border-foreground text-foreground" : "text-muted-foreground")
                        }
                      >
                        {FACE_LABEL[k]}
                        <b>{ok ? "✓" : "missing"}</b>
                      </Badge>
                    );
                  })}
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="wizName">
                    Pack name
                  </Label>
                  <Input
                    id="wizName"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      nameRef.current = e.target.value;
                    }}
                    autoComplete="off"
                    className="h-11 text-base sm:h-10"
                  />
                </div>
                <p className="text-[13px] text-muted-foreground">
                  {missing.length
                    ? `Missing ${missing.length} side${missing.length === 1 ? "" : "s"}. Saved as a draft only you can see in the grid, shown darker. Open the pack and tap Edit to add the missing sides later.`
                    : "All six sides are in. Saving publishes the pack to the archive for everyone."}
                </p>
                {statusBlock}
              </>
            )}
          </div>

          <footer className="flex flex-col gap-2 border-t bg-popover px-5 pb-[calc(env(safe-area-inset-bottom)+14px)] pt-3">
            {view === "intro" && (
              <>
                <Button className="h-12 w-full text-base font-medium sm:h-10 sm:text-sm" onClick={() => setView("side")}>
                  Start with the front
                </Button>
                <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={closeNow}>
                  Cancel
                </Button>
              </>
            )}
            {view === "side" && has && (
              <>
                <Button className="h-12 w-full text-base font-medium sm:h-10 sm:text-sm" onClick={nextStep}>
                  {last ? "Finish" : `Next: ${FACE_LABEL[FACE_SLOTS[step + 1]]}`}
                </Button>
                <Button variant="outline" className="h-11 w-full sm:h-9" onClick={() => pick(side, true)}>
                  Retake photo
                </Button>
                <Button variant="outline" className="h-11 w-full sm:h-9" onClick={() => pick(side, false)}>
                  Replace from library
                </Button>
                {side !== "front" && (
                  <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={nextStep}>
                    Skip this side
                  </Button>
                )}
              </>
            )}
            {view === "side" && !has && (
              <>
                <Button className="h-12 w-full text-base font-medium sm:h-10 sm:text-sm" onClick={() => pick(side, true)}>
                  Take photo
                </Button>
                <Button variant="outline" className="h-11 w-full sm:h-9" onClick={() => pick(side, false)}>
                  Upload from library
                </Button>
                {side !== "front" && (
                  <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={nextStep}>
                    Skip this side
                  </Button>
                )}
              </>
            )}
            {view === "side" && step > 0 && (
              <Button variant="ghost" className="h-10 w-full text-muted-foreground" onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            {view === "finish" && (
              <Button className="h-12 w-full text-base font-medium sm:h-10 sm:text-sm" onClick={saveFinish} disabled={status === "saving"}>
                {missing.length ? "Save draft" : "Save pack"}
              </Button>
            )}
          </footer>
        </DialogContent>
      </Dialog>

      <input ref={camInputRef} data-wiz-cam type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      <input ref={libInputRef} data-wiz-lib type="file" accept="image/*" className="hidden" onChange={onFile} />

      {crop && (
        <CropEditor
          file={crop.file}
          kind={crop.kind}
          label={FACE_LABEL[crop.kind]}
          onDone={(blob) => onFaceDone(crop.kind, blob)}
          onCancel={() => setCrop(null)}
        />
      )}
    </>
  );
}
