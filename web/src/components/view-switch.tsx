import { ChevronDownIcon } from "lucide-react";
import { Pill } from "@/components/topic-tabs";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type HistoryView, okaeri, type Sort, type Topic } from "@/data";
import { go } from "@/lib/address";

const VIEWS: HistoryView[] = ["opened", "liked", "hidden"];
const SORTS: { id: Sort; name: string; what: string }[] = [
  { id: "recommended", name: "Recommended", what: "what you're likely to open" },
  { id: "latest", name: "Latest", what: "newest first" },
];

// Under the tabs: how a topic is sorted, or which list History shows.
export function ViewSwitch({ topic, topics, view }: { topic: Topic; topics: Topic[]; view: HistoryView }) {
  if (topic.builtin === "history") {
    return (
      <nav aria-label="Show" className="-ml-2.5 mb-2 flex gap-0.5">
        {VIEWS.map((v) => (
          <Pill key={v} group="views" on={v === view} onClick={() => go({ show: v })} className="h-7 px-2.5 font-mono text-[13px]">{v}</Pill>
        ))}
      </nav>
    );
  }
  const sortBy = (sort: string) => okaeri.save({ topics: topics.map((t) => (t.id === topic.id ? { ...t, sort: sort as Sort } : t)) });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Sorted by ${topic.sort}`}
        className="group -ml-2.5 mb-2 flex h-7 w-fit items-center gap-1 rounded-md px-2.5 font-mono text-[13px] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
      >
        {topic.sort}
        <ChevronDownIcon className="size-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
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
