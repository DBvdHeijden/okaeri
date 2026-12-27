import { EllipsisIcon, LayoutDashboardIcon, PlusIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { Phrases } from "@/components/phrases";
import { TopicPicker } from "@/components/topic-picker";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MAX_TOPICS, MEDIA, okaeri, type Settings, type Source, type Topic, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
import { cn } from "@/lib/utils";
import { count } from "@/lib/words";

export function Topics({ settings }: SectionProps) {
  const sources = useLive(["sources"], okaeri.sources) ?? [];
  const adding = useAddress().get("add") !== null;
  const [editing, setEditing] = useState<string | null>(null);
  const { topics } = settings;
  const own = topics.filter((t) => !t.builtin);
  const room = MAX_TOPICS - own.length;
  const closeAdd = () => go({ add: null });

  const change = (topic: Topic, changes: Partial<Topic>) => okaeri.save({ topics: topics.map((t) => (t.id === topic.id ? { ...t, ...changes } : t)) });
  const move = (topic: Topic, by: number) => {
    const next = topics.filter((t) => t !== topic);
    next.splice(topics.indexOf(topic) + by, 0, topic);
    okaeri.save({ topics: next });
  };
  const remove = async (topic: Topic) => {
    await okaeri.save({ topics: topics.filter((t) => t !== topic) });
    const restore = async () => {
      const now = (await okaeri.settings()).topics;
      okaeri.save({ topics: [...now.slice(0, -1), topic, now.at(-1)!] });
    };
    toast(`${topic.name} deleted`, { action: { label: "Undo", onClick: restore } });
  };

  return (
    <>
      <ul className="border-t">
        <AnimatePresence initial={false}>
          {topics.map((topic) => (
            <motion.li key={topic.id} layout="position" exit={{ opacity: 0, height: 0 }} className="overflow-hidden border-b">
              <div className="flex min-h-12 items-center gap-3">
                <span className={cn("truncate transition-opacity", topic.hidden && "opacity-50")}>{topic.name}</span>
                <span className="flex-1 truncate font-mono text-xs text-muted-foreground">{topic.hidden ? "Hidden" : about(topic)}</span>
                {topic.builtin ? (
                  <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => change(topic, { hidden: !topic.hidden })}>{topic.hidden ? "Show" : "Hide"}</Button>
                ) : (
                  <>
                    <Button variant="ghost" size="sm" className="text-muted-foreground" aria-expanded={editing === topic.id} onClick={() => setEditing(editing === topic.id ? null : topic.id)}>
                      {editing === topic.id ? "Done" : "Edit"}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" className="-ml-2 text-muted-foreground" aria-label={`More for ${topic.name}`}><EllipsisIcon /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={topic === own[0]} onSelect={() => move(topic, -1)}>Move up</DropdownMenuItem>
                        <DropdownMenuItem disabled={topic === own.at(-1)} onSelect={() => move(topic, 1)}>Move down</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => change(topic, { hidden: !topic.hidden })}>{topic.hidden ? "Show" : "Hide"}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => remove(topic)}>Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </div>
              <AnimatePresence initial={false}>
                {editing === topic.id && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                    <TopicEditor topic={topic} settings={settings} sources={sources} onChange={(changes) => change(topic, changes)} />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {room > 0 && <Button variant="outline" onClick={() => go({ add: "1" })}><PlusIcon /> Add a topic</Button>}
        {topics.filter((t) => !t.hidden && t.builtin !== "history").length > 1 && (
          <Button variant="outline" onClick={() => { scrollTo(0, 0); go({ settings: null, tab: null, arrange: "1" }); }}><LayoutDashboardIcon /> Arrange the front page</Button>
        )}
      </div>
      <Dialog open={adding && room > 0} onOpenChange={closeAdd}>
        <DialogContent className="max-h-dvh overflow-y-auto rounded-xl sm:max-w-[760px] sm:p-8">
          <div>
            <DialogTitle className="text-2xl tracking-[-0.02em]">What else do you like to read about?</DialogTitle>
            <DialogDescription className="mt-2 text-base">Give it a title, then say what it's about. Each one becomes a card.</DialogDescription>
          </div>
          <TopicPicker max={room} taken={topics.map((t) => t.name)} done="Add" cancel="Cancel" onDone={closeAdd} onCancel={closeAdd} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function about(topic: Topic): string {
  if (topic.builtin) return topic.builtin === "history" ? "Links you opened" : "Everything";
  return topic.sources.length ? count(topic.sources.length, "source") : "No sources yet";
}

interface TopicEditorProps {
  topic: Topic;
  settings: Settings;
  sources: Source[];
  onChange: (changes: Partial<Topic>) => void;
}

function TopicEditor({ topic, settings, sources, onChange }: TopicEditorProps) {
  const [name, setName] = useState(topic.name);
  const [finding, setFinding] = useState(false);
  const byId = new Map(sources.map((s) => [s.id, s]));
  // A source in a topic is one you follow.
  const add = (id: string) => okaeri.save({
    following: [...new Set([...settings.following, id])],
    topics: settings.topics.map((t) => (t.id === topic.id ? { ...t, sources: [...t.sources, id] } : t)),
  });
  // What a phrase finds comes with it, and goes with it unless another phrase finds it too.
  const foundBy = async (phrases: string[]) => (await Promise.all(phrases.map((p) => okaeri.place(p, MEDIA.map((m) => m.id))))).flatMap((placed) => placed.sources.map((s) => s.id));
  const reword = async (about: string[], find: () => Promise<string[]>) => {
    onChange({ about });
    setFinding(true);
    try {
      const sources = await find();
      const now = await okaeri.settings(); // it may have changed while the model was looking
      await okaeri.save({
        following: [...new Set([...now.following, ...sources])],
        topics: now.topics.map((t) => (t.id === topic.id ? { ...t, sources } : t)),
      });
    } catch {
      toast("Couldn't look for sources. You can add them yourself.");
    }
    setFinding(false);
  };
  const addPhrase = (phrase: string) => reword([...topic.about, phrase], async () => [...new Set([...topic.sources, ...(await foundBy([phrase]))])]);
  const removePhrase = (phrase: string) => {
    const rest = topic.about.filter((p) => p !== phrase);
    return reword(rest, async () => {
      const [gone, kept] = await Promise.all([foundBy([phrase]), foundBy(rest)]);
      return topic.sources.filter((id) => !gone.includes(id) || kept.includes(id));
    });
  };
  return (
    <div className="grid gap-4 px-1 pt-1 pb-4">
      <div>
        <label className="mb-2 block text-sm font-medium" htmlFor={`title-${topic.id}`}>Title</label>
        <Input
          id={`title-${topic.id}`} value={name} maxLength={100} className="h-12 text-base" onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() ? onChange({ name: name.trim() }) : setName(topic.name))}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        />
      </div>
      <Phrases topic={topic.name} phrases={topic.about} onAdd={addPhrase} onRemove={removePhrase} />
      <p className="-mb-2 text-sm font-medium" role="status">{finding ? "Finding sources…" : "Sources"}</p>
      <div className="flex flex-wrap gap-1.5">
        {topic.sources.flatMap((id) => byId.get(id) ?? []).map((source) => (
          <Button
            key={source.id} variant="outline" size="xs" className="h-7 rounded-full font-mono font-normal" aria-label={`Remove ${source.name}`}
            onClick={() => onChange({ sources: topic.sources.filter((id) => id !== source.id) })}
          >
            {source.name} <XIcon className="text-muted-foreground" />
          </Button>
        ))}
        <SourceSearch sources={sources.filter((s) => !topic.sources.includes(s.id))} following={settings.following} onPick={add} />
      </div>
    </div>
  );
}

function SourceSearch({ sources, following, onPick }: { sources: Source[]; following: string[]; onPick: (id: string) => void }) {
  const row = (source: Source) => (
    <CommandItem key={source.id} value={source.id} keywords={[source.name, source.medium, source.site, source.description, ...source.tags]} onSelect={() => onPick(source.id)}>
      {source.name} <span className="ml-auto truncate font-mono text-xs text-muted-foreground">{source.medium} · {source.site}</span>
    </CommandItem>
  );
  const yours = sources.filter((s) => following.includes(s.id));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="xs" className="h-7 rounded-full border-dashed font-mono font-normal text-muted-foreground"><PlusIcon /> Add source</Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(420px,calc(100vw-32px))] p-0">
        <Command filter={matches}>
          <CommandInput placeholder="Find a source to add" />
          <CommandList>
            <CommandEmpty>No sources match that.</CommandEmpty>
            {yours.length > 0 && <CommandGroup heading="You follow">{yours.map(row)}</CommandGroup>}
            <CommandGroup heading="Everything else">{sources.filter((s) => !following.includes(s.id)).map(row)}</CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// Plain words, not cmdk's loose letter matching: "arxiv" shouldn't find "Ars Technica".
const matches = (_id: string, search: string, keywords: string[] = []) => {
  const text = keywords.join(" ").toLowerCase();
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word)) ? 1 : 0;
};
