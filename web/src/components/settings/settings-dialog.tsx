import { ArrowLeftIcon, ChevronRightIcon } from "lucide-react";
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
import { cn } from "@/lib/utils";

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

// Every change is saved at once; there is no Save button. On a phone it's one thing at a time: a menu of the sections
// (?settings=menu), then a section, and in Topics a list and then a topic (?topic=). In a wider window the menu is
// beside the section, which then is Topics.
export function SettingsDialog({ settings, status }: SectionProps) {
  const address = useAddress();
  const asked = address.get("settings"), inTopic = asked === "topics" && address.has("topic");
  const open = asked !== null, menu = asked === "menu";
  const current = asked && asked in SECTIONS ? (asked as keyof typeof SECTIONS) : "topics";
  const { name, Section } = SECTIONS[current];
  // An installed okaeri looks for a newer version when Settings opens, once a day at most.
  const updates = useLive(["updates"], async () => okaeri.updates?.state());
  const due = open && updates?.due;
  useEffect(() => { if (due) okaeri.updates!.check(true); }, [due]);
  return (
    <Dialog open={open} onOpenChange={() => go({ settings: null, topic: null })}>
      <DialogContent
        aria-describedby={undefined}
        onInteractOutside={(e) => { if ((e.target as Element).closest("[data-sonner-toaster]")) e.preventDefault(); }} // Undo is in there
        className="h-dvh max-w-none grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none p-0 sm:h-[min(680px,calc(100dvh-48px))] sm:max-w-[min(980px,calc(100%-48px))] sm:grid-cols-[190px_minmax(0,1fr)] sm:grid-rows-1 sm:rounded-xl"
      >
        <div className="flex h-12 items-center px-4 sm:hidden">
          {!menu && (
            <Button variant="ghost" size="icon" className="-ml-2.5 text-muted-foreground" aria-label="Back" onClick={() => go(inTopic ? { topic: null } : { settings: "menu" })}><ArrowLeftIcon /></Button>
          )}
          <p aria-hidden className="text-[19px] font-semibold tracking-[-0.01em]">{menu ? "Settings" : !inTopic && name}</p>
        </div>
        {menu && (
          <nav aria-label="Settings" className="px-4 sm:hidden">
            {Object.entries(SECTIONS).map(([id, section]) => (
              <button key={id} type="button" className="flex h-14 w-full items-center gap-3 border-b text-left font-medium" onClick={() => go({ settings: id })}>
                {section.name}
                {id === "about" && updates?.newer && !updates.updating && <span className="ml-auto text-sm font-normal text-warm">{updates.newer} is available</span>}
                <ChevronRightIcon className="size-4 text-muted-foreground not-[span+*]:ml-auto" />
              </button>
            ))}
          </nav>
        )}
        <nav aria-label="Settings" className="flex flex-col gap-0.5 border-r bg-background p-3 pt-7 max-sm:hidden">
          <p lang="ja" className="mb-4 ml-3 font-mono text-[13px] leading-none font-medium text-muted-foreground">設定</p>
          {Object.entries(SECTIONS).map(([id, section]) => (
            <Pill key={id} group="settings" on={id === current} onClick={() => go({ settings: id })} className="h-9 px-3 text-left">{section.name}</Pill>
          ))}
          {updates?.newer && !updates.updating && (
            <Button variant="link" size="sm" className="mt-auto justify-start px-3 text-warm" onClick={() => go({ settings: "about" })}>{updates.newer} is available</Button>
          )}
        </nav>
        {/* The section you pick fades in where the last one was. */}
        <div key={current} className={cn("overflow-y-auto px-4 pt-1 pb-10 duration-200 animate-in fade-in-0 slide-in-from-bottom-1 max-sm:*:nth-2:border-t-0 sm:px-10 sm:pt-8", menu && "max-sm:hidden")}>
          <DialogTitle className="mb-4 text-[19px] tracking-[-0.01em] max-sm:sr-only">{name}</DialogTitle>
          <Section settings={settings} status={status} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
