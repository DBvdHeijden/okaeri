// The app behind the interface: settings, feeds, the model and ranking, all in this browser. docs/web.md explains it.
import catalogUrl from "../../../../catalog/vectors.json?url";
import catalog from "../../../../catalog/sources.json";
import tags from "../../../../catalog/tags.json";
import type { Change, Found, HistoryView, Medium, NewTopic, Okaeri, Settings, Source, Status, Story, Topic } from "../types";
import { embedder } from "./embedder";
import { feedsIn, fetchItems, findFeed } from "./feeds";
import { dot, latest, recommended, switchedOn, type Article, type Event, type EventType, type Vectors } from "./rank";
import { search } from "./search";
import { openStore, TOPIC, type Row, type Store } from "./store";
import { iconFor, place, related } from "./topics";

const MODEL = "embeddinggemma-2-text@768";
const LIMITS = { minMatch: 0.65, nearBest: 0.09 }; // the same as app/topics.py
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const BATCH = 8;
const AT_ONCE = 8; // feeds fetched together
const HISTORY = 100;
const FOUND = 50; // in each list
const PATIENCE = 4000;
const SILENCE = 2000; // a tab that has the database answers sooner than this

type Known = Source & { url: string; refreshMinutes: number };
type Shown = Article & Row & { alsoOn: string[]; from: string[] };

const MEDIA = tags.media as Record<Medium, { max_age_days: number; half_life_days: number }>;
const mediaInOrder = Object.keys(MEDIA) as Medium[]; // a story from several media shows the first; the rest are "also on"
const halfLifeDays = Object.fromEntries(mediaInOrder.map((m) => [m, MEDIA[m].half_life_days])) as Record<Medium, number>;
const longestAge = Math.max(...mediaInOrder.map((m) => MEDIA[m].max_age_days));

const ours: Known[] = catalog.map((s) => ({
  id: s.id, name: s.name, medium: s.medium as Medium, tags: s.tags, site: s.site, language: s.language,
  description: s.description, custom: false, url: s.url, refreshMinutes: (s as { refresh_minutes?: number }).refresh_minutes ?? 30,
}));

const fresh = (): Settings => ({
  name: "",
  links: "new",
  languages: ["en", "nl"],
  ranking: { like: 0.5, hidden: 0.5, fresh: 0.5, popular: 0.5, random: 0.5 },
  following: ["hn", "lobsters", "quanta", "ars", "bbc-science", "bbc-tech"],
  topics: [
    { id: "all", name: "All", about: [], builtin: "all", sources: [], hidden: false, sort: "recommended" },
    { id: "history", name: "History", about: [], builtin: "history", sources: [], hidden: false, sort: "latest" },
  ],
  guide: "welcome",
});

// Settings from an earlier version, or from a backup of one.
function current(saved: Partial<Settings>): Settings {
  const { topics = fresh().topics, ...rest } = saved;
  return {
    ...fresh(), ...rest, guide: saved.guide === "welcome" ? "welcome" : "done",
    topics: topics.map((t) => ({ ...t, about: t.about ?? (t.builtin ? [] : [t.name]) })),
  };
}

// What's kept in the database, held here too while this tab has it.
let store: Store;
let settings: Settings;
let own: Known[]; // the reader's own feeds
let events: Event[];
let owed: string[]; // topics added before the model could find their sources
let vectors: Vectors;
let known: Map<string, Known>;

let status: Status = { access: "starting", model: { state: "waiting", progress: 0 }, toEmbed: 0, fetching: false, feedErrors: {}, rated: 0 };
let opened = Promise.withResolvers<void>(); // every call waits for the database
const calls = new Set<Promise<unknown>>(); // what the interface asked for and isn't done yet

const listeners = new Set<(change: Change) => void>();
const changed = (...changes: Change[]) => changes.forEach((change) => listeners.forEach((listener) => listener(change)));
function report(changes: Partial<Status>) {
  status = { ...status, ...changes };
  changed("status");
}

// --- one tab at a time ---

