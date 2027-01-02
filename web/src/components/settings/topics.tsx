import { ChevronRightIcon, EllipsisIcon, LayoutDashboardIcon, PlusIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { FieldPicker } from "@/components/field-picker";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { AddTopic, AWAY, type Draft, noteOf, Overview, TopicList, TopicPane } from "@/components/topic-pane";
import { TopicIcon } from "@/components/topic-icon";
import { phrasesIn, same } from "@/components/topic-text";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { MAX_TOPICS, okaeri, type Settings, type Topic, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";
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
  const inside = useAddress().has("topic"); // on a phone: in one, not in the list of them
  const leave = () => { if (inside) go({ topic: null }); };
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
    leave();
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
    const topic = { ...old, name: free ? next.name : old.name, about: reworded ? next.about : old.about, media: next.busy ? old.media : next.media, sources: kept };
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
  const stop = () => { setDraft(null); setByList(false); setPicked(own[0]?.id ?? "all"); leave(); };
  const added = async () => {
    leave();
    setPicked((await okaeri.settings()).topics.at(-2)!.id);
    setDraft(null);
    setByList(false);
    setAdding(false);
  };
  const add = async ({ name, about, media, sources }: Draft) => {
    setAdding(true);
    await okaeri.addTopics([{ name, about, media, sources }]);
    await added();
  };
  if (!sources) return null;
  const panes = topics.filter((t) => t.id === shown || opened.includes(t.id));
  const items = [
    ...topics.map((t) => ({ topic: t, note: t.hidden ? "Hidden" : aboutOf(t, following.length), faded: t.hidden })),
    ...(draft ? [{ topic: draft, note: draft.name ? "Not added yet" : noteOf(draft), faded: false }] : []),
  ];
  return (
    <>
      {!inside && (
        <ul aria-label="Your topics" className="sm:hidden">
          {items.map(({ topic, note, faded }) => (
            <li key={topic.id} className="flex min-h-14 items-center gap-3 border-b">
              {"builtin" in topic && topic.builtin ? (
                <>
                  <TopicIcon topic={topic} />
                  <label htmlFor={`show-${topic.id}`} className="flex-1 font-medium">{topic.name}</label>
                  <Switch id={`show-${topic.id}`} checked={!topic.hidden} onCheckedChange={(on) => change(topic, { hidden: !on })} />
                </>
              ) : (
                <button type="button" className={cn("flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2 text-left", faded && "opacity-50")} onClick={() => { open(topic.id); go({ topic: topic.id }); }}>
                  <TopicIcon topic={topic} />
                  <span className="min-w-0 font-medium wrap-anywhere">{topic.name || "New topic"}</span>
                  <span className="ml-auto shrink-0 text-sm text-muted-foreground">{note}</span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </button>
              )}
            </li>
          ))}
          {!draft && own.length < MAX_TOPICS && (
            <li><button type="button" className="flex h-14 w-full items-center gap-3 text-muted-foreground" onClick={() => { start(); go({ topic: NEW }); }}><PlusIcon className="size-4" /> Another topic</button></li>
          )}
        </ul>
      )}
      <div className={cn("@container", !inside && "max-sm:hidden")}>
        <div className="flex flex-col gap-3 @lg:h-[calc(min(680px,100dvh-48px)-158px)] @lg:min-h-[440px] @lg:flex-row">
          <div className="contents max-sm:hidden">
            <TopicList items={items} open={shown} onOpen={open}>
              {!draft && <AddTopic room={own.length < MAX_TOPICS} onClick={start} />}
            </TopicList>
          </div>
          {/* In a narrow window the open one is as long as it is, and Settings scrolls. */}
          <div data-flowing className="relative min-h-[380px] min-w-0 flex-1">
            {draft && (
              <div inert={shown !== NEW} className={cn("flex flex-col p-1 max-sm:px-0 @lg:absolute @lg:inset-0 @lg:pl-5", shown !== NEW && cn("absolute inset-0 overflow-hidden", AWAY))}>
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
              <div key={topic.id} inert={topic.id !== shown} className={cn("relative p-1 max-sm:px-0 @lg:absolute @lg:inset-0 @lg:overflow-y-auto @lg:pl-5", topic.id !== shown && cn("absolute inset-0 overflow-hidden", AWAY))}>
                {topic.builtin ? (
                  <div className="flex min-h-full flex-col">
                    <h3 className="text-xl font-semibold tracking-[-0.01em]">{topic.name}</h3>
                    {topic.builtin === "all" && <Overview key={JSON.stringify(own.map((t) => [t.name, t.sources]))} topics={own} sources={sources} following={following} onOpen={open} onFollow={follow} />}
                    <Button variant="outline" size="sm" className="absolute top-1 right-1" onClick={() => change(topic, { hidden: !topic.hidden })}>{topic.hidden ? "Show" : "Hide"}</Button>
                  </div>
                ) : (
                  <>
                    <TopicPane
                      id={topic.id} topic={topic} taken={false} sources={sources} following={following} onChange={edit}
                      mapless={state === "unsupported" || state === "failed"}
                    />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" className="absolute top-1 right-1 text-muted-foreground" aria-label={`More for ${topic.name}`}><EllipsisIcon /></Button>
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
        <Button variant="outline" className={cn("mt-4", inside && "max-sm:hidden")} onClick={() => { scrollTo(0, 0); go({ settings: null, tab: null, arrange: "1" }); }}><LayoutDashboardIcon /> Arrange the front page</Button>
      )}
    </>
  );
}

function aboutOf(topic: Topic, following: number): string {
  if (topic.builtin) return topic.builtin === "history" ? "Links you opened" : count(following, "source");
  return topic.sources.length ? count(topic.sources.length, "source") : "No sources";
}
