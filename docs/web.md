# The hosted version

[okaeri.live](https://okaeri.live) is okaeri without a server: ranking, the database and the model run in the reader's
browser. It has the same interface as the app you install ([frontend.md](frontend.md)). The code behind it is in
`web/src/data/engine/`.

```
feeds ──publish_stories.py──▶ stories/*.json ──▶ feeds.ts ──▶ SQLite (OPFS) ◀── embed-worker.ts (WebGPU)
                                                                 │
                                                              rank.ts ──▶ React
```

## Files

| File | Does |
|---|---|
| `types.ts` | What the interface asks for |
| `sample.ts` | Made-up data with the same calls, for working on the interface: `?sample` while developing |
| `engine/okaeri.ts` | Answers those calls: settings, fetching, embedding, topics |
| `engine/rank.ts`, `engine/topics.ts` | The same as `app/rank.py` and `app/topics.py` |
| `engine/search.ts` | The same as `app/search.py` |
| `engine/store.ts`, `engine/db-worker.ts` | All SQL, and the worker that runs it |
| `engine/embedder.ts`, `engine/embed-worker.ts` | The model, in a worker that stops after a minute without work |
| `engine/feeds.ts` | Reads the published stories, and parses the feeds a reader adds |

## Feeds

Most sites don't let a web page read their feed. `scripts/publish_stories.py` fetches the catalog's feeds and writes one
JSON file per source, served next to the app. A feed a reader adds is read directly, which works only when its site
allows it.

## One tab at a time

SQLite's file storage can be open in one browser tab. A Web Lock decides which: the one you look at, or last clicked in.
It asks the tab that has it to give way, which that tab does once it has saved what you did there. That tab keeps
showing what it had, and catches up when you come back to it. One that doesn't answer within two seconds loses the
database anyway.

## Ranking in two languages

Change `rank.py` and `rank.ts` together, and so `topics.py` and `topics.ts`, and `search.py` and `search.ts`. Then:

```sh
uv run python web/tests/make_expected.py   # what the Python versions make of made-up stories
cd web && npm test                         # holds the TypeScript versions to it
```

The daily dice differ: browsers have no blake2b.

## Run it

```sh
uv run scripts/publish_stories.py web/public/stories
cd web && npm install && npm run dev
```

## The model in the browser

Catalog stories come with their vectors. A browser downloads the model (about 200 MB, with what runs it) when the interface asks
for it (`loadModel`): on a first visit and for a search. Or else for the first topic or the first feed a reader adds.
That needs WebGPU. Without it, likes still teach Recommended about catalog stories, topics come from a list (the
catalog's fields), and search only matches words.

## The reader's data

Settings, topics, history and the reader's own feeds are only in that browser. Settings › General exports them to a file
and restores them from one, also in another browser.

## Host it

The site is static files, so any web server will do. It needs HTTPS: on plain HTTP, browsers turn off the database and
WebGPU for every address but localhost.

```sh
cd web && npm ci && npm run build                                            # the site, in web/dist
OKAERI_DB=/var/lib/okaeri/feeds.db uv run scripts/publish_stories.py web/dist/stories   # every 30 minutes
```

Let the web server compress (gzip or brotli): that takes the JavaScript to about a third.

A build replaces `web/dist`, so publish the stories again after it.

Or with Docker, where one container serves the site and another publishes the stories every 30 minutes:

```sh
docker network create web      # once
docker compose up -d --build   # or without --build, for the images of the latest release
```

No port is published. HTTPS has to come from a proxy or tunnel in front, on the network `web`, that sends visitors to
`http://okaeri:80`.

Each release publishes both images. To update, run this by hand or from a timer:

```sh
docker compose pull -q && docker compose up -d
```

To stay on a version, or go back to one, put `OKAERI_VERSION=v1.1.0` in a file `.env` beside `compose.yaml` and run the
same line. A change to `compose.yaml` itself comes with `git pull`.
