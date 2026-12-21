# Architecture

okaeri is one Python process and one SQLite file. It runs on your own machine. The frontend has no framework and no
build step.

```
feeds ──fetch.py──▶ SQLite ◀──embed.py (child process)
                      │
                   rank.py
                      │
        server.py + templates ──▶ browser
```

## Files

| File | Does |
|---|---|
| `main.py` | Starts the server. Also installs it as a background service (launchd, systemd or Task Scheduler) |
| `app/server.py` | FastAPI routes. Renders the Jinja templates. See [routes.md](routes.md) |
| `app/topics.py` | Finds the sources a topic is about, builds tabs from topics, places points on the welcome map. See [topics.md](topics.md) |
| `app/imports.py` | Reads feeds from a URL, an OPML file or a glance.yml file |
| `app/update.py` | The installed version, the latest release on GitHub, and starting an update from Settings |
| `app/fetch.py` | Background loop. Every minute it fetches the sources that are due, then embeds new stories |
| `app/embed.py` | Turns text into vectors with EmbeddingGemma |
| `app/rank.py` | Orders every list of stories. See [ranking.md](ranking.md) |
| `app/store.py` | All SQL: stories, feed cache, events, embeddings |
| `app/settings.py` | Reads and writes `settings.json`. See [settings.md](settings.md) |
| `app/sources.py` | Loads the catalog: sources, media, topics, languages. See [sources.md](sources.md) |
| `app/models.py` | Dataclasses: `Source`, `FetchedItem`, `Article`, `Event` |
| `app/templates/` | Server-rendered HTML. See [frontend.md](frontend.md) |
| `app/static/` | One stylesheet, one script, two vendored libraries, fonts |
| `catalog/` | The built-in sources and their vectors |
| `scripts/` | Tools for maintainers: sample the catalog, search the embeddings, draw the favicon |
| `tests/` | pytest. `tests/app/test_x.py` tests `app/x.py`. Run with `uv run pytest` |

## Data

Everything is stored locally.

**`data/okaeri.db`** (SQLite):

| Table | Holds |
|---|---|
| `items` | Fetched stories. The same link from two sources is one story |
| `feeds` | ETag, Last-Modified and last error per feed |
| `events` | Every open (`click`), like (`seed`), hide (`hide`) and undo (`unseed`, `unhide`) |
| `embeddings` | One vector per story, topic name or source description, per model |
| `last_embed_run` | Result of the last background embed run, for `main.py status` |

**`settings.json`**: your name, sources, topics, dials and guide state. Missing keys fall back to
`app/defaults.json`.

**`catalog/`**: `sources.json` (the sources), `tags.json` (media, topics, languages), `vectors.npz` (their vectors,
loaded at startup). `custom_sources.json` holds feeds you added yourself.

## How a story gets to the page

1. **Fetch.** The refresher wakes every minute. It fetches each followed source whose `refresh_minutes` have passed.
   Each fetch is a conditional GET. One failing feed does not stop the others.
2. **Embed.** Stories without a vector are embedded by `python -m app.embed`, a separate process that exits when
   done.
3. **Read.** A page load reads the stories from the tab's sources. Stories older than their medium's `max_age_days`
   are left out.
4. **Rank.** `rank()` sorts them by Latest or Recommended.
5. **Render.** A Jinja template renders the page. The script splits the list into pages that fit the window.

## Design

- **One process, one file.** `uv run main.py` is the whole install. A backup is a copy of `data/` and
  `settings.json`.
- **Embedding runs in a child process.** The model needs about 1.3 GB while it runs. The memory is freed when the
  process exits. It runs at low priority.
- **The model** is EmbeddingGemma 2 (270M), 8-bit ONNX, pinned to a revision. Vectors are cut to 256 dimensions.
- **Events are append-only.** Undoing a like adds an `unseed` event. Ranking replays the log.
- **Age limits apply on read.** A change to `max_age_days` takes effect on the next page load.
- **Pages are server-rendered.** They work without JS. JS adds paging, saving without a reload, and motion.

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
  `data/`, `settings.json` and `.venv` stay.
- Settings › General shows the version. **Update** runs `main.py update` in a separate process, and the page
  reloads when okaeri answers with the new version.
- Opening Settings asks GitHub for the latest release, once a day at most (`update_due()` in `app/server.py`,
  `initUpdateCheck` in `app.js`). A newer one shows as a small note at the bottom of the Settings menu. Nothing
  checks while Settings is closed, and nothing updates by itself. **Check for updates** asks at once.
- A git checkout has no `VERSION` file. It updates with `git pull`, and Settings offers no update.
