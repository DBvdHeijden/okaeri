"""Ranking seam. Every list of stories shown goes through rank(). docs/ranking.md explains the score."""

import hashlib
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, date, datetime

import numpy as np

from app.models import Article, Event
from app.sources import MEDIA, medium_of


def switched_on(events: Sequence[Event], on: str, off: str) -> dict[str, datetime]:
    """Stories whose latest on/off event is `on` (liked: seed/unseed, hidden: hide/unhide), with when."""
    state = {}
    for e in events:  # events come oldest first
        if e.type == on:
            state[e.key] = e.at
        elif e.type == off:
            state.pop(e.key, None)
    return state


def rank(
    articles: Sequence[Article],
    events: Sequence[Event],
    settings: dict,
    vectors: dict[str, np.ndarray] | None = None,
    sort: str = "latest",
    rated: dict[str, Article] | None = None,
    phrases: Sequence[np.ndarray] = (),
) -> list[Article]:
    """`rated`: the stories you opened, liked or hid, which may have left `articles` (store.stories() has them).
    `phrases`: the vectors of what a topic is about, which Recommended goes by until you've rated stories in it."""
    hidden = switched_on(events, "hide", "unhide")
    newest = sorted((a for a in articles if a.key not in hidden), key=lambda a: a.published_at, reverse=True)
    if sort == "latest":
        return newest
    vectors, rated = vectors or {}, (rated or {}) | {a.key: a for a in articles}
    liked = {e.key for e in events if e.type == "click"} | switched_on(events, "seed", "unseed").keys()
    w = {name: weight(dial) for name, dial in settings["ranking"].items()}
    like = vote(newest, [k for k in liked if k in vectors], [k for k in hidden if k in vectors], vectors, w["hidden"])
    if len(phrases):
        # A topic starts from what it's about; each story you rate hands some of that over to the vote.
        trust = (n := len(liked | hidden.keys())) / (n + HALF_TRUST_AT)
        like = (1 - trust) * about(newest, vectors, phrases) + trust * like
    source = affinity(newest, [rated[k] for k in liked if k in rated], [rated[k] for k in hidden if k in rated])
    like = (1 - SOURCE) * like + SOURCE * source
    wanted = w["like"] * like + w["popular"] * popularity(newest) + CHANCE * w["random"] * chance(newest)
    # Fresh 0.5 fades a story by half every half-life of its medium; 1 eight times as fast, 0 not at all.
    score = spread(newest, wanted * freshness(newest) ** (2 * w["fresh"]))
    return [newest[i] for i in np.argsort(-score, kind="stable")]  # stable: equal scores stay newest first


def weight(dial: float) -> float:
    """What a dial counts for: 0 at 0, 0.5 in the middle and 4 at 1. In a straight line from 0 to 1, moving a dial
    changed only 2 or 3 of the 20 stories at the top."""
    return (2 * dial) ** 3 / 2


# Chance only breaks near-ties: with both dials in the middle it counts a fifth of what Like does. Spread over 0..1
# like the other signals, it used to decide much of the top of the page by itself.
CHANCE = 0.2

# How much less a source's second story counts than its first, its third than its second, and so on.
SPREAD = 0.25

# How much of Like is how stories from the same source went, rather than the stories most like it. Some tastes
# are about form (essays, papers) more than topic, and embeddings mostly see topic.
SOURCE = 0.25

# The rated stories that vote on each story. Few enough that they're about the same thing.
NEIGHBOURS = 5

# What's added to both sides of a vote: one faint neighbour shouldn't decide everything.
DOUBT = 0.3

# Ratings in a topic before they count as much as what the topic is about.
HALF_TRUST_AT = 5


def percentile(values: np.ndarray) -> np.ndarray:
    """Each value's place among the others, 0 (lowest) to 1 (highest); ties share the middle of their places."""
    if len(values) < 2:
        return np.full(len(values), 0.5)
    ordered = np.sort(values)
    places = np.searchsorted(ordered, values, "left") + np.searchsorted(ordered, values, "right") - 1
    return places / 2 / (len(values) - 1)


