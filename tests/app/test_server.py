import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import server, settings, sources, update
from app.embed import MODEL, about_document, catalog_texts, source_document, stored_vectors, text_key, topic_document
from app.sources import BY_ID, SOURCES, TOPICS
from app.store import article_id
from tests.conftest import embed, item, set_topics, topic

# No `with`: the lifespan (and so the background fetcher) does not run.
client = TestClient(server.app, base_url="http://localhost")

BLOG, FORUM, PAPER = (article_id(k) for k in ("simonwillison.net/a", "example.com/news", "arxiv:2610.00001"))


def titles(topic_id: str = "all", view: str = "opened") -> list[str]:
    return [s["title"] for s in client.get(f"/api/stories/{topic_id}?view={view}").json()]


def seed(store):
    # These tests read titles in order; Recommended, the default, would mix in the day's surprise.
    settings.change(
        following=["simonw", "hn", "arxiv-cs.lg"], topics=[t | {"sort": "latest"} for t in settings.load()["topics"]]
    )
    store.save_fetch("simonw", [item("https://simonwillison.net/a", "Blog post", hours_ago=2)], None, None)
    thread = "https://news.ycombinator.com/item?id=1"
    forum = [
        item("https://simonwillison.net/a/", "Blog post (HN title)", hours_ago=1, discussion_url=thread, score=99),
        item("https://example.com/news", "Forum link", hours_ago=3, discussion_url=thread[:-1] + "2"),
    ]
    store.save_fetch("hn", forum, None, None)
    store.save_fetch("arxiv-cs.lg", [item("https://arxiv.org/abs/2610.00001v2", "A paper", hours_ago=5)], None, None)


# --- the pages ---


def test_the_page_is_asked_for_every_time_and_what_it_loads_is_kept():
    page = client.get("/")
    assert '<div id="root">' in page.text and page.headers["cache-control"] == "no-cache"
    script = page.text.split('src="')[1].split('"')[0]
    assert "immutable" in client.get(script).headers["cache-control"]


def test_the_old_settings_page_leads_to_the_new_one():
    # The Update button of v0.3.0 comes back here.
    assert client.get("/settings", follow_redirects=False).headers["location"] == "/?settings=general"


def test_favicons():
    assert client.get("/favicon.svg").status_code == client.get("/favicon.ico").status_code == 200


def test_changes_from_another_site_are_refused(store):
    def change(**headers) -> int:
        return client.patch("/api/settings", json={}, headers=headers).status_code

    assert change(**{"sec-fetch-site": "cross-site"}) == change(origin="https://evil.example") == 403
    assert change(**{"sec-fetch-site": "same-origin"}) == change(origin="http://localhost") == 200
    assert client.get("/", headers={"sec-fetch-site": "cross-site"}).status_code == 200


def test_only_this_computers_names_are_answered():
    def ask(host: str) -> int:
        return client.get("/api/settings", headers={"host": host}).status_code

    assert ask("okaeri.localhost:12362") == ask("127.0.0.1:12362") == 200
    assert ask("evil.example:12362") == 400


# --- stories ---


def test_a_story_from_two_sources_is_shown_once(store):
    seed(store)
    assert titles() == ["Blog post", "Forum link", "A paper"]
    story = client.get("/api/stories/all").json()[0]
    assert (story["id"], story["medium"], story["alsoOn"]) == (BLOG, "blog", ["Hacker News"])
    assert story["discussionUrl"].endswith("id=1") and story["score"] == 99 and not story["liked"]


def test_a_topic_shows_its_own_sources(store):
    seed(store)
    set_topics(topic("Papers", ["arxiv-cs.lg"], sort="latest"), topic("Empty"))
    assert titles("Papers") == ["A paper"]
    assert titles("Empty") == []  # rather than everything
    assert titles("deleted-meanwhile") == []


def test_search_goes_by_words_and_by_meaning(store, monkeypatch):
    seed(store)
    embed(store, {"simonwillison.net/a": [1, 0, 0], "example.com/news": [0, 1, 0], "arxiv:2610.00001": [0, 0, 1]})

    async def read(texts: list[str]):
        assert texts == [about_document("paper")]
        return np.array([[0, 1, 0]], np.float32)

    monkeypatch.setattr(server.topics.live, "embed", read)
    monkeypatch.setattr(server, "model_downloaded", lambda: True)

    def found(**asked) -> list[str]:
        answer = client.get("/api/search", params={"text": "paper"} | asked).json()
        return [s["title"] for s in answer["topics"]["all"]]

    assert found() == ["Forum link", "A paper"]
    assert found(meaning=False) == found(text="PAP", meaning=False) == ["A paper"]
    assert found(text="pa", meaning=False) == []
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    assert found() == ["A paper"]
    client.post(f"/api/stories/{PAPER}/hide", json={"on": True})
    assert found() == []


