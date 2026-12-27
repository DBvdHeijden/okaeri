import { ChevronRightIcon, GripVerticalIcon, RotateCwIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { progressOf } from "@/components/feed";
import { Greeting } from "@/components/greeting";
import { Guide } from "@/components/guide";
import { CardStory, LeadStory } from "@/components/story-row";
import { Button } from "@/components/ui/button";
import { okaeri, type Settings, type Status, type Story, type Topic, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
import {
  type Card, clampSize, dealPage, type Dealt, DEFAULT_LAYOUT, GAP, inOrder, type Layout, moved, type Preset, rowsOf, savedLayout, saveLayout, type Size, sizesOf,
} from "@/lib/front-page";
import { cn } from "@/lib/utils";

const PRESETS: { id: Preset; name: string }[] = [{ id: "beside", name: "All beside" }, { id: "top", name: "All on top" }, { id: "even", name: "Even" }];
const MIN_ROW_PX = 236; // room for two stories
const HEADLINE_MS = 15_000; // how long All's big story stays
const BELOW_PX = 80; // left under the first page, for the button to the next

interface FrontPageProps {
  settings: Settings;
  status: Status;
  topics: Topic[]; // the ones that show, without History
}

// Every topic at once, on cards the reader arranges. One page fills the window; More stories
// deals another under it.
export function FrontPage({ settings, status, topics }: FrontPageProps) {
  const grid = useRef<HTMLDivElement>(null);
  const { columns, room } = useRoom(grid);
  const [layout, setLayout] = useState(savedLayout);
  const arranging = useAddress().has("arrange"); // from Settings › Topics
  const [previewing, setPreviewing] = useState(false);
  const [pageCount, setPageCount] = useState(1);
  const [turned, setTurned] = useState<Record<string, string[]>[]>([]); // for each page: topic id -> stories turned past
  const { lists, waiting, refresh: nextLists } = useSteadyLists(topics);

  const change = (next: Layout) => { setLayout(next); saveLayout(next); setTurned([]); };
  const ids = inOrder(topics.map((t) => t.id), layout.order);
  // The first page fills the window; the ones below keep its row height.
  let firstRowPx = 0;
  const rowPx = (rows: number) => firstRowPx || Math.max(MIN_ROW_PX, (room - (rows - 1) * GAP) / rows);
  const used = new Set<string>();
  const pages: Dealt[][] = [];
  if (lists) for (let n = 0; n < (arranging ? 1 : pageCount); n++) {
    const page = dealPage({ ids, layout, columns, rowPx, lists, used, turned: turned[n] ?? {} });
    if (!page.length) break;
    firstRowPx ||= rowPx(rowsOf(page));
    pages.push(page);
  }
  const caughtUp = !!lists && ids.every((id) => lists[id].every((s) => used.has(s.id)));

  const refresh = () => {
    nextLists(pages[0]?.flatMap((card) => card.stories.map((s) => s.id)) ?? []);
    setTurned([]);
    setPageCount(1);
    scrollTo({ top: 0, behavior: "smooth" });
  };
  const turn = (page: number, card: Dealt) => setTurned((all) => {
    const next = Array.from({ length: Math.max(all.length, page + 1) }, (_, n) => all[n] ?? {});
    // Past the last one, the card starts over.
    next[page] = { ...next[page], [card.id]: card.more ? [...(next[page][card.id] ?? []), ...card.stories.map((s) => s.id)] : [] };
    return next;
  });
  const doneArranging = () => { setPageCount(1); go({ arrange: null }); };
  const hide = (id: string, hidden: boolean) => okaeri.save({ topics: settings.topics.map((t) => (t.id === id ? { ...t, hidden } : t)) });

  useKeys({ r: () => { if (!arranging) refresh(); }, Escape: () => { if (arranging) doneArranging(); } });
  const pulled = usePull(() => { if (!arranging) refresh(); });
  const scrolled = useScrolled();

  const nameOf = (id: string) => topics.find((t) => t.id === id)!.name;
  const topicOf = new Map(topics.filter((t) => !t.builtin).flatMap((t) => lists?.[t.id]?.map((s) => [s.id, t.name] as const) ?? []));
  const newStories = `${waiting} new ${waiting === 1 ? "story" : "stories"}`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-[1800px] flex-col px-4 pt-6 pb-4 sm:px-[clamp(16px,5vw,72px)] sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6">
        <Greeting name={settings.name} />
        {arranging
          ? <ArrangeBar layout={layout} hidden={settings.topics.filter((t) => t.hidden && t.builtin !== "history")} onPreset={(preset) => change({ ...DEFAULT_LAYOUT, preset })} onShow={(id) => hide(id, false)} onDone={doneArranging} />
          : (
            <div className="mb-5 -ml-3 flex items-center gap-1 sm:ml-0">
              <span className="mr-2 font-mono text-xs text-muted-foreground" role="status">{progressOf(status)}</span>
              <Button variant="ghost" size="sm" className={waiting ? "text-warm hover:text-warm" : "text-muted-foreground"} onClick={refresh}>
                {waiting ? newStories : "Refresh"}
              </Button>
              {settings.topics.some((t) => t.builtin === "history" && !t.hidden) && (
                <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => go({ tab: "history" })}>History</Button>
              )}
            </div>
          )}
      </div>

      <div ref={grid}>
        {pages.map((cards, page) => (
          <Page
            key={page} cards={cards} columns={columns} rowPx={firstRowPx} arranging={arranging} liveHeadline={page === 0 && !arranging} nameOf={nameOf} topicOf={topicOf} links={settings.links}
            onPreview={setPreviewing}
            onTurn={(card) => turn(page, card)}
            onHide={(id) => hide(id, true)}
            onMove={(id, to) => change({ ...layout, order: moved(ids, id, to) })}
            // The first card you resize fixes the others too, or they'd change size along with it.
            onResize={(id, size) => change({ ...layout, sizes: { ...(columns === 4 && !Object.keys(layout.sizes).length ? sizesOf(ids, layout, columns) : layout.sizes), [id]: size } })}
          />
        ))}
      </div>
      {lists && !pages.length && <p className="py-6 text-muted-foreground">{status.fetching ? "Fetching your sources…" : "Nothing new here in the last two weeks."}</p>}
      {!arranging && pages.length > 0 && (caughtUp
        ? (
          <div className="py-14 text-center">
            <h2 className="text-[22px] font-semibold tracking-[-0.01em]">You're all caught up</h2>
            <p className="mt-1 text-muted-foreground">That was everything for now. New stories show up at the top.</p>
          </div>
        )
        : <Button variant="ghost" className="mt-1 self-center text-muted-foreground" onClick={() => setPageCount(pages.length + 1)}>More stories</Button>)}
      {settings.guide === "open" && <Guide settings={settings} status={status} />}

      <AnimatePresence>
        {waiting > 0 && scrolled && !arranging && (
          <motion.div className="fixed inset-x-0 top-4 z-20 mx-auto w-fit" initial={{ y: -70 }} animate={{ y: 0 }} exit={{ y: -70 }}>
            <Button className="h-10 rounded-full bg-warm px-5 text-background shadow-lg hover:bg-warm/90" onClick={refresh}>{newStories}</Button>
          </motion.div>
        )}
      </AnimatePresence>
      <div aria-hidden className="fixed top-0 left-1/2 z-20 -ml-5 grid size-10 place-items-center rounded-full border bg-background text-warm" style={{ transform: `translateY(${pulled - 50}px) rotate(${pulled * 4}deg)` }}>
        <RotateCwIcon className="size-4" />
      </div>
      {/* The page dims a little around a story's preview card. */}
      <div aria-hidden className={`pointer-events-none fixed inset-0 z-10 bg-(--dim) transition-opacity duration-300 ${previewing ? "" : "opacity-0"}`} />
    </main>
  );
}

