import { MoonIcon, SettingsIcon, SunIcon } from "lucide-react";
import { motion } from "motion/react";
import { Activity, lazy, Suspense, useEffect, useRef, useState } from "react";
import { FrontPage } from "@/components/front-page";
import { HistoryScreen, TopicScreen } from "@/components/lists";
import { Loading } from "@/components/loading";
import { Screen } from "@/components/screen";
import { SearchField } from "@/components/search-field";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { okaeri, type Settings, type Status, type Topic, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
import { useDrawing } from "@/lib/drawing";
import { startLorenz } from "@/lib/lorenz";
import { type Search, useSearch } from "@/lib/search";
import { toggleTheme } from "@/lib/theme";
import { topicsOf } from "@/lib/topics";

// Loaded when first needed: most visits open neither.
const loadSettings = () => import("@/components/settings/settings-dialog");
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })));
const loadWelcome = () => import("@/components/welcome");
const Welcome = lazy(() => loadWelcome().then((m) => ({ default: m.Welcome })));

export function App() {
  const settings = useLive(["settings"], okaeri.settings);
  const status = useLive(["status"], okaeri.status);
  return settings && status ? <Home settings={settings} status={status} /> : null;
}

// On a first visit the figure draws itself while the model downloads, then the popups ask what you read about, and then
// come the cards.
function Home({ settings, status }: { settings: Settings; status: Status }) {
  const settingsNeeded = useOnce(useAddress().has("settings"));
  const first = settings.guide === "welcome" && status.access !== "elsewhere";
  const [greeted] = useState(first); // the cards fade in after the popups, not on every visit
  const { drawn, percent, done } = useDrawing(first, status.model);
  const [ahead, setAhead] = useState(false); // on before the model is here
  const [byList, setByList] = useState(false); // topics from a list, as the model didn't come
  useEffect(() => {
    if (!first) return;
    okaeri.loadModel();
    loadWelcome(); // while the figure draws, so the popup is there in time
  }, [first]);
  const searchable = !first && status.access === "ready";
  const [text, setText] = useState(useAddress().get("search") ?? "");
  const search = useSearch(searchable ? text.trim() : "");
  const searched = search?.text ?? "";
  // So it's still there when you come back from a story. Not at each letter: a browser takes only so many changes.
  useEffect(() => { if (searchable && (searched || !text)) go({ search: searched || null }, true); }, [searchable, searched, text]);
  return (
    <>
      <Lorenz drawn={drawn} />
      <div className="absolute top-1 right-4 z-10 flex gap-1 sm:top-4">
        {searchable && <SearchField text={text} onText={setText} />}
        <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onClick={toggleTheme} aria-label="Toggle dark mode">
          <SunIcon className="size-[18px] dark:hidden" />
          <MoonIcon className="hidden size-[18px] dark:block" />
        </Button>
        {!first && (
          <Button variant="ghost" size="icon-lg" className="text-muted-foreground" onPointerEnter={loadSettings} onClick={() => go({ settings: "topics" })} aria-label="Settings">
            <SettingsIcon className="size-[18px]" />
          </Button>
        )}
      </div>
      {first ? (
        done || ahead
          ? <Suspense><Welcome byList={byList} /></Suspense>
          : <Loading model={status.model} percent={percent} onAhead={() => setAhead(true)} onList={() => { setByList(true); setAhead(true); }} />
      ) : (
        <>
          <motion.div initial={greeted && { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }}>
            <Open settings={settings} status={status} search={search} />
          </motion.div>
          <Suspense>{settingsNeeded && <SettingsDialog settings={settings} status={status} />}</Suspense>
        </>
      )}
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
function Open({ settings, status, search }: { settings: Settings; status: Status; search?: Search }) {
  const tab = useAddress().get("tab");
  const shown = topicsOf(settings).filter((t) => !t.hidden);
  const cards = shown.filter((t) => t.builtin !== "history");
  const topic = shown.find((t) => t.id === tab) ?? (cards.length === 1 ? cards[0] : null);
  if (status.access === "elsewhere") {
    return (
      <Screen settings={settings}>
        <div className="glass w-fit p-6">
          <p className="text-muted-foreground">okaeri is open in another browser tab, and only one can use your stories at a time.</p>
          <Button variant="outline" className="mt-4" onClick={okaeri.takeOver}>Use this tab</Button>
        </div>
      </Screen>
    );
  }
  // The front page stays as you left it while you're in a list.
  if (cards.length || topic) {
    return (
      <>
        {cards.length > 1 && <Activity mode={topic ? "hidden" : "visible"}><FrontPage settings={settings} status={status} topics={cards} search={search} /></Activity>}
        {topic && <List settings={settings} status={status} topic={topic} search={search} />}
      </>
    );
  }
  return (
    <Screen settings={settings}>
      <p className="glass w-fit p-6 text-muted-foreground">Every topic is hidden. Settings › Topics brings them back.</p>
    </Screen>
  );
}

function List({ settings, status, topic, search }: { settings: Settings; status: Status; topic: Topic; search?: Search }) {
  if (topic.builtin === "history") return <HistoryScreen settings={settings} status={status} topic={topic} search={search} />;
  // It starts over with another topic or sort, or other sources in this one.
  return <TopicScreen key={[topic.id, topic.sort, topic.builtin ? settings.following : topic.sources].join(" ")} settings={settings} status={status} topic={topic} search={search} />;
}

// The figure behind the cards.
function Lorenz({ drawn }: { drawn: () => number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => startLorenz(canvas.current, drawn), [drawn]);
  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 -z-10 size-full opacity-60" />;
}
