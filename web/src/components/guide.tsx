import { CheckIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { okaeri, type Settings, type Status } from "@/data";
import { go } from "@/lib/address";
import { cn } from "@/lib/utils";

const STORIES = 5; // opened, liked or hidden, before Recommended has something to go by

// What's left to make okaeri yours: a pill in the corner that opens a checklist. It goes once all is done.
export function Guide({ settings, status }: { settings: Settings; status: Status }) {
  const steps = [
    { label: "Say what you read about", done: settings.topics.some((t) => !t.builtin), go: () => go({ settings: "topics", add: "1" }) },
    { label: "Open, like or hide a few stories", done: status.rated >= STORIES, note: `${Math.min(status.rated, STORIES)} of ${STORIES}` },
    { label: "Look through Settings", done: settings.seenSettings, go: () => go({ settings: "topics" }) },
  ];
  const done = steps.filter((s) => s.done).length;
  const finished = done === steps.length;
  useEffect(() => { if (finished) okaeri.save({ guide: "done" }); }, [finished]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary" className="mt-2 h-10 gap-3 self-center lg:fixed lg:right-5 lg:bottom-5 lg:z-20 rounded-full border border-warm/20 px-4 text-[15px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.35),0_0_22px_-6px_color-mix(in_srgb,var(--warm)_45%,transparent)]">
          <span className="font-semibold">Make it yours</span>
          <span className="font-mono text-[13px] font-normal text-muted-foreground">{done} of {steps.length}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72">
        <ol className="grid gap-3 text-[15px]">
          {steps.map((step) => (
            <li key={step.label} className={cn("flex items-center gap-2.5", step.done && "text-muted-foreground")}>
              <span className={cn("grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] border-muted-foreground", step.done && "border-warm bg-warm text-background")}>
                {step.done && <CheckIcon className="size-2.5" strokeWidth={4} />}
              </span>
              {step.go && !step.done ? <button type="button" onClick={step.go} className="text-left underline underline-offset-3 hover:text-warm">{step.label}</button> : step.label}
              {step.done && <span className="sr-only">(done)</span>}
              {step.note && !step.done && <span className="ml-auto font-mono text-xs whitespace-nowrap text-muted-foreground">{step.note}</span>}
            </li>
          ))}
        </ol>
        <Button variant="link" size="sm" className="mt-3 h-auto px-0 text-muted-foreground" onClick={() => okaeri.save({ guide: "done" })}>Hide this guide</Button>
      </PopoverContent>
    </Popover>
  );
}
