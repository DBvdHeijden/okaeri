import { PlusIcon, TriangleAlertIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type FoundFeed, MEDIA, type Medium, okaeri, type Source, TAGS, useLive } from "@/data";
import { count, messageOf } from "@/lib/words";

const ANY = "any"; // Select has no empty value

export function Sources({ settings, status }: SectionProps) {
  const sources = useLive(["sources"], okaeri.sources) ?? [];
  const [search, setSearch] = useState("");
  const [medium, setMedium] = useState(ANY);
  const [tag, setTag] = useState(ANY);
  const [all, setAll] = useState(false);
  const [yours] = useState(new Set(settings.following)); // as it was when you came: one you switch off stays in view
  const following = new Set(settings.following);

  const word = search.trim().toLowerCase();
  const looking = word || medium !== ANY || tag !== ANY;
  const shown = sources.filter((s) => {
    if (!looking) return all || yours.has(s.id) || following.has(s.id);
    const text = [s.name, s.description, s.site, s.medium, ...s.tags].join(" ").toLowerCase();
    return text.includes(word) && (medium === ANY || s.medium === medium) && (tag === ANY || s.tags.includes(tag));
  }).sort((a, b) => Number(yours.has(b.id)) - Number(yours.has(a.id)));

  // Stop following a source and it goes from your topics too.
  const follow = (id: string, on: boolean) => okaeri.save(on
    ? { following: [...settings.following, id] }
    : {
        following: settings.following.filter((f) => f !== id),
        topics: settings.topics.map((t) => ({ ...t, sources: t.sources.filter((s) => s !== id) })),
      });

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input type="search" placeholder="Search sources" aria-label="Search sources" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-48 flex-1" />
        <Filter label="Medium" none="Any medium" value={medium} onChange={setMedium} options={MEDIA.map((m) => [m.id, m.label])} />
        <Filter label="Field" none="Any field" value={tag} onChange={setTag} options={TAGS.map((t) => [t, t])} />
      </div>
      <ul className="border-t">
        {shown.map((source) => (
          <SourceRow key={source.id} source={source} on={following.has(source.id)} problem={status.feedErrors[source.id]} onFollow={(on) => follow(source.id, on)} />
        ))}
      </ul>
      {!shown.length && <p className="py-6 text-muted-foreground">No sources match that.</p>}
      <div className="mt-2 flex items-center gap-3">
        {!looking && <Button variant="link" className="px-0 text-muted-foreground" onClick={() => setAll(!all)}>{all ? "Show only the ones you follow" : `Browse all ${sources.length}`}</Button>}
        <span className="ml-auto font-mono text-[13px] text-muted-foreground">{following.size} followed</span>
      </div>
      <AddFeed />
    </>
  );
}

function Filter({ label, none, value, onChange, options }: { label: string; none: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        <SelectItem value={ANY}>{none}</SelectItem>
        {options.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function SourceRow({ source, on, problem, onFollow }: { source: Source; on: boolean; problem?: string; onFollow: (on: boolean) => void }) {
  return (
    <li className="flex min-h-11 items-center gap-3 border-b" title={source.description}>
      <label htmlFor={`follow-${source.id}`} className="flex min-w-0 flex-1 items-baseline gap-2 py-2">
        <span className="truncate">{source.name}</span>
        <span className="truncate font-mono text-xs text-muted-foreground">{source.medium} · {source.site}</span>
      </label>
      {problem && on && <span title={problem} className="flex max-w-1/2 items-center gap-1 text-xs text-destructive"><TriangleAlertIcon className="size-3.5 shrink-0" /> <span className="truncate">{problem}</span></span>}
      {source.custom && <Button variant="ghost" size="sm" className="text-muted-foreground" aria-label={`Remove ${source.name}`} onClick={() => okaeri.removeFeed(source.id)}>Remove</Button>}
      <Switch id={`follow-${source.id}`} checked={on} onCheckedChange={onFollow} />
    </li>
  );
}

// A feed of your own, in two steps: its address, then what to call it and what kind it is.
function AddFeed() {
  const [open, setOpen] = useState(false);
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

  if (!open) return <Button variant="outline" className="mt-4" onClick={() => setOpen(true)}><PlusIcon /> Add your own feed</Button>;
  return (
    <form className="mt-4 grid gap-3 rounded-lg border p-4 duration-200 animate-in fade-in-0 slide-in-from-top-1" onSubmit={(e) => { e.preventDefault(); if (found) add(); else find(); }}>
      <div className="flex gap-2">
        <Input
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
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setOpen(false)}>Cancel</Button>
      </p>
    </form>
  );
}
