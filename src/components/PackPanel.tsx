import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { isDraft, sidesCount, type Pack } from "@/lib/packs";

interface Props {
  pack: Pack | null;
  admin: boolean;
  owned: Record<string, string>;
  isMobile: boolean;
  showBack: boolean;
  onClose: () => void;
  onFlip: () => void;
  onEdit: (pack: Pack) => void;
  onDelete: (pack: Pack) => void;
  onLightbox: (url: string) => void;
}

export function PackPanel({ pack, admin, owned, isMobile, showBack, onClose, onFlip, onEdit, onDelete, onLightbox }: Props) {
  const [armed, setArmed] = useState(false);
  const [galUrls, setGalUrls] = useState<string[]>([]);
  const galRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setArmed(false);
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, [pack?.id]);

  useEffect(() => {
    if (!pack) {
      setGalUrls([]);
      return;
    }
    const urls = pack.gallery.map((b) => URL.createObjectURL(b));
    setGalUrls(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [pack]);

  if (!pack) {
    return <Sheet open={false} onOpenChange={() => {}} />;
  }

  const canManage = admin || !!owned[pack.id];
  const draft = isDraft(pack);
  const metaBits: string[] = [];
  if (draft) metaBits.push(`Draft · ${sidesCount(pack)} of 6 sides`);
  const yp = [pack.year, pack.origin].filter(Boolean).join(" · ");
  if (yp) metaBits.push(yp);
  const dm = pack.dims;
  const dimsText = dm ? `W × H × D ≈ ${dm.w} × ${dm.h} × ${dm.d} mm · ${dm.est ? "estimated" : "from images"}` : "";
  const storyText = pack.story || (canManage ? "No story written yet. Use Edit to add one." : "No story written yet.");

  const scrollGal = (dir: number) => {
    const el = galRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  const clickDelete = () => {
    if (!armed) {
      setArmed(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setArmed(false), 3500);
      return;
    }
    setArmed(false);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    onDelete(pack);
  };

  return (
    <Sheet open={!!pack} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={"gap-0 p-0 " + (isMobile ? "data-[side=bottom]:h-[64dvh]" : "")}
      >
        <SheetTitle className="sr-only">{pack.name}</SheetTitle>
        <SheetDescription className="sr-only">Pack details</SheetDescription>
        <div className="h-full overflow-y-auto p-4 pt-12 max-md:pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <div className="flex flex-col gap-3">
            <p className="m-0 text-xs font-medium text-primary">{metaBits.join(" · ")}</p>
            <h2 className="m-0 text-2xl font-semibold tracking-tight text-balance">{pack.name}</h2>
            {pack.nameZh && <p className="m-0 text-lg font-medium text-muted-foreground">{pack.nameZh}</p>}
            {pack.colors?.length > 0 && (
              <div className="flex gap-1.5" aria-label="Main colors">
                {pack.colors.map((c) => (
                  <span key={c} className="block size-5 rounded-sm border" style={{ background: c }} title={c} />
                ))}
              </div>
            )}
            {dimsText && <p className="m-0 text-xs text-muted-foreground">{dimsText}</p>}

            <h3 className="mb-0 mt-2 text-sm font-medium">Story</h3>
            <p className="m-0 max-w-[62ch] whitespace-pre-wrap text-sm">{storyText}</p>

            <div className="flex items-center justify-between">
              <h3 className="mb-0 mt-2 text-sm font-medium">Marketing images</h3>
              <span className="inline-flex gap-1.5">
                <Button variant="outline" size="icon-sm" aria-label="Previous image" onClick={() => scrollGal(-1)}>
                  <ArrowLeftIcon />
                </Button>
                <Button variant="outline" size="icon-sm" aria-label="Next image" onClick={() => scrollGal(1)}>
                  <ArrowRightIcon />
                </Button>
              </span>
            </div>

            {galUrls.length > 0 ? (
              <div ref={galRef} className="no-scrollbar flex min-w-0 gap-2 overflow-x-auto pb-1.5 [scroll-snap-type:x_mandatory]" tabIndex={0} aria-label="Marketing images">
                {galUrls.map((u, i) => (
                  <button
                    key={u}
                    type="button"
                    aria-label={`Open image ${i + 1}`}
                    className="shrink-0 cursor-zoom-in overflow-hidden rounded-lg border bg-muted p-0 [scroll-snap-align:start]"
                    onClick={() => onLightbox(u)}
                  >
                    <img src={u} alt={`${pack.name} marketing image ${i + 1}`} className="block h-[220px] w-auto max-w-full" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{canManage ? "No marketing images yet. Use Edit to add some." : "No marketing images yet."}</p>
            )}

            <p className="mb-0 mt-3 text-xs text-muted-foreground">Drag the pack to turn it. Click it to flip.</p>

            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="outline"  onClick={onFlip}>
                {showBack ? "Show front" : "Show back"}
              </Button>
              {canManage && (
                <>
                  <Button variant="outline"  onClick={() => onEdit(pack)}>
                    Edit
                  </Button>
                  <Button variant="destructive"  onClick={clickDelete}>
                    {armed ? "Click again to delete" : "Delete"}
                  </Button>
                </>
              )}
            </div>
            {!canManage && (
              <p className="m-0 text-xs text-muted-foreground">Uploaded by a visitor. Only the uploader can edit or delete it.</p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
