import type { ReactNode } from "react";

export function Row({ name, note, children }: { name: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2.5">
      <span>
        <span className="font-medium">{name}</span>
        {note && <span className="block text-sm text-muted-foreground">{note}</span>}
      </span>
      <span className="flex items-center gap-2">{children}</span>
    </div>
  );
}
