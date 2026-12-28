import { PlusIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { FieldPicker } from "@/components/field-picker";
import { phrasesIn, same, TopicText, usePaused } from "@/components/topic-text";
import { Button } from "@/components/ui/button";
import { DialogDescription } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MEDIA, type Medium, type NewTopic, okaeri, type Source, type Status, useLive } from "@/data";
import { createTopicMap, type Hint } from "@/lib/topic-map";
import { cn } from "@/lib/utils";
import { count } from "@/lib/words";

// The popup around it. It keeps its size, whatever you add.
export const PICKER = "flex h-[min(640px,calc(100dvh-2rem))] flex-col sm:max-w-[860px] sm:p-8";

interface TopicPickerProps {
  max: number;
  taken: string[]; // names that are topics already
  done: (topics: number) => string; // the button that goes on
  cancel: string;
  onDone: () => void;
  onCancel: () => void;
  byList?: boolean; // start with the list
}

// In your own words with the model, or from a list without it.
export function TopicPicker({ byList = false, ...props }: TopicPickerProps) {
  const sources = useLive(["sources"], okaeri.sources);
  const model = useLive(["status"], okaeri.status)?.model;
  const [list, setList] = useState(byList);
  if (!sources || !model) return null;
  if (list || model.state === "unsupported") return <FieldPicker {...props} sources={sources} />;
  return <Maker {...props} sources={sources} model={model} onList={() => setList(true)} />;
}

interface MakerProps extends Omit<TopicPickerProps, "byList"> {
  sources: Source[];
  model: Status["model"];
  onList: () => void;
}

interface Draft extends NewTopic {
  id: number;
  busy: boolean; // still being typed, or looking for sources
}
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });
const blank = (id: number): Draft => ({ id, name: "", about: [], sources: [], busy: false });

