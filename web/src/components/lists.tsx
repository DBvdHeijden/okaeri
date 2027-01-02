import { ArrowLeftIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useRoom } from "@/components/front-page";
import { Actions, Screen } from "@/components/screen";
import { SortMenu } from "@/components/sort-menu";
import { CardStory, LeadStory } from "@/components/story-row";
import { TopicIcon } from "@/components/topic-icon";
import { Button } from "@/components/ui/button";
import { type HistoryView, okaeri, rankingNow, type Settings, type Status, type Story, type Topic, useLive } from "@/data";
import { openTab } from "@/lib/address";
import { phoneLines, phoneRows } from "@/lib/front-page";
import { useKeys } from "@/lib/keys";
import type { Search } from "@/lib/search";
import { SWIPED, SWIPER, swiperPx, useSwipe } from "@/lib/swipe";
import { topicsOf } from "@/lib/topics";
import { cn } from "@/lib/utils";

const BATCH = 60; // stories drawn at once in History; more come as you scroll
const ROW_PX = 106, ROW_GAP = 24; // a story with two lines of title and two of summary
const FOOT_PX = 100; // the page buttons, and the margin under the card

interface ListProps {
  settings: Settings;
  status: Status;
  topic: Topic;
  search?: Search; // shows only what it found
}

// Everything in one topic, on one card, a page at a time.
export function TopicScreen({ settings, status, topic, search }: ListProps) {
  const fresh = useLive(["stories"], async () => ({ ranking: await rankingNow(), stories: await okaeri.stories(topic.id) }));
  const [asked, setPage] = useState<Record<string, number>>({}); // by what you search for: another search starts at the first page
  const [refreshed, setRefreshed] = useState(0); // how often
  const { shown: all, refresh } = useSteadyOrder(fresh, () => {
    setPage({ ...asked, "": 0 });
    setRefreshed(refreshed + 1);
  });
  const shown = search ? (search.topics[topic.id] ?? []) : all;
  const [previewing, setPreviewing] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const card = useRef<HTMLElement>(null);
  const { columns: across, room } = useRoom(card);
  const phone = across === 1;
  const { columns, rows } = usePageSize(list, phone);
  // The first story is a big one, as wide and as high as two. Not on a phone.
  const full = columns * rows, first = columns > 1 ? full - 3 : full;
  const pages = 1 + Math.ceil(Math.max(0, shown.length - first) / full);
  const text = search?.text ?? "";
  const page = Math.min(asked[text] ?? 0, pages - 1);
  const stories = page ? shown.slice(first + (page - 1) * full, first + page * full) : shown.slice(0, first);
  const lead = page || columns === 1 ? null : stories[0];
  const turn = (to: number) => { if (to >= 0 && to < pages) { setPage({ "": asked[""] ?? 0, [text]: to }); scrollTo(0, 0); } };
  useKeys({ ArrowLeft: () => turn(page - 1), ArrowRight: () => turn(page + 1) });
  const back = <Back settings={settings} here={topic} className="-ml-3 mr-0.5" />;
  const sort = !search && (
    <SortMenu topic={topic} onOpen={setPreviewing}>
      <Button variant="ghost" size="sm" aria-label={`Sorted by ${topic.sort}`} className="group -mr-2.5 gap-1 font-mono text-[13px] font-normal text-muted-foreground">
        {topic.sort}
        <ChevronDownIcon className="size-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </Button>
    </SortMenu>
  );
  const empty = (search || fresh) && !shown.length && <p className="py-3 text-muted-foreground" role="status">{search ? "Nothing found." : emptyWords(topic, status)}</p>;
  return (
    <Screen
      settings={settings} dimmed={previewing}
      actions={(
        <Actions settings={settings} status={status}>
          {!search && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => { refresh(); turn(0); setRefreshed(refreshed + 1); }}>Refresh</Button>}
        </Actions>
      )}
    >
      {phone ? (
        <div ref={card as React.RefObject<HTMLDivElement>}>
          <PhonePages topic={topic} back={back} action={sort} stories={shown} startOver={`${text} ${refreshed}`} height={room} links={settings.links} onPreview={setPreviewing}>{empty}</PhonePages>
        </div>
      ) : (
        <ListCard ref={card} topic={topic} name={topic.name} className="mb-5 flex-1" back={back} action={sort}>
          {empty}
          <ol
            key={page} ref={list} className="grid flex-1 gap-x-10 pt-3"
            style={{ rowGap: ROW_GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: columns > 1 ? `repeat(${rows}, minmax(${ROW_PX}px, 1fr))` : undefined }}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {lead && <li key={lead.id} style={{ gridArea: "span 2 / span 2" }}><LeadStory story={lead} tall links={settings.links} full onPreview={setPreviewing} /></li>}
              {stories.slice(lead ? 1 : 0).map((story, n) => <CardStory key={story.id} story={story} place={n} summary list="topic" links={settings.links} onPreview={setPreviewing} />)}
            </AnimatePresence>
          </ol>
          <div className="flex h-14 shrink-0 items-center justify-center gap-1 text-muted-foreground">
            {pages > 1 && (
              <>
                <Button variant="ghost" size="icon" aria-label="Previous page" disabled={!page} onClick={() => turn(page - 1)}><ChevronLeftIcon /></Button>
                <span className="min-w-14 text-center font-mono text-xs" role="status">{page + 1} of {pages}</span>
                <Button variant="ghost" size="icon" aria-label="Next page" disabled={page === pages - 1} onClick={() => turn(page + 1)}><ChevronRightIcon /></Button>
              </>
            )}
          </div>
        </ListCard>
      )}
    </Screen>
  );
}

