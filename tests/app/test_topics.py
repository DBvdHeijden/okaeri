import asyncio

import numpy as np
import pytest

from app import settings, topics
from app.embed import about_document, source_document, stored_vectors, text_key, topic_document
from app.sources import BY_ID, SOURCES, TOPICS
from tests.conftest import embed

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
    settings.set_languages(["en"])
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
    assert topics.related(np.array([0.60, 0.5, 0.5, 0.66, 0.5]), sources) == []  # nothing reaches MIN_MATCH
    assert topics.related(np.array([0.95, 0.90, 0.2, 0.87, 0.2]), sources) == [0, 1]  # hn: too far below the best


def test_sources_about_looks_among_the_sources_you_can_read(catalog):
    assert topics.sources_about(np.array(SPACE, np.float32)) == ["universetoday", "arxiv-astro-ph"]
    assert topics.sources_about(np.array(CODE, np.float32)) == ["jvns", "rust-blog"]
    settings.set_languages(["nl"])
    assert topics.sources_about(np.array(SPACE, np.float32)) == ["nos"]


def test_sources_about_without_vectors_finds_nothing(store):
    assert topics.sources_about(np.array(SPACE, np.float32)) == []


def test_spoken_sources_and_readable_go_by_your_languages(store):
    settings.set_languages(["nl"])
    assert {s.language for s in topics.spoken_sources()} == {"nl"}
    assert [SOURCES[i] for i in topics.readable()] == topics.spoken_sources()


def test_vector_for_embeds_a_text_once(store, monkeypatch):
    calls = []

    async def fake_embed(texts):
        calls.append(texts)
        return np.array([OTHER], np.float32)

    monkeypatch.setattr(topics.live, "embed", fake_embed)
    first = asyncio.run(topics.vector_for("a new text"))
    again = asyncio.run(topics.vector_for("a new text"))
    assert first.tolist() == again.tolist() == OTHER and calls == [["a new text"]]
    assert key("a new text") in stored_vectors(store)


def test_follow_interests_waits_for_every_vector(catalog):
    settings.set_about(["black holes", "not embedded yet"], [])
    before = settings.enabled_sources()
    assert not topics.follow_interests() and settings.enabled_sources() == before


def test_follow_interests_makes_a_tab_per_interest_and_follows_their_sources(catalog):
    settings.set_about(["black holes", "compilers", "knitting"], ["rust-blog"])  # one clicked away on the map
    settings.add_sources(["quanta"])  # a feed you added yourself stays
    assert topics.follow_interests()
    _, space, code, knitting, _ = settings.all_tabs()
    assert space["sources"] == ("universetoday", "arxiv-astro-ph") and not space["unmatched"]
    assert code["sources"] == ("jvns",)
    assert knitting["sources"] == () and knitting["unmatched"]  # nothing covers it: it still gets its tab
    # Their sources, the best source in no field (hn), and your own. Not the starter sources.
    assert settings.enabled_sources() == ["universetoday", "arxiv-astro-ph", "jvns", "hn", "quanta"]


def test_follow_interests_with_nothing_embedded_keeps_your_sources(store):
    embed(store, {key(about_document("black holes")): SPACE})
    settings.set_about(["black holes"], [])
    before = settings.enabled_sources()
    assert topics.follow_interests() and settings.enabled_sources() == before
    assert settings.all_tabs()[1]["unmatched"]


def test_about_scores_has_a_score_per_interest(catalog):
    settings.set_about(["black holes", "compilers", "not embedded yet"], [])
    scores = topics.about_scores({"a": source_document(BY_ID["jvns"]), "b": "no vector for this"})
    assert scores.keys() == {"a"} and scores["a"].tolist() == [0, 1]
    settings.set_about([], [])
    assert topics.about_scores({"a": source_document(BY_ID["jvns"])}) == {}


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


def test_the_map_is_ready_once_the_whole_catalog_has_vectors(store, monkeypatch):
    monkeypatch.setattr(topics, "about_map", {})
    assert asyncio.run(topics.make_about_map()) is None
    texts = [topic_document(t) for t in sorted(TOPICS)] + [source_document(s) for s in SOURCES]
    rows = np.random.default_rng(1).normal(size=(len(texts), 4))
    embed(store, {key(t): row for t, row in zip(texts, rows.tolist())})
    made = asyncio.run(topics.make_about_map())
    assert made["topics"] == sorted(TOPICS) and made["ring"].shape == (len(TOPICS), 2)
    assert made["source_vectors"].shape == (len(SOURCES), 4) and made["sources"][0]["id"] == SOURCES[0].id
    assert asyncio.run(topics.make_about_map()) is made  # made once


def test_a_topic_can_look_among_some_kinds_of_source_only(catalog):
    space = np.array(SPACE, np.float32)
    assert topics.sources_about(space, ["paper"]) == ["arxiv-astro-ph"]  # the closest paper, not the closest source
    assert topics.sources_about(space, ["blog"]) == []  # no blog is about space
    assert {s.medium for s in topics.spoken_sources(["news", "forum"])} == {"news", "forum"}
    assert {SOURCES[i].medium for i in topics.readable(["paper"])} == {"paper"}
    assert topics.related(np.array([]), []) == []


def test_follow_interests_keeps_to_the_kinds_you_left_ticked(catalog):
    settings.set_about(["black holes", "compilers"], [], ["paper", "blog", "zine"])
    assert settings.about_media() == ["paper", "blog"]
    assert topics.follow_interests()
    _, space, code, _ = settings.all_tabs()
    assert space["sources"] == ("arxiv-astro-ph",) and code["sources"] == ("jvns", "rust-blog")
    assert "hn" not in settings.enabled_sources()  # a forum
