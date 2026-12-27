import { useState } from "react";
import { TopicPicker } from "@/components/topic-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MAX_TOPICS, okaeri, type Settings } from "@/data";
import { cn } from "@/lib/utils";

// A new reader's first screen: a hello, then the one question. It stays until you answer or skip it.
export function Welcome({ settings }: { settings: Settings }) {
  const [asking, setAsking] = useState(false);
  const stay = (e: Event) => e.preventDefault();
  return (
    <Dialog open={settings.guide === "welcome"}>
      <DialogContent
        key={String(asking)} showCloseButton={false} onEscapeKeyDown={stay} onInteractOutside={stay}
        className={cn("max-h-dvh overflow-y-auto rounded-xl duration-500", asking ? "sm:max-w-[760px] sm:p-8" : "px-8 pt-10 pb-8 text-center sm:max-w-[400px]")}
      >
        {asking ? (
          <>
            <div>
              <DialogTitle className="text-2xl tracking-[-0.02em]">What do you like to read about?</DialogTitle>
              <DialogDescription className="mt-2 text-base">A few words each. Every topic becomes a card.</DialogDescription>
            </div>
            <TopicPicker
              max={MAX_TOPICS} taken={[]} done="Start" cancel="Skip"
              onDone={() => setAsking(false)} onCancel={() => okaeri.save({ guide: "open" }).then(() => setAsking(false))}
            />
          </>
        ) : (
          <>
            <img src="/favicon.svg" alt="" width="44" height="44" className="mx-auto mb-1 rounded-[10px]" />
            <DialogTitle className="text-2xl tracking-[-0.02em]">Welcome to okaeri</DialogTitle>
            <DialogDescription className="text-base text-balance">
              okaeri is a homepage for science and tech news. You tell it what you like to read about, and it collects new
              stories from sources on those topics. It learns from what you open and like, and shows more of that first.
              What it learns stays in your browser.
            </DialogDescription>
            <Button size="lg" className="mt-3 w-full" onClick={() => setAsking(true)}>Let's get started</Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
