import { ChevronRightIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type FoundFeed, MEDIA, type Medium, okaeri, type Source, useLive } from "@/data";
import { cn } from "@/lib/utils";
import { count, messageOf } from "@/lib/words";

// Grouped by kind, each closed until you open it or search.
export function Sources({ settings, status }: SectionProps) {
  const sources = useLive(["sources"], okaeri.sources) ?? [];
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [yours] = useState(new Set(settings.following)); // first in their group, also once you switch one off
  const following = new Set(settings.following);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = MEDIA.map((kind) => {
    const all = sources.filter((s) => s.medium === kind.id);
    const shown = all.filter((s) => {
      const text = [s.name, s.description, s.site, kind.label, ...s.tags].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    }).sort((a, b) => Number(yours.has(b.id)) - Number(yours.has(a.id)));
    return { ...kind, all, shown, followed: all.filter((s) => following.has(s.id)) };
  }).filter((group) => group.shown.length);

  // Stop following a source and it goes from your topics too.
  const follow = (id: string, on: boolean) => okaeri.save(on
    ? { following: [...settings.following, id] }
    : {
        following: settings.following.filter((f) => f !== id),
        topics: settings.topics.map((t) => ({ ...t, sources: t.sources.filter((s) => s !== id) })),
      });

  return (
    <>
      <div className="sticky -top-3 z-10 sm:-top-8 -mx-1 bg-background px-1 py-3">
        <div className="flex gap-2 max-[389px]:flex-col">
          <Input type="search" placeholder="Search, like: space" aria-label="Search sources" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Button variant="outline" aria-expanded={adding} onClick={() => setAdding(!adding)}><PlusIcon /> Add your own</Button>
        </div>
        {adding && <AddFeed onClose={() => setAdding(false)} />}
      </div>
      {groups.map(({ id, label, all, shown, followed }) => {
        const isOpen = words.length > 0 || open.includes(id);
        return (
          <section key={id} className="border-b">
            <h3>
              <button
                type="button" aria-expanded={isOpen} disabled={words.length > 0} className="flex h-14 w-full cursor-pointer items-center gap-3 text-left disabled:cursor-default"
                onClick={() => setOpen(isOpen ? open.filter((o) => o !== id) : [...open, id])}
              >
                <ChevronRightIcon className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
                <span className="font-medium">{label}</span>
                {followed.some((s) => status.feedErrors[s.id]) && <TriangleAlertIcon aria-label="Some can't be reached" className="size-3.5 text-destructive" />}
                <span className="ml-auto font-mono text-xs text-muted-foreground">{followed.length} of {all.length} followed</span>
              </button>
            </h3>
            {isOpen && (
              <ul className="pb-3 pl-7">
                {shown.map((source) => (
                  <SourceRow key={source.id} source={source} on={following.has(source.id)} problem={status.feedErrors[source.id]} onFollow={(on) => follow(source.id, on)} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {!groups.length && <p className="py-6 text-muted-foreground">No sources match that.</p>}
    </>
  );
}

function SourceRow({ source, on, problem, onFollow }: { source: Source; on: boolean; problem?: string; onFollow: (on: boolean) => void }) {
  return (
    <li className="flex min-h-11 items-center gap-3 max-sm:flex-wrap max-sm:gap-y-0" title={source.description}>
      <label htmlFor={`follow-${source.id}`} className="flex min-w-0 flex-1 items-baseline gap-2 py-2 max-sm:block">
        <span className="truncate max-sm:block max-sm:whitespace-normal">{source.name}</span>
        <span className="shrink-[99] truncate font-mono text-xs text-muted-foreground max-sm:block max-sm:wrap-anywhere max-sm:whitespace-normal">{source.site}</span>
      </label>
      {problem && on && <span title={problem} className="flex max-w-1/2 items-center gap-1 text-xs text-destructive max-sm:order-last max-sm:w-full max-sm:max-w-none max-sm:pb-2"><TriangleAlertIcon className="size-3.5 shrink-0" /> <span className="truncate max-sm:whitespace-normal">{problem}</span></span>}
      {source.custom && <Button variant="ghost" size="sm" className="text-muted-foreground" aria-label={`Remove ${source.name}`} onClick={() => okaeri.removeFeed(source.id)}>Remove</Button>}
      <Switch id={`follow-${source.id}`} checked={on} onCheckedChange={onFollow} />
    </li>
  );
}

// A feed of your own, in two steps: its address, then what to call it and what kind it is.
function AddFeed({ onClose }: { onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<FoundFeed | null>(null);
  const [medium, setMedium] = useState<Medium>("blog");
  const [notice, setNotice] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const attempt = async (busy: string, work: () => Promise<string>) => {
    setNotice(busy);
    setNotice(await work().catch(messageOf));
  };
  const find = () => attempt("Looking for its feed…", async () => {
    const feed = await okaeri.findFeed(address.trim());
    setFound(feed);
    return feed.known ? `${feed.name} is one of our sources already. Add follows it.` : "";
  });
  const add = () => attempt("Adding the feed…", async () => {
    const source = await okaeri.addFeed({ url: found!.url, name: found!.name.trim(), medium });
    setAddress("");
    setFound(null);
    return `Added ${source.name}. You follow it now.`;
  });
  const importFile = (chosen: File) => attempt(`Importing ${chosen.name}…`, async () => `Imported ${count(await okaeri.importFeeds(chosen), "source")}. You follow them now.`);

  return (
    <form className="mt-3 grid gap-3 rounded-lg border p-4 duration-200 animate-in fade-in-0 slide-in-from-top-1" onSubmit={(e) => { e.preventDefault(); if (found) add(); else find(); }}>
      <div className="flex gap-2 max-sm:flex-col">
        <Input className="max-[359px]:placeholder:text-sm"
          autoFocus required inputMode="url" placeholder="A site or its feed, like: example.com" aria-label="The address of a site or its feed"
          value={address} onChange={(e) => { setAddress(e.target.value); setFound(null); setNotice(""); }}
        />
        {!found && <Button type="submit" variant="outline">Find feed</Button>}
      </div>
      <AnimatePresence initial={false}>
        {found && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="-m-1 overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 p-1">
              <Input required maxLength={60} aria-label="What to call it" className="w-48 flex-1" value={found.name} onChange={(e) => setFound({ ...found, name: e.target.value })} />
              <ToggleGroup type="single" variant="outline" value={medium} aria-label="Kind of source" onValueChange={(value) => { if (value) setMedium(value as Medium); }}>
                {MEDIA.map((m) => <ToggleGroupItem key={m.id} value={m.id}>{m.label}</ToggleGroupItem>)}
              </ToggleGroup>
              <Button type="submit">Add</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">{notice}</p>
      <p className="flex items-center gap-1 text-sm text-muted-foreground">
        <input ref={file} type="file" accept=".opml,.xml,.yml,.yaml" hidden onChange={(e) => { if (e.target.files?.[0]) importFile(e.target.files[0]); e.target.value = ""; }} />
        <Button type="button" variant="link" size="sm" className="px-0" onClick={() => file.current!.click()}>Import OPML or glance.yml</Button>
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onClose}>Close</Button>
      </p>
    </form>
  );
}
