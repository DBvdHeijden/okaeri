import { ArrowDownWideNarrowIcon, GripVerticalIcon, RotateCwIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Actions, Screen } from "@/components/screen";
import { SortMenu } from "@/components/sort-menu";
import { CardStory, LeadStory } from "@/components/story-row";
import { TopicIcon } from "@/components/topic-icon";
import { Button } from "@/components/ui/button";
import { okaeri, rankingNow, type Settings, type Status, type Story, type Topic, useLive } from "@/data";
import { go, openTab, useAddress } from "@/lib/address";
import {
  type Card, clampSize, dealPage, type Dealt, DEFAULT_LAYOUT, GAP, inOrder, type Layout, moved, phoneRows, type Preset, rowsOf, savedLayout, saveLayout, type Size, sizesOf,
} from "@/lib/front-page";
import { useKeys } from "@/lib/keys";
import type { Search } from "@/lib/search";
import { SWIPED, SWIPER, swiperPx, useSwipe } from "@/lib/swipe";
import { cn } from "@/lib/utils";

const PRESETS: { id: Preset; name: string }[] = [{ id: "beside", name: "All beside" }, { id: "top", name: "All on top" }, { id: "even", name: "Even" }];
const MIN_ROW_PX = 236; // room for two stories
const HEADLINE_MS = 15_000; // how long All's big story stays
const BELOW_PX = 36; // the margin under the cards
const PHONE_BELOW_PX = 48; // and with the dots in it
const MIN_PHONE_PX = 380; // room for three stories

interface FrontPageProps {
  settings: Settings;
  status: Status;
  topics: Topic[]; // the ones that show, without History
  search?: Search; // shows only what it found
}

// Every topic at once, on cards the reader arranges. They fill the window. On a phone each card
// does, and you swipe to the next.
export function FrontPage({ settings, status, topics, search }: FrontPageProps) {
  const grid = useRef<HTMLDivElement>(null);
  const { columns, room } = useRoom(grid);
  const [layout, setLayout] = useState(savedLayout);
  const arranging = useAddress().has("arrange"); // from Settings › Topics
  const [previewing, setPreviewing] = useState(false);
  const [arrived, setArrived] = useState(false); // the cards come in one by one once, not each time you're back from a list
  const found = arranging ? undefined : search;
  const text = found?.text ?? "";
  const [turnedIn, setTurnedIn] = useState<Record<string, Record<string, string[]>>>({}); // what you search for -> topic id -> stories turned past
  const turned = turnedIn[text] ?? {};
  const setTurned = (next: Record<string, string[]>) => setTurnedIn((all) => ({ "": all[""] ?? {}, [text]: next }));
  const { lists: all, refresh: nextLists } = useSteadyLists(topics, () => setTurnedIn({}));
  const lists = found ? Object.fromEntries(topics.map((t) => [t.id, found.topics[t.id] ?? []])) : all;

  const change = (next: Layout) => { setLayout(next); saveLayout(next); setTurned({}); };
  const ids = inOrder(topics.map((t) => t.id), layout.order);
  const rowPx = (rows: number) => (columns === 1 ? room : Math.max(MIN_ROW_PX, (room - (rows - 1) * GAP) / rows));
  const cards = lists ? dealPage({ ids, layout, columns, rowPx, lists, turned }) : [];

  const refresh = () => {
    nextLists(cards.flatMap((card) => card.stories.map((s) => s.id)));
    setTurned({});
    scrollTo({ top: 0, behavior: "smooth" });
  };
  // Past the last one, the card starts over.
  const turn = (card: Dealt) => setTurned({ ...turned, [card.id]: card.more ? [...(turned[card.id] ?? []), ...card.stories.map((s) => s.id)] : [] });
  const doneArranging = () => go({ arrange: null });
  const hide = (id: string, hidden: boolean) => okaeri.save({ topics: settings.topics.map((t) => (t.id === id ? { ...t, hidden } : t)) });

  useKeys({ r: () => { if (!arranging && !found) refresh(); }, Escape: () => { if (arranging) doneArranging(); } });
  const pulled = usePull(() => { if (!arranging && !found) refresh(); });

  const topicWith = (id: string) => topics.find((t) => t.id === id)!;
  const topicOf = topicNames(topics, lists);

  return (
    <Screen
      settings={settings} dimmed={previewing}
      actions={arranging
        ? <ArrangeBar phone={columns === 1} layout={layout} hidden={settings.topics.filter((t) => t.hidden && t.builtin !== "history")} onPreset={(preset) => change({ ...DEFAULT_LAYOUT, preset })} onShow={(id) => hide(id, false)} onDone={doneArranging} />
        : (
          <Actions settings={settings} status={status}>
            {!found && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={refresh}>Refresh</Button>}
          </Actions>
        )}
    >
      {/* A window high while the stories load, or what is under the cards would jump down. */}
      <div ref={grid} className={cn(!lists && "min-h-dvh")}>
        {cards.length > 0 && (
          <Cards
            cards={cards} columns={columns} rowPx={rowPx(rowsOf(cards))} arranging={arranging} searching={!!found} arrived={arrived} topicWith={topicWith} topicOf={topicOf} links={settings.links}
            onArrived={() => setArrived(true)}
            onPreview={setPreviewing}
            onTurn={turn}
            onHide={(id) => hide(id, true)}
            onMove={(id, to) => change({ ...layout, order: moved(ids, id, to) })}
            // The first card you resize fixes the others too, or they'd change size along with it.
            onResize={(id, size) => change({ ...layout, sizes: { ...(columns === 4 && !Object.keys(layout.sizes).length ? sizesOf(ids, layout, columns) : layout.sizes), [id]: size } })}
          />
        )}
      </div>
      {lists && !cards.length && <p className="py-6 text-muted-foreground" role="status">{found ? "Nothing found." : status.fetching ? "Fetching your sources…" : "Nothing new here in the last two weeks."}</p>}

      <div aria-hidden className="fixed top-0 left-1/2 z-20 -ml-5 grid size-10 place-items-center rounded-full border bg-background text-warm" style={{ transform: `translateY(${pulled - 50}px) rotate(${pulled * 4}deg)` }}>
        <RotateCwIcon className="size-4" />
      </div>
    </Screen>
  );
}

