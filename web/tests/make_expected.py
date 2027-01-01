"""Writes expected.json: made-up stories, ratings and vectors, and what the Python ranking and topics make of them.
rank.test.ts holds the TypeScript versions to it. Run from the repo root after changing app/rank.py or app/topics.py:

    uv run python web/tests/make_expected.py
"""

import json
import sys
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[2]))
from app import rank as ranking  # noqa: E402
from app import topics  # noqa: E402
from app.models import Article, Event  # noqa: E402
from app.search import search  # noqa: E402
from app.sources import BY_ID, MEDIA, SOURCES  # noqa: E402

NOW = datetime(2026, 12, 27, 12, tzinfo=UTC)
rng = np.random.default_rng(7)


class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW


def unit(rows: np.ndarray) -> np.ndarray:
    return rows / np.linalg.norm(rows, axis=-1, keepdims=True)


def rounded(vectors: np.ndarray) -> np.ndarray:
    return np.round(vectors, 5).astype(np.float32)


ids = ["hn", "lobsters", "quanta", "simonw", "arxiv-cs.lg", "bbc-tech"]
stories = []
for i in range(80):
    source, counted = ids[int(rng.integers(len(ids)))], rng.random() < 0.6
    stories.append(
        Article(
            id=f"s{i}",
            key=f"s{i}",
            title="",
            url="",
            source=source,
            source_id=source,
            published_at=NOW - timedelta(minutes=int(rng.integers(0, 14 * 1440))),
            score=int(rng.integers(0, 500)) if counted else None,
            comments=int(rng.integers(0, 200)) if counted else None,
        )
    )
vectors = {a.key: v for a, v in zip(stories, rounded(unit(rng.normal(size=(80, 16))))) if a.key != "s5"}
rolls = {a.key: round(float(r), 6) for a, r in zip(stories, rng.random(80))}
kinds = ["click", "seed", "hide", "seed", "hide", "click", "unseed", "unhide"]
# Hides go to odd stories, the rest to even ones: a story both opened and hidden ties with itself in the vote, and
# numpy breaks such a tie either way.
events = [
    Event(kind, f"s{2 * int(rng.integers(0, 20)) + (kind in ('hide', 'unhide'))}", NOW - timedelta(minutes=60 - i))
    for i, kind in enumerate(kinds[i % 8] for i in range(30))
]
topic = rounded(unit(rng.normal(size=16)))
other = rounded(unit(np.random.default_rng(8).normal(size=16)))  # a second phrase
weights = {"like": 0.7, "hidden": 0.4, "fresh": 0.5, "popular": 0.3, "random": 0.5}
shown, left = stories[:70], {a.key: a for a in stories[70:]}
rated = {e.key: a for e in events for a in stories if a.key == e.key} | left

with (
    patch.object(ranking, "datetime", Clock),
    patch.object(ranking, "chance", lambda a: np.array([rolls[x.key] for x in a])),
):
    rank = {
        name: [a.key for a in ranking.rank(shown, events, {"ranking": weights}, vectors, "recommended", rated, t)]
        for name, t in (("all", []), ("topic", [topic]), ("phrases", [topic, other]))
    }

closeness = [round(float(c), 4) for c in rng.uniform(0.55, 0.85, len(SOURCES))]
fields = rounded(unit(rng.normal(size=(9, 16)) + 0.8))
ring = topics.field_ring(fields)

# Titles and summaries of made-up words, some of them rare, and stories close to what's asked.
words = ["rust", "rusty", "quantum", "café", "ai", "air", "model", "models", "privacy", "the", "of", "battery"]
odds = np.array([2, 1, 1, 1, 6, 2, 5, 3, 2, 12, 12, 1]) / 48
told = [
    replace(a, title=" ".join(rng.choice(words, 4, p=odds)), summary=" ".join(rng.choice(words, 6, p=odds)))
    for a in stories
]
asked = rounded(unit(vectors["s1"] + vectors["s2"]))
searches = {
    text: {
        "words": [a.key for a in search(text, told, vectors, None)],
        "both": [a.key for a in search(text, told, vectors, asked)],
    }
    for text in ("rust", "Cafe of the quantum", "ai", "mod", "nothing like it")
}


def as_json(a: Article) -> dict:
    return {
        "key": a.key,
        "sourceId": a.source_id,
        "medium": BY_ID[a.source_id].medium,
        "publishedAt": int(a.published_at.timestamp() * 1000),
        "score": a.score,
        "comments": a.comments,
    }


(Path(__file__).parent / "expected.json").write_text(
    json.dumps(
        {
            "now": int(NOW.timestamp() * 1000),
            "halfLifeDays": {m: v["half_life_days"] for m, v in MEDIA.items()},
            "weights": weights,
            "stories": [as_json(a) for a in shown],
            "rated": [as_json(a) for a in rated.values()],
            "events": [{"type": e.type, "key": e.key, "at": int(e.at.timestamp() * 1000)} for e in events],
            "vectors": {k: v.tolist() for k, v in vectors.items()},
            "rolls": rolls,
            "topic": topic.tolist(),
            "other": other.tolist(),
            "rank": rank,
            "told": [as_json(a) | {"title": a.title, "summary": a.summary, "source": a.source} for a in told],
            "asked": asked.tolist(),
            "searches": searches,
            "tags": [list(s.tags) for s in SOURCES],
            "closeness": closeness,
            "related": [int(i) for i in topics.related(np.array(closeness), SOURCES)],
            "fields": fields.tolist(),
            "ring": ring.tolist(),
            "placed": topics.place(topic[None], fields, ring)[0].tolist(),
        }
    )
    + "\n"
)
