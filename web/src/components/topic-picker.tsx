import { useCallback, useRef, useState } from "react";
import { FieldPicker } from "@/components/field-picker";
import { AddTopic, type Draft, noteOf, TopicList, TopicPane } from "@/components/topic-pane";
import { same } from "@/components/topic-text";
import { Button } from "@/components/ui/button";
import { DialogDescription } from "@/components/ui/dialog";
import { okaeri, type Source, type Status, useLive } from "@/data";
import { cn } from "@/lib/utils";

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

const blank = (id: string): Draft => ({ id, name: "", about: [], sources: [], typing: false, busy: false });

// Topics as notes: a title, and under it what it's about. Sources come in while you type.
function Maker({ max, taken, done, cancel, onDone, onCancel, sources, model, onList }: MakerProps) {
  const [drafts, setDrafts] = useState([blank("0")]);
  const [open, setOpen] = useState("0");
  const made = useRef(1); // so far, for their ids
  const [saving, setSaving] = useState(false); // the first stories may take a few seconds
  const named = drafts.filter((d) => d.name);
  const isTaken = (draft: Draft) => [...taken, ...named.filter((d) => d !== draft).map((d) => d.name)].some((name) => same(name, draft.name));
  const change = useCallback((draft: Draft) => setDrafts((now) => now.map((d) => (d.id === draft.id ? draft : d))), []);
  const show = (id: string) => { setDrafts(drafts.filter((d) => d.name || d.id === id)); setOpen(id); };
  const another = (others: Draft[]) => {
    const next = blank(String(made.current++));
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
      <div className="@container flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-3 @lg:flex-row">
          <TopicList items={drafts.map((d) => ({ id: d.id, name: d.name, note: noteOf(d) }))} open={open} onOpen={show} onRemove={(id) => remove(drafts.find((d) => d.id === id)!)}>
            {drafts.every((d) => d.name) && <AddTopic room={drafts.length < max} onClick={() => another(drafts)} />}
          </TopicList>
          <div className="relative min-h-0 flex-1 rounded-xl border">
            {/* The others stay around, still finding their sources and keeping the ones you left out. */}
            {drafts.map((draft) => (
              <div key={draft.id} inert={draft.id !== open} className={cn("absolute inset-0 overflow-y-auto p-4 sm:p-5", draft.id !== open && "invisible")}>
                <TopicPane id={draft.id} taken={isTaken(draft)} sources={sources} onChange={change} />
              </div>
            ))}
          </div>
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