def vote(
    articles: list[Article], liked: list[str], hidden: list[str], vectors: dict[str, np.ndarray], hide_weight: float
) -> np.ndarray:
    """The share of its NEIGHBOURS nearest rated stories you liked rather than hid, closer ones counting more. At a
    hide_weight of 0.5 a hide counts as much as a like. With nothing rated near it, or no vector yet, a story is a
    neutral 0.5."""
    out = np.full(len(articles), 0.5)
    keys = liked + hidden
    embedded = [i for i, a in enumerate(articles) if a.key in vectors]
    if not keys or not embedded:
        return out
    sims = np.array([vectors[articles[i].key] for i in embedded]) @ np.array([vectors[k] for k in keys]).T
    own = np.array([[articles[i].key == k for k in keys] for i in embedded])  # a story doesn't vote on itself
    closeness = np.where(own, 0, closer_than_usual(np.ma.array(sims, mask=own)))
    top = np.argsort(-np.where(own, -np.inf, sims), axis=1, kind="stable")[:, :NEIGHBOURS]
    counts = np.take_along_axis(closeness, top, axis=1)
    is_liked = top < len(liked)
    ups, downs = (counts * is_liked).sum(axis=1), (counts * ~is_liked).sum(axis=1)
    out[embedded] = (ups + DOUBT) / (ups + 2 * hide_weight * downs + 2 * DOUBT)
    return out


def closer_than_usual(sims: np.ma.MaskedArray) -> np.ndarray:
    """How much each rated story (a column) counts for each story (a row): 0 up to one standard deviation closer than
    stories usually are to it, 1 from three. Some stories are close to everything, so the cosine alone says little."""
    spread_out = np.ma.maximum(sims.std(axis=0), 1e-6)
    return np.clip(((sims - sims.mean(axis=0)) / spread_out - 1) / 2, 0, 1).filled(0)


def about(articles: list[Article], vectors: dict[str, np.ndarray], phrases: Sequence[np.ndarray]) -> np.ndarray:
    """How close each story is to what its topic is about, as its place among the topic's stories: 0 the furthest, 1
    the closest. It goes by the phrase a story fits best. Places are taken per phrase first, because some phrases are
    close to everything. A story with no vector yet is a neutral 0.5."""
    out = np.full(len(articles), 0.5)
    embedded = [i for i, a in enumerate(articles) if a.key in vectors]
    if embedded:
        stories = np.array([vectors[articles[i].key] for i in embedded])
        out[embedded] = percentile(np.max([percentile(stories @ phrase) for phrase in phrases], axis=0))
    return out


def affinity(articles: list[Article], liked: list[Article], hidden: list[Article]) -> np.ndarray:
    """How often you liked rather than hid stories from each story's source, leaning on how its medium went while
    the source has few ratings, and on a neutral 0.5 while the medium has few too."""
    prior = 3  # ratings before the source counts as much as its medium
    ups, downs = Counter(a.source_id for a in liked), Counter(a.source_id for a in hidden)
    medium_ups, medium_downs = Counter(map(medium_of, liked)), Counter(map(medium_of, hidden))
    out = []
    for a in articles:
        m = medium_of(a)
        medium = (medium_ups[m] + prior * 0.5) / (medium_ups[m] + medium_downs[m] + prior)
        out.append((ups[a.source_id] + prior * medium) / (ups[a.source_id] + downs[a.source_id] + prior))
    return np.array(out)


def freshness(articles: list[Article]) -> np.ndarray:
    """1 when just published, halving every half-life of the story's medium: news fades faster than blogs.
    By real age rather than as a share of the time on the homepage, which kept a two-week-old blog post fresh."""
    now = datetime.now(UTC)
    half_lives = np.array(
        [(now - a.published_at).total_seconds() / 86400 / MEDIA[medium_of(a)]["half_life_days"] for a in articles]
    )
    return 0.5 ** np.clip(half_lives, 0, None)


def chance(articles: list[Article]) -> np.ndarray:
    """A roll of the dice per story, the same all day: so you don't get stuck in what you already like,
    and a reload doesn't reshuffle the page."""
    day = date.today().isoformat()
    rolls = [hashlib.blake2b(f"{day}:{a.key}".encode(), digest_size=8).digest() for a in articles]
    return np.array([int.from_bytes(r) / 2**64 for r in rolls])


def popularity(articles: list[Article]) -> np.ndarray:
    """Points and comments as a percentile within the story's own source, since 300 points on Hacker News
    and 30 on Lobsters mean about the same. Stories without counts stay neutral at 0.5."""
    out = np.full(len(articles), 0.5)
    by_source: dict[str, list[int]] = {}
    for i, a in enumerate(articles):
        if a.score is not None or a.comments is not None:
            by_source.setdefault(a.source_id, []).append(i)
    for idx in by_source.values():
        out[idx] = percentile(
            np.array([np.log1p(articles[i].score or 0) + np.log1p(articles[i].comments or 0) for i in idx])
        )
    return out


def spread(articles: list[Article], score: np.ndarray) -> np.ndarray:
    """Each next story of a source counts less than the one before it, best first. Only a few sources have points, and
    until you've rated stories the popular ones of those would fill the top by themselves."""
    out, above = score.copy(), Counter()
    for i in np.argsort(-score, kind="stable"):
        source = articles[i].source_id
        out[i] /= 1 + SPREAD * above[source]
        above[source] += 1
    return out
