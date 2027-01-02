import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Source } from "@/data";

export function SourceSearch({ sources, following, onPick }: { sources: Source[]; following: string[]; onPick: (id: string) => void }) {
  const row = (source: Source) => (
    <CommandItem key={source.id} value={source.id} keywords={[source.name, source.medium, source.site, source.description, ...source.tags]} onSelect={() => onPick(source.id)}>
      {source.name} <span className="ml-auto truncate font-mono text-xs text-muted-foreground">{source.medium}<span className="max-sm:hidden"> · {source.site}</span></span>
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
            <CommandGroup heading={yours.length ? "Everything else" : undefined}>{sources.filter((s) => !following.includes(s.id)).map(row)}</CommandGroup>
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