function ArrangeBar({ layout, hidden, onPreset, onShow, onDone }: { layout: Layout; hidden: Topic[]; onPreset: (preset: Preset) => void; onShow: (id: string) => void; onDone: () => void }) {
  const touched = Object.keys(layout.sizes).length > 0;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5">
      {hidden.length > 0 && <span className="text-sm text-muted-foreground">Hidden</span>}
      {hidden.map((t) => <Button key={t.id} variant="secondary" size="sm" onClick={() => onShow(t.id)}>+ {t.name}</Button>)}
      <span className={cn("text-sm text-muted-foreground", hidden.length > 0 && "sm:ml-3")}>Start from</span>
      {PRESETS.map(({ id, name }) => (
        <Button key={id} variant="secondary" size="sm" aria-pressed={!touched && layout.preset === id} className="aria-pressed:ring-[1.5px] aria-pressed:ring-warm aria-pressed:ring-inset" onClick={() => onPreset(id)}>{name}</Button>
      ))}
      <Button size="sm" className="sm:ml-3" onClick={onDone}>Done</Button>
    </div>
  );
}

interface PageProps {
  cards: Dealt[];
  columns: number;
  rowPx: number;
  arranging: boolean;
  liveHeadline: boolean; // All's big story changes by itself
  nameOf: (id: string) => string;
  topicOf: Map<string, string>; // story id -> the topic it belongs to
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  onTurn: (card: Dealt) => void;
  onHide: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onResize: (id: string, size: Size) => void;
}

