# Architecture

okaeri is one Python process and one SQLite file. It runs on your own machine. The pages are a React app that comes
already built, so an install needs no Node.

```
feeds ──fetch.py──▶ SQLite ◀──embed.py (child process)
                      │
                   rank.py
                      │
           server.py (JSON) ──▶ the pages in app/web
```

The same pages can also run without a server, with all of this in the browser, as on [okaeri.live](https://okaeri.live): see [web.md](web.md).

## Files

| File | Does |
|---|---|
| `main.py` | Starts the server. Also installs it as a background service (launchd, systemd or Task Scheduler) |
| `app/server.py` | Serves the pages and answers them with JSON. See [routes.md](routes.md) |
| `app/topics.py` | Finds the sources a topic is about, and places points on the welcome map. See [topics.md](topics.md) |
| `app/imports.py` | Reads feeds from a URL, an OPML file or a glance.yml file |
| `app/update.py` | The installed version, the latest release on GitHub, and starting an update from Settings |
| `app/fetch.py` | Background loop. Every minute it fetches the sources that are due, and embeds new stories |
| `app/pages.py` | Reads the page of a story whose feed gave no summary, for a few lines about it |
| `app/embed.py` | Turns text into vectors with EmbeddingGemma |
| `app/rank.py` | Orders every list of stories. See [ranking.md](ranking.md) |
| `app/search.py` | Finds stories by words and by meaning. See [ranking.md](ranking.md#search) |
| `app/store.py` | All SQL: stories, feed cache, events, embeddings |
| `app/settings.py` | Reads and writes `settings.json`, and brings an older one up to date. See [settings.md](settings.md) |
| `app/sources.py` | Loads the catalog: sources, media, topics, languages. See [sources.md](sources.md) |
| `app/models.py` | Dataclasses: `Source`, `FetchedItem`, `Article`, `Event` |
| `web/` | The source of the pages: React and TypeScript. See [frontend.md](frontend.md) |
| `app/web/` | The pages, built from `web/` with `npm run build:local`. In git, because installs have no Node |
| `app/static/` | Fonts and icons |
| `catalog/` | The built-in sources and their vectors |
| `scripts/` | Publishes the stories for the hosted version, and tools for maintainers: sample the catalog, search the embeddings, draw the favicon |
| `tests/` | pytest. `tests/app/test_x.py` tests `app/x.py`. Run with `uv run pytest` |

## Data

Everything is stored locally.

**`data/okaeri.db`** (SQLite):

| Table | Holds |
|---|---|
| `items` | Fetched stories. The same link from two sources is one story |
| `feeds` | ETag, Last-Modified and last error per feed |
| `events` | Every open (`click`), like (`seed`), hide (`hide`) and undo (`unseed`, `unhide`) |
| `embeddings` | One vector per story, topic phrase or source description, per model |
| `last_embed_run` | Result of the last background embed run, for `main.py status` |

**`settings.json`**: your name, sources, topics and dials. Missing keys fall back to
`app/defaults.json`.

**`catalog/`**: `sources.json` (the sources), `tags.json` (media, topics, languages), `icons.json` (for topics),
`vectors.npz` (their vectors, loaded at startup). Feeds you added yourself are in `data/custom_sources.json`: an update replaces `catalog/`.

## How a story gets to the page

1. **Fetch.** The refresher wakes every minute. It fetches each followed source whose `refresh_minutes` have passed.
   Each fetch is a conditional GET. One failing feed does not stop the others.
   Then it reads the pages of stories that came without a summary. See [sources.md](sources.md#stories-without-a-summary).
2. **Embed.** Stories without a vector are embedded by `python -m app.embed`, a separate process that exits when
   done. Fetching goes on meanwhile.
3. **Read.** The page asks for a topic's stories. The server reads the ones from its sources. Stories older than their medium's `max_age_days`
   are left out.
4. **Rank.** `rank()` sorts them by Latest or Recommended.
5. **Show.** The page divides them over its cards. It asks `/api/status` what changed, every 15 seconds or every second
   while something is going on, and loads only that again.

## Design

- **One process, one file.** `uv run main.py` is the whole install. A backup is a copy of `data/` and
  `settings.json`.
- **Embedding runs in a child process.** The model needs about 1.3 GB while it runs. The memory is freed when the
  process exits. It runs at low priority.
- **The model** is EmbeddingGemma 2 (270M), 8-bit ONNX, pinned to a revision. Vectors keep all 768 dimensions.
- **Events are append-only.** Undoing a like adds an `unseed` event. Ranking replays the log.
- **Age limits apply on read.** A change to `max_age_days` takes effect the next time stories are read.
- **One interface, two backends.** The pages talk to `web/src/data/types.ts`. Here `local.ts` answers with this
  server; hosted, `engine/` answers in the browser.
- **The page asks, the server doesn't push.** A browser allows six connections to one address, so a stream per tab
  would run out.

## Environment variables

| Variable | Effect |
|---|---|
| `OKAERI_DB` | Path of the database. Default `data/okaeri.db` |
| `OKAERI_PORT` | Port. Default 12362 |
| `OKAERI_RELOAD=1` | Restart the server when a file changes |
| `OKAERI_FETCH=0` | Do not fetch feeds |

## Versions and updating

- A version is a GitHub release, tagged like `v0.2.0`. Cutting one: [CONTRIBUTING.md](../CONTRIBUTING.md#releases).
- The installer downloads the latest release and writes its tag to `VERSION`.
- `uv run main.py update` downloads the latest release, replaces the code, runs `uv sync` and restarts the service.
  `data/`, `settings.json` and `.venv` stay. The new version brings an older `settings.json` up to date when it starts.
- Settings › About shows the version. **Update** runs `main.py update` in a separate process. A page
  that is open loads itself again when okaeri is back with other pages (`build` in `/api/status`).
- Opening Settings asks GitHub for the latest release, once a day at most (`due` in `/api/updates`). A newer one shows as a small note at the bottom of the Settings menu. Nothing
  checks while Settings is closed, and nothing updates by itself. **Check for updates** asks at once.
- A git checkout has no `VERSION` file. It updates with `git pull`, and Settings offers no update.
