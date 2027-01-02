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
| `following` | list | Ids of the sources you follow |
| `topics` | list | Your topics, in order. See below |
| `guide` | `"welcome"` or `"done"` | `welcome` until the welcome popup is answered. See [topics.md](topics.md) |

## Topics

`topics` always starts with All and ends with History. Up to 6 topics sit between them.

```json
{"id": "all", "name": "All", "about": [], "builtin": "all", "sources": [], "hidden": false, "sort": "recommended"}
{"id": "0b1c...", "name": "Space", "about": ["black holes"], "media": ["paper", "blog", "news", "forum"], "builtin": null, "sources": ["universetoday"], "hidden": false, "sort": "recommended"}
```

| Field | Meaning |
|---|---|
| `id` | Its name in the address (`?tab=`). Stays when you rename it |
| `name` | The title. Without `about` it is also what finds sources |
| `about` | Words or sentences the topic is about. They find its sources and rank its stories |
| `media` | The kinds of source it looks among: `paper`, `blog`, `news`, `forum`. Missing means all of them |
| `builtin` | `"all"`, `"history"`, or `null` for your own topics |
| `sources` | The sources the topic shows. All shows everything in `following` |
| `hidden` | Hidden from the homepage |
| `sort` | `"latest"` or `"recommended"` |

## Defaults

A new install gets `app/defaults.json`, which follows six starter sources, with `guide` set to `welcome`, so the welcome
popup opens.

## Settings from v0.3.0 and before

These had `tabs`, `sources.enabled`, `about` and a setup guide. `upgrade()` in `app/settings.py` turns them into the
above the first time they're read, and saves the old ones as `settings.old.json`. A tab keeps its address, name,
sources, sort and place. Its name becomes what the topic is about, as it was before.
