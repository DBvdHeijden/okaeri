import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const MOST = 6; // lines

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// What finds a topic's sources: its lines, or the title while there are none.
export function phrasesIn(lines: string[], title: string): string[] {
  const written = lines.map((line) => line.trim()).filter((line, n, all) => line && all.findIndex((other) => same(other, line)) === n);
  return written.length || !title ? written : [title];
}

// The text once you stop typing for a moment.
export function usePaused(text: string): string {
  const [paused, setPaused] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(text), 700);
    return () => clearTimeout(timer);
  }, [text]);
  return paused;
}

const isPhone = () => innerWidth < 640;

// One line of text. On a phone it goes on on the next line when it's long: the text under it, which you don't see, makes the room.
function Field({ className, ...props }: React.ComponentProps<"input">) {
  if (!isPhone()) return <input className={className} {...props} />;
  const area = { ...props, rows: 1 } as unknown as React.ComponentProps<"textarea">;
  return (
    <span className="grid w-full min-w-0 *:col-start-1 *:row-start-1">
      <span aria-hidden className={cn(className, "invisible whitespace-pre-wrap wrap-anywhere")}>{props.value || props.placeholder}{" "}</span>
      <textarea className={cn(className, "h-full resize-none overflow-hidden wrap-anywhere")} {...area} />
    </span>
  );
}

interface TopicTextProps {
  title: string;
  lines: string[];
  taken: boolean; // another topic has this title
  autoFocus?: boolean;
  onTitle: (title: string) => void;
  onLines: (lines: string[]) => void;
  onPoint?: (line: string | null) => void; // the mouse is on it
}

// A topic as a note you write: a title, then a line for each thing it's about. Enter goes to the next line.
export function TopicText({ title, lines, taken, autoFocus, onTitle, onLines, onPoint }: TopicTextProps) {
  const list = useRef<HTMLUListElement>(null);
  const [next, setNext] = useState<number | null>(null); // the line to go to, once it's there
  useEffect(() => {
    if (next === null) return;
    list.current!.querySelectorAll<HTMLElement>("input, textarea")[next]?.focus();
    setNext(null);
  }, [next]);

  const onKeyDown = (e: React.KeyboardEvent, n: number) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!lines[n].trim()) return;
      if (lines[n + 1] !== "" && lines.length < MOST) onLines(lines.toSpliced(n + 1, 0, ""));
      setNext(n + 1);
    } else if (e.key === "Backspace" && !lines[n] && lines.length > 1) {
      e.preventDefault();
      onLines(lines.toSpliced(n, 1));
      setNext(Math.max(0, n - 1));
    }
  };
  return (
    <div>
      <Field
        autoFocus={autoFocus} value={title} maxLength={100} aria-label="Title" aria-invalid={taken} placeholder="Name a topic, like Space"
        className="w-full bg-transparent pr-10 text-xl sm:pr-0 font-semibold tracking-[-0.01em] outline-none placeholder:font-normal placeholder:text-muted-foreground"
        onChange={(e) => onTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && title.trim()) { e.preventDefault(); setNext(0); } }}
      />
      {taken && <p className="mt-1 text-sm text-destructive">You have a topic with that title.</p>}
      {title.trim() && (
        <ul ref={list} aria-label="What it's about" className="mt-2 grid duration-500 animate-in fade-in-0">
          {lines.map((line, n) => (
            <li key={n} className="flex items-center gap-3 max-sm:items-baseline" onPointerEnter={() => onPoint?.(line.trim())} onPointerLeave={() => onPoint?.(null)}>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full max-sm:-translate-y-0.5 bg-[var(--warm)]" style={{ opacity: line ? 1 : 0.35 }} />
              <Field
                value={line} maxLength={300} aria-label={n ? `What it's about, line ${n + 1}` : "What it's about"}
                className="min-h-9 w-full bg-transparent py-1.5 text-base sm:h-9 sm:py-0 outline-none placeholder:text-muted-foreground"
                placeholder={n ? "Something else it's about" : isPhone() ? "A few words or a sentence" : `What about ${title.trim()}? A few words or a sentence`}
                onChange={(e) => onLines(lines.with(n, e.target.value))} onKeyDown={(e) => onKeyDown(e, n)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