function Page({ cards, columns, rowPx, arranging, onMove, onResize, ...rest }: PageProps) {
  const box = useRef<HTMLDivElement>(null);
  const cell = (point: { x: number; y: number }) => {
    const { left, top, width } = box.current!.getBoundingClientRect();
    return { x: ((point.x - left) / (width + GAP)) * columns, y: (point.y - top) / (rowPx + GAP) };
  };
  const cardAt = (point: { x: number; y: number }) => {
    if (columns === 1) {
      return cards.findIndex((_, n) => { const r = box.current!.children[n].getBoundingClientRect(); return point.y > r.top && point.y < r.bottom; });
    }
    const { x, y } = cell(point);
    return cards.findIndex((c) => x >= c.column && x < c.column + c.size[0] && y >= c.row && y < c.row + c.size[1]);
  };
  return (
    <div ref={box} className="mb-5 grid gap-5" style={columns > 1 ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: rowPx } : undefined}>
      {cards.map((card, n) => (
        <TopicCard
          key={card.id} card={card} columns={columns} arranging={arranging} {...rest}
          onDragTo={(point) => { const to = cardAt(point); if (to >= 0 && to !== n) onMove(card.id, to); }}
          onStep={(by) => { if (cards[n + by]) onMove(card.id, n + by); }}
          onSizeTo={(point) => { const { x, y } = cell(point); resize(card, [Math.round(x - card.column), Math.round(y - card.row)]); }}
          onGrow={([w, h]) => resize(card, [card.size[0] + w, card.size[1] + h])}
        />
      ))}
    </div>
  );
  function resize(card: Card, wanted: Size) {
    const size = clampSize(wanted, columns);
    if (size.join() !== card.size.join()) onResize(card.id, size);
  }
}

interface TopicCardProps extends Pick<PageProps, "columns" | "arranging" | "liveHeadline" | "nameOf" | "topicOf" | "links" | "onPreview" | "onTurn" | "onHide"> {
  card: Dealt;
  onDragTo: (point: { x: number; y: number }) => void;
  onStep: (by: number) => void;
  onSizeTo: (point: { x: number; y: number }) => void;
  onGrow: (by: Size) => void;
}

