import { useState } from "react";
import { PICKER, TopicPicker } from "@/components/topic-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MAX_TOPICS, okaeri } from "@/data";
import { cn } from "@/lib/utils";
import { count } from "@/lib/words";

// A new reader's popups: a hello, then the one question. They stay until you answer or skip it.
export function Welcome({ byList }: { byList: boolean }) {
  const [asking, setAsking] = useState(false);
  const stay = (e: Event) => e.preventDefault();
  const skip = () => okaeri.save({ guide: "done" });
  return (
    <Dialog open>
      <DialogContent
        key={String(asking)} showCloseButton={false} onEscapeKeyDown={stay} onInteractOutside={stay}
        className={cn("rounded-xl duration-500", asking ? PICKER : "max-h-dvh overflow-y-auto p-8 sm:max-w-[460px]")}
      >
        {asking ? (
          <>
            <DialogTitle className="text-2xl tracking-[-0.02em]">What do you like to read about?</DialogTitle>
            <TopicPicker max={MAX_TOPICS} taken={[]} done={(topics) => (topics ? `Start with ${count(topics, "topic")}` : "Start")} cancel="Skip" onDone={() => {}} onCancel={skip} byList={byList} />
          </>
        ) : (
          <>
            <img src="/favicon.svg" alt="" width="44" height="44" className="mx-auto mb-1 rounded-[10px]" />
            <DialogTitle className="text-center text-2xl tracking-[-0.02em]">Welcome to okaeri</DialogTitle>
            <DialogDescription asChild className="space-y-3 text-base">
              <div>
                <p>Hi! Thanks for trying out okaeri, an AI-powered news aggregator mostly for tech and science (for now). You can start by writing out some topics that interest you, and it sets up your personal homepage. Over time it learns what interests you and puts those stories first.</p>
                <p>It's built with ownership in mind. Ranking happens locally, and you can control your own algorithm.</p>
                <p>
                  okaeri is open source. You can check us out, or contribute,
                  over at <a href="https://github.com/DBvdHeijden/okaeri" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4">GitHub</a>.
                </p>
              </div>
            </DialogDescription>
            <Button autoFocus size="lg" className="mt-3 w-full" onClick={() => setAsking(true)}>Let's get started</Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
