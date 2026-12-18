from datetime import UTC, datetime, timedelta

from app.sources import BY_ID
from app.store import article_id, default_path
from tests.conftest import item

NOW = datetime.now(UTC)


def test_merge_prefers_non_forum_source(store):
    store.save_fetch("hn", [item("https://jvns.ca/x", "HN title", discussion_url="https://hn/1")], None, None)
    store.save_fetch("jvns", [item("https://jvns.ca/x/", "Real title", hours_ago=3)], None, None)
    [a] = store.articles({i: BY_ID[i] for i in ("hn", "jvns")})
    assert (a.title, a.source, a.also_on, a.discussion_url) == (
        "Real title",
        "Julia Evans",
        ("Hacker News",),
        "https://hn/1",
    )


def test_age_limit_depends_on_medium(store):
    four_days = 24 * 4
    store.save_fetch("nos", [item("https://nos.nl/a", hours_ago=four_days)], None, None)  # news: 3 days
    store.save_fetch("nature", [item("https://nature.com/a", hours_ago=four_days)], None, None)  # papers: 14 days
    store.save_fetch(
        "jvns",
        [
            item("https://jvns.ca/a", hours_ago=24 * 40),  # blogs: 60 days
            item("https://jvns.ca/old", hours_ago=24 * 70),
        ],
        None,
        None,
    )
    got = {a.url for a in store.articles({i: BY_ID[i] for i in ("nos", "nature", "jvns")})}
    assert got == {"https://nature.com/a", "https://jvns.ca/a"}


def test_published_at_kept_on_refetch(store):
    first = item("https://jvns.ca/x", hours_ago=5)
    store.save_fetch("jvns", [first], None, None)
    store.save_fetch("jvns", [item("https://jvns.ca/x", "Edited", hours_ago=0)], None, None)
    [a] = store.articles({"jvns": BY_ID["jvns"]})
    assert a.title == "Edited" and a.published_at == first.published_at


def test_due_and_cache_headers(store):
    hn, jvns = BY_ID["hn"], BY_ID["jvns"]
    assert store.due([hn, jvns]) == [hn, jvns]
    store.save_fetch("hn", [], '"abc"', None)
    assert store.due([hn, jvns]) == [jvns]
    assert store.due([hn], now=datetime.now(UTC) + timedelta(minutes=hn.refresh_minutes + 1)) == [hn]
    store.save_fetch("hn", None, None, None)  # 304 keeps the old etag
    assert store.cache_headers("hn") == ('"abc"', None)


def test_counts_come_from_busiest_discussion(store):
    store.save_fetch("jvns", [item("https://jvns.ca/x", "Post", hours_ago=3)], None, None)
    store.save_fetch(
        "hn", [item("https://jvns.ca/x", discussion_url="https://hn/1", score=300, comments=120)], None, None
    )
    store.save_fetch(
        "lobsters", [item("https://jvns.ca/x", discussion_url="https://lob/1", score=40, comments=12)], None, None
    )
    [a] = store.articles({i: BY_ID[i] for i in ("jvns", "hn", "lobsters")})
    assert (a.source, a.score, a.comments, a.discussion_url) == ("Julia Evans", 300, 120, "https://hn/1")


def test_counts_update_on_refetch(store):
    store.save_fetch("hn", [item("https://e.com/a", score=10, comments=1)], None, None)
    store.save_fetch("hn", [item("https://e.com/a", score=90, comments=30)], None, None)
    [a] = store.articles({"hn": BY_ID["hn"]})
    assert (a.score, a.comments) == (90, 30)


