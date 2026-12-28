import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Status } from "@/data";

const AT_LEAST_MS = 8000; // for the whole figure, also when the model is here at once
const AHEAD = 0.5, AHEAD_MS = 40_000; // how much of what's left it goes on without news, and how slowly
const REST_MS = 700; // the finished figure on its own, before anything covers it

// How far the figure behind the page has drawn itself, 0 to 1, following the model's download. While that stands still it
// goes on a little, slower and slower. The last bit waits for the model to start. `drawn` is for lorenz.js, which asks
// every frame; `percent` is the same in words; `done` says when the page can go on.
export function useDrawing(wanted: boolean, model: Status["model"]) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shown = useRef(wanted && model.state !== "ready" ? 0 : 1);
  const [done, setDone] = useState(shown.current === 1);
  const [percent, setPercent] = useState(0);
  const goal = useEffectEvent(() => {
    if (model.state === "ready" || model.state === "unsupported") return 1;
    return model.state === "failed" ? shown.current : 0.03 + 0.92 * model.progress;
  });
  const moving = useEffectEvent(() => model.state === "waiting" || model.state === "downloading");
  useEffect(() => {
    if (done) return;
    let last = performance.now(), rest: ReturnType<typeof setTimeout>;
    // A timer, not frames: those stop while the window is covered, and the popup would never come.
    const timer = setInterval(() => {
      const now = performance.now(), passed = now - last, left = Math.max(0, goal() - shown.current);
      last = now;
      const further = moving() ? (Math.max(0, goal() + AHEAD * (0.95 - goal()) - shown.current) * passed) / AHEAD_MS : 0;
      shown.current = Math.min(1, shown.current + Math.min(passed / AT_LEAST_MS, (left * passed) / 700 + further));
      setPercent(Math.floor(shown.current * 100));
      if (shown.current > 0.998) {
        shown.current = 1;
        clearInterval(timer);
        rest = setTimeout(() => setDone(true), REST_MS);
      }
    }, 33);
    return () => { clearInterval(timer); clearTimeout(rest); };
  }, [done]);
  const [drawn] = useState(() => () => (reduced ? 1 : shown.current));
  return { drawn, percent, done };
}
