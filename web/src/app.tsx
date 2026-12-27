import { MoonIcon, SettingsIcon, SunIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { FrontPage } from "@/components/front-page";
import { HistoryScreen, TopicScreen } from "@/components/lists";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { okaeri, type Settings, type Status, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
import { startLorenz } from "@/lib/lorenz";
import { toggleTheme } from "@/lib/theme";

// Loaded when first needed: most visits open neither.
const loadSettings = () => import("@/components/settings/settings-dialog");
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })));
const Welcome = lazy(() => import("@/components/welcome").then((m) => ({ default: m.Welcome })));

export function App() {
  const settings = useLive(["settings"], okaeri.settings);
  const status = useLive(["status"], okaeri.status);
  const settingsNeeded = useOnce(useAddress().has("settings"));
  const welcomeNeeded = useOnce(settings?.guide === "welcome");
  if (!settings || !status) return null;
  return (
    <>
      <Lorenz />
      <div className="absolute top-4 right-4 z-10 flex gap-1">
        <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onClick={toggleTheme} aria-label="Toggle dark mode">
          <SunIcon className="size-[18px] dark:hidden" />
          <MoonIcon className="hidden size-[18px] dark:block" />
        </Button>
        <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onPointerEnter={loadSettings} onClick={() => go({ settings: "topics" })} aria-label="Settings">
          <SettingsIcon className="size-[18px]" />
        </Button>
      </div>
      <Open settings={settings} status={status} />
      <Suspense>
        {settingsNeeded && <SettingsDialog settings={settings} status={status} />}
        {welcomeNeeded && <Welcome settings={settings} />}
      </Suspense>
      <Toaster position="bottom-center" className="pointer-events-auto" />
    </>
  );
}

// True from the first time on, so a dialog stays long enough to animate out.
function useOnce(now: boolean): boolean {
  const [was, setWas] = useState(now);
  if (now && !was) setWas(true);
  return was || now;
}

// The screen the address asks for. With a single topic its list is the front page.
function Open({ settings, status }: { settings: Settings; status: Status }) {
  const tab = useAddress().get("tab");
  const shown = settings.topics.filter((t) => !t.hidden);
  const cards = shown.filter((t) => t.builtin !== "history");
  const topic = shown.find((t) => t.id === tab) ?? (cards.length === 1 ? cards[0] : null);
  if (status.access === "elsewhere") {
    return (
      <Screen settings={settings} status={status}>
        <div className="glass w-fit p-6">
          <p className="text-muted-foreground">okaeri is open in another browser tab, and only one can use your stories at a time.</p>
          <Button variant="outline" className="mt-4" onClick={okaeri.takeOver}>Use this tab</Button>
        </div>
      </Screen>
    );
  }
  if (topic?.builtin === "history") return <HistoryScreen settings={settings} status={status} topic={topic} />;
  // Another list starts over: another topic or sort, or other sources in this one.
  if (topic) return <TopicScreen key={[topic.id, topic.sort, topic.builtin ? settings.following : topic.sources].join(" ")} settings={settings} status={status} topic={topic} />;
  if (cards.length) return <FrontPage settings={settings} status={status} topics={cards} />;
  return (
    <Screen settings={settings} status={status}>
      <p className="glass w-fit p-6 text-muted-foreground">Every topic is hidden. Settings › Topics brings them back.</p>
    </Screen>
  );
}

// The figure behind the cards.
function Lorenz() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => startLorenz(canvas.current), []);
  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 -z-10 size-full opacity-60" />;
}
