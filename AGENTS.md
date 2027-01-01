# AGENTS.md

How to work on okaeri, for AI coding agents and the people steering them.

Okaeri: a minimal localhost homepage for science & tech feeds.
Python + FastAPI + SQLite, and a React interface that comes already built. One process, `uv run main.py`.
How it works: `docs/README.md` lists the pages. Start with `docs/architecture.md`.
Run `uv run pytest` before you call a change done.

## How to write code here

- Simple beats clever. Write the obvious version first.
- Fewer lines is better, as long as it stays easy to read.
- Small functions with clear names. Names should make comments unnecessary.
- Comment only the *why*, never the *what*. No docstrings on obvious functions.
- Flat over nested: return early, avoid deep if/else chains.
- Plain functions and dicts/dataclasses. Classes only when state really needs one.
- No abstractions for things that exist once. Generalize on the third use, not the first.
- Standard library first. Add a dependency only if it saves real effort.
- Type hints on function signatures; skip them where they add noise.

## What not to do

- Don't be defensive. No try/except around things that shouldn't fail; let errors surface.
- Only handle errors at real boundaries: network, file I/O, user input.
- No validation layers, wrappers, or config options "just in case".
- No logging noise. Log failures that matter, nothing else.
- Don't add tests, docs, or files unless asked.
- Don't refactor code unrelated to the task.

## Frontend

`web/` is the one interface: React, TypeScript, Vite, Tailwind and shadcn/ui. The app you install and the hosted version are
built from it. `docs/frontend.md` explains how it's organised.

- Components from shadcn/ui live in `web/src/components/ui` and are ours to change. Use one before writing your own.
- Everything goes through the interface in `web/src/data/types.ts`. Components never fetch, rank or store.
- Colours are the CSS variables in `web/src/index.css`, under shadcn's names.
- Movement is Motion with the spring set in `main.tsx`; fades and hovers are CSS.
- `data/engine/rank.ts`, `topics.ts` and `search.ts` are ports of `app/rank.py`, `app/topics.py` and `app/search.py`. Change them together, then run `npm test`; `docs/web.md` has the steps.
- Run `npm run build` in `web/` before you call a change done: it checks the types too. Then run `npm run build:local` and
  commit `app/web` along with the change.
- Try it on real stories: `uv run main.py`, and `npm run dev:local` in `web/`.

## Structure

- Ranking always goes through `rank()` in `app/rank.py`; never rank in routes. Keep `docs/ranking.md` in step.
- SQL lives in plain strings near where it's used. No ORM.

## Docs

- `docs/` describes how okaeri works now. When a change makes a page wrong, fix the page in the same change:
  a route (`routes.md`), a settings key (`settings.md`), the catalog or fetching (`sources.md`), the popup
  or topics (`topics.md`), the interface (`frontend.md`).
- Write them plainly: short sentences, tables and lists, for a developer who hasn't seen the code.
- Don't add a new page unless asked.

## When in doubt

Pick the version a newcomer would understand fastest.
