// Where stories come from. The catalog's are files a scheduled job publishes next to the app
// (scripts/publish_stories.py), because most sites don't let a web page read their feed. A reader's own feeds are
// read directly, which works when the site allows it.
import type { Source } from "../types";

export interface Item {
  key: string; // the same story from two sources has the same key
  url: string;
  title: string;
  summary: string;
  discussionUrl: string | null;
  publishedAt: number;
  score: number | null;
  comments: number | null;
  vector?: string; // published with the catalog's stories, so the model needn't run for them
}

const LIMIT = 30; // newest stories kept per fetch
const REFUSED = "This site doesn't let web pages read its feed.";

export async function fetchItems(source: Source & { url: string }): Promise<Item[]> {
  if (source.custom) return parseFeed(await read(source.url), source.url).items;
  const response = await fetch(`${import.meta.env.BASE_URL}stories/${source.id}.json`, { cache: "no-cache" });
  // A dev server answers a missing file with the app's own page.
  if (!response.ok || !response.headers.get("content-type")?.includes("json")) throw new Error("No stories published for this source yet.");
  return response.json();
}

async function read(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error(REFUSED); // the browser doesn't say whether it was that or the network
  }
  if (!response.ok) throw new Error(`The site answered with an error (${response.status}).`);
  return response.text();
}

const isHttp = (url: string | null): url is string => !!url && /^https?:\/\//i.test(url);
const TRACKING = new Set(["ref", "source", "fbclid", "gclid"]);

export function itemKey(address: string): string {
  const url = new URL(address);
  const host = url.host.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  if (["arxiv.org", "export.arxiv.org"].includes(host) || (host === "huggingface.co" && path.startsWith("/papers/"))) {
    const paper = path.match(/(\d{4}\.\d{4,5})(?:v\d+)?/);
    if (paper) return `arxiv:${paper[1]}`;
  }
  const kept = [...url.searchParams].filter(([k]) => !k.toLowerCase().startsWith("utm_") && !TRACKING.has(k.toLowerCase()));
  const query = new URLSearchParams(kept.sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))).toString();
  return `${host}${path}${query && `?${query}`}`;
}

export function plain(html: string, limit: number): string {
  // An inert document: nothing in it loads or runs.
  const text = (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

export function parseFeed(xml: string, address: string, now = Date.now()): { title: string; items: Item[] } {
  const doc = new DOMParser().parseFromString(xml.trim(), "text/xml");
  const root = doc.documentElement.localName.toLowerCase();
  if (doc.querySelector("parsererror") || !["rss", "feed", "rdf"].includes(root)) throw new Error("Couldn't find a feed there.");
  const child = (of: Element, ...names: string[]) => {
    for (const name of names) {
      const found = [...of.children].find((c) => c.localName === name && c.namespaceURI !== "http://search.yahoo.com/mrss/");
      if (found?.textContent?.trim()) return found.textContent.trim();
    }
    return "";
  };
  const link = (of: Element) => {
    const links = [...of.children].filter((c) => c.localName === "link");
    const atom = links.find((l) => l.getAttribute("href") && (l.getAttribute("rel") ?? "alternate") === "alternate");
    return atom?.getAttribute("href") ?? links.find((l) => l.textContent?.trim())?.textContent?.trim() ?? "";
  };
  const channel = root === "feed" ? doc.documentElement : (doc.querySelector("channel") ?? doc.documentElement);
  const items = [...doc.querySelectorAll(root === "feed" ? "entry" : "item")].flatMap((entry): Item[] => {
    const guid = child(entry, "guid");
    const href = link(entry) || (isHttp(guid) ? guid : "");
    const url = href && URL.canParse(href, address) ? new URL(href, address).href : null;
    const summary = plain(child(entry, "description", "summary", "encoded", "content"), 600);
    const title = plain(child(entry, "title"), 300) || summary.slice(0, 100);
    if (!isHttp(url) || !title) return [];
    const discussion = child(entry, "comments");
    return [{
      key: itemKey(url), url, title, summary,
      discussionUrl: isHttp(discussion) ? discussion : null,
      publishedAt: Date.parse(child(entry, "pubDate", "published", "updated", "date")) || now,
      score: null, comments: null,
    }];
  });
  return { title: plain(child(channel, "title"), 60), items: items.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, LIMIT) };
}

// The feed at an address, or the one its page points to.
export async function findFeed(address: string): Promise<{ url: string; title: string }> {
  let url = address.includes("://") ? address : `https://${address}`;
  if (!URL.canParse(url) || !isHttp(url)) throw new Error("That doesn't look like an address.");
  for (let tries = 0; tries < 2; tries++) { // the address, then the feed its page links to
    const text = await read(url);
    try {
      return { url, title: parseFeed(text, url).title };
    } catch {
      const page = new DOMParser().parseFromString(text, "text/html");
      const href = page.querySelector('link[type="application/rss+xml"], link[type="application/atom+xml"]')?.getAttribute("href");
      if (!href) break;
      url = new URL(href, url).href;
    }
  }
  throw new Error("Couldn't find a feed there. Try the address of the feed itself.");
}

export async function feedsIn(file: File): Promise<{ url: string; title: string }[]> {
  const text = await file.text();
  if (/\.ya?ml$/i.test(file.name)) return glanceFeeds((await import("yaml")).parse(text));
  const doc = new DOMParser().parseFromString(text, "text/xml");
  if (doc.querySelector("parsererror") || !doc.querySelector("opml")) throw new Error("Unsupported file. Choose an OPML or glance.yml file.");
  return [...doc.querySelectorAll("outline[xmlUrl]")].map((o) => ({ url: o.getAttribute("xmlUrl")!, title: o.getAttribute("title") ?? o.getAttribute("text") ?? "" }));
}

// Glance keeps feeds in rss widgets, somewhere under its pages.
function glanceFeeds(node: unknown): { url: string; title: string }[] {
  if (Array.isArray(node)) return node.flatMap(glanceFeeds);
  if (!node || typeof node !== "object") return [];
  const { feeds } = node as { feeds?: { url?: string; title?: string }[] };
  const own = Array.isArray(feeds) ? feeds.flatMap((f) => (f?.url ? [{ url: f.url, title: f.title ?? "" }] : [])) : [];
  return [...own, ...Object.values(node).flatMap(glanceFeeds)];
}
