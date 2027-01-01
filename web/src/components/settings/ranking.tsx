import { useState } from "react";
import type { SectionProps } from "@/components/settings/settings-dialog";
import { Slider } from "@/components/ui/slider";
import { okaeri, type Weights } from "@/data";
import { cn } from "@/lib/utils";

const DIALS: { key: keyof Weights; name: string }[] = [
  { key: "like", name: "Like what you open" },
  { key: "hidden", name: "Unlike what you hide" },
  { key: "fresh", name: "Fresh" },
  { key: "popular", name: "Popular" },
  { key: "random", name: "Surprise" },
];

export function Ranking({ settings }: SectionProps) {
  const [weights, setWeights] = useState(settings.ranking);
  return (
    <ul className="border-t">
      {DIALS.map(({ key, name }) => (
        <li key={key} className="grid min-h-14 grid-cols-[1fr_3ch] items-center gap-x-4 gap-y-2 border-b py-2.5 sm:grid-cols-[1fr_200px_3ch]">
          <span className={cn("col-span-2 font-medium transition-opacity sm:col-span-1", weights[key] === 0 && "opacity-50")}>{name}</span>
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
