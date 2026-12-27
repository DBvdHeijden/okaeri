// The sources a few words are about, and the welcome popup's map. The same as app/topics.py; docs/topics.md explains it.
import { dot } from "./rank.ts";

export interface Limits { minMatch: number; nearBest: number } // how close counts as related: differs per model
const FIELDS_FROM = 2;
const RING_PULL = 0.78;
const TEMPERATURE = 0.015;

// Indexes into `sources` of the ones about the topic, closest first. `closeness` has a score for each.
export function related(closeness: number[], sources: { tags: string[] }[], { minMatch, nearBest }: Limits): number[] {
  const floor = Math.max(minMatch, Math.max(...closeness) - nearBest);
  const close = closeness.map((_, i) => i).filter((i) => closeness[i] >= floor).sort((a, b) => closeness[b] - closeness[a]);
  const fields = new Set(close.slice(0, FIELDS_FROM).flatMap((i) => sources[i].tags));
  return close.filter((i) => !fields.size || !sources[i].tags.length || sources[i].tags.some((t) => fields.has(t)));
}

// Inside the ring of fields, toward the ones this is nearest to.
export function place(vector: Float32Array, fields: Float32Array[], ring: [number, number][]): { x: number; y: number } {
  const scores = fields.map((f) => dot(vector, f));
  const top = Math.max(...scores);
  const weights = scores.map((s) => Math.exp((s - top) / TEMPERATURE));
  const total = weights.reduce((a, b) => a + b, 0);
  const along = (axis: 0 | 1) => (RING_PULL * weights.reduce((sum, w, i) => sum + w * ring[i][axis], 0)) / total;
  return { x: along(0), y: along(1) };
}
