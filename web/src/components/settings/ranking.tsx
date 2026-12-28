import { useState } from "react";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { Slider } from "@/components/ui/slider";
import { okaeri, type Weights } from "@/data";
import { cn } from "@/lib/utils";

const DIALS: { key: keyof Weights; name: string; what: string }[] = [
  { key: "like", name: "Like what you open", what: "more of what's close to the stories you open and like" },
  { key: "hidden", name: "Unlike what you hide", what: "less of what's close to the stories you hide" },
  { key: "fresh", name: "Fresh", what: "newer stories first" },
  { key: "popular", name: "Popular", what: "what gets points and comments" },
  { key: "random", name: "Surprise", what: "a little chance, so the page isn't the same every day" },
];

export function Ranking({ settings }: SectionProps) {
  const [weights, setWeights] = useState(settings.ranking);
  return (
    <ul className="border-t">
      {DIALS.map(({ key, name, what }) => (
        <li key={key} className="grid min-h-16 grid-cols-[1fr_3ch] items-center gap-x-4 gap-y-2 border-b py-2.5 sm:grid-cols-[1fr_200px_3ch]">
          <span className={cn("col-span-2 transition-opacity sm:col-span-1", weights[key] === 0 && "opacity-50")}>
            <span className="font-medium">{name}</span>
            <span className="block text-sm text-muted-foreground">{what}</span>
          </span>
          <Slider
            aria-label={name} min={0} max={1} step={0.1} value={[weights[key]]}
            onValueChange={([value]) => setWeights({ ...weights, [key]: value })}
            onValueCommit={([value]) => okaeri.save({ ranking: { ...weights, [key]: value } })}
          />
          <output className="text-right font-mono text-[13px] text-muted-foreground">{weights[key].toFixed(1)}</output>
        </li>
      ))}
    </ul>
  );
}
