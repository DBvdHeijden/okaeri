import { useEffect, useEffectEvent, useState } from "react";
import { okaeri } from "./okaeri";
import type { Change } from "./types";

// Loads something, and again each time one of `changes` happens. Another `key` starts over.
export function useLive<T>(changes: Change[], load: () => Promise<T>, key = ""): T | undefined {
  const [value, setValue] = useState<{ key: string; loaded: T }>();
  const loadNow = useEffectEvent(load);
  const matters = useEffectEvent((change: Change) => changes.includes(change));
  useEffect(() => {
    let asked = 0;
    const run = async () => {
      const mine = ++asked;
      const loaded = await loadNow();
      if (mine === asked) setValue({ key, loaded }); // a later answer wins
    };
    run();
    const stop = okaeri.subscribe((change) => { if (matters(change)) run(); });
    return () => {
      asked = -1;
      stop();
    };
  }, [key]);
  return value?.key === key ? value.loaded : undefined;
}

// The dials as they are, to load along with stories: when they differ from last time, the order should too.
export const rankingNow = async () => JSON.stringify((await okaeri.settings()).ranking);