interface PhonePagesProps {
  topic: Topic;
  back: React.ReactNode;
  action: React.ReactNode;
  stories: Story[];
  startOver: string; // at the first page, when this changes
  height: number; // of a card
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  children: React.ReactNode; // what it says without stories
}

// On a phone the pages are cards too, like the front page's: you swipe to the next.
function PhonePages({ topic, back, action, stories, startOver, height, links, onPreview, children }: PhonePagesProps) {
  const box = useRef<HTMLDivElement>(null);
  const { at, swipeTo, onScroll } = useSwipe(box);
  const first = useEffectEvent(() => { swipeTo(0); });
  useLayoutEffect(() => { first(); }, [startOver]);
  const lines = phoneLines(height), pages = Math.max(1, Math.ceil(stories.length / lines));
  return (
    <>
      <div ref={box} className={SWIPER} style={{ height: swiperPx(height) }} onScroll={onScroll}>
        {Array.from({ length: pages }, (_, page) => (Math.abs(page - at) > 2 ? <div key={page} className={SWIPED} /> : (
          <ListCard key={page} topic={topic} name={topic.name} className={cn(SWIPED, "pb-4")} back={back} action={action}>
            {children}
            <ol className="grid min-h-0 flex-1 pt-1" style={{ gridTemplateRows: phoneRows(lines) }}>
              <AnimatePresence mode="popLayout" initial={false}>
                {stories.slice(page * lines, (page + 1) * lines).map((story, n) => <CardStory key={story.id} story={story} place={n} summary={false} list="topic" links={links} onPreview={onPreview} />)}
              </AnimatePresence>
            </ol>
          </ListCard>
        )))}
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="relative -mt-7 flex h-7 items-center justify-center gap-1 text-muted-foreground">
          <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={!at} onClick={() => swipeTo(at - 1, "smooth")}><ChevronLeftIcon /></Button>
          <span className="min-w-14 text-center font-mono text-xs" role="status">{at + 1} of {pages}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={at === pages - 1} onClick={() => swipeTo(at + 1, "smooth")}><ChevronRightIcon /></Button>
        </nav>
      )}
    </>
  );
}

const VIEWS: { id: HistoryView; name: string; empty: string }[] = [
  { id: "opened", name: "Opened", empty: "Nothing opened yet." },
  { id: "liked", name: "Liked", empty: "Nothing liked yet." },
  { id: "hidden", name: "Hidden", empty: "Nothing hidden." },
];

// What you opened, liked and hid, side by side.
export function HistoryScreen({ settings, status, topic, search }: ListProps) {
  const all = useLive(["stories"], async () => {
    const [opened, liked, hidden] = await Promise.all(VIEWS.map((view) => okaeri.stories(topic.id, view.id)));
    return { opened, liked, hidden };
  });
  const lists = search?.history ?? all;
  const views = lists ? VIEWS.filter((view) => !search || lists[view.id].length) : [];
  const [previewing, setPreviewing] = useState(false);
  return (
    <Screen
      settings={settings} dimmed={previewing} className="lg:h-dvh"
      actions={<Actions settings={settings} status={status}><Back settings={settings} here={topic} named /></Actions>}
    >
      <div className="mb-5 grid min-h-0 flex-1 content-start items-start gap-5 lg:grid-cols-3 lg:grid-rows-1 lg:content-stretch">
        {search && !views.length && <p className="text-muted-foreground" role="status">Nothing found.</p>}
        {lists && views.map((view) => <HistoryCard key={view.id} {...view} stories={lists[view.id]} links={settings.links} onPreview={setPreviewing} />)}
      </div>
    </Screen>
  );
}

interface HistoryCardProps {
  id: HistoryView;
  name: string;
  empty: string;
  stories: Story[];
  links: Settings["links"];
  onPreview: (open: boolean) => void;
}

