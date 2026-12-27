import { ChevronDownIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { okaeri, type Sort, type Topic } from "@/data";

const SORTS: { id: Sort; name: string; what: string }[] = [
  { id: "recommended", name: "Recommended", what: "what you're likely to open" },
  { id: "latest", name: "Latest", what: "newest first" },
];

export function SortMenu({ topic, topics }: { topic: Topic; topics: Topic[] }) {
  const sortBy = (sort: string) => okaeri.save({ topics: topics.map((t) => (t.id === topic.id ? { ...t, sort: sort as Sort } : t)) });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Sorted by ${topic.sort}`}
        className="group -mr-2.5 flex h-7 w-fit items-center gap-1 rounded-md px-2.5 font-mono text-[13px] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
      >
        {topic.sort}
        <ChevronDownIcon className="size-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuRadioGroup value={topic.sort} onValueChange={sortBy}>
          {SORTS.map((sort) => (
            <DropdownMenuRadioItem key={sort.id} value={sort.id} className="items-start py-2">
              <span>
                {sort.name}
                <span className="block text-xs text-muted-foreground">{sort.what}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
