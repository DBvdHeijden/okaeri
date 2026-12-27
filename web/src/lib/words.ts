export function ago(date: string): string {
  const seconds = (Date.now() - Date.parse(date)) / 1000;
  for (const [unit, size] of [["w", 604800], ["d", 86400], ["h", 3600], ["m", 60]] as const) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit}`;
  }
  return "now";
}

export const count = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "That didn't work.");
