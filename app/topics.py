"""Topics: the sources a few words are about, the tabs made from them, and the welcome popup's map.
docs/topics.md describes the flow."""

import asyncio
from collections.abc import Collection

import numpy as np

from app import settings
from app.embed import MODEL, LiveEmbedder, about_document, source_document, stored_vectors, text_key, topic_document
from app.models import Source
from app.sources import SOURCES, TOPICS, speaks
from app.store import store

# A source is about a topic when it is at least MIN_MATCH close (unrelated ones mostly score below that), at most
# NEAR_BEST below the closest source, and in a field of the FIELDS_FROM closest sources, or in no field.
MIN_MATCH = 0.65
NEAR_BEST = 0.09
FIELDS_FROM = 2
# The map: the fields sit on a ring of 1. RING_PULL is how far toward them a point goes; TEMPERATURE how sharply
# it goes to its nearest field rather than between several.
RING_PULL = 0.78
TEMPERATURE = 0.015

live = LiveEmbedder()  # embeds what you type in the popup at once, without waiting for the refresh loop


def spoken_sources(media: Collection[str] = ()) -> list[Source]:
    """The sources in your languages; of these media only, if any are given."""
    return [s for s in SOURCES if speaks(s, settings.languages()) and (not media or s.medium in media)]


async def vector_for(text: str) -> np.ndarray:
    """Its vector, embedding (and saving) it if it's not stored yet."""
    if (vector := (await asyncio.to_thread(stored_vectors, store())).get(text_key(text))) is not None:
        return vector
    vector = (await live.embed([text]))[0]
    await asyncio.to_thread(store().save_embeddings, MODEL, [(text_key(text), vector.tobytes())])
    return vector


def related(closeness: np.ndarray, sources: list[Source]) -> list[int]:
    """Indexes into `sources` (closeness has a score for each) of the ones about the interest, closest first."""
    if not len(closeness):
        return []
    floor = max(MIN_MATCH, closeness.max() - NEAR_BEST)
    close = [i for i in np.argsort(-closeness) if closeness[i] >= floor]
    fields = {t for i in close[:FIELDS_FROM] for t in sources[i].tags}
    return [i for i in close if not fields or not sources[i].tags or fields & set(sources[i].tags)]


def sources_about(vector: np.ndarray, media: Collection[str] = ()) -> list[str]:
    """The sources in your languages (and of these media) that are about an interest, closest first."""
    vectors = stored_vectors(store())
    scored = [s for s in spoken_sources(media) if text_key(source_document(s)) in vectors]
    if not scored:
        return []
    return [
        scored[i].id
        for i in related(np.array([vectors[text_key(source_document(s))] @ vector for s in scored]), scored)
    ]


def about_scores(documents: dict[str, str]) -> dict[str, np.ndarray]:
    """For each of `documents` (id -> text): how close it is to each interest you wrote, in order. Empty if you
    wrote none, or none is embedded yet."""
    vectors = stored_vectors(store())
    interests = [vectors[key] for a in settings.about() if (key := text_key(about_document(a))) in vectors]
    if not interests:
        return {}
    return {
        i: np.array([v @ vectors[text_key(d)] for v in interests])
        for i, d in documents.items()
        if text_key(d) in vectors
    }


