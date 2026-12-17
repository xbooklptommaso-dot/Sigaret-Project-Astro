import { useEffect, useRef, useState } from "react";
import { AlertCircleIcon, UploadIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BlobImg } from "@/components/BlobImg";
import { CropEditor } from "@/components/CropEditor";
import { apiUpdate } from "@/lib/api";
import {
  FACE_LABEL,
  FACE_SLOTS,
  computeMetaFromBlobs,
  shrink,
  type FaceSlot,
  type Pack,
  type PackFields,
} from "@/lib/packs";

interface SlotDraft {
  blob: Blob;
  orig: boolean;
  origName?: string | null;
}

interface GalleryDraft {
  blob: Blob;
  orig: boolean;
  origName?: string | null;
}

interface Props {
  pack: Pack | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function EditPackDialog({ pack, onOpenChange, onSaved }: Props) {
  const [name, setName] = useState("");
  const [nameZh, setNameZh] = useState("");
  const [year, setYear] = useState("");
  const [origin, setOrigin] = useState("");
  const [story, setStory] = useState("");
  const [hMm, setHMm] = useState("");
  const [wMm, setWMm] = useState("");
  const [dMm, setDMm] = useState("");
  const [slots, setSlots] = useState<Partial<Record<FaceSlot, SlotDraft>>>({});
  const [gallery, setGallery] = useState<GalleryDraft[]>([]);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [crop, setCrop] = useState<{ file: Blob; kind: FaceSlot } | null>(null);

  const pendingSlotRef = useRef<FaceSlot | null>(null);
  const camInputRef = useRef<HTMLInputElement>(null);
  const libInputRef = useRef<HTMLInputElement>(null);
  const galInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!pack) return;
    setName(pack.name);
    setNameZh(pack.nameZh || "");
    setYear(pack.year || "");
    setOrigin(pack.origin || "");
    setStory(pack.story || "");
    setHMm(pack.manual?.h ? String(pack.manual.h) : "");
    setWMm(pack.manual?.w ? String(pack.manual.w) : "");
    setDMm(pack.manual?.d ? String(pack.manual.d) : "");
    setErr("");
    setSaving(false);
    setCrop(null);
    const s: Partial<Record<FaceSlot, SlotDraft>> = {};
    for (const k of FACE_SLOTS) {
      const b = pack[k];
      if (b) s[k] = { blob: b, orig: true, origName: pack.images[k] || null };
    }
    setSlots(s);
    setGallery(pack.gallery.map((b, i) => ({ blob: b, orig: true, origName: pack.images.gallery[i] || null })));
  }, [pack]);

  const pickSlot = (kind: FaceSlot, camera: boolean) => {
    pendingSlotRef.current = kind;
    const inp = camera ? camInputRef.current : libInputRef.current;
    if (!inp) return;
    inp.value = "";
    inp.click();
  };

  const onSlotFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    const kind = pendingSlotRef.current;
    pendingSlotRef.current = null;
    e.target.value = "";
    if (!f || !kind || !f.type.startsWith("image/")) return;
    setCrop({ file: f, kind });
  };

  const onGalleryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fs = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (fs.length) setGallery((g) => g.concat(fs.map((f) => ({ blob: f, orig: false }))));
  };

  const onCropDone = (kind: FaceSlot, blob: Blob) => {
    setCrop(null);
    setSlots((s) => ({ ...s, [kind]: { blob, orig: false } }));
  };

  const num = (v: string) => {
    const n = parseFloat(v);
    return n > 0 ? n : 0;
  };

  const save = async () => {
    if (!pack || saving) return;
    const nm = name.trim();
    if (!nm) {
      setErr("Give the pack a name.");
      return;
    }
    if (!slots.front) {
      setErr("Add a front image. It becomes the texture of the box.");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const man = { h: num(hMm), w: num(wMm), d: num(dMm) };
      const files: Partial<Record<FaceSlot, Blob>> = {};
      const keepFaces: Partial<Record<FaceSlot, string | null>> = {};
      const facesForMeta: Partial<Record<FaceSlot, Blob>> = {};

      for (const k of FACE_SLOTS) {
        const s = slots[k];
        if (!s) {
          keepFaces[k] = null;
          continue;
        }
        if (s.orig) {
          keepFaces[k] = s.origName || null;
          facesForMeta[k] = s.blob;
        } else {
          const shrunk = await shrink(s.blob, 1400);
          files[k] = shrunk;
          facesForMeta[k] = shrunk;
        }
      }
      const galleryNew: Blob[] = [];
      const galleryKeep: string[] = [];
      for (const g of gallery) {
        if (g.orig && g.origName) galleryKeep.push(g.origName);
        else galleryNew.push(await shrink(g.blob, 1800));
      }
      const meta = await computeMetaFromBlobs(facesForMeta, man);
      const fields: PackFields = {
        name: nm,
        nameZh: nameZh.trim(),
        year: year.trim(),
        origin: origin.trim(),
        story: story.trim(),
        dims: meta.dims,
        manual: man,
        colors: meta.colors,
        sortHue: meta.sortHue,
      };
      await apiUpdate(pack.id, fields, files, { faces: keepFaces, gallery: galleryKeep }, galleryNew);
      onSaved();
      onOpenChange(false);
    } catch (e: any) {
      setErr("Could not save: " + (e?.message || "unknown error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={!!pack} onOpenChange={(o) => onOpenChange(o)}>
        <DialogContent
          showCloseButton={false}
          className="left-0 top-0 flex h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-y-auto p-4 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[min(900px,100dvh)] sm:w-[min(680px,calc(100%-2rem))] sm:max-w-[680px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:p-6"
        >
          <DialogTitle>Edit pack</DialogTitle>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="edName">
                Name
              </Label>
              <Input id="edName" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off"  />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="edZh">
                Chinese name
              </Label>
              <Input id="edZh" value={nameZh} onChange={(e) => setNameZh(e.target.value)} autoComplete="off"  />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="edYear">
                Year or era
              </Label>
              <Input id="edYear" value={year} onChange={(e) => setYear(e.target.value)} autoComplete="off"  />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="edOrigin">
                Origin
              </Label>
              <Input id="edOrigin" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Factory, city or province" autoComplete="off"  />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <Label htmlFor="edStory">
                Story
              </Label>
              <Textarea id="edStory" rows={5} value={story} onChange={(e) => setStory(e.target.value)}  />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:grid-cols-3">
              {FACE_SLOTS.map((k) => {
                const it = slots[k];
                const lbl = FACE_LABEL[k];
                return (
                  <div key={k} className="flex flex-col gap-1">
                    <span className="text-sm font-medium">{lbl}</span>
                    <div className="relative flex min-h-[168px] flex-col rounded-lg border border-dashed bg-muted/50 p-2">
                      <div className="grid min-h-0 flex-1 place-items-center overflow-hidden">
                        {it ? (
                          <BlobImg blob={it.blob} alt={lbl} className="max-h-[120px] max-w-full object-contain" />
                        ) : (
                          <span className="px-1 text-center text-xs text-muted-foreground">
                            {k === "front" ? "Front face" : k === "back" ? "Back face" : lbl === "Top" ? "Top, front edge at the bottom" : lbl === "Bottom" ? "Bottom, front edge at the top" : k === "left" ? "Left side, front on the right" : "Right side, front on the left"}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 grid gap-1">
                        <Button type="button" variant="outline" size="sm" className="h-8 w-full text-xs" onClick={() => pickSlot(k, true)}>
                          {it ? "Retake" : "Take photo"}
                        </Button>
                        <Button type="button" variant="outline" size="sm" className="h-8 w-full text-xs" onClick={() => pickSlot(k, false)}>
                          Upload
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-xs text-muted-foreground sm:col-span-2">
              Photograph the pack flat and square-on. After each photo you drag four corners onto the pack and it is straightened for you, then you check the orientation. The box takes its proportions from the result: front gives width to height, a side (or the top or bottom) gives depth. Only the front is required. Measurements below are optional and override the estimate.
            </p>

            <div className="grid grid-cols-3 gap-2.5 sm:col-span-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="edH">
                  Height mm
                </Label>
                <Input id="edH" type="number" min={1} step={0.1} inputMode="decimal" value={hMm} onChange={(e) => setHMm(e.target.value)}  />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="edW">
                  Width mm
                </Label>
                <Input id="edW" type="number" min={1} step={0.1} inputMode="decimal" value={wMm} onChange={(e) => setWMm(e.target.value)}  />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="edD">
                  Depth mm
                </Label>
                <Input id="edD" type="number" min={1} step={0.1} inputMode="decimal" value={dMm} onChange={(e) => setDMm(e.target.value)}  />
              </div>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-medium">Marketing images</span>
              <Button
                type="button"
                variant="outline"
                className="h-16 w-full justify-center border-dashed text-muted-foreground"
                onClick={() => galInputRef.current?.click()}
              >
                <UploadIcon /> Drop one or more images, or click
              </Button>
              {gallery.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {gallery.map((g, i) => (
                    <figure key={i} className="relative m-0">
                      <BlobImg blob={g.blob} alt={`Marketing image ${i + 1}`} className="block h-18 w-auto rounded-md border" />
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon-xs"
                        aria-label={`Remove image ${i + 1}`}
                        className="absolute right-1 top-1"
                        onClick={() => setGallery((cur) => cur.filter((_, idx) => idx !== i))}
                      >
                        ✕
                      </Button>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          </div>

          {err && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>{err}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="max-w-[40ch] text-xs text-muted-foreground">Packs and images are saved to the shared archive.</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="button" className="h-10" onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save pack"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <input ref={camInputRef} data-edit-cam type="file" accept="image/*" capture="environment" className="hidden" onChange={onSlotFile} />
      <input ref={libInputRef} data-edit-lib type="file" accept="image/*" className="hidden" onChange={onSlotFile} />
      <input ref={galInputRef} data-edit-gal type="file" accept="image/*" multiple className="hidden" onChange={onGalleryFile} />

      {crop && (
        <CropEditor
          file={crop.file}
          kind={crop.kind}
          label={FACE_LABEL[crop.kind]}
          onDone={(blob) => onCropDone(crop.kind, blob)}
          onCancel={() => setCrop(null)}
        />
      )}
    </>
  );
}