// The tab you look at has the database. It asks the one that has it to give way, which that one does once it has saved
// what you did there. Of two windows side by side, it's the one you last clicked in.
const others = new BroadcastChannel("okaeri");
type Turn = { since: number; over: PromiseWithResolvers<void>; answered: boolean };
let turn: Turn | undefined; // while this tab has the database, or waits for it
let turns = Promise.resolve();

function comeForward() {
  if (turn || document.visibilityState !== "visible") return;
  const mine: Turn = { since: Date.now(), over: Promise.withResolvers(), answered: false };
  turn = mine;
  others.postMessage({ since: mine.since });
  turns = turns.then(() => take(mine));
}

function giveWay() {
  turn?.over.resolve();
  turn = undefined;
}

others.onmessage = ({ data }: MessageEvent<{ since?: number }>) => {
  if (!turn) return;
  if (data.since === undefined) turn.answered = true;
  else if (data.since > turn.since) { // an older one crossed ours on the way: you're here by now
    others.postMessage({});
    giveWay();
  }
};

async function take(mine: Turn) {
  const waiting = new AbortController();
  const silence = setTimeout(() => { if (!mine.answered) waiting.abort(); }, SILENCE);
  let held = Promise.resolve();
  const hold = () => {
    clearTimeout(silence);
    return (held = use(mine));
  };
  try {
    await navigator.locks.request("okaeri", { signal: waiting.signal }, hold).catch((error) => {
      if (!waiting.signal.aborted) throw error;
      return navigator.locks.request("okaeri", { steal: true }, hold); // a tab that hangs, or has an older version
    });
  } catch (error) {
    if ((error as Error).name !== "AbortError") throw error;
    if (turn === mine) giveWay(); // another tab took it without waiting
    await held;
  }
}

async function use(mine: Turn) {
  if (turn !== mine) return; // you're in another tab by now
  await start();
  await mine.over.promise;
  const busy = Promise.allSettled(calls);
  opened = Promise.withResolvers(); // later calls wait until this tab has it again
  report({ access: "starting" });
  await busy;
  await store.close();
}

async function start() {
  store = await openStore();
  const saved = await store.kept<Settings>("settings");
  settings = saved ? current(saved) : fresh();
  own = (await store.kept<Known[]>("sources")) ?? [];
  events = await store.events();
  owed = (await store.kept<string[]>("owed")) ?? [];
  vectors = await store.vectors(MODEL);
  known = new Map([...ours, ...own].map((s) => [s.id, s]));
  opened.resolve();
  report({ access: "ready", fetching: false, toEmbed: 0, rated: ratedKeys().size, feedErrors: await errors() });
  if (owed.length) report({ model: { state: "downloading", progress: 0 } });
  changed("settings", "sources", "stories");
  void refresh();
}

// Runs once the database is open, and keeps it open until it's done.
function whenOpen<A extends unknown[], R>(call: (...args: A) => Promise<R>) {
  return (...args: A): Promise<R> => {
    const answer = opened.promise.then(() => call(...args));
    calls.add(answer);
    void answer.catch(() => {}).then(() => calls.delete(answer));
    return answer;
  };
}

// The same for what may wait for the model, which can take minutes to download. Another tab doesn't wait for these.
const withModel = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
  await opened.promise;
  return call(...args);
};

// --- stories ---

const samePublisher = (a: string, b: string) => a.split(" ")[0] === b.split(" ")[0]; // BBC Science and BBC World
const best = <T>(list: T[], score: (item: T) => number) => list.reduce((a, b) => (score(b) > score(a) ? b : a));

// One story per key, from what each source says about it.
function merged(rows: Row[]): Shown[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) if (known.has(row.sourceId)) groups.set(row.key, [...(groups.get(row.key) ?? []), row]);
  return [...groups.values()].map((group) => {
    const order = (r: Row) => mediaInOrder.indexOf(known.get(r.sourceId)!.medium);
    group.sort((a, b) => order(a) - order(b) || a.publishedAt - b.publishedAt);
    const [first, ...others] = group;
    const source = known.get(first.sourceId)!;
    const names = others.map((r) => known.get(r.sourceId)!.name).filter((name) => !samePublisher(name, source.name));
    // Points and the discussion come from the busiest one.
    const counted = group.filter((r) => r.score !== null || r.comments !== null);
    const busiest = counted.length ? best(counted, (r) => (r.comments ?? 0) * 1e6 + (r.score ?? 0)) : first;
    return {
      ...first, medium: source.medium, score: busiest.score, comments: busiest.comments,
      discussionUrl: busiest.discussionUrl ?? group.find((r) => r.discussionUrl)?.discussionUrl ?? null,
      alsoOn: [...new Set(names)], from: group.map((r) => r.sourceId),
    };
  });
}

