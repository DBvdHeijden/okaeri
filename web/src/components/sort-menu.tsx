import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { okaeri, type Sort, type Topic } from "@/data";

const SORTS: { id: Sort; name: string; what: string }[] = [
  { id: "recommended", name: "Recommended", what: "what you're likely to open" },
  { id: "latest", name: "Latest", what: "newest first" },
];

// `children` is the button that opens it.
export function SortMenu({ topic, children }: { topic: Topic; children: React.ReactElement }) {
  const sortBy = async (sort: string) => okaeri.save({ topics: (await okaeri.settings()).topics.map((t) => (t.id === topic.id ? { ...t, sort: sort as Sort } : t)) });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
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