// The topic to name with each story on All. A source like Lobsters is in several topics: naming one of those would
// often be wrong, so its stories go without.
function topicNames(topics: Topic[], lists?: Record<string, Story[]>): Map<string, string> {
  const names = new Map<string, string>(), several = new Set<string>();
  for (const { id, name, builtin } of topics) {
    for (const story of (!builtin && lists?.[id]) || []) {
      if (names.has(story.id)) several.add(story.id);
      names.set(story.id, name);
    }
  }
  for (const id of several) names.delete(id);
  return names;
}

function ArrangeBar({ phone, layout, hidden, onPreset, onShow, onDone }: { phone: boolean; layout: Layout; hidden: Topic[]; onPreset: (preset: Preset) => void; onShow: (id: string) => void; onDone: () => void }) {
  const touched = Object.keys(layout.sizes).length > 0;
  return (
    <div className={cn("mb-4 flex flex-wrap items-center gap-1.5 sm:mb-5", hidden.length > 0 && "max-sm:w-full")}>
      {hidden.length > 0 && <span className="text-sm text-muted-foreground">Hidden</span>}
      {hidden.map((t) => <Button key={t.id} variant="secondary" size="sm" onClick={() => onShow(t.id)}>+ {t.name}</Button>)}
      {/* On a phone there is only an order. */}
      {!phone && <span className={cn("text-sm text-muted-foreground", hidden.length > 0 && "sm:ml-3")}>Start from</span>}
      {!phone && PRESETS.map(({ id, name }) => (
        <Button key={id} variant="secondary" size="sm" aria-pressed={!touched && layout.preset === id} className="aria-pressed:ring-[1.5px] aria-pressed:ring-warm aria-pressed:ring-inset" onClick={() => onPreset(id)}>{name}</Button>
      ))}
      <Button size="sm" className="max-sm:ml-auto sm:ml-3" onClick={onDone}>Done</Button>
    </div>
  );
}