async function pool(sourceIds: string[]): Promise<Shown[]> {
  const now = Date.now();
  const recent = (r: Row) => r.publishedAt >= now - MEDIA[known.get(r.sourceId)!.medium].max_age_days * DAY;
  return merged((await store.items(sourceIds.filter((id) => known.has(id)), now - longestAge * DAY)).filter(recent));
}

const ratedStories = async () => new Map(merged(await store.itemsRated()).map((s) => [s.key, s]));

function shown(stories: Shown[], times?: Map<string, number>): Story[] {
  const liked = switchedOn(events, "seed", "unseed");
  return stories.map((s) => ({
    id: s.key, title: s.title, url: s.url, source: known.get(s.sourceId)!.name, medium: s.medium,
    at: new Date(times?.get(s.key) ?? s.publishedAt).toISOString(), alsoOn: s.alsoOn, discussionUrl: s.discussionUrl,
    score: s.score, comments: s.comments, summary: s.summary, liked: liked.has(s.key),
  }));
}

const VIEWS: Record<HistoryView, () => Map<string, number>> = {
  opened: () => new Map(events.filter((e) => e.type === "click").map((e) => [e.key, e.at])),
  liked: () => switchedOn(events, "seed", "unseed"),
  hidden: () => switchedOn(events, "hide", "unhide"),
};
const ratedKeys = () => new Set(Object.values(VIEWS).flatMap((view) => [...view().keys()]));

async function history(view: HistoryView): Promise<Story[]> {
  const times = VIEWS[view]();
  const stories = await ratedStories();
  const newest = [...times].sort((a, b) => b[1] - a[1]).slice(0, HISTORY);
  return shown(newest.flatMap(([key]) => stories.get(key) ?? []), times);
}

const rate = whenOpen(async (type: EventType, key: string) => {
  const at = Date.now();
  await store.addEvents([[type, key]], at);
  events = [...events, { type, key, at }];
  report({ rated: ratedKeys().size });
  changed("stories");
});

const find = whenOpen(async (text: string, asked?: Float32Array): Promise<Found> => {
  const stories = merged([...(await store.items(settings.following, 0)), ...(await store.itemsRated())]);
  const found = search(text, stories.map((s) => ({ ...s, source: known.get(s.sourceId)!.name })), vectors, asked);
  const hidden = VIEWS.hidden();
  const inTopic = (topic: Topic) => {
    const ids = new Set(topic.builtin ? settings.following : topic.sources);
    return shown(found.filter((s) => !hidden.has(s.key) && s.from.some((id) => ids.has(id))).slice(0, FOUND));
  };
  const inHistory = (view: HistoryView) => {
    const times = VIEWS[view]();
    return shown(found.filter((s) => times.has(s.key)).slice(0, FOUND), times);
  };
  return {
    topics: Object.fromEntries(settings.topics.filter((t) => t.builtin !== "history").map((t) => [t.id, inTopic(t)])),
    history: { opened: inHistory("opened"), liked: inHistory("liked"), hidden: inHistory("hidden") },
  };
});

// --- fetching ---

async function errors(): Promise<Record<string, string>> {
  const fetched = await store.fetched();
  return Object.fromEntries(settings.following.flatMap((id) => (fetched.get(id)?.error ? [[id, fetched.get(id)!.error!]] : [])));
}

async function fetchAll(sources: Known[]) {
  const queue = [...sources];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let source = queue.shift(); source; source = queue.shift()) await fetchOne(source);
  }));
}

// A new topic waits for its first stories, but not long: the page keeps the order it first shows, and would hold
// back what comes in later as new.
async function firstStories(sourceIds: string[]) {
  const fetched = await store.fetched();
  const never = [...new Set(sourceIds)].filter((id) => !fetched.has(id)).flatMap((id) => known.get(id) ?? []);
  await Promise.race([fetchAll(never), new Promise((done) => setTimeout(done, PATIENCE))]);
}

