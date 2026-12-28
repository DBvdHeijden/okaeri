import { useEffect, useEffectEvent } from "react";

export function useKeys(keys: Record<string, () => void>) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return; // the keys are theirs
    keys[e.key]?.();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);
}