def test_search_splits_what_it_finds_over_topics_and_history(store, monkeypatch):
    seed(store)
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    old = item("https://arxiv.org/abs/2601.00001", "An old paper", hours_ago=24 * 50)
    store.save_fetch("arxiv-cs.lg", [old], None, None)
    set_topics(topic("Papers", ["arxiv-cs.lg"]), topic("Blogs", ["simonw"]))
    client.post(f"/api/stories/{PAPER}/opened")
    client.post(f"/api/stories/{PAPER}/hide", json={"on": True})

    found = client.get("/api/search?text=paper").json()
    titled = {name: [s["title"] for s in stories] for name, stories in (found["topics"] | found["history"]).items()}
    assert titled["all"] == titled["Papers"] == ["An old paper"]  # it has left the topic's own list
    assert titled["Blogs"] == titled["liked"] == []
    assert titled["opened"] == titled["hidden"] == ["A paper"]
    assert found["history"]["hidden"][0]["at"] == store.events()[-1].at.isoformat()

    monkeypatch.setattr(server, "FOUND_SIZE", 0)
    assert client.get("/api/search?text=paper").json()["topics"]["Papers"] == []


def test_history_lists_opened_stories_latest_first(store):
    seed(store)
    assert titles("history") == []
    for id in (FORUM, BLOG, FORUM):  # reopened: moves to the top, listed once
        client.post(f"/api/stories/{id}/opened")
    assert titles("history") == ["Forum link", "Blog post"]


def test_liking_a_story_and_taking_it_back(store):
    seed(store)
    client.post(f"/api/stories/{FORUM}/like", json={"on": True})
    assert titles("history", "liked") == ["Forum link"]
    assert [s["liked"] for s in client.get("/api/stories/all").json()] == [False, True, False]
    client.post(f"/api/stories/{FORUM}/like", json={"on": False})
    assert titles("history", "liked") == [] and [e.type for e in store.events()] == ["seed", "unseed"]


def test_hiding_a_story_and_taking_it_back(store):
    seed(store)
    client.post(f"/api/stories/{FORUM}/hide", json={"on": True})
    assert titles() == ["Blog post", "A paper"] and titles("history", "hidden") == ["Forum link"]
    client.post(f"/api/stories/{FORUM}/hide", json={"on": False})
    assert titles() == ["Blog post", "Forum link", "A paper"]


def test_an_unknown_story_is_404(store):
    assert client.post("/api/stories/nope/opened").status_code == 404


def test_clearing_history_forgets_every_event(store):
    seed(store)
    client.post(f"/api/stories/{FORUM}/opened")
    client.delete("/api/history")
    assert store.events() == []


# What a topic's words and a few sources "mean", for the routes that match them.
SPACE, CODE = [1, 0, 0], [0, 1, 0]


@pytest.fixture
def vectors(store, monkeypatch):
    settings.change(languages=["en"])
    monkeypatch.setattr(server, "model_downloaded", lambda: True)
    meaning = {text_key(t): [0, 0, -1] for t in map(topic_document, TOPICS)}
    embed(
        store,
        meaning
        | {
            text_key(source_document(BY_ID["universetoday"])): SPACE,
            text_key(source_document(BY_ID["arxiv-astro-ph"])): [0.95, 0, 0.31],
            text_key(source_document(BY_ID["jvns"])): CODE,
            text_key(about_document("black holes")): SPACE,
            text_key(about_document("compilers")): CODE,
        },
    )
    return store