let refreshing = false;
async function refresh(): Promise<void> {
  if (refreshing || status.access !== "ready") return;
  refreshing = true;
  try {
    const fetched = await store.fetched();
    const now = Date.now();
    const due = settings.following.flatMap((id) => {
      const source = known.get(id);
      const last = fetched.get(id);
      return source && (!last || last.at + source.refreshMinutes * MINUTE <= now) ? [source] : [];
    });
    if (due.length) {
      report({ fetching: true });
      await fetchAll(due);
      await store.prune(now - (longestAge + 30) * DAY, MODEL);
      report({ fetching: false, feedErrors: await errors() });
      changed("stories");
    }
  } catch (error) {
    if (status.access === "ready") throw error; // else another tab has the database now, and fetches
  } finally {
    refreshing = false;
  }
  void embedPending();
}

async function fetchOne(source: Known) {
  let items;
  try {
    items = await fetchItems(source);
  } catch (error) { // one bad feed doesn't stop the rest
    return store.saveError(source.id, error instanceof Error ? error.message : String(error), Date.now());
  }
  await store.saveFetch(source.id, items, Date.now());
  await keepVectors(items.flatMap((i) => (i.vector && !vectors.has(i.key) ? [[i.key, unpacked(i.vector)] as [string, Float32Array]] : [])));
}

setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, MINUTE);
document.addEventListener("visibilitychange", () => {
  comeForward();
  if (document.visibilityState === "visible") void refresh();
});
window.addEventListener("focus", comeForward);

// --- the model ---

const runModel = embedder((progress) => report({ model: { state: "downloading", progress } }));

let gpu: Promise<boolean> | undefined;
const hasGpu = () => (gpu ??= (async () => !!(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()))());

async function embed(texts: string[]): Promise<Float32Array[]> {
  if (!(await hasGpu())) {
    if (status.model.state !== "unsupported") report({ model: { state: "unsupported", progress: 0 } });
    throw new Error("This browser can't run the model: it has no WebGPU.");
  }
  if (status.model.state !== "ready") report({ model: { state: "downloading", progress: status.model.progress } });
  try {
    const found = await runModel(texts);
    if (status.model.state !== "ready") report({ model: { state: "ready", progress: 1 } });
    return found;
  } catch (error) {
    console.error("The embedding model failed:", error);
    report({ model: { state: "failed", progress: 0 } });
    throw error;
  }
}

const storyText = (s: Row) => (s.summary ? `title: ${s.title} | text: ${s.summary.slice(0, 500)}` : `title: none | text: ${s.title}`);
const topicText = (phrase: string) => `task: search result | query: ${phrase}`;
const tidy = (phrase: string) => phrase.trim().replace(/\s+/g, " ").slice(0, 300);

// What a topic is about, or its name when it doesn't say.
function phrases(topic: { name: string; about: string[] }): string[] {
  const about = topic.about.map(tidy).filter(Boolean);
  return about.length ? [...new Set(about)] : [tidy(topic.name)];
}

async function keepVectors(found: [string, Float32Array][]) {
  await store.saveVectors(MODEL, found);
  for (const [key, vector] of found) vectors.set(key, vector);
}

async function phraseVector(phrase: string): Promise<Float32Array> {
  const key = TOPIC + phrase;
  if (!vectors.has(key)) await keepVectors([[key, (await embed([topicText(phrase)]))[0]]]);
  return vectors.get(key)!;
}

const unread = (topic: Topic) => (topic.builtin ? [] : phrases(topic).filter((p) => !vectors.has(TOPIC + p)));