def test_migrates_old_schema(tmp_path):
    import sqlite3

    from app.store import Store

    path = tmp_path / "old.db"
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE items (source_id TEXT NOT NULL, key TEXT NOT NULL, url TEXT NOT NULL,
        title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', discussion_url TEXT,
        published_at TEXT NOT NULL, fetched_at TEXT NOT NULL, PRIMARY KEY (source_id, key))""")
    db.commit()
    db.close()
    store = Store(path)
    store.save_fetch("hn", [item("https://e.com/a", score=5, comments=2)], None, None)
    [a] = store.articles({"hn": BY_ID["hn"]})
    assert (a.score, a.comments) == (5, 2)


def test_same_publisher_not_listed_as_also_on(store):
    store.save_fetch("bbc-science", [item("https://bbc.com/news/a", hours_ago=2)], None, None)
    store.save_fetch("bbc-tech", [item("https://bbc.com/news/a")], None, None)
    store.save_fetch("hn", [item("https://bbc.com/news/a")], None, None)
    [a] = store.articles({i: BY_ID[i] for i in ("bbc-science", "bbc-tech", "hn")})
    assert a.also_on == ("Hacker News",)


def test_events_come_back_oldest_first_and_can_be_cleared(store):
    store.add_event("click", "a")
    store.add_event("hide", "b")
    assert [(e.type, e.key) for e in store.events()] == [("click", "a"), ("hide", "b")]
    assert store.events()[0].at <= store.events()[1].at
    store.clear_events()
    assert store.events() == []


def test_a_story_is_found_by_id_among_the_given_sources(store):
    store.save_fetch("jvns", [item("https://jvns.ca/x", "A post")], None, None)
    id = article_id("jvns.ca/x")
    assert store.article(id, BY_ID).title == "A post"
    assert store.article(id, {"hn": BY_ID["hn"]}) is None and store.article("nope", BY_ID) is None


def test_stories_come_in_the_order_asked_with_the_time_given(store):
    store.save_fetch("jvns", [item("https://jvns.ca/a"), item("https://jvns.ca/b")], None, None)
    times = {"jvns.ca/b": datetime(2026, 1, 2, tzinfo=UTC), "gone": NOW, "jvns.ca/a": datetime(2026, 1, 1, tzinfo=UTC)}
    stories = store.stories(times, BY_ID)
    assert [(a.key, a.published_at.day) for a in stories] == [("jvns.ca/b", 2), ("jvns.ca/a", 1)]
    assert store.stories(times, {"hn": BY_ID["hn"]}) == []


def test_pending_until_every_source_was_fetched_once(store):
    assert not store.pending([])
    assert store.pending(["jvns", "hn"])
    store.save_fetch("jvns", [], None, None)
    store.save_error("hn", "boom")  # a failed try counts: the page stops waiting
    assert not store.pending(["jvns", "hn"])


def test_a_failed_fetch_is_counted_until_the_next_good_one(store):
    assert store.last_fetch() == (None, 0)
    store.save_error("jvns", "x" * 900)
    at, failed = store.last_fetch()
    assert at and failed == 1
    store.save_fetch("jvns", [], None, None)
    assert store.last_fetch()[1] == 0


def test_no_sources_no_articles(store):
    assert store.articles({}) == []


def test_prune_keeps_what_you_rated_and_the_texts(store):
    old = [item("https://jvns.ca/old", hours_ago=24 * 200), item("https://jvns.ca/opened", hours_ago=24 * 200)]
    store.save_fetch("jvns", [*old, item("https://jvns.ca/new")], None, None)
    store.add_event("click", "jvns.ca/opened")
    store.save_embeddings("m", [(k, b"v") for k in ("jvns.ca/old", "jvns.ca/opened", "jvns.ca/new", "okaeri:text")])
    store.prune()
    assert store.article(article_id("jvns.ca/old"), BY_ID) is None
    assert store.article(article_id("jvns.ca/opened"), BY_ID) and store.article(article_id("jvns.ca/new"), BY_ID)
    assert store.embedded_keys("m") == {"jvns.ca/opened", "jvns.ca/new", "okaeri:text"}


def test_embeddings_are_kept_per_model(store):
    store.save_embeddings("m1", [("a", b"one")])
    store.save_embeddings("m1", [("a", b"two")])  # embedded again
    assert store.embeddings("m1") == {"a": b"two"} and store.embeddings("m2") == {}


def test_the_last_embed_run_is_remembered(store):
    assert store.last_embed_run() is None
    store.save_embed_run("failed (exit code 1)")
    store.save_embed_run("ok")
    assert store.last_embed_run()[1] == "ok"


def test_the_database_path_comes_from_the_environment_or_the_data_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("OKAERI_DB", str(tmp_path / "x.db"))
    assert default_path() == tmp_path / "x.db"
    monkeypatch.delenv("OKAERI_DB")
    assert default_path().parts[-2:] == ("data", "okaeri.db")


def test_events_from_older_databases_are_kept(tmp_path):
    import sqlite3

    from app.store import Store

    path = tmp_path / "old.db"
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE events (id INTEGER PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('click', 'hide')),
        key TEXT NOT NULL, at TEXT NOT NULL)""")
    db.execute("INSERT INTO events (type, key, at) VALUES ('hide', 'a', '2026-01-01T00:00:00+00:00')")
    db.execute("CREATE TABLE clicks (id INTEGER PRIMARY KEY, key TEXT NOT NULL, clicked_at TEXT NOT NULL)")
    db.execute("INSERT INTO clicks (key, clicked_at) VALUES ('b', '2026-01-02T00:00:00+00:00')")
    db.commit()
    db.close()
    store = Store(path)
    store.add_event("unseed", "a")  # a type the old table refused
    assert [(e.type, e.key) for e in store.events()] == [("hide", "a"), ("click", "b"), ("unseed", "a")]
