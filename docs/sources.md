# Sources

A source is one feed. The built-in ones are the catalog. You can add your own.

## The catalog

`catalog/sources.json` is a list of sources:

```json
{
  "id": "quanta",
  "name": "Quanta",
  "medium": "news",
  "tags": ["science", "math"],
  "url": "https://www.quantamagazine.org/feed/",
  "site": "quantamagazine.org",
  "language": "en",
  "description": "One sentence on what it publishes.",
  "sample": ["A recent title", "Another recent title"]
}
```

| Field | Meaning |
|---|---|
| `id` | Unique, short, lowercase |
| `medium` | `paper`, `blog`, `news` or `forum` |
| `tags` | 0 to 2 topics from `tags.json` |
| `url` | What is fetched |
| `site` | What is shown |
| `language` | ISO 639-1 code |
| `description`, `sample` | Embedded together. Topics are matched against this vector |
| `fetcher` | `rss` (default), `hf_papers`, `hn_algolia`, `lobsters_json` or `lw_graphql` |
| `refresh_minutes` | Minutes between fetches. Default 30 |

`catalog/tags.json` defines:

- **media**: label, `max_age_days` (how long a story stays on the homepage) and `half_life_days` (how fast it
  fades in Recommended).
- **topics**: the fields a source can have, grouped, each with a description.
- **languages**: code and name.

`catalog/vectors.npz` holds the vector of every source, topic and icon. It is loaded at startup.
`catalog/vectors.json` holds the same for the browser version.

## Add a source to the catalog

1. Add an entry to `catalog/sources.json`.
2. Run `uv run scripts/sample_sources.py`. It fills `sample` and rewrites `vectors.npz` and `vectors.json`.
3. After editing only a description, run `uv run python -m app.embed catalog`.

## Your own feeds

Settings › Sources has **Add your own** at the top:

1. Type the address of a site or its feed. `find_feed()` in `app/imports.py` fetches it. If it is a page, it
   follows the page's `<link rel="alternate">` to the feed.
2. Check the name (the feed's title) and pick the kind: Papers, Blogs, News or Forums.
3. Add. The feed is followed at once. **Remove** on its row takes it out again, also from your topics.

The same panel imports many feeds from an OPML or glance.yml file. Your feeds are in
`data/custom_sources.json`, which an update leaves alone, and have `custom: true`.

## Following

`following` in `settings.json` lists the sources you follow. Only these are fetched. All shows all
of them. A topic shows the ones picked for it.

Settings › Sources has every source in your languages, in a closed group per kind. The ones you follow come first. A
search looks through all groups, also by field, like "space".

## Fetching

`app/fetch.py` runs a loop in the server process.

- Every minute it fetches the followed sources that are due.
- A fetch is a conditional GET (ETag, Last-Modified). An unchanged feed costs one small request.
- Requests to the same host are spaced out.
- A failed fetch is stored in `feeds.error`. The other feeds go on.
- The same link from two sources is stored once per source and shown as one story ("also on").

## Stories without a summary

Forums like Hacker News and Lobsters mostly give a title and a link. After each fetch, `app/pages.py` opens the linked
pages of stories without a summary, and keeps a few lines:

1. The description the page gives of itself, unless the site's home page has the same one.
2. Otherwise its first paragraph of at least 80 characters.

- Each page is read once, one at a time per site. One that gave nothing is tried again after 6 hours.
- A summary changes the story's vector, so the story is embedded again.
- PDFs, sites that refuse programs and addresses inside your own network give nothing.
- The sites see a request from your computer before you open the story. Hosted, the request comes from the server that
  runs `publish_stories.py`. The feeds a reader adds to the hosted version don't get this: most sites don't let a web
  page read another.
