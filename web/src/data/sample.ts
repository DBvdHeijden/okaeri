// Made-up data behind the interface, kept in memory: a reload starts over. The titles are the catalog's own samples;
// points, comments and times are invented. To look at the other states, add to the address:
// ?sample=new (a new install), slow (the same, on a slow connection), failed (the same, with a download that stops),
// unsupported (the same, in a browser that can't run the model), downloading, or elsewhere (open in another browser tab).
import icons from "../../../catalog/icons.json";
import catalog from "../../../catalog/sources.json";
import type { Change, HistoryView, Medium, NewTopic, Okaeri, Settings, Source, Status, Story } from "./types";

const scene = new URLSearchParams(location.search).get("sample");
const FIRST_VISIT = ["new", "slow", "failed", "unsupported"].includes(scene ?? "");
const HOUR = 3600_000;

const sources: Source[] = catalog.map((s) => ({
  id: s.id, name: s.name, medium: s.medium as Medium, tags: s.tags, site: s.site, language: s.language,
  description: s.description, custom: false,
}));
const samples = new Map(catalog.map((s) => [s.id, s.sample ?? []]));

const freshSettings = (): Settings => ({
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

const sourcesWith = (tag: string, n: number) => sources.filter((s) => s.tags.includes(tag)).slice(0, n).map((s) => s.id);

let settings = freshSettings();
if (!FIRST_VISIT) {
  settings.name = "Sam";
  settings.guide = "done";
  const topics = ["space", "ai", "climate", "security"].map((tag) => ({ about: [tag], name: { space: "Space", ai: "Language models", climate: "Climate", security: "Security" }[tag]!, sources: sourcesWith(tag, 5) }));
  addTopicsTo(settings, topics);
  // The same ids after a reload, so the front page finds its layout back.
  settings.topics.forEach((t) => { if (!t.builtin) t.id = t.name; });
}

let status: Status = {
  access: scene === "elsewhere" ? "elsewhere" : "ready",
  model: scene === "downloading" ? { state: "downloading", progress: 0.08 } : FIRST_VISIT ? { state: "waiting", progress: 0 } : { state: "ready", progress: 1 },
  toEmbed: scene === "downloading" ? 214 : 0,
  fetching: false,
  feedErrors: { [settings.following[1]]: "The site didn't answer." },
  rated: 0,
};

const events = { opened: new Map<string, number>(), liked: new Map<string, number>(), hidden: new Map<string, number>() };

const listeners = new Set<(change: Change) => void>();
const changed = (...changes: Change[]) => changes.forEach((change) => listeners.forEach((listener) => listener(change)));

// The same number between 0 and 1 for the same text, every time.
function chance(text: string): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

const MAX_AGE_HOURS: Record<Medium, number> = { paper: 200, blog: 500, news: 40, forum: 60 };
const started = Date.now();
let arrived = 1; // how many of the late stories are in

function storiesOf(source: Source): Story[] {
  return (samples.get(source.id) ?? []).map((title, n) => {
    const id = `${source.id}-${n}`;
    const talked = source.medium === "forum";
    return {
      id, title, url: `https://${source.site}`, source: source.name, medium: source.medium,
      at: new Date(started - chance(id) ** 2 * MAX_AGE_HOURS[source.medium] * HOUR).toISOString(),
      alsoOn: !talked && chance(`${id}also`) > 0.92 ? ["Hacker News"] : [],
      discussionUrl: talked ? `https://${source.site}` : null,
      score: talked ? Math.round(chance(`${id}score`) * 600) + 4 : null,
      comments: talked ? Math.round(chance(`${id}comments`) * 240) : null,
      summary: source.description, liked: events.liked.has(id),
    };
  });
}

function addTopicsTo(to: Settings, topics: NewTopic[]) {
  const added = topics.map((t) => ({ id: crypto.randomUUID(), ...t, builtin: null, hidden: false, sort: "recommended" as const }));
  to.topics = [...to.topics.slice(0, -1), ...added, to.topics.at(-1)!];
  to.following = [...new Set([...to.following, ...topics.flatMap((t) => t.sources)])];
}

function rate(kind: keyof typeof events, id: string, on: boolean) {
  if (on) events[kind].set(id, Date.now());
  else events[kind].delete(id);
  status = { ...status, rated: new Set([...events.opened.keys(), ...events.liked.keys(), ...events.hidden.keys()]).size };
  changed("stories", "status");
}

function history(view: HistoryView): Story[] {
  const all = new Map(sources.flatMap(storiesOf).map((s) => [s.id, s]));
  return [...events[view]].sort((a, b) => b[1] - a[1]).map(([id, at]) => ({ ...all.get(id)!, at: new Date(at).toISOString() }));
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const okaeri: Okaeri = {
  home: "browser",
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  status: async () => status,
  async takeOver() {
    status = { ...status, access: "ready" };
    changed("status", "stories");
  },
  settings: async () => settings,
  async save(changes) {
    settings = { ...settings, ...changes };
    changed("settings", "stories", ...(changes.languages ? ["sources" as const] : []));
  },
  async stories(topicId, view = "opened") {
    const topic = settings.topics.find((t) => t.id === topicId);
    if (!topic) return []; // just deleted
    if (topic.builtin === "history") return history(view);
    const ids = topic.builtin ? settings.following : topic.sources;
    const late = (s: Story) => chance(`${s.id}late`) > 0.97;
    const list = sources.filter((s) => ids.includes(s.id)).flatMap(storiesOf).filter((s) => !events.hidden.has(s.id) && (arrived > 1 || !late(s)));
    const age = (s: Story) => (started - Date.parse(s.at)) / HOUR;
    const rank = topic.sort === "latest" ? age : (s: Story) => age(s) / 100 + chance(s.id);
    return list.sort((a, b) => rank(a) - rank(b));
  },
  // Stands in for both words and meaning.
  async search(text) {
    const words = text.toLowerCase().split(/\W+/).filter(Boolean);
    const fits = (s: Story) => words.length > 0 && words.every((w) => `${s.title} ${s.source} ${s.summary}`.toLowerCase().includes(w));
    const inTopic = (ids: string[]) => sources.filter((s) => ids.includes(s.id)).flatMap(storiesOf).filter((s) => !events.hidden.has(s.id) && fits(s)).slice(0, 50);
    return {
      topics: Object.fromEntries(settings.topics.filter((t) => t.builtin !== "history").map((t) => [t.id, inTopic(t.builtin ? settings.following : t.sources)])),
      history: { opened: history("opened").filter(fits), liked: history("liked").filter(fits), hidden: history("hidden").filter(fits) },
    };
  },
  opened: async (id) => rate("opened", id, true),
  like: async (id, on) => rate("liked", id, on),
  hide: async (id, on) => rate("hidden", id, on),
  async clearHistory() {
    for (const kind of Object.values(events)) kind.clear();
    status = { ...status, rated: 0 };
    changed("stories", "status");
  },
  async startOver() {
    settings = freshSettings();
    await okaeri.clearHistory();
    changed("settings", "sources");
  },
  sources: async () => sources.filter((s) => s.custom || settings.languages.includes(s.language)),
  async findFeed(address) {
    await wait(700);
    if (!address.includes(".")) throw new Error("That doesn't look like an address.");
    const site = address.replace(/^https?:\/\//, "").replace(/\/.*/, "");
    return { url: `https://${site}/feed.xml`, name: site, known: false };
  },
  async addFeed({ url, name, medium }) {
    const source: Source = { id: `own-${sources.length}`, name, medium, tags: [], site: new URL(url).host, language: "en", description: "", custom: true };
    sources.push(source);
    settings = { ...settings, following: [...settings.following, source.id] };
    changed("sources", "settings", "stories");
    return source;
  },
  async removeFeed(id) {
    sources.splice(sources.findIndex((s) => s.id === id), 1);
    const without = (ids: string[]) => ids.filter((other) => other !== id);
    settings = { ...settings, following: without(settings.following), topics: settings.topics.map((t) => ({ ...t, sources: without(t.sources) })) };
    changed("sources", "settings", "stories");
  },
  async importFeeds() {
    throw new Error("The sample data can't import feeds.");
  },
  // About 25 seconds, and some to start up. The one that fails does so once, halfway.
  async loadModel() {
    if (status.model.state !== "waiting" && status.model.state !== "failed") return;
    const failing = scene === "failed" && status.model.state === "waiting";
    const model = (state: Status["model"]["state"], progress: number) => { status = { ...status, model: { state, progress } }; changed("status"); };
    if (scene === "unsupported") return model("unsupported", 0);
    for (let progress = 0; progress < 1; progress += (0.008 + Math.random() * 0.016) / (scene === "slow" ? 10 : 1)) {
      if (failing && progress > 0.5) return model("failed", 0);
      model("downloading", progress);
      await wait(300);
    }
    model("downloading", 1);
    await wait(2000);
    model("ready", 1);
  },
  // Stands in for the model: counts the words a source shares with the topic.
  async place(text, media) {
    do await wait(500);
    while (status.model.state !== "ready");
    const words = text.toLowerCase().split(/\W+/).filter((w) => w.length > 1);
    const found = sources.filter((s) => media.includes(s.medium)).map((s) => {
      const about = `${s.name} ${s.tags.join(" ")} ${s.description}`.toLowerCase().split(/\W+/);
      const titles = (samples.get(s.id) ?? []).join(" ").toLowerCase().split(/\W+/);
      const hits = words.map((w) => (about.includes(w) ? 1 : titles.includes(w) ? 0.4 : 0));
      return { id: s.id, closeness: hits.reduce((a: number, b) => a + b, 0) / words.length };
    });
    const angle = chance(text) * 2 * Math.PI, reach = 0.25 + chance(`${text}reach`) * 0.45;
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, sources: found.filter((s) => s.closeness > 0).sort((a, b) => b.closeness - a.closeness).slice(0, 8) };
  },
  async icon(name, about) {
    while (status.model.state !== "ready") await wait(500);
    const words = `${name} ${about.join(" ")}`.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    return Object.entries(icons).find(([, what]) => words.some((w) => what.toLowerCase().includes(w)))?.[0] ?? null;
  },
  async addTopics(topics) {
    const next = { ...settings, following: settings.guide === "welcome" ? [] : settings.following, guide: "done" as const };
    addTopicsTo(next, topics);
    settings = next;
    changed("settings", "stories");
  },
  backup: {
    export: async () => new Blob([JSON.stringify({ settings }, null, 2)], { type: "application/json" }),
    async import() {
      throw new Error("The sample data can't import a backup.");
    },
  },
};

setTimeout(() => {
  arrived = 2;
  changed("stories");
}, 20_000);

if (scene === "downloading") {
  const timer = setInterval(() => {
    const progress = Math.min(status.model.progress + 0.02, 1);
    status = { ...status, model: { state: progress < 1 ? "downloading" : "ready", progress }, toEmbed: progress < 1 ? 214 : Math.max(0, status.toEmbed - 30) };
    changed("status");
    if (progress === 1 && !status.toEmbed) clearInterval(timer);
  }, 1000);
}
