import re

import pytest
from fastapi.testclient import TestClient

from app import server, settings, sources
from app.sources import BY_ID, MEDIA, SOURCES
from app.store import article_id
from tests.conftest import item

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