def follow_interests() -> bool:
    """Your tabs and sources, from what you wrote in the welcome popup. Each interest becomes a tab of the sources
    about it (the ones around it on the map, less any you left out there); one that no source covers closely still
    gets its tab, which says so. On top of those you follow the best source of each field your interests are
    in, so All has more than your tabs. They replace the starter sources.
    False while an interest still waits for its vector: on a new install the model is still downloading."""
    interests = settings.about()
    vectors = stored_vectors(store())
    if any(text_key(about_document(a)) not in vectors for a in interests):
        return False
    # Among every source in your languages, of the kinds you left ticked, as on the map.
    candidates = spoken_sources(settings.about_media())
    scores = about_scores({s.id: source_document(s) for s in candidates})
    # A source added to the catalog since may have no vector yet: it's left for Settings.
    scored = sorted((s for s in candidates if s.id in scores), key=lambda s: scores[s.id].max(), reverse=True)
    dropped = settings.about_dropped()
    by_interest = np.array([scores[s.id] for s in scored]).T if scored else [[]] * len(interests)
    about = [[scored[i].id for i in related(closeness, scored)] if scored else [] for closeness in by_interest]
    about = [[i for i in ids if i not in dropped] for ids in about]
    # The field nearest to each interest that found sources: one that found none shouldn't bring its field's.
    fields = about_scores({t: topic_document(t) for t in TOPICS})
    topics = {max(fields, key=lambda t: fields[t][n]) for n, ids in enumerate(about) if ids and fields}
    best_per_field: dict[str, str] = {}  # "" holds the sources without a field, like Hacker News
    for s in scored:
        if s.id not in dropped and (not s.tags or topics & set(s.tags)):
            best_per_field.setdefault(next((t for t in s.tags if t in topics), ""), s.id)
    picked = [i for ids in about for i in ids] + [*best_per_field.values(), *settings.added_sources()]
    if picked:
        settings.set_enabled_sources(list(dict.fromkeys(picked)))
    tabs = [{"name": a, "sources": ids, "unmatched": not ids} for a, ids in zip(interests, about, strict=True)]
    settings.set_tabs([{"builtin": "all"}, *tabs, {"builtin": "history"}])
    return True


def field_ring(topic_vectors: np.ndarray) -> np.ndarray:
    """The fields evenly around a circle, in the order a flat projection of them (PCA) has them, so related fields sit
    side by side. The projection itself bunches most of them in the middle."""
    centered = topic_vectors - topic_vectors.mean(axis=0)
    xy = centered @ np.linalg.svd(centered, full_matrices=False)[2][:2].T
    angles = np.empty(len(xy))
    angles[np.argsort(np.arctan2(xy[:, 1], xy[:, 0]))] = np.linspace(0, 2 * np.pi, len(xy), endpoint=False)
    return np.column_stack([np.cos(angles), np.sin(angles)])


def place(vectors: np.ndarray, topic_vectors: np.ndarray, ring: np.ndarray) -> np.ndarray:
    """Inside the ring, toward the fields each is nearest to: close to one if it's clearly about it, between several
    if it's about all of them."""
    scores = vectors @ topic_vectors.T
    weights = np.exp((scores - scores.max(axis=1, keepdims=True)) / TEMPERATURE)
    return RING_PULL * (weights / weights.sum(axis=1, keepdims=True)) @ ring


about_map: dict = {}  # made once: the catalog doesn't change while the server runs


async def make_about_map() -> dict | None:
    """None until every topic and source has a stored vector: they ship with the repo, and the refresh loop embeds
    any changed since. Never embedded here, so reloading the page doesn't queue them up again."""
    if about_map:
        return about_map
    topics = sorted(TOPICS)
    texts = [topic_document(t) for t in topics] + [source_document(s) for s in SOURCES]
    stored = await asyncio.to_thread(stored_vectors, store())
    if any(text_key(t) not in stored for t in texts):
        return None
    vectors = np.vstack([stored[text_key(t)] for t in texts])
    topic_vectors, source_vectors = vectors[: len(topics)], vectors[len(topics) :]
    about_map.update(
        topics=topics,
        topic_vectors=topic_vectors,
        ring=field_ring(topic_vectors),
        source_vectors=source_vectors,
        sources=[{"id": s.id, "name": s.name, "description": s.description} for s in SOURCES],
    )
    return about_map


def readable(media: Collection[str] = ()) -> list[int]:
    """The sources (as indexes into SOURCES) in the languages you read, of these media if any are given: the
    only ones the map brings up."""
    return [i for i, s in enumerate(SOURCES) if speaks(s, settings.languages()) and (not media or s.medium in media)]
