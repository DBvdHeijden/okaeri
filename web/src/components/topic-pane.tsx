// The two halves of the place where you make and change topics: a list of them, and the open one.
import { PlusIcon, XIcon } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { SourceSearch } from "@/components/source-search";
import { TopicIcon } from "@/components/topic-icon";
import { phrasesIn, TopicText, usePaused } from "@/components/topic-text";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MEDIA, type Medium, type NewTopic, okaeri, type Source, type Topic } from "@/data";
import { createTopicMap, type Hint } from "@/lib/topic-map";
import { cn } from "@/lib/utils";
import { count } from "@/lib/words";

export interface Draft extends NewTopic {
  id: string;
  typing: boolean;
  busy: boolean; // typing, or looking for sources: they may still change
}
export const noteOf = (draft: Draft) => (draft.busy ? "Looking…" : draft.name ? count(draft.sources.length, "source") : "No title yet");

// A topic that isn't open. Without opacity Firefox still paints its text, as that fades in.
export const AWAY = "invisible opacity-0";

const ALL_MEDIA = MEDIA.map((m) => m.id);

const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

interface TopicListProps {
  items: { topic: Pick<Topic, "id" | "name" | "about"> & Partial<Topic>; note: string; faded?: boolean }[];
  open: string;
  onOpen: (id: string) => void;
  onRemove?: (id: string) => void;
  children: ReactNode; // the last row
}

