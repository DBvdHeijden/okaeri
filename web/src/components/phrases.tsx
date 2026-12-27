import { XIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MOST = 6;

interface PhrasesProps {
  topic: string; // its title
  phrases: string[];
  autoFocus?: boolean;
  onAdd: (phrase: string) => void;
  onRemove: (phrase: string) => void;
  onPoint?: (phrase: string | null) => void; // the mouse is on it
}

// The words and sentences that say what a topic is about, and find its sources.
export function Phrases({ topic, phrases, autoFocus, onAdd, onRemove, onPoint }: PhrasesProps) {
  const id = useId();
  const [text, setText] = useState("");
  const full = phrases.length >= MOST;
  const add = () => {
    const phrase = text.trim() || (phrases.length ? "" : topic); // Enter on nothing: the title says it all
    if (!phrase || phrases.some((p) => p.toLowerCase() === phrase.toLowerCase())) return;
    onAdd(phrase);
    setText("");
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); add(); }}>
      <label className="mb-2 block text-sm font-medium" htmlFor={id}>What is it about?</label>
      <div className="flex gap-2">
        <Input
          id={id} autoFocus={autoFocus} value={text} maxLength={300} disabled={full} onChange={(e) => setText(e.target.value)} className="h-12 text-base"
          placeholder={full ? "That's plenty" : phrases.length ? "Add more words or another sentence" : "A few words or a sentence, like: rocket launches"}
        />
        <Button type="submit" variant="outline" className="h-12" disabled={full || (!text.trim() && phrases.length > 0)}>Add</Button>
      </div>
      {!phrases.length && <p className="mt-2 text-sm text-muted-foreground">This finds your sources. Press Enter to use just “{topic}”.</p>}
      {phrases.length > 0 && (
        <ul aria-label="What it's about" className="mt-3 flex flex-wrap gap-2">
          {phrases.map((phrase) => (
            <li key={phrase} className="max-w-full">
              <Button
                type="button" variant="outline" size="sm" className="max-w-full" aria-label={`Remove ${phrase}`} onClick={() => onRemove(phrase)}
                onPointerEnter={() => onPoint?.(phrase)} onPointerLeave={() => onPoint?.(null)}
              >
                <span className="truncate">{phrase}</span> <XIcon className="text-muted-foreground" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
