# settings.json

Your settings live in `settings.json` in the repo root. It is not in git. `app/settings.py` reads and writes it.

- A missing file is created on first run.
- A missing key falls back to `app/defaults.json`.
- Edit it by hand only while okaeri is stopped.

## Keys

| Key | Type | Meaning |
|---|---|---|
| `name` | string | Your first name, for the greeting. Max 40 characters |
| `links` | `"new"` or `"same"` | Where a story opens: a new browser tab, or this one |
| `languages` | list | Language codes. Only sources in these are listed and followed |
| `ranking` | object | The five dials, each 0 to 1. See [ranking.md](ranking.md) |
| `sources.enabled` | list | Ids of the sources you follow |
| `added_sources` | list | Ids of feeds you added yourself |
| `tabs` | list | Your tabs, in order. See below |
| `about` | list | The words you gave as topics |
| `about_dropped` | list | Sources you clicked away on the welcome map |
| `about_media` | list | The kinds of source left ticked in the welcome popup. Empty means all |
| `guide` | string | State of the setup guide. See [topics.md](topics.md) |
| `guide_seen` | list | Guide steps done by visiting a page |

## Tabs

`tabs` always starts with All and ends with History. Up to 6 topics sit between them.

```json
{"builtin": "all", "hidden": false, "sort": "recommended"}
{"name": "black holes", "sources": ["universetoday", "arxiv-astro-ph"], "hidden": false, "sort": "recommended"}
{"builtin": "history", "hidden": false}
```

| Field | Meaning |
|---|---|
| `builtin` | `"all"` or `"history"`. Absent on a topic |
| `name` | The topic's name. Must be unique |
| `sources` | The sources the topic shows |
| `media`, `topics` | Older filters by medium and field. Settings turns them into `sources` on the next save |
| `unmatched` | True when the topic has no sources. It then shows nothing |
| `hidden` | Hidden from the homepage |
| `sort` | `"latest"` or `"recommended"` |

## Defaults

A new install gets `app/defaults.json` plus `"guide": "welcome"`, so the welcome popup opens. The defaults follow
six starter sources. `defaults.json` itself says `"guide": "done"`, so an older `settings.json` without the key
does not get the popup.