export function TopicList({ items, open, onOpen, onRemove, children }: TopicListProps) {
  return (
    <ul aria-label="Your topics" className="flex shrink-0 gap-1 overflow-x-auto @max-lg:-mx-4 @max-lg:px-4 @lg:w-44 @lg:flex-col @lg:overflow-x-visible">
      {items.map(({ topic, topic: { id, name }, note, faded }) => (
        <li key={id} ref={id === open ? intoView : null} className={cn("flex max-w-48 shrink-0 items-center rounded-lg pr-1 max-sm:max-w-none", id === open && "bg-secondary")}>
          <button type="button" aria-current={id === open} className={cn("flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-2 text-left transition-opacity", faded && "opacity-50")} onClick={() => onOpen(id)}>
            <TopicIcon topic={topic} />
            <span className="min-w-0">
              <span className={cn("block truncate text-sm font-medium", !name && "text-muted-foreground")}>{name || "New topic"}</span>
              <span className="block truncate font-mono text-xs text-muted-foreground">{note}</span>
            </span>
          </button>
          {onRemove && name && <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Remove ${name}`} onClick={() => onRemove(id)}><XIcon /></Button>}
        </li>
      ))}
      <li className="shrink-0">{children}</li>
    </ul>
  );
}

export function AddTopic({ room, onClick }: { room: boolean; onClick: () => void }) {
  if (!room) return <p className="px-3 py-2 text-sm text-muted-foreground">That's the most you can have.</p>;
  return <Button type="button" variant="ghost" className="h-13 w-full justify-start px-3 text-muted-foreground" onClick={onClick}><PlusIcon /> Another topic</Button>;
}

interface TopicPaneProps {
  id: string;
  topic?: NewTopic; // one you have already
  taken: boolean; // its title is another topic's
  sources: Source[];
  following?: string[]; // to add sources by hand
  mapless?: boolean; // no model to find sources with
  onChange: (draft: Draft) => void;
}

// A topic: its text, and a map where each line lands among the sources it finds, and the ones you added yourself. On a
// phone a plain list of them instead: the map is hidden, and still finds them.
export function TopicPane({ id, topic, taken, sources, following, mapless = false, onChange }: TopicPaneProps) {
  const box = useRef<HTMLDivElement>(null);
  const threads = useRef<SVGSVGElement>(null);
  const map = useRef<ReturnType<typeof createTopicMap>>(null);
  const [media, setMedia] = useState(topic?.media);
  const among = useRef(media); // the same, for the map
  const [out] = useState(() => new Set<string>()); // found, but left out
  const known = useRef(topic ?? null); // as it was, until the map says which of its sources its lines find
  const [title, setTitle] = useState(topic?.name ?? "");
  const [lines, setLines] = useState(topic?.about.length ? topic.about : [""]);
  const [found, setFound] = useState({ all: [] as string[], out: [] as string[], placing: false });
  const [byHand, setByHand] = useState(topic?.sources ?? []);
  const [dropped, setDropped] = useState<string[]>([]); // in the list, to take back
  const [hint, setHint] = useState<Hint | null>(null);
  const name = title.trim();
  const typed = phrasesIn(lines, name).join("\n");
  const settled = usePaused(typed);
  const typing = usePaused(name) !== name || typed !== settled;

  useEffect(() => {
    if (mapless) return;
    const made = createTopicMap(box.current!, threads.current!, {
      sources: new Map(sources.map((s) => [s.id, s])),
      out,
      place: (phrase) => okaeri.place(phrase, among.current ?? ALL_MEDIA),
      onChange: () => {
        const all = [...new Set(made.topics().flatMap((t) => t.found))], placing = made.placing(), had = known.current;
        if (had && !placing) {
          known.current = null;
          const before = phrasesIn(had.about, had.name);
          setByHand(had.sources.filter((id) => !all.includes(id)));
          const missing = made.topics().filter((t) => before.includes(t.text)).flatMap((t) => t.found).filter((id) => !had.sources.includes(id));
          return made.leave(missing, true); // comes back here
        }
        setFound({ all, out: [...out], placing });
      },
      onHint: setHint,
    });
    map.current = made;
    return () => { map.current = null; made.destroy(); };
  }, [sources, out, mapless]);
  useEffect(() => map.current?.show(settled ? settled.split("\n") : []), [settled, sources, mapless]);

  useEffect(() => map.current?.showOwn(known.current ? [] : byHand), [byHand, sources, mapless]);

  const chosen = [...new Set([...byHand, ...(known.current ? [] : found.all)])].filter((id) => !found.out.includes(id)).join("\n");
  useEffect(() => {
    onChange({ id, name, about: typed ? typed.split("\n") : [], media, sources: chosen ? chosen.split("\n") : [], typing, busy: typing || found.placing });
  }, [id, name, typed, media, typing, chosen, found.placing, onChange]);

  const lookAmong = (kinds: Medium[]) => {
    if (!kinds.length) return; // none would find nothing: one stays
    setMedia(kinds);
    among.current = kinds;
    map.current!.replace();
  };
  const pick = (id: string) => (found.out.includes(id) ? map.current!.leave([id], false) : setByHand([...byHand, id]));
  const has = new Set(chosen.split("\n"));
  const listed = [...new Set([...byHand, ...found.all, ...dropped])].filter((id) => has.has(id) || dropped.includes(id));
  const nameOf = (id: string) => sources.find((s) => s.id === id)?.name ?? id;
  const toggle = (id: string) => {
    const out = has.has(id);
    if (out) setDropped([...dropped, id]);
    if (map.current) map.current.leave([id], out);
    else setByHand(out ? byHand.filter((other) => other !== id) : [...byHand, id]);
  };
  const looking = !mapless && !!typed && !known.current && (typing || found.placing);
  return (
    <div className="flex min-h-full flex-col">
      <TopicText autoFocus={!topic} title={title} lines={lines} taken={taken} onTitle={setTitle} onLines={setLines} onPoint={(line) => map.current?.light(line)} />
      <div className="mt-5 sm:hidden">
        <p role="status" className="text-sm text-muted-foreground">{looking ? "Finding sources…" : chosen ? count(has.size, "source") : typed && !mapless ? "No sources found. Try other words." : ""}</p>
        <ul aria-label="Sources">
          {listed.map((source) => (
            <li key={source}>
              <button type="button" aria-pressed={has.has(source)} className="flex min-h-11 w-full items-center gap-3 border-b py-2 text-left" onClick={() => toggle(source)}>
                <span className={cn("min-w-0 flex-1", !has.has(source) && "text-muted-foreground line-through")}>{nameOf(source)}</span>
                {has.has(source) ? <XIcon className="size-4 text-muted-foreground" /> : <PlusIcon className="size-4 text-muted-foreground" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {!mapless && (
        <div className="contents max-sm:hidden">
          <MapBox box={box} threads={threads} hint={hint}>
            {!settled && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">The sources it finds show up here.</p>}
          </MapBox>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <MediaChoice on={media ?? ALL_MEDIA} onChange={lookAmong} />
            <p className="min-h-4 w-full font-mono text-xs text-muted-foreground">
              {!settled || found.placing || chosen ? "" : !found.all.length ? "No sources found. Try other words." : "All left out. Click the big dot to undo"}
            </p>
          </div>
        </div>
      )}
      {following && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {mapless && sources.filter((s) => byHand.includes(s.id)).map((source) => (
            <Button
              key={source.id} variant="outline" size="xs" className="h-7 rounded-full font-mono font-normal max-sm:hidden" aria-label={`Remove ${source.name}`}
              onClick={() => setByHand(byHand.filter((id) => id !== source.id))}
            >
              {source.name} <XIcon className="text-muted-foreground" />
            </Button>
          ))}
          <SourceSearch sources={sources.filter((s) => !has.has(s.id))} following={following} onPick={pick} />
        </div>
      )}
    </div>
  );
}

interface MapBoxProps {
  box: RefObject<HTMLDivElement | null>;
  threads: RefObject<SVGSVGElement | null>;
  hint: Hint | null;
  children?: ReactNode;
}

function MapBox({ box, threads, hint, children }: MapBoxProps) {
  return (
    <div ref={box} className="relative mt-2 min-h-[120px] flex-1 in-data-flowing:@max-lg:min-h-[240px]">
      <svg ref={threads} aria-hidden className="map-links pointer-events-none absolute inset-0 size-full overflow-visible" />
      {children}
      {hint && (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[280px] rounded-md border bg-popover px-3.5 py-2.5 text-sm text-muted-foreground shadow-md duration-150 animate-in fade-in-0"
          style={{ top: hint.y + 14, left: Math.min(hint.x + 14, box.current!.clientWidth - 280) }}
        >
          <strong className="block font-medium text-foreground">{hint.title}</strong>
          {hint.text}
          {hint.hint && <span className="mt-1 block font-mono text-xs">{hint.hint}</span>}
        </div>
      )}
    </div>
  );
}

interface OverviewProps {
  topics: Topic[];
  sources: Source[];
  following: string[];
  onOpen: (id: string) => void;
  onFollow: (ids: string[], on: boolean) => void;
}

// Every source you follow, around the topics they're in. One in no topic you can add or stop following here.
export function Overview({ topics, sources, following, onOpen, onFollow }: OverviewProps) {
  const box = useRef<HTMLDivElement>(null);
  const threads = useRef<SVGSVGElement>(null);
  const map = useRef<ReturnType<typeof createTopicMap>>(null);
  const [out] = useState(() => new Set<string>()); // stopped following just now: a click takes it back
  const [own, setOwn] = useState(() => following.filter((id) => !topics.some((t) => t.sources.includes(id))));
  const [hint, setHint] = useState<Hint | null>(null);
  useEffect(() => {
    const made = createTopicMap(box.current!, threads.current!, {
      sources: new Map(sources.map((s) => [s.id, s])),
      out,
      place: async (name) => {
        const nth = topics.findIndex((t) => t.name === name), angle = (nth / topics.length) * 2 * Math.PI - 2.4, reach = topics.length > 1 ? 0.75 : 0;
        return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, sources: topics[nth].sources.map((id, n) => ({ id, closeness: -n })) };
      },
      onChange: () => {},
      onHint: setHint,
      onOpen: (name) => onOpen(topics.find((t) => t.name === name)!.id),
      onLeave: (ids, left) => onFollow(ids, !left),
    });
    map.current = made;
    made.show(topics.map((t) => t.name));
    return made.destroy;
  }, []);
  useEffect(() => map.current!.showOwn(own), [own]);

  const add = (id: string) => {
    if (out.has(id)) return map.current!.leave([id], false);
    setOwn([...own, id]);
    onFollow([id], true);
  };
  return (
    <>
      <MapBox box={box} threads={threads} hint={hint} />
      <div className="mt-3"><SourceSearch sources={sources.filter((s) => !following.includes(s.id))} following={following} onPick={add} /></div>
    </>
  );
}

function MediaChoice({ on, onChange }: { on: Medium[]; onChange: (media: Medium[]) => void }) {
  return (
    <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1.5} value={on} onValueChange={(next) => onChange(next as Medium[])} aria-label="Kinds of source">
      {MEDIA.map((m) => <ToggleGroupItem key={m.id} value={m.id} className="rounded-full font-mono text-xs text-muted-foreground data-[state=off]:line-through data-[state=off]:opacity-60">{m.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}
