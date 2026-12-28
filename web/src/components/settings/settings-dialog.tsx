import { useEffect } from "react";
import { General } from "@/components/settings/general";
import { Ranking } from "@/components/settings/ranking";
import { Sources } from "@/components/settings/sources";
import { Topics } from "@/components/settings/topics";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { okaeri, type Settings, type Status, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";

export interface SectionProps {
  settings: Settings;
  status: Status;
}
const SECTIONS = {
  topics: { name: "Topics", what: "Each topic is a card on your front page.", Section: Topics },
  sources: { name: "Sources", what: "Where your stories come from.", Section: Sources },
  ranking: { name: "Ranking", what: "What Recommended goes by.", Section: Ranking },
  general: { name: "General", what: "You, your links and your data.", Section: General },
};

// Every change is saved at once; there is no Save button.
export function SettingsDialog({ settings, status }: SectionProps) {
  const asked = useAddress().get("settings");
  const open = asked !== null;
  const current = asked && asked in SECTIONS ? (asked as keyof typeof SECTIONS) : "topics";
  const { name, what, Section } = SECTIONS[current];
  // An installed okaeri looks for a newer version when Settings opens, once a day at most.
  const updates = useLive(["updates"], async () => okaeri.updates?.state());
  const due = open && updates?.due;
  useEffect(() => { if (due) okaeri.updates!.check(true); }, [due]);
  return (
    <Dialog open={open} onOpenChange={() => go({ settings: null, add: null })}>
      <DialogContent
        onInteractOutside={(e) => { if ((e.target as Element).closest("[data-sonner-toaster]")) e.preventDefault(); }} // Undo is in there
        className="h-dvh max-w-none grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none p-0 sm:h-[min(680px,calc(100dvh-48px))] sm:max-w-[min(880px,calc(100%-48px))] sm:grid-cols-[190px_minmax(0,1fr)] sm:grid-rows-1 sm:rounded-xl"
      >
        <nav aria-label="Settings" className="flex gap-0.5 overflow-x-auto border-b bg-background p-3 pr-12 sm:flex-col sm:pr-3 sm:border-r sm:border-b-0 sm:pt-7">
          <p lang="ja" className="mb-4 ml-3 hidden font-mono text-[13px] leading-none font-medium text-muted-foreground sm:block">設定</p>
          {Object.entries(SECTIONS).map(([id, section]) => (
            <Pill key={id} group="settings" on={id === current} onClick={() => go({ settings: id })} className="h-9 px-3 text-left">{section.name}</Pill>
          ))}
          {updates?.newer && !updates.updating && (
            <Button variant="link" size="sm" className="px-3 text-warm sm:mt-auto sm:justify-start" onClick={() => go({ settings: "general" })}>{updates.newer} is available</Button>
          )}
        </nav>
        {/* The section you pick fades in where the last one was. */}
        <div key={current} className="overflow-y-auto px-4 pt-6 pb-10 duration-200 animate-in fade-in-0 slide-in-from-bottom-1 sm:px-10 sm:pt-8">
          <DialogTitle className="text-[19px] tracking-[-0.01em]">{name}</DialogTitle>
          <DialogDescription className="mt-2.5 mb-4 text-[15px]">{what}</DialogDescription>
          <Section settings={settings} status={status} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
