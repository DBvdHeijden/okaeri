// Ranking, the same as app/rank.py; docs/ranking.md explains the score. Change the two together:
// web/tests/rank.test.ts checks this one against numbers the Python version made.
import type { Medium, Weights } from "../types.ts";

export type EventType = "click" | "seed" | "unseed" | "hide" | "unhide";
export interface Event { type: EventType; key: string; at: number }

export interface Article {
  key: string;
  sourceId: string;
  medium: Medium;
  publishedAt: number; // milliseconds, like every time here
  score: number | null;
  comments: number | null;
}

export type Vectors = Map<string, Float32Array>;

const CHANCE = 0.2;
const SOURCE = 0.25;
const SPREAD = 0.25;
const NEIGHBOURS = 5;
const DOUBT = 0.3;
const HALF_TRUST_AT = 5;
const DAY = 86400_000;

// Stories whose latest on/off event is `on`, with when.
export function switchedOn(events: Event[], on: EventType, off: EventType): Map<string, number> {
  const state = new Map<string, number>();
  for (const e of events) { // events come oldest first
    if (e.type === on) state.set(e.key, e.at);
    else if (e.type === off) state.delete(e.key);
  }
  return state;
}

export function latest<A extends Article>(articles: A[], events: Event[]): A[] {
  const hidden = switchedOn(events, "hide", "unhide");
  return articles.filter((a) => !hidden.has(a.key)).sort((a, b) => b.publishedAt - a.publishedAt);
}

// What a dial counts for: 0 at 0, 0.5 in the middle and 4 at 1.
const weight = (dial: number) => (2 * dial) ** 3 / 2;

export interface Taste {
  weights: Weights;
  halfLifeDays: Record<Medium, number>;
  vectors: Vectors;
  rated: Map<string, Article>; // the stories you opened, liked or hid, which may have left the feed
  topic?: Float32Array[]; // what a topic is about, a vector per phrase: it goes by those until you've rated stories in it
  now: number;
  roll?: (key: string) => number;
}

export function recommended<A extends Article>(articles: A[], events: Event[], taste: Taste): A[] {
  const { vectors, topic } = taste;
  const w = Object.fromEntries(Object.entries(taste.weights).map(([name, dial]) => [name, weight(dial)])) as unknown as Weights;
  const newest = latest(articles, events);
  const liked = new Set([...events.filter((e) => e.type === "click").map((e) => e.key), ...switchedOn(events, "seed", "unseed").keys()]);
  const hidden = new Set(switchedOn(events, "hide", "unhide").keys());
  const known = new Map<string, Article>([...taste.rated, ...articles.map((a) => [a.key, a] as const)]);
  const ratedIn = (keys: Set<string>) => [...keys].flatMap((k) => known.get(k) ?? []);

  let like = vote(newest, [...liked].filter((k) => vectors.has(k)), [...hidden].filter((k) => vectors.has(k)), vectors, w.hidden);
  if (topic?.length) {
    const n = new Set([...liked, ...hidden]).size;
    const trust = n / (n + HALF_TRUST_AT);
    const close = about(newest, vectors, topic);
    like = like.map((v, i) => (1 - trust) * close[i] + trust * v);
  }
  const source = affinity(newest, ratedIn(liked), ratedIn(hidden));
  const popular = popularity(newest);
  const roll = taste.roll ?? ((key: string) => dice(`${new Date(taste.now).toDateString()}:${key}`));
  const score = spread(newest, newest.map((a, i) => {
    const wanted = w.like * ((1 - SOURCE) * like[i] + SOURCE * source[i]) + w.popular * popular[i] + CHANCE * w.random * roll(a.key);
    return wanted * freshness(a, taste.halfLifeDays, taste.now) ** (2 * w.fresh);
  }));
  const order = newest.map((_, i) => i).sort((a, b) => score[b] - score[a]); // stable: equal scores stay newest first
  return order.map((i) => newest[i]);
}

export function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

// Each value's place among the others, 0 (lowest) to 1 (highest); ties share the middle of their places.
export function percentile(values: number[]): number[] {
  if (values.length < 2) return values.map(() => 0.5);
  const ordered = [...values].sort((a, b) => a - b);
  const first = new Map<number, number>(), last = new Map<number, number>();
  ordered.forEach((v, i) => {
    if (!first.has(v)) first.set(v, i);
    last.set(v, i);
  });
  return values.map((v) => (first.get(v)! + last.get(v)!) / 2 / (values.length - 1));
}

