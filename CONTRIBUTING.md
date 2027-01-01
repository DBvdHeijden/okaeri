# Contributing

Thanks for helping out. okaeri stays small on purpose, so the bar is: does this make it simpler or clearly better?

## Getting started

```sh
git clone git@github.com:DBvdHeijden/okaeri.git && cd okaeri
uv run main.py                     # run in this terminal: http://okaeri.localhost:12362
OKAERI_DB=/tmp/x.db uv run main.py # a separate database, so your own history stays clean (default: data/okaeri.db)
OKAERI_RELOAD=1 uv run main.py     # auto-reload while editing
OKAERI_FETCH=0 uv run main.py      # don't fetch feeds
OKAERI_PORT=12363 uv run main.py   # another port; works for the service commands too
uv run pytest
uv run pre-commit install         # once: lint and format on every commit
```

The interface is in `web/` and needs Node 22 or newer. okaeri itself serves a built copy of it, in `app/web`:

```sh
cd web && npm install
npm run dev:local     # the interface you're editing, on the okaeri that `uv run main.py` started
npm run build:local   # updates app/web; commit it with your change
```

The hosted version runs without the Python app. [docs/web.md](docs/web.md) explains it:

```sh
uv run scripts/publish_stories.py web/public/stories   # today's stories; skip it to work on made-up ones
cd web && npm run dev                                  # add ?sample to the address for those
```

On Windows, set variables in PowerShell first, like `$env:OKAERI_DB = "$env:TEMP\x.db"`. The background service there
only runs on the default port. Windows support is new and lightly tested, so bug reports and fixes from Windows
users are especially welcome.

On first run okaeri downloads the model, and then the welcome popup asks for your topics. Until you have any, it follows
a few starter sources (`app/defaults.json`).

To see what the embeddings consider close:

```sh
uv run scripts/similar.py "protein folding"   # feed items nearest to a search query
uv run scripts/similar.py --item <id>         # nearest to an article; ids are in /api/stories/all
```

[docs/](docs/README.md) explains how okaeri works. Start with [docs/architecture.md](docs/architecture.md).

## How we write code

The full rules are in [AGENTS.md](AGENTS.md). They're written for AI coding agents, but apply to everyone. In short:

- Simple beats clever. Write the obvious version first.
- Standard library first. Add a dependency only when it saves real effort.
- Comment the *why*, never the *what*.
- Only handle errors at real boundaries (network, files, user input).
- One interface (`web/`, React) for the installed and the hosted version.

## Working with AI

Using an AI agent or vibe coding is fine. A lot of okaeri was built that way. But you own what you push:

- **Read and understand every line.** If you can't explain why a line is there, it shouldn't be in the PR.
- **Check that it works.** Run it, click through what changed, run the tests. Don't trust the agent saying it's done.
- **Keep the diff to the task.** No sweeping refactors, renames or "cleanups" without a clear reason, stated in
  the PR.
- **Point your agent at [AGENTS.md](AGENTS.md).** Most tools read it on their own. For Claude Code, put
  `@AGENTS.md` in a `CLAUDE.md`. Updates to AGENTS.md are also allowed in PR's, it is a living document.

## Common changes

- **Adding a source:** add an entry to `catalog/sources.json`, with one medium and up to two topics from
  `catalog/tags.json`. Then run `uv run scripts/sample_sources.py`, so topics can match against its titles. It
  also writes `catalog/vectors.npz`; after editing just a description, `uv run python -m app.embed catalog` does that.
- **Changing the ranking:** all of it goes through `rank()` in `app/rank.py`. Update
  [docs/ranking.md](docs/ranking.md) in the same PR.

## Pull requests

- Branch from `main`, and keep to one change per PR.
- Commit messages and PR titles are `<type>: <summary>`, like `fix: keep a topic's sort after renaming it`.
  Types: `feat`, `fix`, `docs`, `refactor`, `test`, `ci`, `chore`, `perf`. A hook checks commits
  ([commitizen](https://commitizen-tools.github.io/commitizen/)); CI checks the PR title, which becomes the
  commit on `main`.
- Say what changed and why. Add a screenshot if it's visible on the page.
- Run `uv run pytest` before you push, and after a change in `web/` also `npm test`, `npm run build` and
  `npm run build:local` there. CI runs them and the pre-commit hooks on every PR.

## Releases

Installs follow releases, not `main`: a merge reaches users when a release is cut.

On GitHub: Actions › Release › Run workflow, on `main`.

The workflow runs the tests, tags `main` with the next version and publishes a release with notes generated
from the merged pull requests. The version follows from the commits since the last release: a `fix` makes a
patch (`v0.2.0` → `v0.2.1`), a `feat` a minor (`v0.3.0`). You can also pick patch, minor or major yourself. Users get it with `uv run main.py update` or from
Settings › About.

It also publishes the Docker images of the hosted version, so a server that looks for new ones updates too
([docs/web.md](docs/web.md#host-it)).
