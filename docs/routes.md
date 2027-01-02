# Routes

All routes are in `app/server.py`. The pages use them through `web/src/data/local.ts`. Under `/api` everything is JSON.
A change (anything but GET) from another site is refused (403), and so is every request for another name than
`localhost`, `*.localhost` or `127.0.0.1` (400).

## Pages

| Route | Shows |
|---|---|
| `GET /` | The page. What it shows is in its own part of the address: see [frontend.md](frontend.md) |
| `GET /assets/...` | Its script, styles and fonts. Their names change with their contents, so browsers keep them |
| `GET /settings` | Redirects to `/?settings=general`. Settings was here up to v0.3.0 |
| `GET /favicon.svg`, `GET /favicon.ico` | The icon |

## What's new

| Route | Does |
|---|---|
| `GET /api/status` | What goes on in the background, and a number for the settings, stories, sources and updates. The page loads what has another number than before |

## Stories

| Route | Does |
|---|---|
| `GET /api/stories/{topic}` | A topic's stories, in its sort. For `history`, `view` picks `opened`, `liked` or `hidden`. A topic that isn't there has none |
| `GET /api/search` | The stories that fit `text`, best first: `topics` has them by topic id, `history` the ones you opened, liked and hid. With `meaning=false` by words alone, which doesn't wait for the model |
| `POST /api/stories/{id}/opened` | Records an open |
| `POST /api/stories/{id}/like` | `on`: likes a story, or takes the like back |
| `POST /api/stories/{id}/hide` | `on`: hides a story, or shows it again |
| `DELETE /api/history` | Deletes every event |

## Settings

| Route | Does |
|---|---|
| `GET /api/settings` | `settings.json` |
| `PATCH /api/settings` | Changes the keys you send, and leaves the others. Dropping a language unfollows its sources |
| `POST /api/start-over` | Resets `settings.json` and takes back likes and hides |

## Topics

| Route | Does |
|---|---|
| `POST /api/place` | Embeds one phrase (`text`). Returns where it goes on the map and the sources about it, of the kinds in `media` |
| `POST /api/icon` | The icon that fits a topic (`name`, `about`), or null when none is close |
| `POST /api/topics` | Adds topics (`name`, `about`, `media`, `sources`) and follows their sources. Waits up to 4 seconds for the first stories |
| `POST /api/model` | Tries again to get the model, after that failed |

## Sources

| Route | Does |
|---|---|
| `GET /api/sources` | The sources in your languages, and your own feeds |
| `POST /api/feeds/find` | Finds the feed behind an `address`: the feed itself, or the one its page links to |
| `POST /api/feeds` | Adds a feed (`url`, `name`, `medium`) and follows it |
| `POST /api/feeds/import` | Adds the feeds in an OPML or glance.yml file. Returns how many |
| `DELETE /api/feeds/{id}` | Removes a feed you added, also from your topics |

## Updates

| Route | Does |
|---|---|
| `GET /api/updates` | The installed version, and what the last look for a newer one found |
| `POST /api/updates/check` | Asks GitHub for the latest release. `quiet`: Settings asking by itself, which says nothing when GitHub can't be reached |
| `POST /api/updates/install` | Starts the update to the release the last check found |
| `GET /version` | The installed version, as text. A page of v0.3.0 or before asks this while it updates |
