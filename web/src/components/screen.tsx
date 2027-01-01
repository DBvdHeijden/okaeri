import { Button } from "@/components/ui/button";
import type { Settings, Status } from "@/data";
import { openTab, useAddress } from "@/lib/address";
import { cn } from "@/lib/utils";

interface ScreenProps {
  settings: Settings;
  actions?: React.ReactNode; // right of the greeting
  dimmed?: boolean; // a little, around a story's preview card
  className?: string;
  children: React.ReactNode;
}

// What every screen has: the greeting with buttons beside it, and glass cards under it.
export function Screen({ settings, actions, dimmed, className, children }: ScreenProps) {
  return (
    <main className={cn("mx-auto flex min-h-dvh max-w-[1800px] flex-col px-4 pt-6 pb-4 sm:px-[clamp(16px,5vw,72px)] sm:pt-10", className)}>
      {/* On a phone the buttons are beside the date, and what okaeri is doing takes the date's place. */}
      <div className="group flex shrink-0 flex-wrap items-center justify-between sm:items-end sm:gap-x-6">
        <header className="max-sm:contents sm:mb-5">
          <p className="mb-1.5 w-full font-mono text-[13px] leading-none font-medium tracking-[0.04em] text-muted-foreground" lang="ja">おかえり</p>
          <h1 className="w-full text-2xl leading-tight font-semibold tracking-[-0.02em] text-balance sm:text-[28px]">
            Welcome back{settings.name && <>, <span className="text-warm">{settings.name}</span></>}
          </h1>
          <p className="mt-0.5 text-muted-foreground max-sm:mb-4 max-sm:group-has-[[role=status]:not(:empty)]:hidden">{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</p>
        </header>
        {actions}
      </div>
      {children}
      <div aria-hidden className={`pointer-events-none fixed inset-0 z-10 bg-(--dim) transition-opacity duration-300 ${dimmed ? "" : "opacity-0"}`} />
    </main>
  );
}

// The buttons beside the greeting: a screen's own, and the ways to the other screens.
export function Actions({ settings, status, children }: { settings: Settings; status: Status; children?: React.ReactNode }) {
  const here = useAddress().get("tab");
  return (
    <div className="-mr-3 mb-4 flex flex-1 items-center justify-end gap-1 sm:mr-0 sm:mb-5 sm:flex-none">
      <span className="mr-auto font-mono text-xs text-muted-foreground sm:mr-2" role="status">{progressOf(status)}</span>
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