def test_a_topic_ranks_by_its_phrases_and_its_own_ratings_and_all_by_everything(vectors, monkeypatch):
    settings.change(following=["universetoday", "jvns"])
    set_topics(
        topic("Space", ["universetoday"], ["black holes"]),
        topic("Code", ["jvns"], ["compilers", "not embedded yet"]),
        topic("Hidden", ["jvns"], ["black holes"], hidden=True),
    )
    vectors.save_fetch("universetoday", [item("https://universetoday.com/a", "In the topic")], None, None)
    vectors.save_fetch("jvns", [item("https://jvns.ca/a", "Not in the topic")], None, None)
    vectors.add_event("click", "universetoday.com/a")
    vectors.add_event("click", "jvns.ca/a")
    calls = []

    def spy(pool, events, loaded, vectors, sort, rated, phrases):
        calls.append(([a.title for a in pool], [e.key for e in events], np.array(phrases).tolist()))
        return pool

    monkeypatch.setattr(server, "rank", spy)
    titles("Space"), titles("all")
    assert calls[0] == (["In the topic"], ["universetoday.com/a"], [SPACE])
    assert len(calls[1][1]) == 2 and calls[1][2] == [SPACE, CODE]


# --- settings ---


def test_only_the_settings_you_send_change(store):
    before = client.get("/api/settings").json()
    client.patch("/api/settings", json={"name": "Ada", "links": "same"})
    assert client.get("/api/settings").json() == before | {"name": "Ada", "links": "same"}
    assert client.patch("/api/settings", json={"links": "sideways"}).status_code == 422


def test_sources_in_a_language_you_drop_are_no_longer_followed(store):
    settings.change(following=["nos", "jvns"], languages=["en", "nl"])
    client.patch("/api/settings", json={"languages": ["en"]})
    assert settings.following() == ["jvns"]
    assert "nos" not in [s["id"] for s in client.get("/api/sources").json()]


def test_start_over_is_a_new_install_that_keeps_what_you_opened(store):
    seed(store)
    settings.change(name="Ada")
    client.post(f"/api/stories/{BLOG}/opened")
    client.post(f"/api/stories/{FORUM}/like", json={"on": True})
    client.post(f"/api/stories/{PAPER}/hide", json={"on": True})
    client.post("/api/start-over")
    assert settings.load()["guide"] == "welcome" and settings.load()["name"] == ""
    assert [titles("history", view) for view in ("opened", "liked", "hidden")] == [["Blog post"], [], []]


# --- status ---


class Working:
    """The refresher, as the server sees it."""

    fetching, child, tried = True, "", False

    def failed(self):
        return not self.child

    def try_again(self):
        self.tried = True


@pytest.fixture
def working(monkeypatch):
    monkeypatch.setattr(server.app.state, "refresher", Working(), raising=False)
    return server.app.state.refresher


def test_status_says_what_changed(store):
    seed(store)
    before = client.get("/api/status").json()
    client.post(f"/api/stories/{FORUM}/opened")
    client.post(f"/api/stories/{FORUM}/like", json={"on": True})
    after = client.get("/api/status").json()
    assert {k for k, v in after["revisions"].items() if v != before["revisions"][k]} == {"stories"}
    assert (before["rated"], after["rated"], after["fetching"], after["toEmbed"]) == (0, 1, False, 0)


def test_status_follows_the_model_from_download_to_ready(store, monkeypatch, working):
    def model() -> dict:
        return client.get("/api/status").json()["model"]

    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    monkeypatch.setattr(server, "download_progress", lambda: 0.4)
    assert model() == {"state": "failed", "progress": 0}
    client.post("/api/model")
    assert working.tried
    working.child = "download"
    assert model() == {"state": "downloading", "progress": 0.4}
    monkeypatch.setattr(server, "model_downloaded", lambda: True)
    set_topics(topic("Space"))  # added meanwhile: its sources are still to be found
    assert model()["state"] == "downloading"
    set_topics()
    assert model() == {"state": "ready", "progress": 1}


def test_status_counts_the_stories_to_embed_and_names_the_feeds_that_failed(store, working):
    settings.change(following=["jvns", "hn"])
    store.save_fetch("jvns", [item("https://jvns.ca/a")], None, None)
    store.save_error("hn", "The site didn't answer.")
    working.child = "embed"
    status = client.get("/api/status").json()
    assert status["toEmbed"] == 1 and status["feedErrors"] == {"hn": "The site didn't answer."}


# --- topics ---


def add(*new: dict) -> None:
    client.post("/api/topics", json=[{"about": [], "sources": [], **t} for t in new])


def test_the_first_topics_replace_the_starter_sources(vectors):
    add(
        {"name": " Space ", "about": ["black holes"], "sources": ["universetoday"]},
        {"name": "Code", "about": ["compilers"], "sources": ["jvns"]},
    )
    loaded = settings.load()
    assert loaded["guide"] == "done" and settings.following()[-2:] == ["universetoday", "jvns"]
    assert not set(settings.starters()) <= set(settings.following())
    assert [t["name"] for t in loaded["topics"]] == ["All", "Space", "Code", "History"]


