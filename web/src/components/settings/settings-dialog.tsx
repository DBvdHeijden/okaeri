import { useEffect } from "react";
import { About } from "@/components/settings/about";
import { General } from "@/components/settings/general";
import { Ranking } from "@/components/settings/ranking";
import { Sources } from "@/components/settings/sources";
import { Topics } from "@/components/settings/topics";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { okaeri, type Settings, type Status, useLive } from "@/data";
import { go, useAddress } from "@/lib/address";

export interface SectionProps {
  settings: Settings;
  status: Status;
}
const SECTIONS = {
  topics: { name: "Topics", Section: Topics },
  sources: { name: "Sources", Section: Sources },
  ranking: { name: "Ranking", Section: Ranking },
  general: { name: "General", Section: General },
  about: { name: "About", Section: About },
};

// Every change is saved at once; there is no Save button.
export function SettingsDialog({ settings, status }: SectionProps) {
  const asked = useAddress().get("settings");
  const open = asked !== null;
  const current = asked && asked in SECTIONS ? (asked as keyof typeof SECTIONS) : "topics";
  const { name, Section } = SECTIONS[current];
  // An installed okaeri looks for a newer version when Settings opens, once a day at most.
  const updates = useLive(["updates"], async () => okaeri.updates?.state());
  const due = open && updates?.due;
  useEffect(() => { if (due) okaeri.updates!.check(true); }, [due]);
  return (
    <Dialog open={open} onOpenChange={() => go({ settings: null })}>
      <DialogContent
        aria-describedby={undefined}
        onInteractOutside={(e) => { if ((e.target as Element).closest("[data-sonner-toaster]")) e.preventDefault(); }} // Undo is in there
        className="h-dvh max-w-none grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none p-0 sm:h-[min(680px,calc(100dvh-48px))] sm:max-w-[min(980px,calc(100%-48px))] sm:grid-cols-[190px_minmax(0,1fr)] sm:grid-rows-1 sm:rounded-xl"
      >
        {/* On a phone the sections are under the title, so the last one isn't under the cross. */}
        <nav aria-label="Settings" className="flex flex-wrap justify-between gap-0.5 border-b bg-background px-2 pt-3.5 pb-2 sm:flex-col sm:flex-nowrap sm:justify-start sm:p-3 sm:border-r sm:border-b-0 sm:pt-7">
          <p aria-hidden className="mb-2.5 w-full px-2 text-[19px] leading-tight font-semibold tracking-[-0.01em] sm:hidden">Settings</p>
          <p lang="ja" className="mb-4 ml-3 hidden font-mono text-[13px] leading-none font-medium text-muted-foreground sm:block">設定</p>
          {Object.entries(SECTIONS).map(([id, section]) => (
            <Pill key={id} group="settings" on={id === current} onClick={() => go({ settings: id })} className="h-9 px-2 text-left max-sm:text-[15px] max-[359px]:px-1.5! max-[359px]:text-[13px]! sm:px-3">{section.name}</Pill>
          ))}
          {updates?.newer && !updates.updating && (
            <Button variant="link" size="sm" className="px-3 text-warm sm:mt-auto sm:justify-start" onClick={() => go({ settings: "about" })}>{updates.newer} is available</Button>
          )}
        </nav>
        {/* The section you pick fades in where the last one was. */}
        <div key={current} className="overflow-y-auto px-4 pt-3 pb-10 duration-200 animate-in fade-in-0 slide-in-from-bottom-1 max-sm:*:nth-2:border-t-0 sm:px-10 sm:pt-8">
          <DialogTitle className="mb-4 text-[19px] tracking-[-0.01em] max-sm:sr-only">{name}</DialogTitle>
          <Section settings={settings} status={status} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
