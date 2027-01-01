import { useEffect, useState } from "react";
import { type Found, okaeri } from "@/data";

const TYPING_MS = 150; // a pause this long, and it looks
const PATIENCE_MS = 400; // for the model; then what the words find shows first

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export type Search = Found & { text: string }; // the text it was found with, which may be a few letters behind

// What the words find is there at once. What's found by meaning too takes its place when the model has read the text.
// What was found before stays until then, so the page doesn't flicker as you type.
export function useSearch(text: string): Search | undefined {
  const [found, setFound] = useState<Search>();
  const searching = !!text;
  useEffect(() => { if (searching) void okaeri.loadModel(); }, [searching]);
  useEffect(() => {
    if (!text) return setFound(undefined);
    let asked = 0;
    const look = async (typing: boolean) => {
      const mine = ++asked;
      const show = (stories: Found) => { if (mine === asked) setFound({ ...stories, text }); };
      if (typing) await wait(TYPING_MS);
      if (mine !== asked) return;
      const words = okaeri.search(text, false);
      const both = okaeri.search(text, true).catch(() => words); // no model here
      if (typing) show(await Promise.race([both, wait(PATIENCE_MS).then(() => words)]));
      show(await both);
    };
    void look(true);
    const stop = okaeri.subscribe((change) => { if (change === "stories") void look(false); }); // you hid one, or new ones came in
    return () => {
      asked = -1;
      stop();
    };
  }, [text]);
  return text ? found : undefined;
}