def test_a_later_topic_leaves_the_rest_alone(vectors):
    settings.change(guide="done", following=["hn"])
    set_topics(topic("Mine", ["hn"]))
    add({"name": "Code", "about": ["compilers"], "sources": ["jvns"]})
    assert settings.following() == ["hn", "jvns"]
    assert [t["name"] for t in settings.load()["topics"]] == ["All", "Mine", "Code", "History"]


def test_going_on_without_topics_or_the_model_keeps_the_starter_sources(store, monkeypatch):
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    add({"name": "Space", "about": ["black holes"]})
    assert settings.following() == settings.starters() and settings.load()["guide"] == "done"


def test_a_topic_waits_a_moment_for_its_first_stories(vectors, monkeypatch):
    working = Working()
    working.wake = type("Wake", (), {"set": lambda self: None})()
    monkeypatch.setattr(server.app.state, "refresher", working, raising=False)
    waits = iter([True, False])  # still to fetch, then in
    monkeypatch.setattr(type(vectors), "pending", lambda self, ids: next(waits))
    add({"name": "Space", "about": ["black holes"], "sources": ["universetoday"]})
    assert next(waits, None) is None and settings.load()["topics"][1]["name"] == "Space"


def test_a_phrase_is_placed_on_the_map_with_the_sources_about_it(vectors):
    placed = client.post("/api/place", json={"text": "black holes", "media": ["news", "paper"]}).json()
    assert [s["id"] for s in placed["sources"]] == ["universetoday", "arxiv-astro-ph"]
    assert placed["sources"][0]["closeness"] == 1 and placed["x"] ** 2 + placed["y"] ** 2 <= 1
    papers = client.post("/api/place", json={"text": "black holes", "media": ["paper"]}).json()
    assert [s["id"] for s in papers["sources"]] == ["arxiv-astro-ph"]


# --- your own feeds ---


@pytest.fixture
def custom_sources(tmp_path, monkeypatch):
    monkeypatch.setattr(sources, "CUSTOM_SOURCES_PATH", tmp_path / "custom_sources.json")
    # Adding a source changes these in place (the server imported the same objects), so put them back after.
    before = list(SOURCES), dict(BY_ID)
    yield
    SOURCES[:] = before[0]
    BY_ID.clear()
    BY_ID.update(before[1])


def test_a_feed_of_your_own_is_found_named_and_removed_again(store, custom_sources, monkeypatch):
    monkeypatch.setattr(server, "find_feed", lambda address: ("https://ada.example/feed.xml", "Ada's notes"))
    found = client.post("/api/feeds/find", json={"address": "ada.example"}).json()
    assert found == {"url": "https://ada.example/feed.xml", "name": "Ada's notes", "known": False}
    added = client.post("/api/feeds", json={"url": found["url"], "name": " Ada ", "medium": "forum"}).json()
    assert (added["name"], added["medium"], added["custom"]) == ("Ada", "forum", True)
    assert added["id"] in settings.following()
    assert [s.id for s in sources._custom_sources()] == [added["id"]]  # what a restart loads
    set_topics(topic("Ada", [added["id"]]))

    client.delete(f"/api/feeds/{added['id']}")
    assert added["id"] not in BY_ID and added["id"] not in settings.following()
    assert settings.load()["topics"][1]["sources"] == [] and sources._custom_sources() == []
    client.delete("/api/feeds/hn")  # one of ours: stays
    assert "hn" in BY_ID


def test_a_feed_we_have_keeps_its_own_fields(store, custom_sources, monkeypatch):
    monkeypatch.setattr(server, "find_feed", lambda address: (BY_ID["danluu"].url, "whatever its feed says"))
    found = client.post("/api/feeds/find", json={"address": "danluu.com"}).json()
    assert found["known"] and found["name"] == BY_ID["danluu"].name
    added = client.post("/api/feeds", json={"url": found["url"], "name": "x", "medium": "news"}).json()
    assert (added["id"], added["medium"], added["tags"]) == (
        "danluu",
        "blog",
        ["software", "tech"],
    ) and not sources.CUSTOM_SOURCES_PATH.exists()


def test_an_address_without_a_feed_says_so(store, monkeypatch):
    def none(address):
        raise ValueError("no feed found")

    monkeypatch.setattr(server, "find_feed", none)
    r = client.post("/api/feeds/find", json={"address": "plain.example"})
    assert r.status_code == 400 and "Couldn't find a feed" in r.json()["detail"]


