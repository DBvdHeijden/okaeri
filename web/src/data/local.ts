// The installed okaeri: Python on your own computer keeps everything, and this asks it (app/server.py). A build with
// --mode installed has this in place of engine/. docs/web.md explains it.
import type { Change, Okaeri, Settings, Status, Updates } from "./types";

type Shown = Exclude<Change, "status">;
type State = Omit<Status, "access"> & { build: string; revisions: Record<Shown, number> };

const BUSY_MS = 1000; // between two looks at the status
const CALM_MS = 15_000;

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const file = body instanceof FormData;
  const response = await fetch(`/api/${path}`, {
    method, body: file ? body : body && JSON.stringify(body), headers: file || !body ? {} : { "Content-Type": "application/json" },
    keepalive: method === "POST" && !file, // opening a story in this tab leaves the page
  }).catch(() => { throw new Error("okaeri isn't running on your computer."); });
  if (response.ok) return response.json();
  const { detail } = await response.json().catch(() => ({}));
  throw new Error(typeof detail === "string" ? detail : "That didn't work. okaeri's log says why.");
}

const listeners = new Set<(change: Change) => void>();
const changed = (...changes: Change[]) => changes.forEach((change) => listeners.forEach((listener) => listener(change)));

let state: State | undefined;
let settings: Settings;

// Asks what's new, and says so to the page: after each change you make here, and now and then for the rest.
let asked = 0;
let timer: ReturnType<typeof setTimeout>;
async function look() {
  const mine = ++asked;
  clearTimeout(timer);
  const now = await call<State>("GET", "status").catch(() => null); // not there while it restarts
  if (mine !== asked) return; // a later look knows more
  if (now) await take(now);
  if (mine !== asked) return;
  const busy = !now || now.fetching || now.toEmbed || now.model.state === "downloading" || now.model.state === "waiting";
  timer = setTimeout(() => { if (document.visibilityState === "visible") void look(); }, busy ? BUSY_MS : CALM_MS);
}

async function take(now: State) {
  if (state && now.build !== state.build) return location.reload(); // okaeri was updated
  const news = (Object.keys(now.revisions) as Shown[]).filter((what) => now.revisions[what] !== state?.revisions[what]);
  if (news.includes("settings")) {
    if (saving) now.revisions.settings = 0; // what's on its way there is newer: ask again after it
    else settings = await call<Settings>("GET", "settings");
  }
  state = now;
  changed("status", ...news);
}

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void look(); });
const first = look();

async function change<T>(method: string, path: string, body?: object): Promise<T> {
  const answer = await call<T>(method, path, body);
  await look();
  return answer;
}

// One after the other, and the page doesn't wait for them.
let saving = 0;
let last: Promise<unknown> = Promise.resolve();
async function save(changes: Partial<Settings>) {
  await first;
  settings = { ...settings, ...changes };
  changed("settings");
  saving++;
  const mine = last.then(() => call("PATCH", "settings", changes));
  last = mine.catch(() => {});
  try {
    await mine;
  } finally {
    saving--;
    await look();
  }
}

async function modelReady() {
  await first;
  if (state?.model.state === "ready") return;
  await new Promise<void>((done) => {
    const listener = () => {
      if (state?.model.state !== "ready") return;
      listeners.delete(listener);
      done();
    };
    listeners.add(listener);
  });
}

export const okaeri: Okaeri = {
  home: "computer",
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  async status() {
    await first;
    return { access: "ready", ...state! };
  },

  async settings() {
    await first;
    return settings;
  },
  save,

  async stories(topicId, view = "opened") {
    await last; // settings on their way there may change the order
    return call("GET", `stories/${encodeURIComponent(topicId)}?view=${view}`);
  },
  search: (text, meaning) => call("GET", `search?${new URLSearchParams({ text, meaning: String(meaning) })}`),
  opened: (id) => change("POST", `stories/${id}/opened`),
  like: (id, on) => change("POST", `stories/${id}/like`, { on }),
  hide: (id, on) => change("POST", `stories/${id}/hide`, { on }),
  clearHistory: () => change("DELETE", "history"),
  startOver: () => change("POST", "start-over"),

  sources: () => call("GET", "sources"),
  findFeed: (address) => call("POST", "feeds/find", { address }),
  addFeed: (feed) => change("POST", "feeds", feed),
  removeFeed: (id) => change("DELETE", `feeds/${encodeURIComponent(id)}`),
  importFeeds(file) {
    const form = new FormData();
    form.append("file", file);
    return change("POST", "feeds/import", form);
  },

  loadModel: () => change("POST", "model"),
  async place(text, media) {
    await modelReady();
    return call("POST", "place", { text, media });
  },
  async icon(name, about) {
    await modelReady();
    return call("POST", "icon", { name, about });
  },
  addTopics: (topics) => change("POST", "topics", topics),

  updates: {
    state: () => call<Updates>("GET", "updates"),
    check: (quiet) => change("POST", "updates/check", { quiet }),
    install: () => change("POST", "updates/install"),
  },
};
