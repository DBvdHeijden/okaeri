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

`catalog/vectors.npz` holds the vector of every source and topic. It is loaded at startup.
`catalog/vectors.json` holds the same for the browser version.

## Add a source to the catalog

1. Add an entry to `catalog/sources.json`.
2. Run `uv run scripts/sample_sources.py`. It fills `sample` and rewrites `vectors.npz`.
3. After editing only a description, run `uv run python -m app.embed catalog`.

## Your own feeds

Settings › Sources has **Add your own feed**:

1. Type the address of a site or its feed. `find_feed()` in `app/imports.py` fetches it. If it is a page, it
   follows the page's `<link rel="alternate">` to the feed.
2. Check the name (the feed's title) and pick the kind: Papers, Blogs, News or Forums.
3. Add. The feed is followed at once. **Remove** on its row takes it out again, also from your topics.

The same panel imports many feeds from an OPML or glance.yml file. These go to
`catalog/custom_sources.json` and are followed at once. They have `custom: true` and are listed in
`added_sources` in `settings.json`.

## Following

`sources.enabled` in `settings.json` lists the sources you follow. Only these are fetched. The All tab shows all
of them. A topic shows the ones picked for it.

Settings › Sources lists the ones you follow. A search word, a medium or a field looks through every source in
your languages.

## Fetching

`app/fetch.py` runs a loop in the server process.

- Every minute it fetches the followed sources that are due.
- A fetch is a conditional GET (ETag, Last-Modified). An unchanged feed costs one small request.
- Requests to the same host are spaced out.
- A failed fetch is stored in `feeds.error`. The other feeds go on.
- The same link from two sources is stored once per source and shown as one story ("also on").