GLANCE = b"""
pages:
  - columns:
      - widgets:
          - type: rss
            feeds:
              - url: https://example.org/a.xml
              - url: https://example.org/b.xml
"""
OPML = b'<opml><body><outline title="A" xmlUrl="https://example.org/a.xml"/></body></opml>'


@pytest.mark.parametrize("name, content, count", [("glance.yml", GLANCE, 2), ("export.xml", OPML, 1)])
def test_importing_feeds_follows_them(store, custom_sources, name, content, count):
    assert client.post("/api/feeds/import", files={"file": (name, content)}).json() == count
    assert len([i for i in settings.following() if BY_ID[i].custom]) == count


@pytest.mark.parametrize("name, content", [("feeds.opml", b"<opml><body>"), ("notes.txt", b"hello")])
def test_a_file_we_cant_read_says_what_failed(store, custom_sources, name, content):
    r = client.post("/api/feeds/import", files={"file": (name, content)})
    assert r.status_code == 400 and r.json()["detail"].startswith(f"Couldn't read {name}:")


# --- starting, and updates ---


def test_startup_loads_the_catalogs_vectors_and_the_fetcher_only_when_wanted(store, monkeypatch):
    monkeypatch.setenv("OKAERI_FETCH", "0")
    with TestClient(server.app, base_url="http://localhost") as running:
        assert running.app.state.refresher is None
        assert len(store.embedded_keys(MODEL)) == len(catalog_texts()) == len(stored_vectors(store))

    started = []

    async def run(self):
        started.append(self)

    monkeypatch.setattr(server.Refresher, "run", run)
    monkeypatch.delenv("OKAERI_FETCH")
    with TestClient(server.app, base_url="http://localhost") as running:
        running.patch("/api/settings", json={"following": ["jvns"]})
        assert started == [running.app.state.refresher] and started[0].wake.is_set()  # there's news to fetch
    server.app.state.refresher = None


@pytest.fixture
def installed(store, tmp_path, monkeypatch):
    """As the installer leaves it: a VERSION file with the release it downloaded."""
    monkeypatch.setattr(update, "VERSION", tmp_path / "VERSION")
    monkeypatch.setattr(server, "update_state", {})
    update.VERSION.write_text("v0.2.0\n")
    started = []
    monkeypatch.setattr(update, "start", lambda: started.append(True))
    return started


def check(monkeypatch, tag: str | None, quiet: bool = False) -> dict:
    def latest():
        if tag is None:
            raise OSError("offline")
        return tag

    monkeypatch.setattr(update, "latest_release", latest)
    client.post("/api/updates/check", json={"quiet": quiet})
    return client.get("/api/updates").json()


def test_settings_looks_for_an_update_once_a_day(installed, monkeypatch):
    assert client.get("/api/updates").json()["due"]
    offline = check(monkeypatch, None, quiet=True)  # its own look says nothing when that fails
    assert not (offline["due"] or offline["failed"] or offline["checked"])
    assert check(monkeypatch, None)["failed"]  # your own click does
    latest = check(monkeypatch, "v0.2.0")
    assert latest["checked"] and latest["newer"] is None and not latest["failed"]
    server.update_state["checked"] -= server.DAY + 1
    assert client.get("/api/updates").json()["due"]


def test_an_update_starts_only_for_a_newer_release_you_checked(installed, monkeypatch):
    client.post("/api/updates/install")  # nothing checked yet
    check(monkeypatch, "v0.2.0")
    client.post("/api/updates/install")  # already on it
    assert installed == []
    assert check(monkeypatch, "v0.3.0")["newer"] == "v0.3.0"
    client.post("/api/updates/install")
    assert installed == [True] and client.get("/api/updates").json()["updating"]
    assert client.get("/version").text == "v0.2.0"


def test_a_git_checkout_is_not_offered_an_update(store, tmp_path, monkeypatch):
    monkeypatch.setattr(update, "VERSION", tmp_path / "VERSION")
    monkeypatch.setattr(server, "update_state", {"latest": "v9.9.9"})
    monkeypatch.setattr(update, "start", lambda: pytest.fail("it would update a git checkout"))
    updates = client.get("/api/updates").json()
    assert not updates["managed"] and updates["newer"] is None and not updates["due"]
    client.post("/api/updates/install")
