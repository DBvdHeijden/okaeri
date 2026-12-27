"""Fetch every source of the catalog and write its stories to a folder, one JSON file per source. The browser version
reads those files, because most sites don't let a web page read their feed.

    uv run scripts/publish_stories.py web/public/stories

OKAERI_DB keeps the feeds' state between runs, so an unchanged feed costs one small request.
"""

import json
import sqlite3
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
import asyncio  # noqa: E402

from app.fetch import PER_SOURCE_LIMIT, refresh  # noqa: E402
from app.sources import MEDIA, SOURCES  # noqa: E402
from app.store import default_path, open_store  # noqa: E402

COLUMNS = ("key", "url", "title", "summary", "discussionUrl", "publishedAt", "score", "comments")

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
store = open_store(default_path())
sources = [s for s in SOURCES if not s.custom]
asyncio.run(refresh(store, store.due(sources)))

with sqlite3.connect(store.path) as db:
    for source in sources:
        since = datetime.now(UTC) - timedelta(days=MEDIA[source.medium]["max_age_days"])
        rows = db.execute(
            """
            SELECT key, url, title, summary, discussion_url, published_at, score, comments FROM items
            WHERE source_id = ? AND published_at >= ? ORDER BY published_at DESC LIMIT ?
            """,
            (source.id, since.isoformat(), PER_SOURCE_LIMIT),
        ).fetchall()
        stories = [dict(zip(COLUMNS, row, strict=True)) for row in rows]
        for story in stories:
            story["publishedAt"] = int(datetime.fromisoformat(story["publishedAt"]).timestamp() * 1000)
        (out / f"{source.id}.json").write_text(json.dumps(stories, ensure_ascii=False), encoding="utf-8")
    failed = db.execute("SELECT source_id, error FROM feeds WHERE error IS NOT NULL").fetchall()

print(f"{len(sources) - len(failed)} of {len(sources)} sources fetched")
for source_id, error in failed:
    print(f"  {source_id}: {error}", file=sys.stderr)
