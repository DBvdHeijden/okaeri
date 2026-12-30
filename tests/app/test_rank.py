from datetime import UTC, datetime, timedelta

import numpy as np
import pytest

from app import rank as ranking
from app.models import Event
from app.rank import about, affinity, chance, explain, freshness, percentile, popularity, rank, switched_on, vote
from tests.conftest import article

NOW = datetime.now(UTC)
EVEN = {"ranking": {"like": 1, "hidden": 0.5, "fresh": 0, "popular": 0, "random": 0}}  # only Like counts


def event(type: str, key: str, minutes_ago: float = 0) -> Event:
    return Event(type, key, NOW - timedelta(minutes=minutes_ago))


def vec(*v: float) -> np.ndarray:
    return np.array(v, np.float32)


def test_switched_on_goes_by_the_latest_event():
    events = [event("seed", "a", 3), event("seed", "b", 2), event("unseed", "a", 1), event("hide", "c")]
    assert switched_on(events, "seed", "unseed").keys() == {"b"}
    assert switched_on(events, "hide", "unhide").keys() == {"c"}


def test_latest_is_newest_first_without_the_hidden():
    stories = [article("old", hours_ago=5), article("new", hours_ago=1), article("gone", hours_ago=2)]
    assert [a.key for a in rank(stories, [event("hide", "gone")], EVEN)] == ["new", "old"]
    assert [a.key for a in rank(stories, [event("hide", "gone"), event("unhide", "gone")], EVEN)][1] == "gone"


def test_percentile():
    assert percentile(np.array([10, 30, 20])).tolist() == [0, 1, 0.5]
    assert percentile(np.array([5, 5, 9])).tolist() == [0.25, 0.25, 1]  # ties share the middle of their places
    assert percentile(np.array([7])).tolist() == [0.5]
    assert percentile(np.array([])).tolist() == []


def test_vote_follows_the_rated_stories_nearby():
    vectors = {"liked": vec(1, 0), "hidden": vec(0, 1), "near-liked": vec(0.9, 0.1), "plain": vec(0.5, 0.5)}
    stories = [article("near-liked"), article("no-vector")]
    out, nearest = vote(stories, ["liked"], ["hidden"], vectors, 0.5)
    assert out.tolist() == [0.5, 0.5] and nearest == ["liked", None]  # one like, one hide, both among its five
    out, _ = vote(stories, ["liked"], [], vectors, 0.5)
    assert out[0] == pytest.approx(2 / 3) and out[1] == 0.5
    out, _ = vote(stories, [], ["hidden"], vectors, 1)
    assert out[0] == pytest.approx(1 / 4)
    out, _ = vote(stories, [], ["hidden"], vectors, 0)  # Unlike at 0: a hide doesn't count
    assert out[0] == 0.5


def test_vote_is_neutral_with_nothing_rated_and_never_counts_a_story_for_itself():
    vectors = {"a": vec(1, 0), "b": vec(0, 1)}
    assert vote([article("a")], [], [], vectors, 0.5) == pytest.approx((np.array([0.5]), [None]))
    out, nearest = vote([article("a")], ["a"], [], vectors, 0.5)
    assert out.tolist() == [0.5] and nearest == [None]


def test_vote_counts_only_the_nearest_few():
    liked = {f"l{i}": vec(1, 0) for i in range(ranking.NEIGHBOURS)}
    hidden = {f"h{i}": vec(0, 1) for i in range(20)}  # far away, however many
    out, _ = vote([article("s")], list(liked), list(hidden), {**liked, **hidden, "s": vec(1, 0)}, 0.5)
    assert out[0] == pytest.approx((ranking.NEIGHBOURS + 1) / (ranking.NEIGHBOURS + 2))


def test_about_is_each_storys_place_by_closeness_to_the_topic():
    vectors = {"close": vec(1, 0), "far": vec(0, 1), "between": vec(0.7, 0.7)}
    stories = [article("far"), article("close"), article("no-vector"), article("between")]
    assert about(stories, vectors, [vec(1, 0)]).tolist() == [0, 1, 0.5, 0.5]
    assert about([article("no-vector")], {}, [vec(1, 0)]).tolist() == [0.5]


def test_about_goes_by_the_phrase_a_story_fits_best():
    vectors = {"one": vec(1, 0, 0), "other": vec(0, 1, 0), "neither": vec(0, 0, 1), "nor": vec(0.1, 0.1, 0.9)}
    one, other, *rest = about([article(k) for k in vectors], vectors, [vec(1, 0, 0), vec(0, 1, 0)])
    assert min(one, other) > max(rest)