interface CardsProps {
  cards: Dealt[];
  columns: number;
  rowPx: number;
  arranging: boolean;
  searching: boolean;
  arrived: boolean;
  topicWith: (id: string) => Topic;
  topicOf: Map<string, string>; // story id -> the topic it belongs to
  links: Settings["links"];
  onArrived: () => void;
  onPreview: (open: boolean) => void;
  onTurn: (card: Dealt) => void;
  onHide: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onResize: (id: string, size: Size) => void;
}

function Cards({ cards, columns, rowPx, arranging, searching, topicWith, onArrived, onMove, onResize, ...rest }: CardsProps) {
  const box = useRef<HTMLDivElement>(null);
  const phone = columns === 1, swiping = phone && !arranging;
  const { at, swipeTo, onScroll } = useSwipe(box);
  // Back from a list, the browser would start at the first card. What you search for does start there: All has the best.
  const searched = useRef(searching);
  const restore = useEffectEvent(() => { if (swiping) swipeTo(searched.current === searching ? at : 0); searched.current = searching; });
  useLayoutEffect(() => restore(), [searching]);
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
  const grid = (
    <motion.div
      ref={box} layoutScroll={swiping}
      className={swiping ? SWIPER : "mb-5 grid gap-5"}
      style={swiping ? { height: swiperPx(rowPx) } : phone ? undefined : { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: rowPx }}
      onScroll={swiping ? onScroll : undefined}
    >
      {cards.map((card, n) => (
        <TopicCard
          key={card.id} card={card} place={n} columns={columns} arranging={arranging} searching={searching} topicWith={topicWith} {...rest}
          onIn={() => { if (n === cards.length - 1) onArrived(); }}
          onDragTo={(point) => { const to = cardAt(point); if (to >= 0 && to !== n) onMove(card.id, to); }}
          onStep={(by) => { if (cards[n + by]) onMove(card.id, n + by); }}
          onSizeTo={(point) => { const { x, y } = cell(point); resize(card, [Math.round(x - card.column), Math.round(y - card.row)]); }}
          onGrow={([w, h]) => resize(card, [card.size[0] + w, card.size[1] + h])}
        />
      ))}
    </motion.div>
  );
  if (!swiping) return grid;
  return (
    <>
      {grid}
      {cards.length > 1 && (
        <nav aria-label="Cards" className="relative -mt-7 flex h-7 justify-center">
          {cards.map((card, n) => (
            <button
              key={card.id} type="button" aria-label={topicWith(card.id).name} aria-current={n === at}
              className="grid w-6 place-items-center rounded-sm outline-none before:size-1.5 before:rounded-full before:bg-muted-foreground/40 before:transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=true]:before:bg-warm"
              onClick={() => swipeTo(n, "smooth")}
            />
          ))}
        </nav>
      )}
    </>
  );
  function resize(card: Card, wanted: Size) {
    const size = clampSize(wanted, columns);
    if (size.join() !== card.size.join()) onResize(card.id, size);
  }
}

interface TopicCardProps extends Pick<CardsProps, "columns" | "arranging" | "searching" | "arrived" | "topicWith" | "topicOf" | "links" | "onPreview" | "onTurn" | "onHide"> {
  card: Dealt;
  place: number; // on the page, from the top left
  onIn: () => void;
  onDragTo: (point: { x: number; y: number }) => void;
  onStep: (by: number) => void;
  onSizeTo: (point: { x: number; y: number }) => void;
  onGrow: (by: Size) => void;
}

