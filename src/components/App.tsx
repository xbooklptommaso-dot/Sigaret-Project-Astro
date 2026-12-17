import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertCircleIcon } from "lucide-react";
import { Header } from "@/components/Header";
import { PackPanel } from "@/components/PackPanel";
import { AdminDialog } from "@/components/AdminDialog";
import { AddWizard } from "@/components/AddWizard";
import { EditPackDialog } from "@/components/EditPackDialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import { PackStage } from "@/lib/stage";
import { apiDelete, apiList, apiSession, ownedMap, setAdminValidated, store } from "@/lib/api";
import { isDraft, type Pack } from "@/lib/packs";
import { useIsMobile } from "@/hooks";

export default function App() {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [mode, setModeState] = useState<"row" | "grid">(() => (store.get("pa.mode", "row") === "grid" ? "grid" : "row"));
  const [order, setOrderState] = useState<"added" | "hue">(() => (store.get("pa.order", "added") === "hue" ? "hue" : "added"));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<Pack | null>(null);
  const [showBack, setShowBack] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [owned, setOwned] = useState<Record<string, string>>({});
  const [adminOpen, setAdminOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editPack, setEditPack] = useState<Pack | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [noGl, setNoGl] = useState(false);
  const [stageReady, setStageReady] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<PackStage | null>(null);
  const isMobile = useIsMobile();
  const touchOnly = useMemo(() => typeof window !== "undefined" && matchMedia("(hover: none)").matches, []);

  const reload = useCallback(async () => {
    try {
      const list = await apiList();
      setPacks(list);
      setOwned(ownedMap());
    } catch (e: any) {
      setPacks((prev) => prev || []);
      toast.error("Could not load the archive: " + (e?.message || "network error"));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setOwned(ownedMap());
    reload();
    (async () => {
      try {
        const s = await apiSession();
        if (!cancelled && s.write) {
          setAdmin(true);
          setAdminValidated(true);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  // mount the Three.js stage once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let stage: PackStage | null = null;
    try {
      stage = new PackStage(canvas, {
        onHover: (p) => setHovered(p),
        onSelect: (id) => setSelectedId(id),
        onFlip: (b) => setShowBack(b),
      });
      stageRef.current = stage;
      setStageReady(true);
    } catch {
      setNoGl(true);
    }
    return () => {
      stageRef.current = null;
      stage?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!stageReady || !stageRef.current || packs === null) return;
    stageRef.current.setData(packs, mode, order, selectedId);
  }, [stageReady, packs, mode, order, selectedId]);

  useEffect(() => {
    if (packs && selectedId && !packs.some((p) => p.id === selectedId)) setSelectedId(null);
  }, [packs, selectedId]);

  const selectedPack = packs?.find((p) => p.id === selectedId) || null;

  const setMode = (m: "row" | "grid") => {
    store.set("pa.mode", m);
    setModeState(m);
  };
  const setOrder = (o: "added" | "hue") => {
    store.set("pa.order", o);
    setOrderState(o);
  };

  const onUnlocked = (token: string) => {
    store.set("pa.token", token);
    setAdminValidated(true);
    setAdmin(true);
    setOwned(ownedMap());
    toast.success("Admin access on. You can edit and delete every pack.");
  };
  const onLocked = () => {
    store.remove("pa.token");
    setAdminValidated(false);
    setAdmin(false);
    toast("Admin access off. You can still add packs and edit the ones you uploaded.");
  };

  const handleDelete = async (p: Pack) => {
    try {
      await apiDelete(p.id);
      if (selectedId === p.id) setSelectedId(null);
      toast("Pack deleted");
      await reload();
    } catch (e: any) {
      toast.error("Could not delete: " + (e?.message || "unknown error"));
    }
  };

  const hint = touchOnly ? "Swipe to browse · tap a pack to open it" : "Scroll or drag to browse · hover a pack to flip it · click to open";

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-background text-foreground">
      <canvas id="gl" ref={canvasRef} aria-label="3D gallery of cigarette packs" />

      <Header
        count={packs?.length ?? 0}
        mode={mode}
        onMode={setMode}
        order={order}
        onOrder={setOrder}
        admin={admin}
        onAdminOpen={() => setAdminOpen(true)}
        onAdd={() => setWizardOpen(true)}
        selected={!!selectedId}
      />

      <p
        className={
          "pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+16px)] left-4 z-10 max-w-[60%] text-xs text-muted-foreground transition-opacity duration-300 max-md:max-w-[70%] " +
          (selectedId ? "opacity-0" : "opacity-100")
        }
      >
        {hint}
      </p>

      {hovered && !selectedId && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+56px)] z-10 text-center" aria-hidden="true">
          <b className="block text-2xl font-semibold tracking-tight">{hovered.name}</b>
          <span className="text-sm text-muted-foreground">
            {[isDraft(hovered) ? "Draft" : "", hovered.year, hovered.origin].filter(Boolean).join(" · ")}
          </span>
        </div>
      )}

      {packs !== null && packs.length === 0 && (
        <div className="pointer-events-none fixed inset-0 z-10 grid place-content-center justify-items-center gap-3.5 px-4 text-center">
          <p className="m-0 text-2xl font-semibold tracking-tight">No packs yet</p>
          <Button className="pointer-events-auto" onClick={() => setWizardOpen(true)}>
            Add the first pack
          </Button>
        </div>
      )}

      {noGl && (
        <Alert className="fixed inset-x-4 top-1/2 z-40 mx-auto max-w-md -translate-y-1/2">
          <AlertCircleIcon />
          <AlertTitle>WebGL is not available here</AlertTitle>
          <AlertDescription>Open this page in a recent desktop or mobile browser to see the 3D packs.</AlertDescription>
        </Alert>
      )}

      <PackPanel
        pack={selectedPack}
        admin={admin}
        owned={owned}
        isMobile={isMobile}
        showBack={showBack}
        onClose={() => setSelectedId(null)}
        onFlip={() => stageRef.current?.flip()}
        onEdit={(p) => setEditPack(p)}
        onDelete={handleDelete}
        onLightbox={(u) => setLightbox(u)}
      />

      <AdminDialog open={adminOpen} onOpenChange={setAdminOpen} admin={admin} onUnlocked={onUnlocked} onLocked={onLocked} />

      <AddWizard open={wizardOpen} onOpenChange={setWizardOpen} onChanged={() => reload()} />

      <EditPackDialog
        pack={editPack}
        onOpenChange={(o) => {
          if (!o) setEditPack(null);
        }}
        onSaved={() => reload()}
      />

      <Dialog open={!!lightbox} onOpenChange={(o) => (!o ? setLightbox(null) : undefined)}>
        <DialogContent
          showCloseButton={false}
          className="w-auto max-w-[94vw] cursor-zoom-out border-0 bg-transparent p-0 shadow-none ring-0 sm:max-w-[94vw]"
          onClick={() => setLightbox(null)}
        >
          {lightbox && <img src={lightbox} alt="Marketing image" className="block max-h-[88vh] max-w-[94vw] object-contain" />}
        </DialogContent>
      </Dialog>

      <Toaster theme="system" position="bottom-center" />
    </div>
  );
}