def test_affinity_leans_on_the_medium_until_the_source_has_ratings():
    stories = [article("a", "jvns"), article("b", "simonw"), article("c", "hn")]  # two blogs and a forum
    assert affinity(stories, [], []).tolist() == [0.5, 0.5, 0.5]
    liked = [article(f"l{i}", "jvns") for i in range(4)]
    jvns, simonw, hn = affinity(stories, liked, [])
    assert jvns > simonw > hn == 0.5  # the other blog gains from blogs going well
    jvns, simonw, hn = affinity(stories, [], liked)
    assert jvns < simonw < hn == 0.5


def test_freshness_halves_every_half_life_of_the_medium():
    stories = [
        article("now", "jvns", hours_ago=0),
        article("blog", "jvns", hours_ago=24 * 20),  # blogs: 20 days
        article("news", "universetoday", hours_ago=24 * 5),  # news: 5 days
        article("future", "jvns", hours_ago=-48),  # a feed with a wrong clock
    ]
    assert freshness(stories) == pytest.approx([1, 0.5, 0.5, 1], abs=1e-3)


def test_chance_is_the_same_all_day_and_differs_per_story():
    stories = [article("a"), article("b")]
    first = chance(stories)
    assert first.tolist() == chance(stories).tolist() and first[0] != first[1]
    assert ((0 <= first) & (first < 1)).all()


def test_popularity_is_a_place_within_the_storys_own_source():
    stories = [
        article("hn-big", "hn", score=900, comments=400),
        article("hn-small", "hn", score=3, comments=0),
        article("lobsters-big", "lobsters", score=40),
        article("lobsters-small", "lobsters", comments=1),
        article("no-counts", "jvns"),
        article("alone", "quanta", score=5),
    ]
    assert popularity(stories).tolist() == [1, 0, 1, 0, 0.5, 0.5]


def test_recommended_puts_what_you_like_first_and_leaves_out_the_hidden():
    likes, hides = {f"l{i}": vec(1, 0) for i in range(5)}, {f"h{i}": vec(0, 1) for i in range(5)}
    vectors = likes | hides | {"like-it": vec(0.9, 0.1), "unlike-it": vec(0.1, 0.9)}
    stories = [article("unlike-it", hours_ago=1), article("like-it", hours_ago=2), article("h0", hours_ago=3)]
    events = [event("click", k) for k in likes] + [event("hide", k) for k in hides]
    rated = {k: article(k, "simonw") for k in likes} | {k: article(k, "hn") for k in hides}
    assert [a.key for a in rank(stories, events, EVEN, vectors, "recommended", rated)] == ["like-it", "unlike-it"]
    first = explain(stories, events, EVEN, vectors, rated)[0]
    assert first.nearest in likes and first.like == pytest.approx(6 / 7)
    assert first.score == pytest.approx(0.75 * first.like + 0.25 * first.source)


def test_equal_scores_stay_newest_first():
    stories = [article("old", hours_ago=9), article("new", hours_ago=1)]
    assert [a.key for a in rank(stories, [], EVEN, {}, "recommended")] == ["new", "old"]


def test_fresh_fades_older_stories_only_when_its_dial_is_up():
    popular = EVEN["ranking"] | {"popular": 1}
    stories = [article("old", "hn", hours_ago=24 * 6, score=500), article("new", "hn", hours_ago=1, score=1)]
    assert [a.key for a in rank(stories, [], {"ranking": popular}, {}, "recommended")] == ["old", "new"]
    assert [a.key for a in rank(stories, [], {"ranking": popular | {"fresh": 1}}, {}, "recommended")] == ["new", "old"]


def test_a_topic_starts_from_what_its_about_and_hands_over_to_your_ratings():
    topic = vec(1, 0)
    vectors = {"on-topic": vec(1, 0), "off-topic": vec(0, 1)}
    stories = [article("off-topic", hours_ago=1), article("on-topic", hours_ago=2)]
    assert [a.key for a in rank(stories, [], EVEN, vectors, "recommended", {}, [topic])] == ["on-topic", "off-topic"]
    # Enough ratings the other way round: the vote outweighs the topic's name.
    likes, hides = {f"l{i}": vec(0, 1) for i in range(15)}, {f"h{i}": vec(1, 0) for i in range(15)}
    events = [event("click", k) for k in likes] + [event("hide", k) for k in hides]
    ranked = rank(stories, events, EVEN, vectors | likes | hides, "recommended", {}, [topic])
    assert [a.key for a in ranked] == ["off-topic", "on-topic"]


def test_no_source_fills_the_top_by_itself():
    only_popular = {"ranking": {"like": 0, "hidden": 0, "fresh": 0, "popular": 1, "random": 0}}
    forum = [article(f"f{i}", source_id="lobsters", score=100 - i) for i in range(6)]
    others = [article(id, source_id=id) for id in ("quanta", "ars", "bbc-tech")]  # no points
    top = [a.source_id for a in rank([*forum, *others], [], only_popular, sort="recommended")][:6]
    assert set(top) == {"lobsters", "quanta", "ars", "bbc-tech"}
