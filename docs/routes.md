# Routes

All routes are in `app/server.py`. Topic matching is in `app/topics.py`, feed import parsing in `app/imports.py`. Pages return HTML. Forms post and redirect (303). A POST from another site is
refused (403).

## Pages

| Route | Shows |
|---|---|
| `GET /` | The homepage: one tab's stories. `tab` picks the tab, `show` the History view (`opened`, `liked`, `hidden`), `welcome=1` opens the welcome popup |
| `GET /settings` | Settings, as a panel over the homepage. `tab` is the tab drawn behind it; `add=1` opens the popup that adds topics |
| `GET /r/{id}` | Records an open, then redirects to the story. `to=thread` goes to its discussion |

## Stories

| Route | Does |
|---|---|
| `POST /rate/{id}` | `rating=up` likes a story, `none` takes the like back |
| `POST /hide/{id}` | Hides a story |
| `POST /unhide/{id}` | Shows it again |
| `POST /sort/{tab}` | Sets a tab's sort: `latest` or `recommended` |
| `POST /history/clear` | Deletes every event |

## Settings

| Route | Does |
|---|---|
| `POST /settings` | Saves the whole Settings form. The script posts it after every change |
| `POST /topics` | Adds topics from Settings: `about` (topics), `drop` (sources clicked away), `media` (kinds of source to look among) |
| `POST /sources/find` | Finds the feed behind an address (`url`): the feed itself, or the one its page links to. Returns its URL and title as JSON |
| `POST /sources/add-url` | Adds a feed (`url`, `name`, `medium`) and follows it. Returns JSON |
| `POST /sources/remove/{id}` | Removes a feed you added, also from your topics |
| `POST /sources/import-file` | Imports an OPML or glance.yml file. Returns JSON |
| `POST /start-over` | Resets `settings.json` and takes back likes and hides |
| `POST /update/check` | Asks GitHub for the latest release and remembers the answer for Settings. `quiet`: Settings asking by itself, which says nothing when GitHub can't be reached |
| `POST /update` | Starts the update to the release the last check found |
| `GET /version` | The installed version, as text. The page polls it while okaeri restarts |

## Welcome popup and guide

| Route | Does |
|---|---|
| `GET /welcome/map` | The sources for the popup's map, as JSON. 503 while the model or vectors are not ready |
| `POST /welcome/place` | Embeds one topic (`text`). Returns where it goes on the map and the sources near it, of the kinds in `media` if given |
| `POST /welcome` | Saves the popup's answer: `about` (topics), `drop` (sources clicked away), `media` (kinds of source), or `skip` |
| `POST /guide/done` | Hides the setup guide |

## Other

| Route | Does |
|---|---|
| `GET /progress` | One line of text on background work (fetching, embedding), for Settings |
| `GET /favicon.ico` | Redirects to the SVG favicon |
| `GET /static/...` | Static files, cached by the browser. Templates add a version to the URL |
