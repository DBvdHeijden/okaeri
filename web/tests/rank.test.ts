import assert from "node:assert/strict";
import { test } from "node:test";
import { about, dice, recommended, type Article, type Event } from "../src/data/engine/rank.ts";
import { search, type Searchable } from "../src/data/engine/search.ts";
import { place, related } from "../src/data/engine/topics.ts";
import expected from "./expected.json" with { type: "json" };

const floats = (v: number[]) => new Float32Array(v);
const taste = {
  weights: expected.weights,
  halfLifeDays: expected.halfLifeDays,
  vectors: new Map(Object.entries(expected.vectors).map(([k, v]) => [k, floats(v)])),
  rated: new Map((expected.rated as Article[]).map((a) => [a.key, a])),
  now: expected.now,
  roll: (key: string) => (expected.rolls as Record<string, number>)[key],
};
const keys = (...topic: Float32Array[]) =>
  recommended(expected.stories as Article[], expected.events as Event[], { ...taste, topic }).map((a) => a.key);

test("Recommended orders All as the Python version does", () => assert.deepEqual(keys(), expected.rank.all));
test("Recommended orders a topic as the Python version does", () =>
  assert.deepEqual(keys(floats(expected.topic)), expected.rank.topic));
test("and one with two phrases", () => assert.deepEqual(keys(floats(expected.topic), floats(expected.other)), expected.rank.phrases));

test("a topic finds the sources the Python version finds", () => {
  const found = related(expected.closeness, expected.tags.map((tags) => ({ tags })), { minMatch: 0.65, nearBest: 0.09 });
  assert.ok(found.length > 3);
  assert.deepEqual(found, expected.related);
});

test("a topic lands where the Python version puts it", () => {
  const { x, y } = place(floats(expected.topic), expected.fields.map(floats), expected.ring as [number, number][]);
  assert.ok(Math.hypot(x - expected.placed[0], y - expected.placed[1]) < 1e-3);
});

test("search finds what the Python version finds, by words alone and with meaning", () => {
  const find = (text: string, meaning?: Float32Array) => search(text, expected.told as Searchable[], taste.vectors, meaning).map((s) => s.key);
  for (const [text, found] of Object.entries(expected.searches)) {
    assert.deepEqual(find(text), found.words, text);
    assert.deepEqual(find(text, floats(expected.asked)), found.both, text);
  }
});

test("the dice are the same for the same text, and spread evenly", () => {
  const rolls = Array.from({ length: 2000 }, (_, i) => dice(`today:${i}`));
  assert.equal(dice("today:1"), rolls[1]);
  assert.ok(Math.abs(rolls.reduce((a, b) => a + b, 0) / 2000 - 0.5) < 0.03);
});

test("a topic with two phrases puts what fits either one above what fits neither", () => {
  const vectors = new Map([["one", [1, 0, 0]], ["other", [0, 1, 0]], ["neither", [0, 0, 1]], ["also neither", [0.1, 0.1, 0.9]]]
    .map(([key, v]) => [key as string, Float32Array.from(v as number[])]));
  const stories = [...vectors.keys()].map((key) => ({ key }) as Article);
  const [one, other, ...neither] = about(stories, vectors, [Float32Array.of(1, 0, 0), Float32Array.of(0, 1, 0)]);
  assert.ok(Math.min(one, other) > Math.max(...neither));
});