// Topics as notes: a title, and under it what it's about. Sources come in while you type.
function Maker({ max, taken, done, cancel, onDone, onCancel, sources, model, onList }: MakerProps) {
  const [drafts, setDrafts] = useState([blank(0)]);
  const [open, setOpen] = useState(0);
  const [saving, setSaving] = useState(false); // the first stories may take a few seconds
  const named = drafts.filter((d) => d.name);
  const isTaken = (draft: Draft) => [...taken, ...named.filter((d) => d !== draft).map((d) => d.name)].some((name) => same(name, draft.name));
  const change = useCallback((draft: Draft) => setDrafts((now) => now.map((d) => (d.id === draft.id ? draft : d))), []);
  const show = (id: number) => { setDrafts(drafts.filter((d) => d.name || d.id === id)); setOpen(id); };
  const another = (others: Draft[]) => {
    const next = blank(Math.max(...drafts.map((d) => d.id)) + 1);
    setDrafts([...others, next]);
    setOpen(next.id);
  };
  const remove = (draft: Draft) => {
    const others = drafts.filter((d) => d !== draft);
    if (!others.length) return another([]);
    setDrafts(others);
    if (draft.id === open) setOpen(others.at(-1)!.id);
  };
  const wrong = named.some(isTaken);
  const status = model.state === "downloading" ? `Getting the model, ${Math.round(model.progress * 100)}%`
    : model.state === "failed" ? "Couldn't get the model"
    : saving ? "Getting the first stories…"
    : !named.length ? "Name a topic to begin"
    : wrong ? "Two topics have the same title"
    : named.some((d) => d.busy) ? "Finding sources…"
    : "You can change this later in Settings";
  return (
    <>
      <DialogDescription className="-mt-2 text-base">Name a topic, then say what it's about. Each one becomes a card.</DialogDescription>
      <div className="flex min-h-0 flex-1 flex-col gap-3 sm:flex-row">
        <ul aria-label="Your topics" className="flex shrink-0 gap-1 overflow-x-auto sm:w-48 sm:flex-col sm:overflow-x-visible">
          {drafts.map((draft) => (
            <li key={draft.id} ref={draft.id === open ? intoView : null} className={cn("flex max-w-48 shrink-0 items-center rounded-lg pr-1", draft.id === open && "bg-secondary")}>
              <button type="button" aria-current={draft.id === open} className="min-w-0 flex-1 cursor-pointer px-3 py-2 text-left" onClick={() => show(draft.id)}>
                <span className={cn("block truncate text-sm font-medium", !draft.name && "text-muted-foreground")}>{draft.name || "New topic"}</span>
                <span className="block font-mono text-xs text-muted-foreground">{draft.busy ? "Looking…" : draft.name ? count(draft.sources.length, "source") : "No title yet"}</span>
              </button>
              {draft.name && <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Remove ${draft.name}`} onClick={() => remove(draft)}><XIcon /></Button>}
            </li>
          ))}
          {drafts.every((d) => d.name) && (
            <li className="shrink-0">
              {drafts.length < max
                ? <Button type="button" variant="ghost" className="h-13 w-full justify-start px-3 text-muted-foreground" onClick={() => another(drafts)}><PlusIcon /> Another topic</Button>
                : <p className="px-3 py-2 text-sm text-muted-foreground">That's the most you can have.</p>}
            </li>
          )}
        </ul>
        <div className="relative min-h-0 flex-1 rounded-xl border">
          {/* The others stay around, still finding their sources and keeping the ones you left out. */}
          {drafts.map((draft) => (
            <div key={draft.id} inert={draft.id !== open} className={cn("absolute inset-0 overflow-y-auto p-4 sm:p-5", draft.id !== open && "invisible")}>
              <TopicDraft id={draft.id} taken={isTaken(draft)} sources={sources} onChange={change} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto font-mono text-[13px] max-sm:w-full text-muted-foreground" role="status">{status}</span>
        {(model.state === "downloading" || model.state === "failed") && <Button variant="ghost" onClick={onList}>Pick from a list</Button>}
        {!named.length && <Button variant="ghost" onClick={onCancel}>{cancel}</Button>}
        <Button
          disabled={saving || !named.length || wrong || named.some((d) => d.busy)}
          onClick={() => { setSaving(true); okaeri.addTopics(named.map(({ name, about, sources }) => ({ name, about, sources }))).then(onDone); }}
        >
          {done(named.length)}
        </Button>
      </div>
    </>
  );
}

interface TopicDraftProps {
  id: number;
  taken: boolean; // its title is another topic's
  sources: Source[];
  onChange: (draft: Draft) => void;
}

// Each line lands on a map among the sources it finds; click a source away.
function TopicDraft({ id, taken, sources, onChange }: TopicDraftProps) {
  const box = useRef<HTMLDivElement>(null);
  const threads = useRef<SVGSVGElement>(null);
  const map = useRef<ReturnType<typeof createTopicMap>>(null);
  const media = useRef<Medium[]>(MEDIA.map((m) => m.id));
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState([""]);
  const [found, setFound] = useState({ sources: [] as string[], placing: false });
  const [hint, setHint] = useState<Hint | null>(null);
  const name = title.trim();
  const about = phrasesIn(lines, name);
  const typed = about.join("\n");
  const settled = usePaused(typed);

  useEffect(() => {
    const made = createTopicMap(box.current!, threads.current!, {
      sources: new Map(sources.map((s) => [s.id, s])),
      place: (phrase) => okaeri.place(phrase, media.current),
      onChange: () => setFound({ sources: [...new Set(made.topics().flatMap((t) => t.sources))], placing: made.placing() }),
      onHint: setHint,
    });
    map.current = made;
    return made.destroy;
  }, [sources]);
  useEffect(() => map.current!.show(settled ? settled.split("\n") : []), [settled, sources]);
  useEffect(
    () => onChange({ id, name, about: typed ? typed.split("\n") : [], sources: found.sources, busy: found.placing || typed !== settled }),
    [id, name, typed, settled, found, onChange],
  );

  const lookAmong = (kinds: string[]) => { media.current = kinds as Medium[]; map.current!.replace(); };
  return (
    <div className="flex min-h-full flex-col">
      <TopicText autoFocus title={title} lines={lines} taken={taken} onTitle={setTitle} onLines={setLines} onPoint={(line) => map.current!.light(line)} />
      <div ref={box} className="relative mt-2 min-h-[120px] flex-1">
        <svg ref={threads} aria-hidden className="map-links pointer-events-none absolute inset-0 size-full overflow-visible" />
        {!settled && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">The sources it finds show up here.</p>}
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
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <MediaChoice onChange={lookAmong} />
        <p className="font-mono text-xs text-muted-foreground">
          {!settled || found.placing ? "" : found.sources.length ? "Click a source to leave it out" : "No sources found. Try other words."}
        </p>
      </div>
    </div>
  );
}

function MediaChoice({ onChange }: { onChange: (media: string[]) => void }) {
  const [on, setOn] = useState<string[]>(MEDIA.map((m) => m.id));
  const choose = (next: string[]) => {
    if (!next.length) return; // none would find nothing: one stays
    setOn(next);
    onChange(next);
  };
  return (
    <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1.5} value={on} onValueChange={choose} aria-label="Kinds of source">
      {MEDIA.map((m) => <ToggleGroupItem key={m.id} value={m.id} className="rounded-full font-mono text-xs text-muted-foreground data-[state=off]:line-through data-[state=off]:opacity-60">{m.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}
