import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface Props {
  count: number;
  mode: "row" | "grid";
  onMode: (m: "row" | "grid") => void;
  order: "added" | "hue";
  onOrder: (o: "added" | "hue") => void;
  admin: boolean;
  onAdminOpen: () => void;
  onAdd: () => void;
  selected: boolean;
}

export function Header({ count, mode, onMode, order, onOrder, admin, onAdminOpen, onAdd, selected }: Props) {
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+14px)] [&>*]:pointer-events-auto">
      <div className="flex min-w-0 items-baseline gap-2.5">
        <h1 className="m-0 text-xl font-semibold tracking-tight">Pack archive</h1>
        <span className="text-sm text-muted-foreground">
          {count} {count === 1 ? "pack" : "packs"}
        </span>
      </div>
      <div className={cn("flex flex-wrap items-center gap-2 transition-opacity duration-300", selected && "pointer-events-none opacity-0")}>
        <ToggleGroup
          type="single"
          value={mode}
          onValueChange={(v) => {
            if (v === "row" || v === "grid") onMode(v);
          }}
          variant="outline"
          size="lg"
          spacing={0}
          aria-label="Layout"
        >
          <ToggleGroupItem value="row">Row</ToggleGroupItem>
          <ToggleGroupItem value="grid">Grid</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex items-center gap-2 text-muted-foreground">
          <span className="text-sm">Order</span>
          <Select
            value={order}
            onValueChange={(v) => {
              if (v === "added" || v === "hue") onOrder(v);
            }}
          >
            <SelectTrigger className="h-9 min-w-[86px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="added">Added</SelectItem>
              <SelectItem value="hue">Color</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          variant="outline"
          size="lg"
          className="gap-2"
          onClick={onAdminOpen}
          title={admin ? "Admin access on. Click to lock this browser." : "Anyone can add packs. Enter the admin token to edit every pack."}
        >
          <span className={cn("size-2 rounded-full", admin ? "bg-primary" : "bg-muted-foreground")} />
          {admin ? "Admin" : "Visitor"}
        </Button>
        <Button size="lg" onClick={onAdd}>
          Add pack
        </Button>
      </div>
    </header>
  );
}
