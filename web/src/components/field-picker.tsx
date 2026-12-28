import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogDescription } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FIELDS, okaeri, type Source } from "@/data";
import { count } from "@/lib/words";

const SOURCES = 8; // per topic

const ABOUT = Object.assign({}, ...Object.values(FIELDS)) as Record<string, string>;
const nameOf = (field: string) => (field === "ai" ? "AI" : field[0].toUpperCase() + field.slice(1));

// Topics without the model: the catalog's own fields, each with the sources that are mostly about it.
function sourcesOn(field: string, sources: Source[]): string[] {
  const about = sources.filter((s) => s.tags.includes(field));
  return about.sort((a, b) => a.tags.indexOf(field) - b.tags.indexOf(field)).slice(0, SOURCES).map((s) => s.id);
}

interface FieldPickerProps {
  max: number;
  taken: string[]; // names that are topics already
  done: (topics: number) => string; // the button that goes on
  cancel: string;
  onDone: () => void;
  onCancel: () => void;
  sources: Source[];
}

export function FieldPicker({ max, taken, done, cancel, onDone, onCancel, sources }: FieldPickerProps) {
  const [saving, setSaving] = useState(false); // the first stories may take a few seconds
  const [picked, setPicked] = useState<string[]>([]);
  const topics = picked.map((field) => ({ name: nameOf(field), about: [ABOUT[field]], sources: sourcesOn(field, sources) }));
  const found = new Set(topics.flatMap((t) => t.sources)).size;
  return (
    <>
      <DialogDescription className="-mt-2 text-base">Pick a few topics. Each one becomes a card, with its own sources.</DialogDescription>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto py-2">
        {Object.entries(FIELDS).map(([group, fields]) => (
          <section key={group}>
            <h3 className="mb-2 text-sm text-muted-foreground">{group}</h3>
            {/* Each group knows only its own; the others' picks stay. */}
            <ToggleGroup
              type="multiple" variant="outline" spacing={1.5} aria-label={group} className="flex-wrap"
              value={picked.filter((f) => f in fields)} onValueChange={(on) => setPicked([...picked.filter((f) => !(f in fields)), ...on])}
            >
              {Object.entries(fields).map(([field, about]) => (
                <ToggleGroupItem
                  key={field} value={field} title={about} disabled={taken.includes(nameOf(field)) || (picked.length >= max && !picked.includes(field))}
                  className="rounded-full data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  {nameOf(field)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </section>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span className="mr-auto font-mono text-[13px] text-muted-foreground" role="status">{saving ? "Getting the first stories…" : picked.length ? `${count(found, "source")} to follow` : `Up to ${max}`}</span>
        <Button variant="ghost" onClick={onCancel}>{cancel}</Button>
        <Button disabled={saving || !picked.length} onClick={() => { setSaving(true); okaeri.addTopics(topics).then(onDone); }}>{done(picked.length)}</Button>
      </div>
    </>
  );
}
