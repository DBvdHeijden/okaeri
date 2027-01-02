import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { okaeri, type Status } from "@/data";

const LONG_MS = 30_000; // then you may go on meanwhile

interface LoadingProps {
  model: Status["model"];
  onAhead: () => void; // on to the popups, the model comes later
  onList: () => void; // on without the model
}

// The very first screen: the model downloads, and the figure behind this draws itself along with it.
export function Loading({ model, onAhead, onList }: LoadingProps) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_MS);
    return () => clearTimeout(timer);
  }, []);
  const failed = model.state === "failed";
  const downloading = model.state === "waiting" || (model.state === "downloading" && model.progress < 1);
  const percent = Math.floor(model.progress * 100);
  return (
    // In a wide window the figure reaches down to here: it fades out behind the words.
    <main className="fixed bottom-0 left-1/2 flex w-[min(100%,680px)] -translate-x-1/2 flex-col items-center bg-[radial-gradient(closest-side,var(--background)_45%,transparent)] px-6 pt-10 pb-[max(24px,5dvh)] text-center duration-1000 animate-in fade-in-0">
      <p className="mb-2 font-mono text-[13px] leading-none font-medium tracking-[0.04em] text-muted-foreground" lang="ja">おかえり</p>
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">{failed ? "The download stopped" : "Getting okaeri ready"}</h1>
      <p className="mt-1 max-w-[420px] text-balance text-muted-foreground">
        {failed
          ? "okaeri couldn't get the embedding model. Try again, or pick your topics from a list."
          : model.state === "unsupported"
            ? "This browser can't run the embedding model, so you'll pick your topics from a list."
            : !downloading ? "Starting the embedding model" : model.step ? "Downloading the tokenizer" : "Downloading the embedding model"}
      </p>
      <div className="mt-4 flex h-9 items-center gap-2">
        {failed ? (
          <>
            <Button variant="ghost" onClick={onList}>Go on without it</Button>
            <Button onClick={() => okaeri.loadModel()}>Try again</Button>
          </>
        ) : (
          <>
            {downloading && <span role="progressbar" aria-label="Downloaded" aria-valuenow={percent} className="font-mono text-[13px] text-warm tabular-nums">{percent}%</span>}
            {long && model.state !== "ready" && <Button variant="ghost" size="sm" className="text-muted-foreground duration-500 animate-in fade-in-0" onClick={onAhead}>Go on meanwhile</Button>}
          </>
        )}
      </div>
    </main>
  );
}
