import { MoonIcon, SettingsIcon, SunIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Feed } from "@/components/feed";
import { FrontPage } from "@/components/front-page";
import { Greeting } from "@/components/greeting";
import { Guide } from "@/components/guide";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { TopicTabs } from "@/components/topic-tabs";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ViewSwitch } from "@/components/view-switch";
import { Welcome } from "@/components/welcome";
import { type HistoryView, okaeri, type Settings, type Status, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
import { startLorenz } from "@/lib/lorenz";
import { toggleTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function App() {
  const settings = useLive(["settings"], okaeri.settings);
  const status = useLive(["status"], okaeri.status);
  const address = useAddress();
  if (!settings || !status) return null;
  const boards = settings.topics.filter((t) => !t.hidden && t.builtin !== "history");
  const front = boards.length > 1 && !address.has("tab") && status.access !== "elsewhere";
  return (
    <>
      <Lorenz behind={front} />
      <div className="absolute top-4 right-4 z-10 flex gap-1">
        <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onClick={toggleTheme} aria-label="Toggle dark mode">
          <SunIcon className="size-[18px] dark:hidden" />
          <MoonIcon className="hidden size-[18px] dark:block" />
        </Button>
        <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onClick={() => go({ settings: "topics" })} aria-label="Settings">
          <SettingsIcon className="size-[18px]" />
        </Button>
      </div>
      {front ? <FrontPage settings={settings} status={status} topics={boards} /> : <Home settings={settings} status={status} frontPage={boards.length > 1} />}
      <SettingsDialog settings={settings} status={status} />
      <Welcome settings={settings} />
      <Toaster position="bottom-center" className="pointer-events-auto" />
    </>
  );
}

function Home({ settings, status, frontPage }: { settings: Settings; status: Status; frontPage: boolean }) {
  const address = useAddress();
  const tabs = settings.topics.filter((t) => !t.hidden);
  const topic = tabs.find((t) => t.id === address.get("tab")) ?? tabs[0];
  const view = (address.get("show") ?? "opened") as HistoryView;
  return (
    // As tall as the window: the feed takes what's left and cuts itself into pages.
    <main className="flex h-dvh max-w-[712px] flex-col px-4 pt-6 pb-4 sm:ml-[clamp(0px,10vw,160px)] sm:pt-10">
      <Greeting name={settings.name} />
      {topic ? (
        <>
          <TopicTabs topics={tabs} current={topic} frontPage={frontPage} />
          <ViewSwitch topic={topic} topics={settings.topics} view={view} />
          {status.access === "elsewhere" ? <Elsewhere /> : (
            <Feed
              // Another list starts over: another tab, view or sort, or other sources in this one.
              key={[topic.id, topic.sort, view, topic.builtin ? settings.following : topic.sources].join(" ")}
              topic={topic} view={view} links={settings.links} status={status}
            />
          )}
        </>
      ) : (
        <p className="py-6 text-muted-foreground">Every tab is hidden. Settings › Topics brings them back.</p>
      )}
      {settings.guide === "open" && <Guide settings={settings} status={status} />}
    </main>
  );
}

function Elsewhere() {
  return (
    <div className="flex-1 border-t py-6">
      <p className="text-muted-foreground">okaeri is open in another browser tab, and only one can use your stories at a time.</p>
      <Button variant="outline" className="mt-4" onClick={okaeri.takeOver}>Use this tab</Button>
    </div>
  );
}

// The figure: behind the front page's cards, or in the empty space beside the column, on wide windows only.
function Lorenz({ behind }: { behind: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => startLorenz(canvas.current), []);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className={cn("lorenz pointer-events-none fixed", behind
        ? "lorenz-behind top-1/2 left-1/2 -z-10 h-[145vh] w-[145vw] -translate-1/2 opacity-60"
        : "top-0 right-0 hidden h-screen w-[calc(100vw-clamp(0px,10vw,160px)-728px)] min-[1200px]:block")}
    />
  );
}
