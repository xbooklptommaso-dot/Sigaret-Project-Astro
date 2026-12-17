import { useEffect, useState } from "react";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiSession, store } from "@/lib/api";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  admin: boolean;
  onUnlocked: (token: string) => void;
  onLocked: () => void;
}

export function AdminDialog({ open, onOpenChange, admin, onUnlocked, onLocked }: Props) {
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const hasStored = !!store.get("pa.token");

  useEffect(() => {
    if (open) {
      setToken("");
      setErr("");
      setBusy(false);
    }
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = token.trim();
    if (!t) {
      setErr("Enter the admin token.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const b = await apiSession(t);
      if (!b.write) {
        setErr("That token is not valid.");
        setBusy(false);
        return;
      }
      onUnlocked(t);
      onOpenChange(false);
    } catch {
      setErr("Could not reach the archive.");
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[430px]"
      >
        <DialogTitle>Admin access</DialogTitle>
        <DialogDescription>
          Anyone can add packs and edit or delete the ones they uploaded. The admin token unlocks editing and deleting every pack.
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="adminToken">
              Admin token
            </Label>
            <Input
              id="adminToken"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="font-mono"
            />
          </div>
          {err && (
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertDescription>{err}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {admin || hasStored ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  onLocked();
                  onOpenChange(false);
                }}
              >
                Lock (remove token)
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline"  onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit"  disabled={busy}>
                {busy ? "Checking…" : "Unlock admin"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