// The share of the rated stories nearest to each story that you liked rather than hid, closer ones counting more.
export function vote(articles: Article[], liked: string[], hidden: string[], vectors: Vectors, hideWeight: number): number[] {
  const embedded = articles.filter((a) => vectors.has(a.key));
  const rated = [...liked, ...hidden].map((key, i) => {
    const vector = vectors.get(key)!;
    const sims = new Map(embedded.filter((a) => a.key !== key).map((a) => [a.key, dot(vectors.get(a.key)!, vector)])); // not itself
    return { up: i < liked.length, sims, counts: closerThanUsual([...sims.values()]) };
  });
  return articles.map((a) => {
    let ups = 0, downs = 0;
    const near = rated
      .flatMap(({ up, sims, counts }) => sims.has(a.key) ? { up, counts, close: sims.get(a.key)! } : [])
      .sort((x, y) => y.close - x.close)
      .slice(0, NEIGHBOURS);
    for (const { up, counts, close } of near) {
      if (up) ups += counts(close);
      else downs += counts(close);
    }
    return (ups + DOUBT) / (ups + 2 * hideWeight * downs + 2 * DOUBT);
  });
}

// How much a rated story counts: 0 up to one standard deviation closer than stories usually are to it, 1 from three.
function closerThanUsual(sims: number[]): (sim: number) => number {
  const mean = sims.reduce((a, b) => a + b, 0) / sims.length;
  const deviation = Math.max(Math.sqrt(sims.reduce((a, b) => a + (b - mean) ** 2, 0) / sims.length), 1e-6);
  return (sim) => Math.min(Math.max(((sim - mean) / deviation - 1) / 2, 0), 1);
}

// How close each story is to what its topic is about, as its place among the topic's stories. It goes by the phrase
// a story fits best. Places are taken per phrase first, because some phrases are close to everything.
export function about(articles: Article[], vectors: Vectors, topic: Float32Array[]): number[] {
  const embedded = articles.filter((a) => vectors.has(a.key));
  const perPhrase = topic.map((phrase) => percentile(embedded.map((a) => dot(vectors.get(a.key)!, phrase))));
  const places = percentile(embedded.map((_, i) => Math.max(...perPhrase.map((p) => p[i]))));
  const placeOf = new Map(embedded.map((a, i) => [a.key, places[i]]));
  return articles.map((a) => placeOf.get(a.key) ?? 0.5);
}

function tally(values: string[]): (value: string) => number {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return (value) => counts.get(value) ?? 0;
}

// How often you liked rather than hid stories from each story's source, leaning on its medium while it has few ratings.
export function affinity(articles: Article[], liked: Article[], hidden: Article[]): number[] {
  const prior = 3;
  const ups = tally(liked.map((a) => a.sourceId)), downs = tally(hidden.map((a) => a.sourceId));
  const mediumUps = tally(liked.map((a) => a.medium)), mediumDowns = tally(hidden.map((a) => a.medium));
  return articles.map(({ sourceId: s, medium: m }) => {
    const medium = (mediumUps(m) + prior * 0.5) / (mediumUps(m) + mediumDowns(m) + prior);
    return (ups(s) + prior * medium) / (ups(s) + downs(s) + prior);
  });
}

export function freshness(a: Article, halfLifeDays: Record<Medium, number>, now: number): number {
  return 0.5 ** Math.max(0, (now - a.publishedAt) / DAY / halfLifeDays[a.medium]);
}

// Points and comments as a percentile within the story's own source; stories without counts stay neutral.
export function popularity(articles: Article[]): number[] {
  const out = articles.map(() => 0.5);
  const bySource = new Map<string, number[]>();
  articles.forEach((a, i) => {
    if (a.score !== null || a.comments !== null) bySource.set(a.sourceId, [...(bySource.get(a.sourceId) ?? []), i]);
  });
  for (const indexes of bySource.values()) {
    const places = percentile(indexes.map((i) => Math.log1p(articles[i].score ?? 0) + Math.log1p(articles[i].comments ?? 0)));
    indexes.forEach((i, n) => { out[i] = places[n]; });
  }
  return out;
}

// Each next story of a source counts less than the one before it, best first, so no source fills the top by itself.
export function spread(articles: Article[], score: number[]): number[] {
  const out = [...score];
  const above = new Map<string, number>();
  for (const i of score.map((_, i) => i).sort((a, b) => score[b] - score[a])) {
    const n = above.get(articles[i].sourceId) ?? 0;
    out[i] /= 1 + SPREAD * n;
    above.set(articles[i].sourceId, n + 1);
  }
  return out;
}

// The same number between 0 and 1 for the same text. The Python version uses blake2b, which browsers don't have:
// its rolls differ, their spread doesn't.
export function dice(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}