let embedding = false;
let again = false; // something new came in meanwhile
async function embedPending() {
  if (status.access !== "ready") return;
  if (embedding) {
    again = true;
    return;
  }
  embedding = true;
  again = false;
  try {
    const waiting = settings.topics.flatMap(unread);
    for (const phrase of waiting) await phraseVector(phrase);
    await findSources();
    const stories = [...(await ratedStories()).values(), ...(await pool(settings.following))];
    const todo = [...new Map(stories.map((s) => [s.key, s])).values()].filter((s) => !vectors.has(s.key));
    todo.sort((a, b) => storyText(a).length - storyText(b).length); // similar lengths together: less padding
    if (!todo.length) return waiting.length ? changed("stories") : undefined;
    report({ toEmbed: todo.length });
    for (let start = 0; start < todo.length && status.access === "ready"; start += BATCH) {
      const batch = todo.slice(start, start + BATCH);
      const found = await embed(batch.map(storyText));
      await keepVectors(batch.map((s, i) => [s.key, found[i]]));
      report({ toEmbed: Math.max(0, todo.length - start - BATCH) });
    }
    changed("stories"); // once, not after each batch: the order would keep shifting
  } catch {
    // Said in status; the next refresh tries again. Latest works without the model.
  } finally {
    embedding = false;
  }
  if (again) void embedPending();
}

// --- topics ---

type Packed = { sources: Record<string, string>; topics: Record<string, { vector: string; at: [number, number] }>; icons: Record<string, string> };
interface CatalogVectors { sources: Map<string, Float32Array>; fields: { id: string; vector: Float32Array; at: [number, number] }[]; icons: [string, Float32Array][] }

function unpacked(bytes: string): Float32Array {
  const vector = Float32Array.from(atob(bytes), (c) => (c.charCodeAt(0) << 24) >> 24);
  const length = Math.hypot(...vector);
  return vector.map((v) => v / length);
}

let catalogVectors: Promise<CatalogVectors> | undefined;
const loadCatalogVectors = () => (catalogVectors ??= fetch(catalogUrl).then((r) => r.json()).then((packed: Packed) => ({
  sources: new Map(Object.entries(packed.sources).map(([id, v]) => [id, unpacked(v)])),
  fields: Object.entries(packed.topics).map(([id, t]) => ({ id, vector: unpacked(t.vector), at: t.at })),
  icons: Object.entries(packed.icons).map(([name, v]) => [name, unpacked(v)]),
})));

const spoken = () => [...ours, ...own].filter((s) => s.custom || settings.languages.includes(s.language));

// The closest source of each field the topics are in, so All has more than the topics' own sources. Not for a single
// topic: All only shows when it has more than that.
async function bestPerField(topics: NewTopic[]): Promise<string[]> {
  const { sources, fields } = await loadCatalogVectors();
  const found = topics.filter((t) => t.sources.length);
  if (found.length < 2) return [];
  const wanted = await Promise.all(found.flatMap(phrases).map(phraseVector));
  const near = new Set(wanted.map((v) => best(fields, (f) => dot(f.vector, v)).id));
  const closeness = (s: Known) => Math.max(...wanted.map((v) => dot(sources.get(s.id)!, v)));
  const picked = new Map<string, string>(); // "" is for sources in no field, like Hacker News
  for (const s of spoken().filter((s) => sources.has(s.id)).sort((a, b) => closeness(b) - closeness(a))) {
    const field = s.tags.length ? s.tags.find((t) => near.has(t)) : "";
    if (field !== undefined && !picked.has(field)) picked.set(field, s.id);
  }
  return [...picked.values()];
}

async function sourcesAbout(phrase: string, media: Medium[] = []) {
  const { sources } = await loadCatalogVectors();
  const vector = await phraseVector(phrase);
  const candidates = spoken().filter((s) => sources.has(s.id) && (!media.length || media.includes(s.medium)));
  const closeness = candidates.map((s) => dot(sources.get(s.id)!, vector));
  return related(closeness, candidates, LIMITS).map((i) => ({ id: candidates[i].id, closeness: closeness[i] }));
}

// Topics added before the model was here come without sources. They get them now.
async function owe(topics: Topic[]) {
  owed = [...new Set([...owed, ...topics.filter((t) => !t.sources.length && unread(t).length).map((t) => t.id)])];
  await store.keep("owed", owed);
  // The interface says "finding" for as long as this says "downloading".
  if (owed.length && status.model.state !== "downloading") report({ model: { state: "downloading", progress: 0 } });
}

