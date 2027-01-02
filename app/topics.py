"""Topics: the sources a few words are about, and where they go on the map you make a topic with.
docs/topics.md describes the flow."""

import asyncio
from collections.abc import Collection, Sequence
from uuid import uuid4

import numpy as np

from app import settings
from app.embed import (
    MODEL,
    LiveEmbedder,
    about_document,
    icon_document,
    phrases,
    source_document,
    stored_vectors,
    text_key,
    topic_document,
)
from app.models import Source
from app.sources import BY_ID, ICONS, SOURCES, TAG_DESCRIPTIONS, TOPICS, speaks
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
MIN_ICON = 0.23  # further off, an icon says something else than the topic: measured on 145 made-up topics

live = LiveEmbedder()  # embeds what you type at once, without waiting for the refresh loop


def spoken_sources(media: Collection[str] = ()) -> list[Source]:
    """The sources in your languages and the ones you added; of these media only, if any are given."""
    languages = settings.load()["languages"]
    return [s for s in SOURCES if (s.custom or speaks(s, languages)) and (not media or s.medium in media)]


async def vectors_for(about: Sequence[str]) -> list[np.ndarray]:
    """The vectors of what topics are about, embedding (and saving) the ones not stored yet."""
    keys = {text_key(about_document(phrase)): about_document(phrase) for phrase in about}
    stored = await asyncio.to_thread(stored_vectors, store())
    if missing := [key for key in keys if key not in stored]:
        found = await live.embed([keys[key] for key in missing])
        await asyncio.to_thread(store().save_embeddings, MODEL, [(k, v.tobytes()) for k, v in zip(missing, found)])
        stored |= dict(zip(missing, found))
    return [stored[text_key(about_document(phrase))] for phrase in about]


def related(closeness: np.ndarray, sources: list[Source]) -> list[int]:
    """Indexes into `sources` (closeness has a score for each) of the ones about the topic, closest first."""
    if not len(closeness):
        return []
    floor = max(MIN_MATCH, closeness.max() - NEAR_BEST)
    close = [i for i in np.argsort(-closeness) if closeness[i] >= floor]
    fields = {t for i in close[:FIELDS_FROM] for t in sources[i].tags}
    return [i for i in close if not fields or not sources[i].tags or fields & set(sources[i].tags)]


def sources_about(vector: np.ndarray, media: Collection[str] = ()) -> dict[str, float]:
    """The sources in your languages (and of these media) that are about a phrase, closest first, with how close."""
    vectors = stored_vectors(store())
    # One you just added may have no vector yet.
    scored = [s for s in spoken_sources(media) if text_key(source_document(s)) in vectors]
    closeness = np.array([vectors[text_key(source_document(s))] @ vector for s in scored])
    return {scored[i].id: float(closeness[i]) for i in related(closeness, scored)}


def best_per_field(wanted: list[np.ndarray]) -> list[str]:
    """The closest source of each field that phrases (by their vectors) are in, so All has more than the topics' own
    sources. Not for a single topic: All only shows when it has more than that."""
    vectors = stored_vectors(store())
    near = {max(TAG_DESCRIPTIONS, key=lambda t: vectors[text_key(topic_document(t))] @ v) for v in wanted}
    keys = {s.id: text_key(source_document(s)) for s in spoken_sources()}
    closeness = {id: max(vectors[key] @ v for v in wanted) for id, key in keys.items() if key in vectors}
    found: dict[str, str] = {}  # "" holds the sources without a field, like Hacker News
    for id in sorted(closeness, key=closeness.get, reverse=True):
        tags = BY_ID[id].tags
        if not tags or near & set(tags):
            found.setdefault(next((t for t in tags if t in near), ""), id)
    return list(found.values())


def new_topic(name: str, about: list[str], media: list[str], sources: list[str]) -> dict:
    name = name.strip()[:100]
    return {
        "id": str(uuid4()),  # stays the same when the topic is renamed
        "name": name,
        "about": about,
        "media": media,
        "builtin": None,
        "sources": sources,
        "hidden": False,
        "sort": "recommended",
    }


def waiting() -> list[dict]:
    """The topics added before the model was here: they have no sources, and nobody has looked for them yet."""
    looked = store().embedded_keys(MODEL)
    return [
        t
        for t in settings.load()["topics"]
        if not (t["builtin"] or t["sources"]) and any(text_key(about_document(p)) not in looked for p in phrases(t))
    ]


async def find_sources() -> bool:
    """Gives the topics that wait for them their sources, now that the model is here. False when none did."""
    about = {t["id"]: phrases(t) for t in waiting()}
    if not about:
        return False
    # All at once: a topic whose phrases have vectors no longer waits.
    vectors = dict(zip(texts := list(dict.fromkeys(p for ps in about.values() for p in ps)), await vectors_for(texts)))
    now = settings.load()
    media = {t["id"]: t.get("media", ()) for t in now["topics"]}
    found = {
        id: list(dict.fromkeys(s for p in ps for s in sources_about(vectors[p], media.get(id, ()))))
        for id, ps in about.items()
    }
    picked = [s for sources in found.values() for s in sources]
    follows = now["following"]
    if picked and follows == settings.starters():  # the first topics replace the starter sources
        about = {id: ps for id, ps in about.items() if found[id]}
        follows = best_per_field([vectors[p] for ps in about.values() for p in ps]) if len(about) > 1 else []
    settings.change(
        following=list(dict.fromkeys([*follows, *picked])),
        topics=[t | {"sources": t["sources"] or found.get(t["id"], [])} for t in now["topics"]],
    )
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


def on_the_map(vector: np.ndarray) -> tuple[float, float]:
    stored = stored_vectors(store())
    fields = np.array([stored[text_key(topic_document(t))] for t in sorted(TOPICS)])
    ((x, y),) = place(vector[None], fields, field_ring(fields)).tolist()
    return x, y


async def icon_for(name: str, about: Sequence[str]) -> str | None:
    """The icon closest to a topic, or None when none is close."""
    (vector,) = await vectors_for([f"{name}: {', '.join(about)}".strip()[:300]])
    stored = await asyncio.to_thread(stored_vectors, store())
    icons = np.array([stored[text_key(icon_document(i))] for i in ICONS])
    # Seen from the middle of the icons. Without that a few are fairly close to everything ("Rust" was a bicycle).
    middle = icons.mean(axis=0)
    unit = [v / np.linalg.norm(v) for v in (*(icons - middle), vector - middle)]
    closeness = np.array(unit[:-1]) @ unit[-1]
    return list(ICONS)[closeness.argmax()] if closeness.max() >= MIN_ICON else None
