import asyncio

import numpy as np
import pytest

from app import settings, topics
from app.embed import about_document, source_document, stored_vectors, text_key, topic_document
from app.sources import BY_ID, TOPICS
from tests.conftest import embed, set_topics, topic

SPACE, CODE, OTHER = [1, 0, 0], [0, 1, 0], [0, 0, 1]


def key(text: str) -> str:
    return text_key(text)


def source_key(id: str) -> str:
    return key(source_document(BY_ID[id]))


def mix(a: list[float], b: list[float], share: float) -> list[float]:
    """A unit vector at `share` closeness to a, the rest toward b."""
    return (share * np.array(a) + np.sqrt(1 - share**2) * np.array(b)).tolist()


@pytest.fixture
def catalog(store):
    """A few sources with made-up vectors: two about space, two about code, one about neither."""
    settings.change(languages=["en"])
    embed(
        store,
        {
            source_key("universetoday"): SPACE,
            source_key("arxiv-astro-ph"): mix(SPACE, OTHER, 0.95),
            source_key("jvns"): CODE,
            source_key("rust-blog"): mix(CODE, OTHER, 0.97),
            source_key("hn"): mix(SPACE, CODE, 0.7),  # a forum, in no field: a bit of everything
            source_key("nos"): SPACE,  # Dutch: not offered while you read English only
            key(about_document("black holes")): SPACE,
            key(about_document("compilers")): CODE,
            key(about_document("knitting")): OTHER,
            key(topic_document("space")): SPACE,
            key(topic_document("software")): CODE,
        },
    )
    return store


def test_related_keeps_the_close_ones_in_the_fields_of_the_closest():
    sources = [BY_ID[i] for i in ("universetoday", "arxiv-astro-ph", "jvns", "hn", "quanta")]
    #                     space          space+physics  software  no field  science (not close enough)
    closeness = np.array([0.80, 0.78, 0.76, 0.75, 0.70])
    assert topics.related(closeness, sources) == [0, 1, 3]  # jvns is close, but in another field
    assert topics.related(np.array([0.60, 0.5, 0.5, 0.64, 0.5]), sources) == []  # nothing reaches MIN_MATCH
    assert topics.related(np.array([0.95, 0.90, 0.2, 0.85, 0.2]), sources) == [0, 1]  # hn: too far below the best


def test_sources_about_looks_among_the_sources_you_can_read(catalog):
    assert list(topics.sources_about(np.array(SPACE, np.float32))) == ["universetoday", "arxiv-astro-ph"]
    assert topics.sources_about(np.array(CODE, np.float32)) == pytest.approx({"jvns": 1, "rust-blog": 0.97})
    settings.change(languages=["nl"])
    assert list(topics.sources_about(np.array(SPACE, np.float32))) == ["nos"]


def test_sources_about_without_vectors_finds_nothing(store):
    assert topics.sources_about(np.array(SPACE, np.float32)) == {}


def test_vectors_for_embeds_a_phrase_once(store, monkeypatch):
    calls = []

    async def fake_embed(texts):
        calls.append(texts)
        return np.array([OTHER] * len(texts), np.float32)

    monkeypatch.setattr(topics.live, "embed", fake_embed)
    (first,) = asyncio.run(topics.vectors_for(["new words"]))
    again = asyncio.run(topics.vectors_for(["new words", "more", "new words"]))
    assert first.tolist() == again[0].tolist() == OTHER and len(again) == 3
    assert calls == [[about_document("new words")], [about_document("more")]]
    assert key(about_document("more")) in stored_vectors(store)


def model(monkeypatch, meaning: dict[str, list[float]]) -> None:
    async def fake_embed(texts):
        return np.array([meaning[t.removeprefix("task: search result | query: ")] for t in texts], np.float32)

    monkeypatch.setattr(topics.live, "embed", fake_embed)


@pytest.fixture
def fields(catalog):
    """Every field a vector, as the catalog ships them."""
    known = stored_vectors(catalog)
    embed(catalog, {k: [0, 0, -1] for t in TOPICS if (k := key(topic_document(t))) not in known})
    return catalog


def test_topics_that_waited_for_the_model_get_their_sources(fields, monkeypatch):
    model(monkeypatch, {"stars": SPACE, "wool": OTHER, "Go": CODE})
    set_topics(topic("Space", about=["stars", " stars "]), topic("Go"), topic("Wool", about=["wool"]))
    assert [t["name"] for t in topics.waiting()] == ["Space", "Go", "Wool"]
    assert asyncio.run(topics.find_sources())
    _, space, go, wool, _ = settings.load()["topics"]
    assert space["sources"] == ["universetoday", "arxiv-astro-ph"] and go["sources"] == ["jvns", "rust-blog"]
    assert wool["sources"] == []  # nothing covers it
    # The starter sources make way for the topics' own, and the best source in no field.
    assert set(settings.following()) == {"universetoday", "arxiv-astro-ph", "jvns", "rust-blog", "hn"}
    assert topics.waiting() == [] and not asyncio.run(topics.find_sources())


def test_a_later_topic_comes_on_top_of_what_you_follow(fields, monkeypatch):
    model(monkeypatch, {"stars": SPACE})
    settings.change(following=["quanta"])
    set_topics(topic("Space", about=["stars"]), topic("Mine", ["quanta"]))
    asyncio.run(topics.find_sources())
    assert settings.following() == ["quanta", "universetoday", "arxiv-astro-ph"]
    assert settings.load()["topics"][2]["sources"] == ["quanta"]


def test_field_ring_spreads_the_fields_evenly_round_a_circle():
    vectors = np.random.default_rng(0).normal(size=(6, 8))
    ring = topics.field_ring(vectors)
    assert np.linalg.norm(ring, axis=1) == pytest.approx(np.ones(6))
    angles = np.sort(np.arctan2(ring[:, 1], ring[:, 0]))
    assert np.diff(angles) == pytest.approx(np.full(5, np.pi / 3))


def test_place_goes_toward_the_nearest_field_or_between_two():
    fields = np.eye(3)
    ring = np.array([[1.0, 0], [-1.0, 0], [0, 1.0]])
    one, between = topics.place(np.array([[1.0, 0, 0], [0.7, 0.7, 0]]), fields, ring)
    assert one == pytest.approx([topics.RING_PULL, 0], abs=1e-6)
    assert between == pytest.approx([0, 0], abs=1e-6)  # as near to one as to the opposite other


def test_a_phrase_lands_near_the_field_its_about(fields):
    x, y = topics.on_the_map(np.array(SPACE, np.float32))
    assert np.hypot(x, y) == pytest.approx(topics.RING_PULL, abs=1e-3)


def test_a_topic_can_look_among_some_kinds_of_source_only(catalog):
    space = np.array(SPACE, np.float32)
    assert list(topics.sources_about(space, ["paper"])) == [
        "arxiv-astro-ph"
    ]  # the closest paper, not the closest source
    assert topics.sources_about(space, ["blog"]) == {}  # no blog is about space
    assert {s.medium for s in topics.spoken_sources(["news", "forum"])} == {"news", "forum"}
    assert topics.related(np.array([]), []) == []
