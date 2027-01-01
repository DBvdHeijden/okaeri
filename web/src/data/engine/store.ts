// All SQL. The same tables as app/store.py, with times as numbers and settings in a table instead of a file.
import type { Item } from "./feeds";
import type { Event, EventType, Vectors } from "./rank";
import type { Statement, Value } from "./db-worker";
import { client } from "./worker-client";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  source_id TEXT NOT NULL, key TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL,
  discussion_url TEXT, published_at INTEGER NOT NULL, score INTEGER, comments INTEGER,
  PRIMARY KEY (source_id, key)
);
CREATE INDEX IF NOT EXISTS items_key ON items (key);
CREATE TABLE IF NOT EXISTS feeds (source_id TEXT PRIMARY KEY, fetched_at INTEGER NOT NULL, error TEXT);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, type TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS embeddings (key TEXT NOT NULL, model TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY (key, model));
CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
export const TOPIC = "okaeri:"; // embeddings of topics, not stories, start with this
const COLUMNS = "source_id, key, url, title, summary, discussion_url, published_at, score, comments";

export type Row = Item & { sourceId: string };
const row = ([sourceId, key, url, title, summary, discussionUrl, publishedAt, score, comments]: Value[]) =>
  ({ sourceId, key, url, title, summary, discussionUrl, publishedAt, score, comments }) as Row;
const marks = (values: unknown[]) => values.map(() => "?").join(",");

export async function openStore() {
  const worker = new Worker(new URL("./db-worker.ts", import.meta.url), { type: "module" });
  const ask = client<{ open: string } | { run: Statement[] } | { close: true }, { rows: Value[][] }>(worker);
  await ask({ open: SCHEMA });
  let closed = false;
  const run = async (...statements: Statement[]) => {
    if (closed) throw new Error("The database is closed.");
    return (await ask({ run: statements })).rows;
  };
  const get = async (sql: string, values: Value[] = []) => run({ sql, rows: [values] });

  return {
    async close() {
      closed = true;
      await ask({ close: true });
      worker.terminate();
    },

    async kept<T>(name: string): Promise<T | undefined> {
      const [found] = await get("SELECT value FROM kept WHERE name = ?", [name]);
      return found && JSON.parse(found[0] as string);
    },
    keep: (name: string, value: unknown) => get("INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)", [name, JSON.stringify(value)]),

    async fetched(): Promise<Map<string, { at: number; error: string | null }>> {
      return new Map((await get("SELECT source_id, fetched_at, error FROM feeds")).map(([id, at, error]) => [id as string, { at: at as number, error: error as string | null }]));
    },
    saveFetch: (sourceId: string, items: Item[], at: number) =>
      run(
        {
          // published_at is kept from first sight, so undated items don't float up
          sql: `INSERT INTO items (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_id, key) DO UPDATE SET
                url = excluded.url, title = excluded.title, summary = excluded.summary, discussion_url = excluded.discussion_url,
                score = excluded.score, comments = excluded.comments`,
          rows: items.map((i) => [sourceId, i.key, i.url, i.title, i.summary, i.discussionUrl, i.publishedAt, i.score, i.comments]),
        },
        { sql: "INSERT OR REPLACE INTO feeds (source_id, fetched_at, error) VALUES (?, ?, NULL)", rows: [[sourceId, at]] },
      ),
    saveError: (sourceId: string, error: string, at: number) =>
      get("INSERT OR REPLACE INTO feeds (source_id, fetched_at, error) VALUES (?, ?, ?)", [sourceId, at, error]),
    prune: (before: number, model: string) =>
      run(
        { sql: "DELETE FROM items WHERE published_at < ? AND key NOT IN (SELECT key FROM events)", rows: [[before]] },
        { sql: `DELETE FROM embeddings WHERE model != ? OR (key NOT IN (SELECT key FROM items) AND key NOT LIKE '${TOPIC}%')`, rows: [[model]] },
      ),
    forget: (sourceId: string) =>
      run({ sql: "DELETE FROM items WHERE source_id = ?", rows: [[sourceId]] }, { sql: "DELETE FROM feeds WHERE source_id = ?", rows: [[sourceId]] }),

    items: async (sourceIds: string[], since: number) =>
      (await get(`SELECT ${COLUMNS} FROM items WHERE published_at >= ? AND source_id IN (${marks(sourceIds)})`, [since, ...sourceIds])).map(row),
    itemsRated: async () => (await get(`SELECT ${COLUMNS} FROM items WHERE key IN (SELECT key FROM events)`)).map(row),

    async vectors(model: string): Promise<Vectors> {
      return new Map((await get("SELECT key, vector FROM embeddings WHERE model = ?", [model])).map(([key, bytes]) => [key as string, new Float32Array((bytes as Uint8Array).slice().buffer)]));
    },
    saveVectors: (model: string, vectors: [string, Float32Array][]) =>
      run({ sql: "INSERT OR REPLACE INTO embeddings (key, model, vector) VALUES (?, ?, ?)", rows: vectors.map(([key, v]) => [key, model, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)]) }),

    events: async (): Promise<Event[]> => (await get("SELECT type, key, at FROM events ORDER BY id")).map(([type, key, at]) => ({ type, key, at }) as Event),
    addEvents: (events: [EventType, string][], at: number) =>
      run({ sql: "INSERT INTO events (type, key, at) VALUES (?, ?, ?)", rows: events.map(([type, key]) => [type, key, at]) }),
    clearEvents: () => get("DELETE FROM events"),

    // A backup: what you did and chose. Stories and vectors come back by themselves, apart from the stories you rated.
    restore: (kept: [string, unknown][], events: Event[], items: Row[]) =>
      run(
        { sql: "DELETE FROM events" },
        { sql: "INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)", rows: kept.map(([name, value]) => [name, JSON.stringify(value)]) },
        { sql: "INSERT INTO events (type, key, at) VALUES (?, ?, ?)", rows: events.map((e) => [e.type, e.key, e.at]) },
        { sql: `INSERT OR IGNORE INTO items (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, rows: items.map((i) => [i.sourceId, i.key, i.url, i.title, i.summary, i.discussionUrl, i.publishedAt, i.score, i.comments]) },
      ),
  };
}

export type Store = Awaited<ReturnType<typeof openStore>>;
