import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { okaeri, type Sort, type Topic } from "@/data";

const SORTS: { id: Sort; name: string }[] = [
  { id: "recommended", name: "Recommended" },
  { id: "latest", name: "Latest" },
];

// `children` is the button that opens it. `onOpen` darkens the page behind it, as behind a story's preview.
export function SortMenu({ topic, onOpen, children }: { topic: Topic; onOpen: (open: boolean) => void; children: React.ReactElement }) {
  const sortBy = async (sort: string) => okaeri.save({ topics: (await okaeri.settings()).topics.map((t) => (t.id === topic.id ? { ...t, sort: sort as Sort } : t)) });
  return (
    <DropdownMenu onOpenChange={onOpen}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup value={topic.sort} onValueChange={sortBy}>
          {SORTS.map((sort) => <DropdownMenuRadioItem key={sort.id} value={sort.id}>{sort.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
