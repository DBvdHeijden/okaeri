import re
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import server, settings, sources, topics, update
from app.embed import MODEL, about_document, catalog_texts, source_document, stored_vectors, text_key, topic_document
from app.sources import BY_ID, MEDIA, SOURCES, TOPICS
from app.store import article_id
from tests.conftest import embed, item

# No `with`: the lifespan (and so the background fetcher) does not run.
client = TestClient(server.app)


def titles(html: str) -> list[str]:
    return re.findall(r'class="title" href="[^"]*"[^>]*>([^<]+)<', html)


def newest_first():
    # These tests read titles in order; Recommended, the default, would mix in the day's surprise.
    stored = settings.load()
    settings.save({**stored, "tabs": [{**t, "sort": "latest"} for t in stored["tabs"]]})


def seed(store):
    newest_first()
    settings.set_enabled_sources(["simonw", "hn", "arxiv-cs.lg"])
    store.save_fetch("simonw", [item("https://simonwillison.net/a", "Blog post", hours_ago=2)], None, None)
    store.save_fetch(
        "hn",
        [
            item(
                "https://simonwillison.net/a/",
                "Blog post (HN title)",
                hours_ago=1,
                discussion_url="https://news.ycombinator.com/item?id=1",
            ),
            item(
                "https://example.com/news",
                "Forum link",
                hours_ago=3,
                discussion_url="https://news.ycombinator.com/item?id=2",
            ),
        ],
        None,
        None,
    )
    store.save_fetch("arxiv-cs.lg", [item("https://arxiv.org/abs/2610.00001v2", "A paper", hours_ago=5)], None, None)


def test_a_new_install_opens_on_the_feed_with_the_welcome_popup(store):
    html = client.get("/").text
    assert 'class="welcome"' in html and settings.enabled_sources()  # the starter sources
    client.post("/welcome", data={"skip": "1"})
    html = client.get("/").text
    assert 'class="welcome"' not in html and 'class="guide"' in html
    client.get("/settings")
    assert settings.guide_seen()
    client.post("/guide/done")
    assert 'class="guide"' not in client.get("/").text


def test_interests_wait_for_their_vectors(store, monkeypatch):
    monkeypatch.setattr(server, "model_downloaded", lambda: False)  # as on a new install
    client.post("/welcome", data={"about": "black holes, chess engines"})
    assert settings.about() == ["black holes", "chess engines"]
    starter = settings.enabled_sources()
    client.get("/")  # nothing embedded here: the starter sources stay until it is
    assert settings.guide() == "picking" and settings.enabled_sources() == starter