async function findSources() {
  if (!owed.length) return;
  const found = new Map<string, string[]>();
  for (const t of settings.topics.filter((t) => owed.includes(t.id))) {
    const each = await Promise.all(phrases(t).map((p) => sourcesAbout(p, t.media)));
    found.set(t.id, [...new Set(each.flat().map((s) => s.id))]);
  }
  const picked = [...found.values()].flat();
  const starting = picked.length && settings.following.join() === fresh().following.join();
  if (starting) picked.push(...(await bestPerField(settings.topics.map((t) => ({ ...t, sources: found.get(t.id) ?? [] })))));
  await firstStories(picked);
  await setSettings({ // from the settings as they are by now
    ...settings, following: [...new Set([...(starting ? [] : settings.following), ...picked])],
    topics: settings.topics.map((t) => ({ ...t, sources: t.sources.length ? t.sources : (found.get(t.id) ?? []) })),
  });
  owed = owed.filter((id) => !found.has(id) && settings.topics.some((t) => t.id === id)); // one may have come in meanwhile
  await store.keep("owed", owed);
  if (!owed.length && status.model.state === "downloading") report({ model: { state: "waiting", progress: 0 } }); // their vectors were here already
}

// --- settings ---

async function setSettings(next: Settings, ...also: Change[]) {
  settings = next;
  await store.keep("settings", settings);
  report({ feedErrors: await errors() });
  changed("settings", "stories", ...also);
  void refresh();
}

async function setOwn(next: Known[]) {
  own = next;
  known = new Map([...ours, ...own].map((s) => [s.id, s]));
  await store.keep("sources", own);
}

function ownFeed(url: string, name: string, medium: Medium): Known {
  const site = new URL(url).host.toLowerCase().replace(/^www\./, "");
  return { id: `own:${url}`, name: name.trim().slice(0, 60) || site, medium, tags: [], url, site, language: "en", description: `Custom feed from ${site}`, custom: true, refreshMinutes: 30 };
}

async function follow(feeds: Known[]): Promise<Known[]> {
  const byUrl = new Map([...ours, ...own].map((s) => [s.url, s]));
  const added = [...new Map(feeds.map((f) => [f.url, byUrl.get(f.url) ?? f])).values()]; // one we already have keeps its own fields
  await setOwn([...own, ...added.filter((s) => !known.has(s.id))]);
  await setSettings({ ...settings, following: [...new Set([...settings.following, ...added.map((s) => s.id)])] }, "sources");
  return added;
}

