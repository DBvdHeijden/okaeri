import { EllipsisIcon, LayoutDashboardIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { FieldPicker } from "@/components/field-picker";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { AddTopic, AWAY, type Draft, noteOf, Overview, TopicList, TopicPane } from "@/components/topic-pane";
import { phrasesIn, same } from "@/components/topic-text";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MAX_TOPICS, okaeri, type Settings, type Topic, useLive } from "@/data";
import { go } from "@/lib/address";
import { topicsOf } from "@/lib/topics";
import { cn } from "@/lib/utils";
import { count } from "@/lib/words";

const NEW = "new"; // the id of the one you're adding
const unnamed: Draft = { id: NEW, name: "", about: [], sources: [], typing: false, busy: false };

// Your topics, the open one beside them, and a new one in the same place.
export function Topics({ settings, status }: SectionProps) {
  const sources = useLive(["sources"], okaeri.sources);
  const { following } = settings;
  const topics = topicsOf(settings);
  const own = topics.filter((t) => !t.builtin);
  const [picked, setPicked] = useState(own[0]?.id ?? NEW);
  const [opened, setOpened] = useState<string[]>([]); // they stay around: one may still be looking for sources, and its map stays as it was
  const [draft, setDraft] = useState<Draft | null>(own.length ? null : unnamed);
  const [byList, setByList] = useState(false); // a new one from the list, as the model isn't here
  const [adding, setAdding] = useState(false); // the first stories may take a few seconds
  const { state } = status.model;
  const shown = picked === NEW && draft ? NEW : (topics.find((t) => t.id === picked) ?? own[0] ?? topics[0]).id;
  const taken = (id: string, name: string) => settings.topics.some((t) => t.id !== id && same(t.name, name));

  // One change after the other, each on what the last one left.
  const queue = useRef(Promise.resolve());
  const save = useCallback((changes: (now: Settings) => Partial<Settings>) => {
    queue.current = queue.current.then(async () => okaeri.save(changes(await okaeri.settings())));
    return queue.current;
  }, []);
  const change = (topic: Topic, changes: Partial<Topic>) => save((now) => ({ topics: now.topics.map((t) => (t.id === topic.id ? { ...t, ...changes } : t)) }));
  const move = (topic: Topic, by: number) => save((now) => {
    const at = now.topics.findIndex((t) => t.id === topic.id);
    return { topics: now.topics.toSpliced(at, 1).toSpliced(at + by, 0, now.topics[at]) };
  });
  const remove = async (topic: Topic) => {
    await save((now) => ({ topics: now.topics.filter((t) => t.id !== topic.id) }));
    toast(`${topic.name} deleted`, { action: { label: "Undo", onClick: () => save((now) => ({ topics: now.topics.toSpliced(-1, 0, topic) })) } });
  };
  // What you change in a topic is saved at once. A source in a topic is one you follow. One you leave out stays in All, if
  // that shows.
  const edit = useCallback((next: Draft) => save((now) => {
    const old = now.topics.find((t) => t.id === next.id);
    if (!old || !next.name || next.typing) return {};
    const free = !now.topics.some((t) => t !== old && same(t.name, next.name));
    const reworded = next.about.join("\n") !== phrasesIn(old.about, old.name).join("\n");
    const kept = !next.busy && next.sources.toSorted().join() !== old.sources.toSorted().join() ? next.sources : old.sources;
    const topic = { ...old, name: free ? next.name : old.name, about: reworded ? next.about : old.about, sources: kept };
    if (JSON.stringify(topic) === JSON.stringify(old)) return {};
    const all = topicsOf(now).some((t) => t.builtin === "all");
    return { following: [...new Set([...(all ? now.following : []), ...topic.sources])], topics: now.topics.map((t) => (t === old ? topic : t)) };
  }), [save]);

  const follow = (ids: string[], on: boolean) => save((now) => {
    const others = now.following.filter((id) => !ids.includes(id));
    return { following: on ? [...others, ...ids] : others };
  });

  const open = (id: string) => { setOpened([...new Set([...opened, shown, id])]); setPicked(id); };
  const start = () => { setDraft(draft ?? unnamed); open(NEW); };
  const stop = () => { setDraft(null); setByList(false); setPicked(own[0]?.id ?? "all"); };
  const added = async () => {
    setPicked((await okaeri.settings()).topics.at(-2)!.id);
    setDraft(null);
    setByList(false);
    setAdding(false);
  };
  const add = async ({ name, about, sources }: Draft) => {
    setAdding(true);
    await okaeri.addTopics([{ name, about, sources }]);
    await added();
  };
  if (!sources) return null;
  const panes = topics.filter((t) => t.id === shown || opened.includes(t.id));
  const items = [
    ...topics.map((t) => ({ topic: t, note: t.hidden ? "Hidden" : aboutOf(t, following.length), faded: t.hidden })),
    ...(draft ? [{ topic: draft, note: draft.name ? "Not added yet" : noteOf(draft) }] : []),
  ];
  return (
    <>
      <div className="@container">
        <div className="flex min-h-[440px] flex-col gap-3 sm:h-[calc(min(680px,100dvh-48px)-190px)] @lg:flex-row">
          <TopicList items={items} open={shown} onOpen={open}>
            {!draft && <AddTopic room={own.length < MAX_TOPICS} onClick={start} />}
          </TopicList>
          <div className="relative min-h-[380px] min-w-0 flex-1 rounded-xl border">
            {draft && (
              <div inert={shown !== NEW} className={cn("absolute inset-0 flex flex-col p-4 sm:p-5", shown !== NEW && AWAY)}>
                {byList || state === "unsupported" ? (
                  <FieldPicker
                    max={MAX_TOPICS - own.length} taken={settings.topics.map((t) => t.name)} sources={sources} cancel="Cancel" onCancel={stop} onDone={added}
                    done={(n) => (n ? `Add ${count(n, "topic")}` : "Add")}
                  />
                ) : (
                  <>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <TopicPane id={NEW} taken={taken(NEW, draft.name)} sources={sources} following={following} onChange={setDraft} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                      <span className="mr-auto font-mono text-xs text-muted-foreground" role="status">
                        {adding ? "Getting the first stories…" : state === "downloading" ? `Getting the model, ${Math.round(status.model.progress * 100)}%` : state === "failed" ? "Couldn't get the model" : ""}
                      </span>
                      {(state === "downloading" || state === "failed") && <Button variant="ghost" onClick={() => setByList(true)}>Pick from a list</Button>}
                      <Button variant="ghost" onClick={stop}>Cancel</Button>
                      <Button disabled={adding || !draft.name || draft.busy || taken(NEW, draft.name)} onClick={() => add(draft)}>Add this topic</Button>
                    </div>
                  </>
                )}
              </div>
            )}
            {panes.map((topic) => (
              <div key={topic.id} inert={topic.id !== shown} className={cn("absolute inset-0 overflow-y-auto p-4 sm:p-5", topic.id !== shown && AWAY)}>
                {topic.builtin ? (
                  <div className="flex min-h-full flex-col">
                    <h3 className="text-xl font-semibold tracking-[-0.01em]">{topic.name}</h3>
                    <p className="mt-2 mb-4 text-muted-foreground">
                      {topic.builtin === "all" ? `The big card, with stories from all ${following.length} sources you follow.` : "What you opened, liked and hid."}
                    </p>
                    {topic.builtin === "all" && <Overview key={JSON.stringify(own.map((t) => [t.name, t.sources]))} topics={own} sources={sources} following={following} onOpen={open} onFollow={follow} />}
                    <Button variant="outline" size="sm" className="absolute top-4 right-4" onClick={() => change(topic, { hidden: !topic.hidden })}>{topic.hidden ? "Show" : "Hide"}</Button>
                  </div>
                ) : (
                  <>
                    <TopicPane
                      id={topic.id} topic={topic} taken={false} sources={sources} following={following} onChange={edit}
                      mapless={state === "unsupported" || state === "failed"}
                    />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" className="absolute top-4 right-4 text-muted-foreground" aria-label={`More for ${topic.name}`}><EllipsisIcon /></Button>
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
            ))}
          </div>
        </div>
      </div>
      {topics.filter((t) => !t.hidden && t.builtin !== "history").length > 1 && (
        <Button variant="outline" className="mt-4" onClick={() => { scrollTo(0, 0); go({ settings: null, tab: null, arrange: "1" }); }}><LayoutDashboardIcon /> Arrange the front page</Button>
      )}
    </>
  );
}

function aboutOf(topic: Topic, following: number): string {
  if (topic.builtin) return topic.builtin === "history" ? "Links you opened" : count(following, "source");
  return topic.sources.length ? count(topic.sources.length, "source") : "No sources";
}