def test_home_merges_and_orders(store):
    seed(store)
    html = client.get("/").text
    assert titles(html) == ["Blog post", "Forum link", "A paper"]
    assert "also on Hacker News" in html
    thread = f'href="/r/{article_id("simonwillison.net/a")}?to=thread"'
    assert thread in html
    r = client.get(f"/r/{article_id('simonwillison.net/a')}?to=thread", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"] == "https://news.ycombinator.com/item?id=1"


def set_tabs(*tabs):
    rows = [
        {"name": name, "media": [t for t in tags if t in MEDIA], "topics": [t for t in tags if t not in MEDIA]}
        for name, tags in tabs
    ]
    settings.save({**settings.load(), "tabs": rows})
    newest_first()


def test_tab_filter(store):
    seed(store)  # simonw: blog ai software, hn: forum, arxiv-cs.lg: paper ai
    set_tabs(("Papers", ["paper"]), ("AI", ["ai"]))
    assert titles(client.get("/?tab=papers").text) == ["A paper"]
    assert titles(client.get("/?tab=ai").text) == ["Blog post", "A paper"]
    assert titles(client.get("/?tab=nope").text) == titles(client.get("/").text)


def test_tab_matches_any_tag_within_a_group(store):
    settings.set_enabled_sources(["jvns", "tao", "arxiv-cs.lg"])
    store.save_fetch("jvns", [item("https://jvns.ca/a", "Software post", hours_ago=1)], None, None)
    store.save_fetch("tao", [item("https://terrytao.wordpress.com/a", "Maths post", hours_ago=2)], None, None)
    store.save_fetch("arxiv-cs.lg", [item("https://arxiv.org/abs/2610.00001", "AI paper", hours_ago=3)], None, None)
    set_tabs(("Code or maths", ["software", "math"]), ("Blogs or papers", ["blog", "paper"]))
    assert titles(client.get("/?tab=code-or-maths").text) == ["Software post", "Maths post"]
    assert titles(client.get("/?tab=blogs-or-papers").text) == ["Software post", "Maths post", "AI paper"]


def test_tab_needs_every_group_to_match(store):
    seed(store)
    set_tabs(("AI papers", ["ai", "paper"]))
    assert titles(client.get("/?tab=ai-papers").text) == ["A paper"]  # not the AI blog post


def test_only_selected_sources_shown(store):
    seed(store)
    settings.set_enabled_sources(["arxiv-cs.lg"])
    assert titles(client.get("/").text) == ["A paper"]


def test_pending_state(store):
    settings.set_enabled_sources(["lobsters"])
    html = client.get("/").text
    assert "Fetching your sources" in html and 'http-equiv="refresh"' in html


def test_routes_go_through_rank(store, monkeypatch):
    seed(store)
    monkeypatch.setattr(server, "rank", lambda arts, *args: sorted(arts, key=lambda a: a.title))
    assert titles(client.get("/").text) == ["A paper", "Blog post", "Forum link"]


def test_show_more(store):
    settings.set_enabled_sources(["simonw"])
    store.save_fetch(
        "simonw", [item(f"https://simonwillison.net/{i}") for i in range(server.PAGE_SIZE + 5)], None, None
    )
    html = client.get("/").text
    assert len(titles(html)) == server.PAGE_SIZE
    more = f'href="/?tab=all&amp;n={2 * server.PAGE_SIZE}#item-{server.PAGE_SIZE + 1}"'
    assert more in html
    html = client.get(f"/?n={2 * server.PAGE_SIZE}").text
    assert len(titles(html)) == server.PAGE_SIZE + 5 and "Show more" not in html


def test_favicons():
    for path in ("/favicon.ico", "/static/favicon.svg", "/static/favicon-32.png", "/static/apple-touch-icon.png"):
        assert client.get(path).status_code == 200


def test_counts_shown_with_comment_link(store):
    settings.set_enabled_sources(["hn"])
    store.save_fetch(
        "hn",
        [
            item(
                "https://e.com/a",
                "Counted",
                score=1516,
                comments=1,
                discussion_url="https://news.ycombinator.com/item?id=9",
            )
        ],
        None,
        None,
    )
    html = client.get("/").text
    assert "1,516 points" in html
    link = re.search(rf'<a href="/r/{article_id("e.com/a")}\?to=thread"[^>]*>(.*?)</a>', html, re.S)
    assert link and 'title="1 comment"' in link.group(1)


def tab_labels(html: str) -> list[str]:
    return re.findall(r'<a href="/\?tab=[\w-]+"[^>]*>([^<]+)</a>', html)


def test_tabs_come_from_settings(store):
    seed(store)
    assert tab_labels(client.get("/").text) == ["All", "History"]  # the defaults: no topic tabs
    set_tabs(*((f"T{i}", ["ai"]) for i in range(8)))
    assert tab_labels(client.get("/").text) == ["All", "T0", "T1", "T2", "T3", "T4", "T5", "History"]


def open_story(key):
    r = client.get(f"/r/{article_id(key)}", follow_redirects=False)
    assert r.status_code == 302


def test_history_lists_opened_stories_latest_first(store):
    seed(store)
    open_story("example.com/news")
    open_story("simonwillison.net/a")
    open_story("example.com/news")  # reopened: moves to top, listed once
    html = client.get("/?tab=history").text
    assert titles(html) == ["Forum link", "Blog post"]
    assert ">just now</time>" in html and " ago" not in html and "data-hide" not in html


def test_history_empty_state(store):
    seed(store)
    assert "Nothing opened yet." in client.get("/?tab=history").text


def test_unknown_article_is_404(store):
    seed(store)
    assert client.get("/r/nope").status_code == 404
    assert client.post("/hide/nope").status_code == 404


def test_hide_and_unhide(store):
    seed(store)
    hidden = article_id("example.com/news")
    r = client.post(f"/hide/{hidden}", headers={"referer": "/?tab=ai"}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/?tab=ai"
    assert titles(client.get("/").text) == ["Blog post", "A paper"]
    client.post(f"/unhide/{hidden}")
    assert titles(client.get("/").text) == ["Blog post", "Forum link", "A paper"]


@pytest.fixture
def custom_sources(tmp_path, monkeypatch):
    monkeypatch.setattr(sources, "CUSTOM_SOURCES_PATH", tmp_path / "custom_sources.json")
    # Adding a source changes these in place (the server imported the same objects), so put them back after.
    before = list(SOURCES), dict(BY_ID)
    yield
    SOURCES[:] = before[0]
    BY_ID.clear()
    BY_ID.update(before[1])


def test_added_url_is_followed_in_its_field_and_survives_a_restart(store, custom_sources):
    r = client.post("/sources/add-url", data={"url": "https://example.org/feed.xml", "tag": "ai"}).json()
    assert not r["known"] and r["source"]["tags"] == ["ai"]
    added = r["source"]["id"]
    assert added in settings.enabled_sources()
    assert re.search(f'value="{added}" checked', client.get("/settings").text)
    assert added in [s.id for s in sources._custom_sources()]  # what a restart loads


def test_a_feed_we_have_keeps_its_own_fields(store, custom_sources):
    r = client.post("/sources/add-url", data={"url": "https://danluu.com/atom.xml", "tag": "ai"}).json()
    assert r["known"] and r["source"]["id"] == "danluu"
    assert r["source"]["tags"] == ["software", "tech"]
    assert not sources.CUSTOM_SOURCES_PATH.exists()


def test_glance_import_finds_feeds_inside_widgets(store, custom_sources):
    glance = b"""
pages:
  - columns:
      - widgets:
          - type: rss
            feeds:
              - url: https://example.org/a.xml
              - url: https://example.org/b.xml
"""
    r = client.post("/sources/import-file", files={"file": ("glance.yml", glance)}).json()
    assert r["imported_count"] == 2 and len(set(r["source_ids"])) == 2


def test_a_broken_import_says_what_failed(store, custom_sources):
    r = client.post("/sources/import-file", files={"file": ("feeds.opml", b"<opml><body>")})
    assert r.status_code == 400 and r.json()["error"].startswith("Failed to parse feeds.opml:")


# What a topic's words and a few sources "mean", for the routes that match them.
SPACE, CODE = [1, 0, 0], [0, 1, 0]


@pytest.fixture
def vectors(store, monkeypatch):
    settings.set_languages(["en"])
    monkeypatch.setattr(server, "model_downloaded", lambda: True)
    embed(
        store,
        {
            text_key(source_document(BY_ID["universetoday"])): SPACE,
            text_key(source_document(BY_ID["arxiv-astro-ph"])): [0.95, 0, 0.31],
            text_key(source_document(BY_ID["jvns"])): CODE,
            text_key(about_document("black holes")): SPACE,
            text_key(about_document("compilers")): CODE,
        },
    )
    return store


def test_the_welcome_popup_turns_interests_into_tabs(vectors):
    form = {"about": ["black holes", "compilers"], "drop": "arxiv-astro-ph"}
    client.post("/welcome", data=form, follow_redirects=False)
    assert settings.guide() == "picking"
    html = client.get("/").text  # their vectors are in: the homepage follows them
    assert settings.guide() == "open" and tab_labels(html) == ["All", "black holes", "compilers", "History"]
    assert settings.enabled_sources() == ["universetoday", "jvns"]
    assert "Say what you read about" in html


def test_an_empty_welcome_answer_keeps_the_starter_sources(store):
    starter = settings.enabled_sources()
    client.post("/welcome", data={"about": " , "})
    assert settings.guide() == "open" and settings.enabled_sources() == starter


def test_the_popup_opens_again_when_asked(store):
    client.post("/welcome", data={"skip": "1"})
    html = client.get("/?welcome=1").text
    assert 'class="welcome"' in html and "data-welcome-intro" not in html  # no hello the second time


def test_the_guide_goes_once_every_step_is_done(store, monkeypatch):
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    seed(store)
    client.post("/welcome", data={"about": "black holes"})
    settings.set_guide("open")
    client.get("/settings")
    for n in range(server.GUIDE_STORIES):
        store.add_event("click", f"story-{n}")
    assert 'class="guide"' not in client.get("/").text and settings.guide() == "done"


def test_topics_added_in_settings_become_tabs_without_touching_the_rest(vectors):
    client.post("/welcome", data={"skip": "1"})
    starter = settings.enabled_sources()
    r = client.post(
        "/topics",
        data={"about": ["black holes, compilers", "black holes", " "], "drop": "arxiv-astro-ph"},
        follow_redirects=False,
    )
    assert r.headers["location"] == "/settings#topics"
    _, space, code, _ = settings.all_tabs()
    assert (space["name"], space["sources"], code["sources"]) == ("black holes", ("universetoday",), ("jvns",))
    assert settings.enabled_sources() == [*starter, "universetoday", "jvns"]


def test_a_topic_added_before_the_model_is_here_has_no_sources_yet(store, monkeypatch):
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    client.post("/topics", data={"about": "black holes"})
    assert settings.all_tabs()[1]["unmatched"]
    assert "No sources yet" in client.get("/settings").text


def test_a_topic_without_sources_shows_nothing_rather_than_everything(store):
    seed(store)
    settings.add_topic("knitting", [])
    html = client.get("/?tab=knitting").text
    assert titles(html) == [] and titles(client.get("/").text)


def test_no_more_topics_than_there_is_room_for(store, monkeypatch):
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    client.post("/topics", data={"about": ",".join(f"topic {n}" for n in range(9))})
    assert len(settings.all_tabs()) == settings.MAX_TABS + 2
    html = client.get("/settings?add=1").text
    assert "Add a topic" not in html and 'action="/topics"' not in html


def test_settings_offers_the_add_a_topic_popup(store):
    assert 'action="/topics"' not in client.get("/settings").text
    html = client.get("/settings?tab=history&add=1").text
    assert 'action="/topics"' in html and f'data-max="{settings.MAX_TABS}"' in html
    assert 'href="/settings?tab=history#topics"' in html  # Cancel goes back to the tab you came from


def test_settings_saves_what_the_form_sends(store):
    form = {
        "name": " Ada ",
        "links": "same",
        "languages": ["en", "xx"],
        "sources": ["jvns", "nos", "nope"],  # nos is Dutch, and Dutch was just dropped
        "like": "0.8",
        "hidden": "0.2",
        "fresh": "0.5",
        "popular": "0.1",
        "random": "0",
        "tabs": '[{"builtin": "all"}, {"name": "Julia", "sources": ["jvns"]}]',
    }
    r = client.post("/settings", data=form, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/"
    assert (settings.name(), settings.links(), settings.languages()) == ("Ada", "same", ["en"])
    assert settings.enabled_sources() == ["jvns"] and settings.weights()["like"] == 0.8
    assert [t["name"] for t in settings.all_tabs()] == ["All", "Julia", "History"]
    html = client.get("/").text
    assert "Welcome back, Ada" in html.replace("\n", " ") or "Ada" in html


def test_a_save_without_some_fields_leaves_them_alone(store):
    settings.set_name("Ada")
    before = settings.load()
    client.post("/settings", data={"like": "0.9"})  # the dials need all five
    after = settings.load()
    assert after["ranking"] == before["ranking"] and after["name"] == "Ada" and after["tabs"] == before["tabs"]
    assert after["sources"]["enabled"] == []  # the sources list is sent whole: none ticked means none


def test_links_open_where_you_chose(store):
    seed(store)
    assert 'data-turbo="false"' not in client.get("/").text
    settings.set_links("same")
    assert 'data-turbo="false"' in client.get("/").text


def test_sort_is_saved_per_tab(store):
    seed(store)
    r = client.post("/sort/all", data={"sort": "recommended"}, follow_redirects=False)
    assert r.headers["location"] == "/?tab=all" and settings.all_tabs()[0]["sort"] == "recommended"
    assert client.post("/sort/nope", data={"sort": "latest"}).status_code == 404
    assert client.post("/sort/all", data={"sort": "random"}).status_code == 422


def test_a_tab_ranks_by_its_name_and_its_own_ratings(vectors):
    settings.set_enabled_sources(["universetoday", "jvns"])
    settings.add_topic("black holes", ["universetoday"])
    vectors.save_fetch("universetoday", [item("https://universetoday.com/a", "In the tab")], None, None)
    vectors.save_fetch("jvns", [item("https://jvns.ca/a", "Not in the tab")], None, None)
    vectors.add_event("click", "universetoday.com/a")
    vectors.add_event("click", "jvns.ca/a")
    seen = {}

    def spy(pool, events, loaded, vecs, sort, rated, topic=None):
        seen.update(pool=[a.title for a in pool], events=[e.key for e in events], topic=topic)
        return pool

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(server, "rank", spy)
        client.get("/?tab=black-holes")
        assert seen["pool"] == ["In the tab"] and seen["events"] == ["universetoday.com/a"]
        assert seen["topic"].tolist() == SPACE
        client.get("/")
        assert len(seen["events"]) == 2 and seen["topic"] is None


def test_liking_a_story_and_taking_it_back(store):
    seed(store)
    id = article_id("example.com/news")
    client.post(f"/rate/{id}", data={"rating": "up"})
    client.post(f"/rate/{id}", data={"rating": "up"})  # twice: still one like
    assert [e.type for e in store.events()] == ["seed"]
    assert titles(client.get("/?tab=history&show=liked").text) == ["Forum link"]
    client.post(f"/rate/{id}", data={"rating": "none"})
    assert [e.type for e in store.events()] == ["seed", "unseed"]
    assert "Nothing liked yet" in client.get("/?tab=history&show=liked").text
    assert client.post(f"/rate/{id}", data={"rating": "down"}).status_code == 422


def test_history_lists_the_hidden_too(store):
    seed(store)
    client.post(f"/hide/{article_id('example.com/news')}")
    assert titles(client.get("/?tab=history&show=hidden").text) == ["Forum link"]


def test_clear_history_forgets_every_event(store):
    seed(store)
    open_story("example.com/news")
    r = client.post("/history/clear", follow_redirects=False)
    assert r.headers["location"] == "/settings" and store.events() == []


def test_start_over_is_a_new_install_that_keeps_what_you_opened(store):
    seed(store)
    settings.set_name("Ada")
    open_story("simonwillison.net/a")
    client.post(f"/rate/{article_id('example.com/news')}", data={"rating": "up"})
    client.post(f"/hide/{article_id('arxiv:2610.00001')}")
    client.post("/start-over")
    assert settings.guide() == "welcome" and settings.name() == ""
    events = store.events()
    assert server.switched_on(events, "seed", "unseed") == {} and server.switched_on(events, "hide", "unhide") == {}
    assert [e.type for e in events][0] == "click"


def test_posts_from_another_site_are_refused(store):
    assert client.post("/guide/done", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert client.post("/guide/done", headers={"origin": "https://evil.example"}).status_code == 403
    assert client.post("/guide/done", headers={"sec-fetch-site": "same-origin"}).status_code == 200
    assert client.post("/guide/done", headers={"origin": "http://testserver"}).status_code == 200
    assert client.get("/", headers={"sec-fetch-site": "cross-site"}).status_code == 200


def test_static_files_are_cached_under_a_versioned_address():
    r = client.get(server.static("style.css"))
    assert r.status_code == 200 and "immutable" in r.headers["cache-control"] and "?v=" in server.static("style.css")
    assert "cache-control" not in client.get("/favicon.ico").headers


def test_ago_and_count():
    now = datetime.now(UTC)
    ages = {30: "now", 90: "1m", 3 * 3600: "3h", 2 * 86400: "2d", 15 * 86400: "2w", -60: "now"}
    assert {s: server.ago(now - timedelta(seconds=s)) for s in ages} == ages
    assert (server.count(1, "point"), server.count(1516, "comment")) == ("1 point", "1,516 comments")


class Embedding:
    embedding = True


def test_progress_says_what_runs_in_the_background(store, monkeypatch):
    assert client.get("/progress").text == ""
    monkeypatch.setattr(server.app.state, "refresher", Embedding(), raising=False)
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    assert "downloading language model" in client.get("/progress").text
    monkeypatch.setattr(server, "model_downloaded", lambda: True)
    settings.set_enabled_sources(["jvns"])
    store.save_fetch("jvns", [item("https://jvns.ca/a")], None, None)
    assert client.get("/progress").text == "indexing articles: 1 to go"


def test_the_map_waits_for_the_model_and_the_catalogs_vectors(store, monkeypatch):
    monkeypatch.setattr(topics, "about_map", {})
    monkeypatch.setattr(server, "model_downloaded", lambda: False)
    assert client.get("/welcome/map").status_code == 503
    assert client.post("/welcome/place", data={"text": "black holes"}).status_code == 503
    monkeypatch.setattr(server, "model_downloaded", lambda: True)
    assert client.get("/welcome/map").json() == {"waiting": True}  # the model is here, the vectors not yet


def test_the_map_places_a_topic_among_its_sources(vectors, monkeypatch):
    monkeypatch.setattr(topics, "about_map", {})
    texts = [topic_document(t) for t in TOPICS] + [source_document(s) for s in SOURCES]
    have = stored_vectors(vectors)
    embed(vectors, {text_key(t): [0, 0, 1] for t in texts if text_key(t) not in have})
    listed = client.get("/welcome/map").json()["sources"]
    assert {s["id"] for s in listed} == {s.id for s in SOURCES if s.language == "en"}
    placed = client.post("/welcome/place", data={"text": "black holes"}).json()
    assert [s["id"] for s in placed["sources"]] == ["universetoday", "arxiv-astro-ph"]
    assert placed["sources"][0]["closeness"] == 1 and placed["x"] ** 2 + placed["y"] ** 2 <= 1


def test_adding_a_feed_needs_a_url_and_a_file_we_can_read(store, custom_sources):
    assert client.post("/sources/add-url", data={"url": "  "}).status_code == 400
    r = client.post("/sources/import-file", files={"file": ("notes.txt", b"hello")})
    assert r.status_code == 400 and "Unsupported" in r.json()["error"]
    opml = b'<opml><body><outline title="A" xmlUrl="https://example.org/a.xml"/></body></opml>'
    r = client.post("/sources/import-file", files={"file": ("export.xml", opml)}).json()  # OPML by its content
    assert r["imported_count"] == 1 and BY_ID[r["source_ids"][0]].name == "A"


def test_startup_loads_the_catalogs_vectors_and_the_fetcher_only_when_wanted(store, monkeypatch):
    monkeypatch.setenv("OKAERI_FETCH", "0")
    with TestClient(server.app) as running:
        assert running.app.state.refresher is None
        assert len(store.embedded_keys(MODEL)) == len(catalog_texts())

    started = []

    async def run(self):
        started.append(self)

    monkeypatch.setattr(server.Refresher, "run", run)
    monkeypatch.delenv("OKAERI_FETCH")
    with TestClient(server.app) as running:
        running.post("/welcome", data={"skip": "1"})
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


def release(monkeypatch, tag):
    def latest():
        if tag is None:
            raise OSError("offline")
        return tag

    monkeypatch.setattr(update, "latest_release", latest)


def test_settings_looks_for_an_update_once_a_day(installed, monkeypatch):
    release(monkeypatch, None)  # rendering Settings doesn't ask GitHub: its script does, when it's due
    html = client.get("/settings").text
    assert "okaeri v0.2.0" in html and "Check for updates" in html and "data-update-due" in html
    client.post("/update/check", data={"quiet": "1"})  # the script's look: offline says nothing
    html = client.get("/settings").text
    assert "Couldn't check" not in html and "data-update-due" not in html
    client.post("/update/check")  # your own click does say so
    assert "Couldn't check" in client.get("/settings").text
    release(monkeypatch, "v0.2.0")
    client.post("/update/check")
    assert "· the latest" in client.get("/settings").text
    server.update_state["checked"] -= server.DAY + 1
    assert "data-update-due" in client.get("/settings").text


def test_settings_points_out_a_newer_version(installed, monkeypatch):
    release(monkeypatch, "v0.3.0")
    assert "update-note" not in client.get("/settings").text
    client.post("/update/check", data={"quiet": "1"})
    assert '<a class="update-note" href="#general">v0.3.0 is available</a>' in client.get("/settings").text


def test_an_update_starts_only_for_a_newer_release_you_checked(installed, monkeypatch):
    client.post("/update")  # nothing checked yet
    release(monkeypatch, "v0.2.0")
    client.post("/update/check")
    client.post("/update")  # already on it
    assert installed == []
    release(monkeypatch, "v0.3.0")
    client.post("/update/check")
    html = client.get("/settings").text
    assert "v0.3.0 is available" in html and "releases/tag/v0.3.0" in html
    r = client.post("/update", follow_redirects=False)
    assert installed == [True] and r.headers["location"] == "/settings#general"
    assert 'data-updating="v0.2.0"' in client.get("/settings").text
    assert client.get("/version").text == "v0.2.0"


def test_a_git_checkout_is_not_offered_an_update(store, tmp_path, monkeypatch):
    monkeypatch.setattr(update, "VERSION", tmp_path / "VERSION")
    monkeypatch.setattr(server, "update_state", {"latest": "v9.9.9"})
    started = []
    monkeypatch.setattr(update, "start", lambda: started.append(True))
    html = client.get("/settings").text
    assert "git pull" in html and "Check for updates" not in html
    client.post("/update")
    assert started == []


def test_a_topic_looks_among_the_kinds_of_source_you_ticked(vectors, monkeypatch):
    client.post("/topics", data={"about": "black holes", "media": ["paper", "blog"]})
    assert settings.all_tabs()[1]["sources"] == ("arxiv-astro-ph",)
    html = client.get("/settings?add=1").text
    assert all(f'name="media" value="{m}" checked' in html for m in MEDIA)

    monkeypatch.setattr(topics, "about_map", {})
    texts = [topic_document(t) for t in TOPICS] + [source_document(s) for s in SOURCES]
    have = stored_vectors(vectors)
    embed(vectors, {text_key(t): [0, 0, 1] for t in texts if text_key(t) not in have})
    placed = client.post("/welcome/place", data={"text": "black holes", "media": "paper"}).json()
    assert [s["id"] for s in placed["sources"]] == ["arxiv-astro-ph"]


def test_the_welcome_popup_remembers_the_kinds_for_when_the_vectors_are_in(vectors):
    client.post("/welcome", data={"about": "black holes", "media": "paper"}, follow_redirects=False)
    assert settings.about_media() == ["paper"]
    client.get("/")
    assert settings.all_tabs()[1]["sources"] == ("arxiv-astro-ph",)


def test_a_feed_of_your_own_is_found_named_and_removed_again(store, custom_sources, monkeypatch):
    monkeypatch.setattr(server, "find_feed", lambda url: ("https://ada.example/feed.xml", "Ada's notes"))
    found = client.post("/sources/find", data={"url": "ada.example"}).json()
    assert found == {"url": "https://ada.example/feed.xml", "name": "Ada's notes", "known": False}
    form = {"url": found["url"], "name": " Ada ", "medium": "forum"}
    added = client.post("/sources/add-url", data=form).json()["source"]
    assert (added["name"], added["medium"]) == ("Ada", "forum")
    settings.add_topic("ada", [added["id"]])
    assert f'formaction="/sources/remove/{added["id"]}"' in client.get("/settings").text

    r = client.post(f"/sources/remove/{added['id']}", follow_redirects=False)
    assert r.headers["location"] == "/settings#sources" and added["id"] not in BY_ID
    assert added["id"] not in settings.enabled_sources() + settings.added_sources()
    assert settings.all_tabs()[1]["sources"] == () and sources._custom_sources() == []
    client.post("/sources/remove/hn")  # one of ours: stays
    assert "hn" in BY_ID


def test_finding_a_feed_says_when_there_is_none_or_we_have_it(store, custom_sources, monkeypatch):
    def none(url):
        raise ValueError("no feed found")

    monkeypatch.setattr(server, "find_feed", none)
    r = client.post("/sources/find", data={"url": "plain.example"})
    assert r.status_code == 400 and "Couldn't find a feed" in r.json()["error"]
    monkeypatch.setattr(server, "find_feed", lambda url: (BY_ID["jvns"].url, "whatever its feed says"))
    assert client.post("/sources/find", data={"url": "jvns.ca"}).json()["name"] == BY_ID["jvns"].name
    r = client.post("/sources/add-url", data={"url": "https://x.example/feed", "medium": "zine"}).json()
    assert r["source"]["medium"] == "blog"
