import { XIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { FieldPicker } from "@/components/field-picker";
import { Phrases } from "@/components/phrases";
import { Button } from "@/components/ui/button";
import { DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MEDIA, type Medium, type NewTopic, okaeri, type Source, type Status, useLive } from "@/data";
import { createTopicMap, type Hint } from "@/lib/topic-map";
import { count } from "@/lib/words";

interface TopicPickerProps {
  max: number;
  taken: string[]; // names that are topics already
  done: string; // the button that goes on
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
  placing: boolean; // still looking for sources
}
const EMPTY: Draft = { name: "", about: [], sources: [], placing: false };

// One topic at a time: its title, then what it's about.
function Maker({ max, taken, done, cancel, onDone, onCancel, sources, model, onList }: MakerProps) {
  const [made, setMade] = useState<NewTopic[]>([]);
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false); // the first stories may take a few seconds
  const [round, setRound] = useState(0); // each topic starts with a new form
  const started = draft.name !== "";
  const ready = draft.about.length > 0 && !draft.placing;
  const all = [...made, ...(ready ? [{ name: draft.name, about: draft.about, sources: draft.sources }] : [])];
  const startOver = () => { setDraft(EMPTY); setRound(round + 1); };
  const another = () => { setMade(all); startOver(); };
  const status = model.state === "downloading" ? `Getting the model, ${Math.round(model.progress * 100)}%`
    : model.state === "failed" ? "Couldn't get the model"
    : saving ? "Getting the first stories…"
    : draft.placing ? "Finding sources…"
    : ready ? count(draft.sources.length, "source") + (draft.sources.length ? ". Click one to leave it out." : " found. Try other words.")
    : "";
  return (
    <>
      <DialogDescription className="-mt-2 text-base">Give a topic a title, then say what it's about. Each one becomes a card.</DialogDescription>
      {made.length > 0 && (
        <ul aria-label="Your topics" className="flex flex-wrap gap-2">
          {made.map((topic) => (
            <motion.li key={topic.name} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}>
              <Button type="button" variant="secondary" size="sm" aria-label={`Remove ${topic.name}`} onClick={() => setMade(made.filter((t) => t !== topic))}>
                {topic.name} <XIcon className="text-muted-foreground" />
              </Button>
            </motion.li>
          ))}
        </ul>
      )}
      {made.length < max && <TopicForm key={round} taken={[...taken, ...made.map((t) => t.name)]} first={!made.length} sources={sources} onChange={setDraft} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto font-mono text-[13px] text-muted-foreground" role="status">{status}</span>
        {(model.state === "downloading" || model.state === "failed") && <Button variant="ghost" onClick={onList}>Pick from a list</Button>}
        {!made.length && <Button variant="ghost" onClick={onCancel}>{cancel}</Button>}
        {started && made.length > 0 && <Button variant="ghost" onClick={startOver}>Discard</Button>}
        {ready && all.length < max && <Button variant="outline" onClick={another}>Another topic</Button>}
        <Button disabled={saving || !all.length || (started && !ready)} onClick={() => { setSaving(true); okaeri.addTopics(all).then(onDone); }}>{done}</Button>
      </div>
    </>
  );
}

interface TopicFormProps {
  taken: string[];
  first: boolean;
  sources: Source[];
  onChange: (draft: Draft) => void;
}

function TopicForm({ taken, first, sources, onChange }: TopicFormProps) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const same = taken.some((t) => t.toLowerCase() === text.trim().toLowerCase());
  const rename = () => {
    const next = text.trim();
    if (next && !same) setName(next);
    else if (name) setText(name);
  };
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); rename(); }}>
        <label className="mb-2 block text-sm font-medium" htmlFor="topic-title">Title</label>
        <Input
          id="topic-title" autoFocus value={text} maxLength={100} aria-invalid={same} className="h-12 text-base md:text-[17px]"
          onChange={(e) => setText(e.target.value)} onBlur={rename}
          placeholder={first ? "Give it a title, like: Space" : "And the next one"}
        />
        {same && <p className="mt-2 text-sm text-destructive">You have a topic with that title.</p>}
      </form>
      <AnimatePresence>
        {name && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} className="-mx-1 overflow-hidden px-1">
            <About name={name} sources={sources} onChange={onChange} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// What a topic is about. Each phrase lands on a map among the sources it finds; click a source away.
function About({ name, sources, onChange }: { name: string; sources: Source[]; onChange: (draft: Draft) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const threads = useRef<SVGSVGElement>(null);
  const map = useRef<ReturnType<typeof createTopicMap>>(null);
  const media = useRef<Medium[]>(MEDIA.map((m) => m.id));
  const [phrases, setPhrases] = useState<string[]>([]);
  const [found, setFound] = useState({ sources: [] as string[], placing: false });
  const [hint, setHint] = useState<Hint | null>(null);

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
  useEffect(() => onChange({ name, about: phrases, ...found }), [name, phrases, found, onChange]);

  const add = (phrase: string) => { setPhrases([...phrases, phrase]); map.current!.add(phrase); };
  const remove = (phrase: string) => { setPhrases(phrases.filter((p) => p !== phrase)); map.current!.remove(phrase); };
  const lookAmong = (kinds: string[]) => { media.current = kinds as Medium[]; map.current!.replace(); };
  return (
    <div className="pt-5 pb-1">
      <Phrases topic={name} phrases={phrases} autoFocus onAdd={add} onRemove={remove} onPoint={(phrase) => map.current!.light(phrase)} />
      {/* There from the start, as the map needs its size, but it takes no room before there's something on it. */}
      <div className={phrases.length ? "duration-500 animate-in fade-in-0" : "h-0 overflow-hidden"}>
        <div ref={box} className="relative mt-2 h-[min(300px,34dvh)] min-h-[160px]">
          <svg ref={threads} aria-hidden className="map-links pointer-events-none absolute inset-0 size-full overflow-visible" />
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
        <MediaChoice onChange={lookAmong} />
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
    <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1.5} value={on} onValueChange={choose} aria-label="Kinds of source" className="mx-auto">
      {MEDIA.map((m) => <ToggleGroupItem key={m.id} value={m.id} className="rounded-full font-mono text-xs text-muted-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{m.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}
