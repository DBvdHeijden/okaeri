// SQLite in the browser's own file storage (OPFS), which only a worker can use.
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

export type Value = string | number | null | Uint8Array;
export interface Statement { sql: string; rows?: Value[][] } // run once per row of values, or once without any
export type Request = { id: number; open: string } | { id: number; run: Statement[] } | { id: number; close: true };

type Pool = Awaited<ReturnType<Awaited<ReturnType<typeof sqlite3InitModule>>["installOpfsSAHPoolVfs"]>>;
let pool: Pool;
let db: InstanceType<Pool["OpfsSAHPoolDb"]>;

async function open(schema: string): Promise<void> {
  const sqlite3 = await sqlite3InitModule();
  for (let tries = 1; ; tries++) {
    try {
      pool = await sqlite3.installOpfsSAHPoolVfs({ name: `okaeri-${tries}`, directory: "/okaeri" });
      break;
    } catch (error) {
      if (tries === 20) throw error;
      await new Promise((again) => setTimeout(again, 250)); // the tab this one takes over from is still letting go
    }
  }
  db = new pool.OpfsSAHPoolDb("/okaeri.db");
  db.exec(schema);
}

// All of them or none; answers with the rows of the last one.
function run(statements: Statement[]): Value[][] {
  let found: Value[][] = [];
  db.transaction(() => {
    for (const { sql, rows = [[]] } of statements) {
      found = [];
      const prepared = db.prepare(sql);
      try {
        for (const row of rows) {
          if (row.length) prepared.bind(row);
          while (prepared.step()) found.push(prepared.get([]) as Value[]);
          prepared.reset();
        }
      } finally {
        prepared.finalize();
      }
    }
  });
  return found;
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    let rows: Value[][] = [];
    if ("open" in data) await open(data.open);
    else if ("run" in data) rows = run(data.run);
    else {
      db.close();
      pool.pauseVfs(); // lets another tab open the files
    }
    self.postMessage({ id: data.id, rows });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) });
  }
};
