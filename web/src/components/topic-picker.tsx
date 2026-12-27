import { XIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { FieldPicker } from "@/components/field-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MEDIA, type Medium, okaeri, type Source, type Status, useLive } from "@/data";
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

// On a map with the model, or from a list without it.
export function TopicPicker({ byList = false, ...props }: TopicPickerProps) {
  const sources = useLive(["sources"], okaeri.sources);
  const model = useLive(["status"], okaeri.status)?.model;
  const [list, setList] = useState(byList);
  if (!sources || !model) return null;
  if (list || model.state === "unsupported") return <FieldPicker {...props} sources={sources} />;
  return <Picker {...props} sources={sources} model={model} onList={() => setList(true)} />;
}

interface PickerProps extends Omit<TopicPickerProps, "byList"> {
  sources: Source[];
  model: Status["model"];
  onList: () => void;
}

// Type topics and see them land on a map among their sources; click a source away, and go on.
function Picker({ max, taken, done, cancel, onDone, onCancel, sources, model, onList }: PickerProps) {
  const box = useRef<HTMLDivElement>(null);
  const threads = useRef<SVGSVGElement>(null);
  const map = useRef<ReturnType<typeof createTopicMap>>(null);
  const media = useRef<Medium[]>(MEDIA.map((m) => m.id));
  const [names, setNames] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [hint, setHint] = useState<Hint | null>(null);
  const [found, setFound] = useState({ sources: 0, placing: false });
  const full = names.length >= max;

  useEffect(() => {
    const made = createTopicMap(box.current!, threads.current!, {
      sources: new Map(sources.map((s) => [s.id, s])),
      place: (topic) => okaeri.place(topic, media.current),
      onChange: () => setFound({ sources: new Set(made.topics().flatMap((t) => t.sources)).size, placing: made.placing() }),
      onHint: setHint,
    });
    map.current = made;
    return made.destroy;
  }, [sources]);

  const add = () => {
    const name = text.trim();
    if (!name || full || [...names, ...taken].some((n) => n.toLowerCase() === name.toLowerCase())) return;
    map.current!.add(name);
    setNames([...names, name]);
    setText("");
  };
  const remove = (name: string) => {
    map.current!.remove(name);
    setNames(names.filter((n) => n !== name));
  };
  const lookAmong = (kinds: string[]) => {
    media.current = kinds as Medium[];
    map.current!.replace();
  };

  return (
    <>
      <div ref={box} className="relative h-[min(340px,38dvh)] min-h-[160px]">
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
      <form className="mx-auto w-full max-w-[560px]" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Input
          autoFocus value={text} maxLength={100} disabled={full} onChange={(e) => setText(e.target.value)} className="h-12 text-base md:text-[17px]"
          aria-label="Something you'd like to read about"
          placeholder={full ? "That's plenty to start with" : "Type a topic and press Enter, like: black holes"}
        />
        <ul aria-label="Your topics" className="mt-3 flex min-h-9 flex-wrap justify-center gap-2">
          <AnimatePresence mode="popLayout">
            {names.map((name) => (
              <motion.li key={name} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                <Button
                  type="button" variant="outline" aria-label={`Remove ${name}`} onClick={() => remove(name)}
                  onPointerEnter={() => map.current!.light(name)} onPointerLeave={() => map.current!.light(null)}
                >
                  {name} <XIcon className="text-muted-foreground" />
                </Button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </form>
      <div className="flex items-center gap-2">
        <span className="mr-auto font-mono text-[13px] text-muted-foreground" role="status">
          {model.state === "downloading" ? `Getting the model, ${Math.round(model.progress * 100)}%`
            : model.state === "failed" ? "Couldn't get the model"
            : found.placing ? "Finding sources…" : names.length ? `${count(found.sources, "source")} to follow` : ""}
        </span>
        {(model.state === "downloading" || model.state === "failed") && <Button variant="ghost" onClick={onList}>Pick from a list</Button>}
        <Button variant="ghost" onClick={onCancel}>{cancel}</Button>
        <Button disabled={!names.length || found.placing} onClick={() => okaeri.addTopics(map.current!.topics()).then(onDone)}>{done}</Button>
      </div>
    </>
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
