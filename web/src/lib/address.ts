import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
addEventListener("popstate", changed);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// What's open is in the address (?tab=…&settings=…), so the back button and bookmarks work. null takes a key out.
// With `replace` the back button doesn't return to what was there before.
export function go(changes: Record<string, string | null>, replace = false) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history[replace ? "replaceState" : "pushState"](null, "", url);
  changed();
}

// A topic's own list, History, or with null the front page.
export function openTab(tab: string | null) {
  scrollTo(0, 0);
  go({ tab });
}

export function useAddress(): URLSearchParams {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));
}
