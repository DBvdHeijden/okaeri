import type { Story } from "@/data";

// The front page is a grid of cards, one per topic. This file decides where they go and which stories each one gets.

export type Size = [columns: number, rows: number];
export type Preset = "beside" | "top" | "even"; // where All goes

export interface Layout {
  preset: Preset;
  order: string[]; // topic ids; topics that aren't in it come last
  sizes: Record<string, Size>; // only the cards the reader resized; the rest follow the preset
}

export interface Card {
  id: string;
  size: Size;
  column: number; // the top left cell, from 0
  row: number;
}

export interface Dealt extends Card {
  stories: Story[];
  more: boolean; // stories are left that no card shows yet
}

export const GAP = 20; // px between cards
export const STORY_PX = 84; // every story in a card is equally tall, so how many fit is a division
const FRAME_PX = 64; // a card's name and padding
const LEAD_PX = 240; // the big story on a card of two rows or more
const MAX_ROWS = 4;

const KEY = "okaeri.front-page";
export const DEFAULT_LAYOUT: Layout = { preset: "beside", order: [], sizes: {} };
// Kept in this browser, not in the settings: a phone and a big screen want different layouts.
export const savedLayout = (): Layout => JSON.parse(localStorage.getItem(KEY) ?? "null") ?? DEFAULT_LAYOUT;
export const saveLayout = (layout: Layout) => localStorage.setItem(KEY, JSON.stringify(layout));

export function inOrder(ids: string[], order: string[]): string[] {
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  return ids.toSorted((a, b) => place(a) - place(b));
}

export function moved(ids: string[], id: string, to: number): string[] {
  return ids.filter((other) => other !== id).toSpliced(to, 0, id);
}

export const clampSize = ([w, h]: Size, columns: number): Size => [Math.max(1, Math.min(columns, w)), Math.max(1, Math.min(MAX_ROWS, h))];

export function sizesOf(ids: string[], layout: Layout, columns: number): Record<string, Size> {
  const allLeads = layout.preset !== "even" && ids.includes("all");
  const beside = allLeads && layout.preset === "beside" && columns === 4;
  const rest = ids.filter((id) => !allLeads || id !== "all");
  const across = beside ? 2 : columns;
  // The last row stretches to fill the width.
  const last = rest.length % across;
  const stretched = [[], [across], [across / 2, across / 2], [1, 1, 2]][last];
  const sizes: Record<string, Size> = {};
  rest.forEach((id, n) => { sizes[id] = [stretched[n - (rest.length - last)] ?? 1, 1]; });
  if (allLeads) sizes.all = beside && rest.length ? [2, Math.ceil(rest.length / 2)] : [columns, 1];
  for (const id of ids) if (layout.sizes[id]) sizes[id] = clampSize(layout.sizes[id], columns);
  return sizes;
}

// Each card takes the first free spot from the top left.
export function placed(ids: string[], sizes: Record<string, Size>, columns: number): Card[] {
  const taken = new Set<string>();
  return ids.map((id) => {
    const size = sizes[id];
    const cells = (at: number) => Array.from({ length: size[0] * size[1] }, (_, n) => [(at % columns) + (n % size[0]), Math.floor(at / columns) + Math.floor(n / size[0])]);
    let at = 0;
    while (cells(at).some(([x, y]) => x >= columns || taken.has(`${x},${y}`))) at++;
    for (const [x, y] of cells(at)) taken.add(`${x},${y}`);
    return { id, size, column: at % columns, row: Math.floor(at / columns) };
  });
}

export const rowsOf = (cards: Card[]) => Math.max(...cards.map((c) => c.row + c.size[1]));

// How many stories a card shows, the lead included: fewer than fit when it's tall, to keep it calm. On a phone (one
// column) cards grow with their stories.
export function roomFor({ size: [w, h] }: Card, columns: number, rowPx: number): number {
  if (columns === 1) return 3;
  const inside = h * rowPx + (h - 1) * GAP - FRAME_PX;
  const lines = (px: number, most: number) => Math.max(0, Math.min(most, Math.floor(px / STORY_PX)));
  if (w === 1) return Math.max(1, lines(inside, 3 * h));
  if (h === 1) return 1 + lines(inside, 3) * (w - 1);
  return 1 + lines(inside - LEAD_PX, h) * w;
}

interface Deal {
  ids: string[];
  layout: Layout;
  columns: number;
  rowPx: (rows: number) => number;
  lists: Record<string, Story[]>;
  used: Set<string>; // stories on earlier pages; this page's are added
  turned: Record<string, string[]>; // topic id -> stories the reader turned past on this page
}

// One page of cards. No story shows twice: each card takes the first ones that the cards before it left.
export function dealPage({ ids, layout, columns, rowPx, lists, used, turned }: Deal): Dealt[] {
  const past = new Set([...used, ...Object.values(turned).flat()]);
  const left = (id: string, taken: Set<string>) => lists[id].filter((s) => !taken.has(s.id));
  const some = ids.filter((id) => left(id, past).length || turned[id]?.length);
  if (!some.length) return [];
  const cards = placed(some, sizesOf(some, layout, columns), columns);
  const height = rowPx(rowsOf(cards));
  const taken = new Set(past);
  const stories: Record<string, Story[]> = {};
  // All picks first. A card the reader turned picks last, so the others keep what they had.
  const picking = cards.toSorted((a, b) => (turned[a.id]?.length ?? 0) - (turned[b.id]?.length ?? 0) || Number(b.id === "all") - Number(a.id === "all"));
  for (const card of picking) {
    stories[card.id] = left(card.id, taken).slice(0, roomFor(card, columns, height));
    for (const s of stories[card.id]) taken.add(s.id);
  }
  // A card that got nothing leaves the page, and the others take its place.
  const empty = some.filter((id) => !stories[id].length && !turned[id]?.length);
  if (empty.length) return dealPage({ ids: some.filter((id) => !empty.includes(id)), layout, columns, rowPx, lists, used, turned });
  for (const id of taken) used.add(id);
  return cards.map((card) => ({ ...card, stories: stories[card.id], more: left(card.id, taken).length > 0 }));
}