function TopicCard({ card, place, columns, arranging, searching, arrived, topicWith, topicOf, links, onIn, onPreview, onTurn, onHide, onDragTo, onStep, onSizeTo, onGrow }: TopicCardProps) {
  const drag = useDragControls();
  const [held, setHeld] = useState(false);
  const lastMove = useRef(0);
  const { id, fit, size: [w, h] } = card;
  const section = useRef<HTMLElement>(null);
  const headlined = useHeadline(card.stories, !arranging && !searching && fit.lead && id === "all", section);
  const stories = searching ? card.stories : headlined; // best first
  const { name } = topicWith(id);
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
      onAnimationEnd={(e) => { if (e.animationName === "card-in") onIn(); }}
      className={cn("glass group/card flex min-w-0 flex-col pt-3 pr-4 pb-4 pl-6", !arrived && "card-in", phone && (arranging ? "py-2" : SWIPED), arranging && "cursor-grab outline-[1.5px] outline-dashed outline-warm/50 select-none", held && "held z-10 cursor-grabbing outline-none")}
      style={{ "--n": place, ...(!phone && { gridColumn: `${card.column + 1} / span ${w}`, gridRow: `${card.row + 1} / span ${h}` }) } as React.CSSProperties}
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
        <TopicIcon topic={topicWith(id)} className="mr-2" />
        <h2 className="truncate text-sm font-semibold max-[699px]:line-clamp-2 max-[699px]:leading-[18px] max-[699px]:whitespace-normal">
          {arranging ? name : <button type="button" className="rounded-sm text-left transition-colors outline-none hover:text-warm focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => openTab(id)}>{name}</button>}
        </h2>
        {arranging
          ? <Button variant="ghost" size="icon" className="ml-auto text-muted-foreground" aria-label={`Hide ${name}`} onClick={() => onHide(id)}><XIcon /></Button>
          : (
            <div className="ml-auto flex text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 has-focus-visible:opacity-100 has-data-[state=open]:opacity-100 [@media(hover:none)]:hidden">
              {!searching && (
                <SortMenu topic={topicWith(id)} onOpen={onPreview}>
                  <Button variant="ghost" size="icon" title="Latest or recommended" aria-label={`${name}, sorted by ${topicWith(id).sort}`}><ArrowDownWideNarrowIcon /></Button>
                </SortMenu>
              )}
              <Button variant="ghost" size="icon" title="Refresh this card" aria-label={`Refresh ${name}`} onClick={() => onTurn(card)}><RotateCwIcon /></Button>
            </div>
          )}
      </div>
      {!(phone && arranging) && <div inert={arranging} className={cn("flex min-h-0 flex-1 pt-1 pr-2 transition-opacity", fit.tall ? "flex-col" : "gap-10", arranging && "opacity-45")}>
        {lead && (
          <div className={fit.tall ? "pt-3 pb-8" : "flex-1"}>
            <AnimatePresence mode="wait" initial={false}><LeadStory key={lead.id} story={lead} tall={fit.tall} topic={topic(lead)} links={links} onPreview={onPreview} /></AnimatePresence>
          </div>
        )}
        <ol
          className="grid min-h-0 min-w-0 gap-x-10"
          style={{ flex: `${fit.tall ? 1 : fit.across} 1 0`, gridTemplateColumns: `repeat(${fit.across}, minmax(0, 1fr))`, gridTemplateRows: phone ? phoneRows(fit.lines) : `repeat(${fit.lines}, minmax(0, 1fr))` }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {stories.slice(lead ? 1 : 0).map((story, n) => <CardStory key={story.id} story={story} place={n} summary={fit.tall} topic={topic(story)} links={links} onPreview={onPreview} />)}
          </AnimatePresence>
        </ol>
      </div>}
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

// Each topic's stories in the order you first saw them, as in lists.tsx: hidden ones go and come back in place, and new
// ones wait for a refresh. With nothing new, a refresh leaves out what the page showed. A source's very first stories
// don't wait: after you add topics, what the quickest sources brought would stay the whole page. Nor does a new ranking.
function useSteadyLists(topics: Topic[], onNewRanking: () => void) {
  const key = topics.map((t) => [t.id, t.sort, ...t.sources].join(" ")).join("|");
  const loaded = useLive(["stories"], async () => ({
    ranking: await rankingNow(),
    lists: Object.fromEntries(await Promise.all(topics.map(async (t) => [t.id, await okaeri.stories(t.id)] as const))),
  }), key);
  const fresh = loaded?.lists, ranking = loaded?.ranking;
  const [order, setOrder] = useState<{ key: string; ranking?: string; ids: Record<string, string[]>; sources: Set<string> }>();
  const [seen, setSeen] = useState(new Set<string>());
  const idsOf = (lists: Record<string, Story[]>) => Object.fromEntries(Object.entries(lists).map(([id, stories]) => [id, stories.map((s) => s.id)]));
  const sourcesOf = (lists: Record<string, Story[]>) => new Set(Object.values(lists).flat().map((s) => s.source));
  const take = (lists: Record<string, Story[]>) => setOrder({ key, ranking, ids: idsOf(lists), sources: sourcesOf(lists) });
  if (fresh && order && order.ranking !== ranking) {
    take(fresh);
    setSeen(new Set());
    onNewRanking();
  } else if (fresh && (order?.key === key ? [...sourcesOf(fresh)].some((source) => !order.sources.has(source)) : Object.values(fresh).some((stories) => stories.length))) take(fresh);
  if (!fresh || order?.key !== key) return { lists: fresh, refresh: () => {} };

  const lists: Record<string, Story[]> = {};
  let waiting = false;
  for (const [id, stories] of Object.entries(fresh)) {
    const byId = new Map(stories.map((s) => [s.id, s]));
    const known = new Set(order.ids[id]);
    lists[id] = order.ids[id].flatMap((story) => (seen.has(story) ? [] : byId.get(story) ?? []));
    waiting ||= stories.some((s) => !known.has(s.id));
  }
  const refresh = (shown: string[]) => {
    take(fresh); // what you rated, and what the model has read since, may have changed the order
    if (waiting) return;
    const next = new Set([...seen, ...shown]);
    // Too little left to fill a page: start over.
    const enough = Object.values(fresh).every((stories) => stories.some((s) => !next.has(s.id)));
    setSeen(enough ? next : new Set());
  };
  return { lists, refresh };
}

// How many columns fit across, and how much height the cards have.
export function useRoom(grid: React.RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState({ columns: 4, room: 700 });
  useLayoutEffect(() => {
    const measure = () => {
      const columns = innerWidth >= 1100 ? 4 : innerWidth >= 700 ? 2 : 1;
      const top = grid.current!.getBoundingClientRect().top + scrollY;
      setRoom({ columns, room: columns === 1 ? Math.max(MIN_PHONE_PX, innerHeight - top - PHONE_BELOW_PX) : innerHeight - top - BELOW_PX });
    };
    measure();
    // A phone's address bar and keyboard come and go, and would deal the cards again each time.
    let width = innerWidth;
    const resized = () => {
      if (innerWidth === width && matchMedia("(hover: none)").matches) return;
      width = innerWidth;
      measure();
    };
    addEventListener("resize", resized);
    return () => removeEventListener("resize", resized);
  }, [grid]);
  return room;
}

// Pulling the page down on a touch screen. Returns how far it's pulled, in px.
function usePull(onPull: () => void): number {
  const [pulled, setPulled] = useState(0);
  const done = useEffectEvent(onPull);
  useEffect(() => {
    let from: number | null = null, side = 0, now = 0;
    const set = (px: number) => { now = px; setPulled(px); };
    const start = (e: TouchEvent) => { from = scrollY <= 0 && !document.querySelector("[role=dialog]") ? e.touches[0].clientY : null; side = e.touches[0].clientX; };
    const move = (e: TouchEvent) => {
      // Swiping to the next card isn't pulling.
      if (from !== null && !now && Math.abs(e.touches[0].clientX - side) > Math.abs(e.touches[0].clientY - from)) from = null;
      if (from !== null) set(scrollY > 0 ? 0 : Math.max(0, Math.min(110, (e.touches[0].clientY - from) / 2)));
    };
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
