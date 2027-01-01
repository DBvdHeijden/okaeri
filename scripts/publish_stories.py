"""Fetch every source of the catalog and write its stories to a folder, one JSON file per source. The browser version
reads those files, because most sites don't let a web page read their feed. Each story comes with its vector, so a
browser needs the model only for a reader's own feeds and topics.

    uv run scripts/publish_stories.py web/public/stories

OKAERI_DB keeps the feeds' state between runs, so an unchanged feed costs one small request.
"""

import base64
import json
import sqlite3
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
import asyncio  # noqa: E402

import numpy as np  # noqa: E402

from app.embed import BATCH, MODEL, document, load_embedder, stored_vectors  # noqa: E402
from app.fetch import PER_SOURCE_LIMIT, refresh  # noqa: E402
from app.pages import describe_stories  # noqa: E402
from app.sources import MEDIA, SOURCES  # noqa: E402
from app.store import default_path, open_store  # noqa: E402

COLUMNS = ("key", "url", "title", "summary", "discussionUrl", "publishedAt", "score", "comments")

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
store = open_store(default_path())
sources = [s for s in SOURCES if not s.custom]
asyncio.run(refresh(store, store.due(sources)))
asyncio.run(describe_stories(store, {s.id: s for s in sources}))


def embed_new() -> None:
    by_id = {s.id: s for s in sources}
    done = store.embedded_keys(MODEL)
    new = sorted((a for a in store.articles(by_id) if a.key not in done), key=lambda a: len(document(a)))
    if not new:
        return
    embed = load_embedder()
    for start in range(0, len(new), BATCH):
        batch = new[start : start + BATCH]
        vectors = embed([document(a) for a in batch])
        store.save_embeddings(MODEL, [(a.key, v.tobytes()) for a, v in zip(batch, vectors)])
    print(f"{len(new)} stories embedded")


def packed(vector: np.ndarray) -> str:  # as in catalog/vectors.json: a byte per number
    return base64.b64encode(np.round(vector / np.abs(vector).max() * 127).astype(np.int8).tobytes()).decode()


embed_new()
vectors = stored_vectors(store)
with sqlite3.connect(store.path) as db:
    for source in sources:
        since = datetime.now(UTC) - timedelta(days=MEDIA[source.medium]["max_age_days"])
        rows = db.execute(
            """
            SELECT key, url, title, (SELECT max(summary) FROM items AS same WHERE same.key = items.key), discussion_url,
                   published_at, score, comments FROM items
            WHERE source_id = ? AND published_at >= ? ORDER BY published_at DESC LIMIT ?
            """,
            (source.id, since.isoformat(), PER_SOURCE_LIMIT),
        ).fetchall()
        stories = [dict(zip(COLUMNS, row, strict=True)) for row in rows]
        for story in stories:
            if story["key"] in vectors:
                story["vector"] = packed(vectors[story["key"]])
            story["publishedAt"] = int(datetime.fromisoformat(story["publishedAt"]).timestamp() * 1000)
        new = out / f"{source.id}.json.new"  # renamed once complete, so a reader never gets half a file
        new.write_text(json.dumps(stories, ensure_ascii=False), encoding="utf-8")
        new.replace(out / f"{source.id}.json")
    failed = db.execute("SELECT source_id, error FROM feeds WHERE error IS NOT NULL").fetchall()

print(f"{len(sources) - len(failed)} of {len(sources)} sources fetched")
for source_id, error in failed:
    print(f"  {source_id}: {error}", file=sys.stderr)
