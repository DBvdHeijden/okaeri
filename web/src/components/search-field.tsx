import { SearchIcon, XIcon } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useKeys } from "@/lib/keys";
import { cn } from "@/lib/utils";

const CLOSED_PX = 40; // as wide as the buttons beside it
// On a phone up to the edge of the page: 109 px is for the two buttons and the margins.
const openPx = () => (innerWidth < 640 ? innerWidth - 109 : 240);

// A magnifying glass that opens into a field, to the left, when you point at it. It stays open while you're in it or it has text.
export function SearchField({ text, onText }: { text: string; onText: (text: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const meant = useRef(false); // clicked, or opened with a key: then it doesn't close when the mouse moves away
  const open = focused || !!text;
  useKeys({ "/": (e) => {
    e.preventDefault(); // Firefox has a search of its own there, and the field would get the slash
    meant.current = true;
    input.current!.focus();
  } });
  const clear = () => {
    onText("");
    input.current!.blur();
  };
  return (
    <motion.div
      role="search" initial={false} animate={{ width: open ? openPx() : CLOSED_PX }}
      className={cn("relative h-10 overflow-hidden rounded-md border border-transparent text-muted-foreground transition-colors hover:text-foreground", open && "border-input bg-background")}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") input.current!.focus(); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse" && !text && !meant.current) input.current!.blur(); }}
      onPointerDown={() => { meant.current = true; }}
    >
      <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-[10px] size-[18px] -translate-y-1/2" />
      <input
        ref={input} value={text} aria-label="Search stories" title={open ? undefined : "Search (/)"} placeholder={open ? "Search" : undefined} autoComplete="off" spellCheck={false} enterKeyHint="search"
        className={cn("size-full bg-transparent pr-9 pl-9 text-base text-foreground outline-none placeholder:text-muted-foreground md:text-sm", !open && "cursor-pointer")}
        onChange={(e) => onText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); meant.current = false; }}
        onKeyDown={(e) => {
          if (e.key === "Escape") clear();
          if (e.key === "Enter") e.currentTarget.blur(); // puts a phone's keyboard away
        }}
      />
      {text && <Button variant="ghost" size="icon-sm" className="absolute top-1/2 right-0.5 -translate-y-1/2" aria-label="Clear search" onClick={clear}><XIcon /></Button>}
    </motion.div>
  );
}
