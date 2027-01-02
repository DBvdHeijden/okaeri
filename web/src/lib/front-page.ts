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
  fit: Fit;
  stories: Story[];
  more: boolean; // stories are left that no card shows yet
}

export const GAP = 20; // px between cards
const FRAME_PX = 64; // a card's name and padding
const TALL_PX = 420; // from this height the big story goes above the others instead of beside them
const LINE_PX = 96; // about what a story takes, with air around it; they share the card's height equally
const ROOMY_PX = 140; // the same under a big story, where there's room for summaries
const PHONE_LINE_PX = 106; // on a phone, where a title may take four lines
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

export interface Fit {
  lead: boolean; // starts with a big story
  tall: boolean; // the lead goes above the others
  across: number; // the other stories: how many side by side, and how many lines of them
  lines: number;
}

// How many stories a card on a phone has.
export const phoneLines = (cardPx: number) => Math.floor((cardPx - FRAME_PX) / PHONE_LINE_PX);
// A long title takes room from the short ones.
export const phoneRows = (lines: number) => `repeat(${lines}, minmax(auto, 1fr))`;

// How a card is filled: the higher it is, the more stories, so it never stretches empty. On a phone (one column) each
// card has the screen to itself, and no story is bigger than the others. Elsewhere only All has a big one.
export function fitOf({ id, size: [w, h] }: Card, columns: number, rowPx: number): Fit {
  if (columns === 1) return { lead: false, tall: false, across: 1, lines: phoneLines(rowPx) };
  const height = h * rowPx + (h - 1) * GAP;
  const inside = height - FRAME_PX;
  const lines = (px: number, each: number) => Math.max(1, Math.round(px / each));
  if (w === 1) return { lead: false, tall: false, across: 1, lines: lines(inside, LINE_PX) };
  if (id !== "all") return { lead: false, tall: false, across: w, lines: lines(inside, LINE_PX) };
  if (height < TALL_PX) return { lead: true, tall: false, across: w - 1, lines: lines(inside, LINE_PX) };
  return { lead: true, tall: true, across: w, lines: lines(inside - Math.max(240, inside * 0.32), ROOMY_PX) };
}

interface Deal {
  ids: string[];
  layout: Layout;
  columns: number;
  rowPx: (rows: number) => number;
  lists: Record<string, Story[]>;
  turned: Record<string, string[]>; // topic id -> stories the reader turned past
}

// The page of cards. No story shows twice: each card takes the first ones that the cards before it left.
export function dealPage({ ids, layout, columns, rowPx, lists, turned }: Deal): Dealt[] {
  const past = new Set(Object.values(turned).flat());
  const left = (id: string, taken: Set<string>) => lists[id].filter((s) => !taken.has(s.id));
  const some = ids.filter((id) => left(id, past).length || turned[id]?.length);
  if (!some.length) return [];
  const cards = placed(some, sizesOf(some, layout, columns), columns);
  const height = rowPx(rowsOf(cards));
  const taken = new Set(past);
  const stories: Record<string, Story[]> = {};
  const fits = Object.fromEntries(cards.map((card) => [card.id, fitOf(card, columns, height)]));
  // All picks first. A card the reader turned picks last, so the others keep what they had.
  const picking = cards.toSorted((a, b) => (turned[a.id]?.length ?? 0) - (turned[b.id]?.length ?? 0) || Number(b.id === "all") - Number(a.id === "all"));
  for (const card of picking) {
    const { lead, across, lines } = fits[card.id];
    stories[card.id] = left(card.id, taken).slice(0, Number(lead) + across * lines);
    for (const s of stories[card.id]) taken.add(s.id);
  }
  // A card that got nothing leaves the page, and the others take its place.
  const empty = some.filter((id) => !stories[id].length && !turned[id]?.length);
  if (empty.length) return dealPage({ ids: some.filter((id) => !empty.includes(id)), layout, columns, rowPx, lists, turned });
  return cards.map((card) => ({ ...card, fit: fits[card.id], stories: stories[card.id], more: left(card.id, taken).length > 0 }));
}