function TopicCard({ card, columns, arranging, liveHeadline, nameOf, topicOf, links, onPreview, onTurn, onHide, onDragTo, onStep, onSizeTo, onGrow }: TopicCardProps) {
  const drag = useDragControls();
  const [held, setHeld] = useState(false);
  const lastMove = useRef(0);
  const { id, fit, size: [w, h] } = card;
  const section = useRef<HTMLElement>(null);
  const stories = useHeadline(card.stories, liveHeadline && id === "all", section);
  const name = nameOf(id);
  const phone = columns === 1;
  const lead = fit.lead ? stories[0] : null;
  const topic = (s: Story) => (id === "all" ? topicOf.get(s.id) : undefined);
  const grab = (e: React.PointerEvent) => { if (arranging) drag.start(e); };
  return (
    <motion.section
      ref={section} layout="position" aria-label={name}
      drag={arranging} dragControls={drag} dragListener={false} dragSnapToOrigin dragMomentum={false}
      onDragStart={() => setHeld(true)} onDragEnd={() => setHeld(false)}
      onDrag={(e) => {
        const now = performance.now(); // cards that make way need a moment before the next one does
        if (now - lastMove.current < 260) return;
        lastMove.current = now;
        onDragTo({ x: (e as PointerEvent).clientX, y: (e as PointerEvent).clientY });
      }}
      onPointerDown={(e) => { if (e.pointerType === "mouse" && !(e.target as Element).closest("button")) grab(e); }}
      className={cn("glass group/card flex min-w-0 flex-col pt-3 pr-4 pb-4 pl-6", arranging && "cursor-grab outline-[1.5px] outline-dashed outline-warm/50 select-none", held && "held z-10 cursor-grabbing outline-none")}
      style={phone ? undefined : { gridColumn: `${card.column + 1} / span ${w}`, gridRow: `${card.row + 1} / span ${h}` }}
    >
      <div className="flex h-9 shrink-0 items-center">
        {arranging && (
          <Button
            variant="ghost" size="icon" className="-ml-3 cursor-grab touch-none text-muted-foreground" aria-label={`Move ${name}. Use the arrow keys.`} onPointerDown={grab}
            onKeyDown={(e) => { const by = STEPS[e.key]; if (by) { e.preventDefault(); onStep(by[0] + by[1]); } }}
          >
            <GripVerticalIcon />
          </Button>
        )}
        <h2 className="truncate text-sm font-semibold">
          {arranging ? name : <button type="button" className="rounded-sm transition-colors outline-none hover:text-warm focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => { scrollTo(0, 0); go({ tab: id }); }}>{name}</button>}
        </h2>
        {arranging
          ? <Button variant="ghost" size="icon" className="ml-auto text-muted-foreground" aria-label={`Hide ${name}`} onClick={() => onHide(id)}><XIcon /></Button>
          : (
            <Button variant="ghost" size="icon" title="Other stories" aria-label={`Other stories in ${name}`} onClick={() => onTurn(card)} className="ml-auto text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:hidden">
              <ChevronRightIcon />
            </Button>
          )}
      </div>
      <div inert={arranging} className={cn("flex min-h-0 flex-1 pt-1 pr-2 transition-opacity", fit.tall ? "flex-col" : "gap-10", arranging && "opacity-45")}>
        {lead && (
          <div className={fit.tall ? "pt-3 pb-8" : "flex-1"}>
            <AnimatePresence mode="wait" initial={false}><LeadStory key={lead.id} story={lead} tall={fit.tall} topic={topic(lead)} links={links} /></AnimatePresence>
          </div>
        )}
        <ol
          className="grid min-h-0 min-w-0 gap-x-10"
          style={phone ? undefined : { flex: `${fit.tall ? 1 : fit.across} 1 0`, gridTemplateColumns: `repeat(${fit.across}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${fit.lines}, minmax(0, 1fr))` }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {stories.slice(lead ? 1 : 0).map((story, n) => <CardStory key={story.id} story={story} place={n} summary={fit.tall && !phone} topic={topic(story)} links={links} onPreview={onPreview} />)}
          </AnimatePresence>
        </ol>
      </div>
      {arranging && !phone && (
        <button
          type="button" aria-label={`Resize ${name}. Use the arrow keys.`}
          className="absolute right-0 bottom-0 size-10 cursor-nwse-resize touch-none rounded-[20px] outline-none after:absolute after:right-2 after:bottom-2 after:size-3.5 after:rounded-br-[9px] after:border-r-[3px] after:border-b-[3px] after:border-warm focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onSizeTo({ x: e.clientX, y: e.clientY }); }}
          onKeyDown={(e) => { const by = STEPS[e.key]; if (by) { e.preventDefault(); onGrow(by); } }}
        />
      )}
    </motion.section>
  );
}

const STEPS: Record<string, Size> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

// Every so often the next story on the card becomes the big one, and the one before it takes its place in the list. Not
// while you're on the card, or it would change under your hand.
function useHeadline(stories: Story[], live: boolean, card: React.RefObject<HTMLElement | null>): Story[] {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!live || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => {
      if (!document.hidden && !card.current!.matches(":hover, :focus-within")) setTurn((n) => n + 1);
    }, HEADLINE_MS);
    return () => clearInterval(timer);
  }, [live, card]);
  const first = turn % Math.max(1, stories.length);
  return [...stories.slice(first, first + 1), ...stories.toSpliced(first, 1)];
}