export const okaeri: Okaeri = {
  home: "browser",
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  status: async () => status,
  settings: whenOpen(async () => settings),
  save: whenOpen(async (changes) => {
    const next = { ...settings, ...changes };
    if (changes.languages) next.following = next.following.filter((id) => known.get(id)?.custom || next.languages.includes(known.get(id)?.language ?? ""));
    const about = new Map(settings.topics.map((t) => [t.id, phrases(t).join("\n")]));
    if (changes.topics) await owe(changes.topics.filter((t) => phrases(t).join("\n") !== about.get(t.id)));
    await setSettings(next, ...(changes.languages ? ["sources" as const] : []));
  }),

  stories: whenOpen(async (topicId, view = "opened") => {
    const topic = settings.topics.find((t) => t.id === topicId);
    if (!topic) return []; // just deleted
    if (topic.builtin === "history") return history(view);
    const stories = await pool(topic.builtin ? settings.following : topic.sources);
    if (topic.sort === "latest") return shown(latest(stories, events));
    const rated = await ratedStories();
    // A topic learns from what you rated in it, and starts from what it's about. All starts from every topic you see.
    const mine = topic.builtin ? events : events.filter((e) => rated.get(e.key)?.from.some((id) => topic.sources.includes(id)));
    const abouts = topic.builtin ? settings.topics.filter((t) => !t.builtin && !t.hidden) : [topic];
    const about = [...new Set(abouts.flatMap(phrases))].flatMap((p) => vectors.get(TOPIC + p) ?? []);
    return shown(recommended(stories, mine, { weights: settings.ranking, halfLifeDays, vectors, rated, topic: about, now: Date.now() }));
  }),
  // The model comes first: another tab can have the database meanwhile.
  search: async (text, meaning) => find(text, meaning ? (await embed([topicText(tidy(text))]))[0] : undefined),
  opened: (id) => rate("click", id),
  like: (id, on) => rate(on ? "seed" : "unseed", id),
  hide: (id, on) => rate(on ? "hide" : "unhide", id),
  clearHistory: whenOpen(async () => {
    await store.clearEvents();
    events = [];
    report({ rated: 0 });
    changed("stories");
  }),
  // As on the first run, but what you opened stays in History.
  startOver: whenOpen(async () => {
    const back = [
      ...[...VIEWS.liked().keys()].map((key) => ["unseed", key] as [EventType, string]),
      ...[...VIEWS.hidden().keys()].map((key) => ["unhide", key] as [EventType, string]),
    ];
    await store.addEvents(back, Date.now());
    events = await store.events();
    await setSettings(fresh(), "sources");
    report({ rated: ratedKeys().size });
  }),

  sources: whenOpen(async () => spoken()),
  findFeed: whenOpen(async (address) => {
    const { url, title } = await findFeed(address.trim());
    const have = [...ours, ...own].find((s) => s.url === url);
    return { url, name: have?.name ?? title, known: !!have };
  }),
  addFeed: whenOpen(async ({ url, name, medium }) => (await follow([ownFeed(url, name, medium)]))[0]),
  removeFeed: whenOpen(async (id) => {
    if (!known.get(id)?.custom) return;
    const without = (ids: string[]) => ids.filter((other) => other !== id);
    await setOwn(own.filter((s) => s.id !== id));
    await store.forget(id);
    await setSettings({ ...settings, following: without(settings.following), topics: settings.topics.map((t) => ({ ...t, sources: without(t.sources) })) }, "sources");
  }),
  importFeeds: whenOpen(async (file) => (await follow((await feedsIn(file)).filter((f) => /^https?:/.test(f.url) && URL.canParse(f.url)).map((f) => ownFeed(f.url, f.title, "blog")))).length),

  loadModel: withModel(async () => void (await embed([topicText("news")]).catch(() => {}))), // running it once also warms it up
  place: withModel(async (text, media) => {
    const phrase = tidy(text);
    const { fields } = await loadCatalogVectors();
    const at = place(await phraseVector(phrase), fields.map((f) => f.vector), fields.map((f) => f.at));
    return { ...at, sources: await sourcesAbout(phrase, media) };
  }),
  icon: withModel(async (name, about) => {
    const { icons } = await loadCatalogVectors();
    return iconFor(await phraseVector(tidy(`${name}: ${about.join(", ")}`)), icons);
  }),
  addTopics: whenOpen(async (topics) => {
    const added = topics.map(({ name, about, media, sources }) => ({ id: crypto.randomUUID(), name: name.trim().slice(0, 100), about, media, builtin: null, sources, hidden: false, sort: "recommended" as const }));
    const picked = topics.flatMap((t) => t.sources);
    // The first topics replace the starter sources; later ones come on top of what you follow.
    const starting = settings.guide === "welcome" && picked.length;
    if (starting && status.model.state === "ready") picked.push(...(await bestPerField(added)));
    await firstStories(picked);
    await owe(added);
    await setSettings({
      ...settings, following: [...new Set([...(starting ? own.map((s) => s.id) : settings.following), ...picked])], guide: "done",
      topics: [...settings.topics.slice(0, -1), ...added, settings.topics.at(-1)!],
    });
  }),

  backup: {
    export: whenOpen(async () => new Blob([JSON.stringify({ okaeri: 1, settings, sources: own, events, stories: await store.itemsRated() }, null, 2)], { type: "application/json" })),
    import: whenOpen(async (file) => {
      const backup = JSON.parse(await file.text());
      if (backup.okaeri !== 1) throw new Error("That isn't an okaeri backup.");
      await store.restore([["settings", current(backup.settings)], ["sources", backup.sources]], backup.events, backup.stories);
      settings = current(backup.settings);
      await setOwn(backup.sources);
      events = await store.events();
      report({ rated: ratedKeys().size });
      await owe(settings.topics);
      await setSettings(settings, "sources");
    }),
  },
};

void navigator.storage?.persist?.(); // asks the browser not to clear it all when space runs short
comeForward();
