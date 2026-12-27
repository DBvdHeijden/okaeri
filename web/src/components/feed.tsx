import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { StoryRow } from "@/components/story-row";
import { Button } from "@/components/ui/button";
import { type HistoryView, okaeri, type Settings, type Status, type Story, type Topic, useLive } from "@/data";

const ROW_PX = 75; // every story is equally tall (story-row.tsx), so how many fit is a division

interface FeedProps {
  topic: Topic;
  view: HistoryView;
  links: Settings["links"];
  status: Status;
}

export function Feed({ topic, view, links, status }: FeedProps) {
  const fresh = useLive(["stories"], () => okaeri.stories(topic.id, view));
  const { shown, waiting, showNew } = useSteadyOrder(fresh, topic.builtin === "history");
  const box = useRef<HTMLDivElement>(null);
  const perPage = useRowsThatFit(box);
  const [turned, setTurned] = useState(0);
  const [previewing, setPreviewing] = useState(false);

  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const page = Math.min(turned, pages - 1);
  const turn = (by: number) => setTurned((page + by + pages) % pages);
  useArrowKeys(turn);

  return (
    <>
      <div ref={box} className="relative min-h-0 flex-1 border-t">
        {fresh && !shown.length && <Empty topic={topic} view={view} status={status} />}
        <AnimatePresence mode="wait" initial={false}>
          <motion.ol key={page} exit={{ opacity: 0, y: -3 }} transition={{ duration: 0.12, ease: "easeIn" }}>
            <AnimatePresence mode="popLayout" initial={false}>
              {shown.slice(page * perPage, (page + 1) * perPage).map((story, n) => (
                <StoryRow key={story.id} story={story} place={n} view={topic.builtin === "history" ? view : null} links={links} onPreview={setPreviewing} />
              ))}
            </AnimatePresence>
          </motion.ol>
        </AnimatePresence>
      </div>
      <footer className="grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 pt-2 font-mono text-[13px] text-muted-foreground">
        <span className="truncate text-xs" role="status">{progressOf(status)}</span>
        <nav aria-label="Pages" className={pages > 1 ? "flex items-center gap-1" : "invisible"}>
          <Button variant="ghost" size="icon" onClick={() => turn(-1)} aria-label="Previous page"><ChevronLeftIcon /></Button>
          <span className="min-w-[2ch] text-center" aria-label={`Page ${page + 1} of ${pages}`}>{page + 1}</span>
          <Button variant="ghost" size="icon" onClick={() => turn(1)} aria-label="Next page"><ChevronRightIcon /></Button>
        </nav>
        {waiting > 0 && (
          <Button variant="link" size="sm" className="justify-self-end px-0 font-mono text-[13px] text-warm" onClick={() => { showNew(); setTurned(0); }}>
            {waiting} new
          </Button>
        )}
      </footer>
      {/* The page dims a little around a story's preview card. */}
      <div aria-hidden className={`pointer-events-none fixed inset-0 z-10 bg-(--dim) transition-opacity duration-300 ${previewing ? "" : "opacity-0"}`} />
    </>
  );
}

// Stories come in, and a like changes the ranking, while you're reading. The list keeps the order you first saw:
// one you hide goes (and comes back in its place), new ones wait until you ask. History just follows.
function useSteadyOrder(fresh: Story[] | undefined, follow: boolean) {
  const [order, setOrder] = useState<string[]>();
  if (fresh?.length && !order) setOrder(fresh.map((s) => s.id));
  if (!fresh || !order || follow) return { shown: fresh ?? [], waiting: 0, showNew: () => {} };
  const byId = new Map(fresh.map((s) => [s.id, s]));
  const known = new Set(order);
  return {
    shown: order.flatMap((id) => byId.get(id) ?? []),
    waiting: fresh.filter((s) => !known.has(s.id)).length,
    showNew: () => setOrder(fresh.map((s) => s.id)),
  };
}

function useRowsThatFit(box: React.RefObject<HTMLDivElement | null>): number {
  const [rows, setRows] = useState(1);
  useLayoutEffect(() => {
    const measure = () => setRows(Math.max(1, Math.floor(box.current!.clientHeight / ROW_PX)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [box]);
  return rows;
}

function useArrowKeys(turn: (by: number) => void) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return; // the keys are theirs
    if (e.key === "ArrowLeft") turn(-1);
    if (e.key === "ArrowRight") turn(1);
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}

export function progressOf({ model, toEmbed, fetching }: Status): string {
  if (model.state === "downloading") return `Getting model ${Math.round(model.progress * 100)}%`;
  if (model.state === "failed") return "Couldn't get the model";
  if (toEmbed) return `Reading ${toEmbed} ${toEmbed === 1 ? "story" : "stories"}`;
  return fetching ? "Fetching stories" : "";
}

function Empty({ topic, view, status }: { topic: Topic; view: HistoryView; status: Status }) {
  const words = topic.builtin === "history" ? { opened: "Nothing opened yet.", liked: "Nothing liked yet.", hidden: "Nothing hidden." }[view]
    : status.fetching ? "Fetching your sources…"
    : !topic.builtin && !topic.sources.length && status.model.state === "downloading" ? `Finding sources for “${topic.name}”…`
    : !topic.builtin && !topic.sources.length ? `No source covers “${topic.name}” yet. Add one in Settings › Topics.`
    : "Nothing new here in the last two weeks.";
  return <p className="py-6 text-muted-foreground">{words}</p>;
}
