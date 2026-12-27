import { Guide } from "@/components/guide";
import { Button } from "@/components/ui/button";
import type { Settings, Status } from "@/data";
import { openTab, useAddress } from "@/lib/address";
import { cn } from "@/lib/utils";

interface ScreenProps {
  settings: Settings;
  status: Status;
  actions?: React.ReactNode; // right of the greeting
  dimmed?: boolean; // a little, around a story's preview card
  className?: string;
  children: React.ReactNode;
}

// What every screen has: the greeting with buttons beside it, and glass cards under it.
export function Screen({ settings, status, actions, dimmed, className, children }: ScreenProps) {
  return (
    <main className={cn("mx-auto flex min-h-dvh max-w-[1800px] flex-col px-4 pt-6 pb-4 sm:px-[clamp(16px,5vw,72px)] sm:pt-10", className)}>
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-x-6">
        <header className="mb-5">
          <p className="mb-1.5 font-mono text-[13px] leading-none font-medium tracking-[0.04em] text-muted-foreground" lang="ja">おかえり</p>
          <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance sm:text-[28px]">
            Welcome back{settings.name && <>, <span className="text-warm">{settings.name}</span></>}
          </h1>
          <p className="mt-0.5 text-muted-foreground">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
        </header>
        {actions}
      </div>
      {children}
      {settings.guide === "open" && <Guide settings={settings} status={status} />}
      <div aria-hidden className={`pointer-events-none fixed inset-0 z-10 bg-(--dim) transition-opacity duration-300 ${dimmed ? "" : "opacity-0"}`} />
    </main>
  );
}

// The buttons beside the greeting: a screen's own, and the ways to the other screens.
export function Actions({ settings, status, children }: { settings: Settings; status: Status; children?: React.ReactNode }) {
  const here = useAddress().get("tab");
  return (
    <div className="mb-5 -ml-3 flex items-center gap-1 sm:ml-0">
      <span className="mr-2 font-mono text-xs text-muted-foreground" role="status">{progressOf(status)}</span>
      {children}
      {here !== "history" && settings.topics.some((t) => t.builtin === "history" && !t.hidden) && (
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => openTab("history")}>History</Button>
      )}
    </div>
  );
}

function progressOf({ model, toEmbed, fetching }: Status): string {
  if (model.state === "downloading") return `Getting model ${Math.round(model.progress * 100)}%`;
  if (model.state === "failed") return "Couldn't get the model";
  if (model.state === "unsupported") return "";
  if (toEmbed) return `Reading ${toEmbed} ${toEmbed === 1 ? "story" : "stories"}`;
  return fetching ? "Fetching stories" : "";
}
