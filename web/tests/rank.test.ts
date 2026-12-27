import assert from "node:assert/strict";
import { test } from "node:test";
import { dice, recommended, type Article, type Event } from "../src/data/engine/rank.ts";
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
const keys = (topic?: Float32Array) =>
  recommended(expected.stories as Article[], expected.events as Event[], { ...taste, topic }).map((a) => a.key);

test("Recommended orders All as the Python version does", () => assert.deepEqual(keys(), expected.rank.all));
test("Recommended orders a topic as the Python version does", () =>
  assert.deepEqual(keys(floats(expected.topic)), expected.rank.topic));

test("a topic finds the sources the Python version finds", () => {
  const found = related(expected.closeness, expected.tags.map((tags) => ({ tags })), { minMatch: 0.67, nearBest: 0.07 });
  assert.ok(found.length > 3);
  assert.deepEqual(found, expected.related);
});

test("a topic lands where the Python version puts it", () => {
  const { x, y } = place(floats(expected.topic), expected.fields.map(floats), expected.ring as [number, number][]);
  assert.ok(Math.hypot(x - expected.placed[0], y - expected.placed[1]) < 1e-3);
});

test("the dice are the same for the same text, and spread evenly", () => {
  const rolls = Array.from({ length: 2000 }, (_, i) => dice(`today:${i}`));
  assert.equal(dice("today:1"), rolls[1]);
  assert.ok(Math.abs(rolls.reduce((a, b) => a + b, 0) / 2000 - 0.5) < 0.03);
});
