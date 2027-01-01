"""Search through stories by words and by meaning. docs/ranking.md explains it; web/src/data/engine/search.ts is the same."""

import re
import unicodedata
from collections.abc import Sequence

import numpy as np

from app.models import Article

WHOLE_BELOW = 3  # a shorter word only matches a whole one: "ai" isn't "air"
MIN_SHARE = 0.5  # of what you typed, by how rare each word is
MIN_CLOSE = 0.25  # further off, a story is about something else: measured on 1,368 stories
RANK_OFFSET = 60  # the usual one for reciprocal rank fusion


def search(
    text: str, articles: Sequence[Article], vectors: dict[str, np.ndarray], meaning: np.ndarray | None
) -> list[Article]:
    """Best first. `meaning` is the vector of `text`, or None without the model: then it goes by words alone."""
    newest = sorted(articles, key=lambda a: a.published_at, reverse=True)
    score = np.zeros(len(newest))
    for found in (by_words(text, newest), by_meaning(newest, vectors, meaning)):
        for place, i in enumerate(found, 1):
            score[i] += 1 / (RANK_OFFSET + place)
    return [newest[i] for i in np.argsort(-score, kind="stable") if score[i]]


def words_of(text: str) -> set[str]:
    plain = "".join(c for c in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(c))
    return set(re.findall(r"[^\W_]+", plain))


def match(word: str, among: set[str]) -> float:
    if word in among:
        return 1
    return 0.5 if len(word) >= WHOLE_BELOW and any(w.startswith(word) for w in among) else 0


def by_words(text: str, articles: Sequence[Article]) -> list[int]:
    """Indexes of the stories with enough of the words, best first. A rare word counts more, and so does the title."""
    asked = sorted(words_of(text))
    titles = [words_of(a.title) for a in articles]
    rest = [words_of(f"{a.source} {a.summary}") for a in articles]
    hits = np.array([[max(2 * match(w, t), match(w, r)) for w in asked] for t, r in zip(titles, rest)])
    if not hits.size:
        return []
    having = (hits > 0).sum(axis=0)
    rarity = np.where(having > 0, np.log(1 + len(articles) / np.maximum(having, 1)), 0)
    enough = (hits > 0) @ rarity >= MIN_SHARE * rarity.sum()
    score = np.where(enough, hits @ rarity, 0).round(6)  # rounded, so equal stories stay newest first
    return [int(i) for i in np.argsort(-score, kind="stable") if score[i] > 0]


def by_meaning(articles: Sequence[Article], vectors: dict[str, np.ndarray], meaning: np.ndarray | None) -> list[int]:
    """Indexes of the stories about the same thing, closest first."""
    embedded = [i for i, a in enumerate(articles) if a.key in vectors]
    if meaning is None or not embedded:
        return []
    stories = np.array([vectors[articles[i].key] for i in embedded])
    # Seen from the middle of the stories. Without that a few are fairly close to everything you type.
    middle = stories.mean(axis=0)
    stories, asked = stories - middle, meaning - middle
    lengths = np.linalg.norm(stories, axis=1) * np.linalg.norm(asked)
    close = np.divide(stories @ asked, lengths, out=np.zeros(len(embedded)), where=lengths > 0)
    return [embedded[i] for i in np.argsort(-close, kind="stable") if close[i] >= MIN_CLOSE]
