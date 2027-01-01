// Search by words and by meaning, the same as app/search.py; docs/ranking.md explains it. Change the two together:
// web/tests/rank.test.ts checks this one against what the Python version found.
import { dot, type Vectors } from "./rank.ts";

export interface Searchable { key: string; title: string; summary: string; source: string; publishedAt: number }

const WHOLE_BELOW = 3; // a shorter word only matches a whole one: "ai" isn't "air"
const MIN_SHARE = 0.5; // of what you typed, by how rare each word is
const MIN_CLOSE = 0.25; // further off, a story is about something else: measured on 1,368 stories
const RANK_OFFSET = 60; // the usual one for reciprocal rank fusion

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const highestFirst = (score: number[]) => score.map((_, i) => i).sort((a, b) => score[b] - score[a]); // stable

// Best first. `meaning` is the vector of `text`, or nothing without the model: then it goes by words alone.
export function search<S extends Searchable>(text: string, stories: S[], vectors: Vectors, meaning?: Float32Array): S[] {
  const newest = [...stories].sort((a, b) => b.publishedAt - a.publishedAt);
  const score = newest.map(() => 0);
  for (const found of [byWords(text, newest), byMeaning(newest, vectors, meaning)]) {
    found.forEach((i, n) => { score[i] += 1 / (RANK_OFFSET + n + 1); });
  }
  return highestFirst(score).filter((i) => score[i]).map((i) => newest[i]);
}

const wordsOf = (text: string) => new Set(text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu));

function match(word: string, among: Set<string>): number {
  if (among.has(word)) return 1;
  return word.length >= WHOLE_BELOW && [...among].some((w) => w.startsWith(word)) ? 0.5 : 0;
}

// Indexes of the stories with enough of the words, best first. A rare word counts more, and so does the title.
function byWords(text: string, stories: Searchable[]): number[] {
  const asked = [...wordsOf(text)].sort();
  const hits = stories.map((s) => {
    const title = wordsOf(s.title), rest = wordsOf(`${s.source} ${s.summary}`);
    return asked.map((w) => Math.max(2 * match(w, title), match(w, rest)));
  });
  const rarity = asked.map((_, n) => {
    const having = hits.filter((h) => h[n]).length;
    return having ? Math.log(1 + stories.length / having) : 0;
  });
  const enough = MIN_SHARE * sum(rarity);
  const score = hits.map((h) => (sum(rarity.filter((_, n) => h[n])) >= enough ? Number(sum(h.map((hit, n) => hit * rarity[n])).toFixed(6)) : 0)); // rounded, so equal stories stay newest first
  return highestFirst(score).filter((i) => score[i] > 0);
}

// Indexes of the stories about the same thing, closest first.
function byMeaning(stories: Searchable[], vectors: Vectors, meaning?: Float32Array): number[] {
  const embedded = stories.flatMap((s, i) => (vectors.has(s.key) ? [i] : []));
  if (!meaning || !embedded.length) return [];
  // Seen from the middle of the stories. Without that a few are fairly close to everything you type.
  const middle = new Float32Array(meaning.length);
  for (const i of embedded) vectors.get(stories[i].key)!.forEach((x, n) => { middle[n] += x / embedded.length; });
  const from = (vector: Float32Array) => vector.map((x, n) => x - middle[n]);
  const asked = from(meaning);
  const close = embedded.map((i) => {
    const story = from(vectors.get(stories[i].key)!);
    return dot(story, asked) / (Math.hypot(...story) * Math.hypot(...asked) || 1);
  });
  return highestFirst(close).filter((n) => close[n] >= MIN_CLOSE).map((n) => embedded[n]);
}