function HistoryCard({ id, name, empty, stories, links, onPreview }: HistoryCardProps) {
  const [drawn, end] = useBatches();
  return (
    <ListCard name={name} action={stories.length > 0 && <span className="pr-2 text-[12.5px] text-muted-foreground">{`${stories.length} ${stories.length === 1 ? "story" : "stories"}`}</span>} className="max-h-[70dvh] lg:max-h-full">
      {!stories.length && <p className="py-3 text-[15px] text-muted-foreground">{empty}</p>}
      <div className="min-h-0 overflow-y-auto mask-b-from-[calc(100%-24px)]">
        <ol className="grid gap-y-1 pt-1 pb-6">
          <AnimatePresence mode="popLayout" initial={false}>
            {stories.slice(0, drawn).map((story, n) => <CardStory key={story.id} story={story} place={n % BATCH} summary={false} list={id} links={links} onPreview={onPreview} />)}
          </AnimatePresence>
        </ol>
        {stories.length > drawn && <div ref={end} className="h-10" />}
      </div>
    </ListCard>
  );
}

function ListCard({ ref, topic, name, back, action, className, children }: { ref?: React.Ref<HTMLElement>; topic?: Topic; name: string; back?: React.ReactNode; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section ref={ref} aria-label={name} className={cn("glass flex min-h-0 min-w-0 flex-col pt-3 pr-6 pl-6", className)}>
      <div className="flex min-h-9 shrink-0 items-center justify-between">
        {back}
        <h2 className="mr-auto flex min-w-0 items-center gap-2 text-sm font-semibold">{topic && <TopicIcon topic={topic} />}<span className="truncate max-[699px]:leading-[18px] max-[699px]:whitespace-normal">{name}</span></h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// The way back, and Escape. A single topic's list is the front page itself, so it has none.
function Back({ settings, here, named, className }: { settings: Settings; here: Topic; named?: boolean; className?: string }) {
  const topics = topicsOf(settings).filter((t) => !t.hidden && t.builtin !== "history");
  const home = !topics.length || (topics.length === 1 && topics[0].id === here.id);
  useKeys({ Escape: () => { if (!home) openTab(null); } });
  if (home) return null;
  return (
    <Button variant="ghost" size={named ? "sm" : "icon"} title="Back (Esc)" aria-label="Back" className={cn("text-muted-foreground", className)} onClick={() => openTab(null)}>
      <ArrowLeftIcon />{named && "Back"}
    </Button>
  );
}

// What fits in the window. In a small one a page scrolls a little. On a phone there is no such list.
function usePageSize(list: React.RefObject<HTMLOListElement | null>, phone: boolean) {
  const [size, setSize] = useState({ columns: 3, rows: 5 });
  useLayoutEffect(() => {
    if (phone) return;
    const measure = () => {
      const columns = innerWidth >= 1280 ? 3 : innerWidth >= 768 ? 2 : 1;
      const room = innerHeight - list.current!.getBoundingClientRect().top - scrollY - FOOT_PX;
      setSize({ columns, rows: columns === 1 ? 10 : Math.max(3, Math.floor((room + ROW_GAP) / (ROW_PX + ROW_GAP))) });
    };
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [list, phone]);
  return size;
}

// How many stories to draw, and a ref for what follows the last one: when that comes into view, there are more.
function useBatches() {
  const [drawn, setDrawn] = useState(BATCH);
  const observer = useRef<IntersectionObserver>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  const end = (element: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!element) return;
    observer.current = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setDrawn((n) => n + BATCH); }, { rootMargin: "600px" });
    observer.current.observe(element);
  };
  return [drawn, end] as const;
}

// Stories come in, and a like changes the ranking, while you're reading. The list keeps the order you first saw:
// one you hide goes (and comes back in its place), new ones wait for a refresh. Moving a dial gives a new order at once.
function useSteadyOrder(fresh: { ranking: string; stories: Story[] } | undefined, onNewRanking: () => void) {
  const [order, setOrder] = useState<{ ranking: string; ids: string[] }>();
  const take = ({ ranking, stories }: { ranking: string; stories: Story[] }) => setOrder({ ranking, ids: stories.map((s) => s.id) });
  if (fresh && order && fresh.ranking !== order.ranking) {
    take(fresh);
    onNewRanking();
  } else if (fresh?.stories.length && !order) take(fresh);
  if (!fresh || !order) return { shown: fresh?.stories ?? [], refresh: () => {} };
  const byId = new Map(fresh.stories.map((s) => [s.id, s]));
  return {
    shown: order.ids.flatMap((id) => byId.get(id) ?? []),
    refresh: () => take(fresh),
  };
}

function emptyWords(topic: Topic, status: Status): string {
  if (status.fetching) return "Fetching your sources…";
  if (topic.builtin || topic.sources.length) return "Nothing new here in the last two weeks.";
  return status.model.state === "downloading" ? `Finding sources for “${topic.name}”…` : `No source covers “${topic.name}” yet. Add one in Settings › Topics.`;
}