// Each topic's stories in the order you first saw them, as in feed.tsx: hidden ones go and come back in place, and new
// ones wait for a refresh. With nothing new, a refresh leaves out what the first page showed.
function useSteadyLists(topics: Topic[]) {
  const key = topics.map((t) => [t.id, t.sort, ...t.sources].join(" ")).join("|");
  const fresh = useLive(["stories"], async () => Object.fromEntries(await Promise.all(topics.map(async (t) => [t.id, await okaeri.stories(t.id)] as const))), key);
  const [order, setOrder] = useState<{ key: string; ids: Record<string, string[]> }>();
  const [seen, setSeen] = useState(new Set<string>());
  const idsOf = (lists: Record<string, Story[]>) => Object.fromEntries(Object.entries(lists).map(([id, stories]) => [id, stories.map((s) => s.id)]));
  if (fresh && order?.key !== key && Object.values(fresh).some((stories) => stories.length)) setOrder({ key, ids: idsOf(fresh) });
  if (!fresh || order?.key !== key) return { lists: fresh, waiting: 0, refresh: () => {} };

  const lists: Record<string, Story[]> = {};
  const waiting = new Set<string>();
  for (const [id, stories] of Object.entries(fresh)) {
    const byId = new Map(stories.map((s) => [s.id, s]));
    const known = new Set(order.ids[id]);
    lists[id] = order.ids[id].flatMap((story) => (seen.has(story) ? [] : byId.get(story) ?? []));
    for (const s of stories) if (!known.has(s.id)) waiting.add(s.id);
  }
  const refresh = (shown: string[]) => {
    if (waiting.size) return setOrder({ key, ids: idsOf(fresh) });
    const next = new Set([...seen, ...shown]);
    // Too little left to fill a page: start over.
    const enough = Object.values(fresh).every((stories) => stories.some((s) => !next.has(s.id)));
    setSeen(enough ? next : new Set());
  };
  return { lists, waiting: waiting.size, refresh };
}

// How many columns fit across, and how much height the first page has.
function useRoom(grid: React.RefObject<HTMLDivElement | null>) {
  const [room, setRoom] = useState({ columns: 4, room: 700 });
  useLayoutEffect(() => {
    const measure = () => {
      const columns = innerWidth >= 1100 ? 4 : innerWidth >= 700 ? 2 : 1;
      const top = grid.current!.getBoundingClientRect().top + scrollY;
      setRoom({ columns, room: innerHeight - top - BELOW_PX });
    };
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [grid]);
  return room;
}

function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const look = () => setScrolled(scrollY > 160);
    look();
    addEventListener("scroll", look, { passive: true });
    return () => removeEventListener("scroll", look);
  }, []);
  return scrolled;
}

function useKeys(keys: Record<string, () => void>) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return; // the keys are theirs
    keys[e.key]?.();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}

// Pulling the page down on a touch screen. Returns how far it's pulled, in px.
function usePull(onPull: () => void): number {
  const [pulled, setPulled] = useState(0);
  const done = useEffectEvent(onPull);
  useEffect(() => {
    let from: number | null = null, now = 0;
    const set = (px: number) => { now = px; setPulled(px); };
    const start = (e: TouchEvent) => { from = scrollY <= 0 && !document.querySelector("[role=dialog]") ? e.touches[0].clientY : null; };
    const move = (e: TouchEvent) => { if (from !== null) set(scrollY > 0 ? 0 : Math.max(0, Math.min(110, (e.touches[0].clientY - from) / 2))); };
    const end = () => { if (now > 64) done(); set(0); };
    addEventListener("touchstart", start, { passive: true });
    addEventListener("touchmove", move, { passive: true });
    addEventListener("touchend", end);
    return () => {
      removeEventListener("touchstart", start);
      removeEventListener("touchmove", move);
      removeEventListener("touchend", end);
    };
  }, []);
  return pulled;
}
