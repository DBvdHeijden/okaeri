import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app import fetch, settings
from app.fetch import (
    PER_SOURCE_LIMIT,
    clean_text,
    item_key,
    parse_feed,
    parse_hf_papers,
    parse_hn_algolia,
    parse_lobsters,
    parse_lw_graphql,
    save_response,
)
from app.sources import BY_ID

NOW = datetime(2026, 10, 11, 12, tzinfo=UTC)

HN_RSS = b"""<?xml version="1.0"?><rss version="2.0"><channel><title>Hacker News</title>
<link>https://news.ycombinator.com/</link>
<item><title>A &amp; B</title><link>https://example.com/post?utm_source=hn</link>
<pubDate>Sun, 11 Oct 2026 10:27:53 +0000</pubDate>
<comments>https://news.ycombinator.com/item?id=1</comments>
<description><![CDATA[<a href="https://news.ycombinator.com/item?id=1">Comments</a>]]></description></item>
<item><title>Relative</title><link>/item?id=2</link><pubDate>Sun, 11 Oct 2026 09:00:00 +0000</pubDate></item>
<item><title>Ancient</title><link>https://example.com/old</link><pubDate>Sun, 01 Jan 2023 09:00:00 +0000</pubDate></item>
</channel></rss>"""

ARXIV_ATOM = b"""<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><id>http://arxiv.org/abs/2610.12467v1</id><title>CSF:   Contextual
  Safety</title><published>2026-10-08T17:59:50Z</published>
<link href="https://arxiv.org/abs/2610.12467v1" rel="alternate" type="text/html"/>
<summary>Text-conditioned <b>motion</b> generators.</summary></entry></feed>"""


def test_parse_rss():
    items = parse_feed(HN_RSS, BY_ID["hn"], now=NOW)
    assert [i.title for i in items] == ["A & B", "Relative"]  # old item dropped
    first, second = items
    assert first.key == "example.com/post"
    assert first.discussion_url == "https://news.ycombinator.com/item?id=1"
    assert first.summary == ""  # bare "Comments" link stripped
    assert first.published_at == datetime(2026, 10, 11, 10, 27, 53, tzinfo=UTC)
    assert second.url == "https://news.ycombinator.com/item?id=2"


def test_parse_atom_arxiv():
    [paper] = parse_feed(ARXIV_ATOM, BY_ID["arxiv-cs.lg"], now=NOW)
    assert paper.title == "CSF: Contextual Safety"
    assert paper.key == "arxiv:2610.12467"
    assert paper.summary == "Text-conditioned motion generators."


def test_parse_hf_papers():
    data = [
        {"title": "Lattice", "summary": "x", "publishedAt": "2026-10-07T20:00:00.000Z", "paper": {"id": "2610.11216"}}
    ]
    [p] = parse_hf_papers(data, now=NOW)
    assert p.key == "arxiv:2610.11216"  # merges with the arXiv listing
    assert p.url == "https://huggingface.co/papers/2610.11216"


def test_per_source_limit():
    entries = "".join(
        f"<item><title>t{i}</title><link>https://e.com/{i}</link>"
        f"<pubDate>{(NOW - timedelta(minutes=i)).strftime('%a, %d %b %Y %H:%M:%S +0000')}</pubDate></item>"
        for i in range(PER_SOURCE_LIMIT + 10)
    )
    feed = f'<rss version="2.0"><channel><title>x</title>{entries}</channel></rss>'.encode()
    items = parse_feed(feed, BY_ID["hn"], now=NOW)
    assert len(items) == PER_SOURCE_LIMIT and items[0].title == "t0"


def test_item_key():
    assert item_key("https://www.Example.com/a/?utm_medium=x&b=2&a=1#frag") == "example.com/a?a=1&b=2"
    assert item_key("http://example.com/a") == item_key("https://example.com/a/")
    assert item_key("https://arxiv.org/pdf/2610.00001v3") == "arxiv:2610.00001"


def test_parse_hn_algolia():
    data = {
        "hits": [
            {
                "objectID": "1",
                "title": "Story",
                "url": "https://e.com/a",
                "points": 516,
                "num_comments": 105,
                "created_at_i": int(NOW.timestamp()) - 3600,
            },
            {
                "objectID": "2",
                "title": "Ask HN: x?",
                "url": None,
                "points": 3,
                "num_comments": 1,
                "created_at_i": int(NOW.timestamp()) - 60,
            },
        ]
    }
    ask, story = parse_hn_algolia(data, now=NOW)
    assert (story.url, story.score, story.comments) == ("https://e.com/a", 516, 105)
    assert story.discussion_url == "https://news.ycombinator.com/item?id=1"
    assert ask.url == ask.discussion_url == "https://news.ycombinator.com/item?id=2"


def test_parse_lobsters():
    data = [
        {
            "title": "T",
            "url": "https://e.com/x",
            "score": 22,
            "comment_count": 9,
            "created_at": "2026-10-11T04:37:56.100-05:00",
            "comments_url": "https://lobste.rs/s/u9ue6c/t",
        }
    ]
    [s] = parse_lobsters(data, now=NOW)
    assert (s.score, s.comments, s.discussion_url) == (22, 9, "https://lobste.rs/s/u9ue6c/t")
    assert s.published_at == datetime(2026, 10, 11, 9, 37, 56, 100000, tzinfo=UTC)


def test_parse_lw_graphql():
    data = {
        "data": {
            "posts": {
                "results": [
                    {
                        "title": "P",
                        "pageUrl": "https://www.alignmentforum.org/posts/a/p",
                        "url": None,
                        "baseScore": 28,
                        "commentCount": 4,
                        "postedAt": "2026-10-10T16:20:55.591Z",
                    }
                ]
            }
        }
    }
    [p] = parse_lw_graphql(data, now=NOW)
    assert (p.url, p.score, p.comments) == ("https://www.alignmentforum.org/posts/a/p", 28, 4)


def test_tildes_counts_from_rss():
    feed = b"""<rss version="2.0"><channel><title>t</title><item><title>X</title>
    <link>https://github.com/a/b</link><pubDate>Sun, 11 Oct 2026 03:27:38 +0000</pubDate>
    <comments>https://tildes.net/~comp/1wek/x</comments>
    <description><![CDATA[<p>Link URL: <a href="https://github.com/a/b">x</a></p><p>Votes: 24</p><p>Comments: 6</p>]]></description>
    </item></channel></rss>"""
    [t] = parse_feed(feed, BY_ID["tildes-comp"], now=NOW)
    assert (t.score, t.comments, t.summary) == (24, 6, "")


def test_hf_papers_counts():
    data = [
        {
            "title": "L",
            "publishedAt": "2026-10-07T20:00:00.000Z",
            "numComments": 2,
            "paper": {"id": "2610.11216", "upvotes": 41},
        }
    ]
    [p] = parse_hf_papers(data, now=NOW)
    assert (p.score, p.comments) == (41, 2)


def test_skips_subscriber_only_items():
    feed = b"""<rss version="2.0"><channel><title>LWN</title>
    <item><title>[$] Kernel news</title><link>https://lwn.net/Articles/1/</link>
    <pubDate>Sun, 11 Oct 2026 09:00:00 +0000</pubDate></item>
    <item><title>Security updates</title><link>https://lwn.net/Articles/2/</link>
    <pubDate>Sun, 11 Oct 2026 09:00:00 +0000</pubDate></item></channel></rss>"""
    assert [i.title for i in parse_feed(feed, BY_ID["lwn"], now=NOW)] == ["Security updates"]


def test_clean_text_strips_markup_and_cuts_long_text():
    assert clean_text("<p>Hello&nbsp;&amp;\n  <b>world</b></p>", 50) == "Hello & world"
    assert clean_text("word " * 10, 12) == "word word w…"
    assert clean_text(None, 10) == ""


def test_only_http_links_are_kept():
    feed = b"""<rss version="2.0"><channel><link>https://example.com/</link>
    <item><title>Script</title><link>javascript:alert(1)</link></item>
    <item><title>No link</title></item>
    <item><title>Fine</title><link>https://example.com/fine</link><comments>javascript:x</comments></item>
    </channel></rss>"""
    [fine] = parse_feed(feed, BY_ID["jvns"], now=NOW)
    assert fine.title == "Fine" and fine.discussion_url is None
    assert fine.published_at == NOW  # no date in the feed: when we first saw it


def test_a_feed_that_is_not_a_feed_is_an_error():
    with pytest.raises(ValueError, match="unparseable feed"):
        parse_feed(b"<html><body>Not found", BY_ID["jvns"])


def response(status: int = 200, content: bytes = b"", **headers) -> httpx.Response:
    return httpx.Response(status, content=content, headers=headers, request=httpx.Request("GET", "https://x"))


def test_save_response_stores_items_and_cache_headers(store):
    jvns = BY_ID["jvns"]
    feed = b"""<rss version="2.0"><channel><item><title>New</title><link>https://jvns.ca/new</link></item></channel></rss>"""
    save_response(store, jvns, response(content=feed, ETag='"v1"'), None, None)
    assert [a.title for a in store.articles({"jvns": jvns})] == ["New"]
    assert store.cache_headers("jvns") == ('"v1"', None)
    save_response(store, jvns, response(304), '"v1"', None)  # not modified: the items stay
    assert [a.title for a in store.articles({"jvns": jvns})] == ["New"] and store.due([jvns]) == []
    with pytest.raises(httpx.HTTPStatusError):
        save_response(store, jvns, response(500), None, None)


def test_save_response_parses_each_kind_of_source(store):
    for id, body in (
        ("hf-papers", b"[]"),
        ("hn", b'{"hits": []}'),
        ("lobsters", b"[]"),
        ("alignmentforum", b'{"data": {"posts": {"results": []}}}'),
    ):
        save_response(store, BY_ID[id], response(content=body), None, None)
    assert not store.pending(["hf-papers", "hn", "lobsters", "alignmentforum"])


def test_fetch_source_sends_what_it_has_cached(store):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.headers.get("if-none-match"), request.headers.get("if-modified-since")))
        return (
            httpx.Response(304)
            if request.method == "GET"
            else httpx.Response(200, json={"data": {"posts": {"results": []}}})
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            await fetch.fetch_source(client, BY_ID["jvns"], store)
            store.save_fetch("jvns", [], '"v1"', "Sun, 11 Oct 2026 10:00:00 GMT")
            await fetch.fetch_source(client, BY_ID["jvns"], store)
            await fetch.fetch_source(client, BY_ID["alignmentforum"], store)

    asyncio.run(run())
    assert seen == [("GET", None, None), ("GET", '"v1"', "Sun, 11 Oct 2026 10:00:00 GMT"), ("POST", None, None)]


def test_refresh_carries_on_past_a_failing_feed(store, monkeypatch):
    fetched = []

    async def fetch_source(client, source, store):
        fetched.append(source.id)
        if source.id == "jvns":
            raise ValueError("bad feed")
        store.save_fetch(source.id, [], None, None)

    monkeypatch.setattr(fetch, "fetch_source", fetch_source)
    monkeypatch.setattr(fetch, "HOST_INTERVAL", {"export.arxiv.org": 0})
    arxiv = [s for s in BY_ID.values() if "export.arxiv.org" in s.url][:2]  # one host: one after the other
    asyncio.run(fetch.refresh(store, [BY_ID["jvns"], BY_ID["simonw"], *arxiv]))
    assert sorted(fetched) == sorted(["jvns", "simonw", *(s.id for s in arxiv)])
    assert store.feed_errors(fetched) == {"jvns": "Couldn't read its feed."} and store.feed_errors([]) == {}
    assert store.last_fetch()[1] == 1 and not store.pending(fetched)


class Child:
    def __init__(self, returncode: int | None):
        self.returncode, self.final, self.killed = None, returncode, False

    async def wait(self) -> None:
        if self.final is None:
            await asyncio.sleep(60)
        self.returncode = self.final

    def kill(self) -> None:
        self.killed = True


def run_embed(store, monkeypatch, child: Child, pending: bool = True, model: bool = True):
    started, changes = [], []

    async def start(*args, **kwargs):
        started.append(args[2:])
        return child

    async def find_sources():
        return False

    monkeypatch.setattr(asyncio, "create_subprocess_exec", start)
    monkeypatch.setattr(fetch, "find_sources", find_sources)
    monkeypatch.setattr(fetch, "model_downloaded", lambda: model)
    monkeypatch.setattr(fetch, "pending", lambda store: ["a story"] if pending else [])
    monkeypatch.setattr(fetch, "pending_texts", lambda store: [])
    monkeypatch.setattr(fetch, "EMBED_TIMEOUT_SECONDS", 0.01)
    refresher = fetch.Refresher(store, BY_ID, lambda *what: changes.extend(what))
    asyncio.run(refresher.embed())
    return refresher, started, changes


def test_embedding_runs_in_a_child_when_something_is_pending(store, monkeypatch):
    _, started, changes = run_embed(store, monkeypatch, Child(0), pending=False)
    assert not started and not changes and store.last_embed_run() is None
    refresher, started, changes = run_embed(store, monkeypatch, Child(0))
    assert started == [("app.embed",)] and changes == ["stories"]
    assert store.last_embed_run()[1] == "ok" and not refresher.child


def test_the_model_comes_first(store, monkeypatch):
    _, started, _ = run_embed(store, monkeypatch, Child(0), model=False)
    assert started == [("app.embed", "download"), ("app.embed",)]
    refresher, started, _ = run_embed(store, monkeypatch, Child(1), model=False)
    assert started == [("app.embed", "download")] and refresher.failed()  # nothing to embed with


def test_topics_that_get_their_sources_have_them_fetched_at_once(store, monkeypatch):
    refresher, _, changes = run_embed(store, monkeypatch, Child(0), pending=False)

    async def find_sources():
        return True

    monkeypatch.setattr(fetch, "find_sources", find_sources)
    asyncio.run(refresher.embed())
    assert changes == ["settings", "stories"] and refresher.wake.is_set()


def test_a_failed_embedding_waits_before_the_next_try_unless_you_ask(store, monkeypatch):
    refresher, started, _ = run_embed(store, monkeypatch, Child(3))
    assert store.last_embed_run()[1] == "failed (exit code 3)"
    asyncio.run(refresher.embed())
    assert len(started) == 1
    refresher.try_again()
    asyncio.run(refresher.embed())
    assert len(started) == 2 and refresher.fetched.is_set()


def test_an_embedding_that_hangs_is_stopped(store, monkeypatch):
    child = Child(None)
    run_embed(store, monkeypatch, child)
    assert child.killed and store.last_embed_run()[1].startswith("timed out")


def test_the_refresher_fetches_what_is_due_and_survives_a_bad_cycle(store, monkeypatch):
    settings.change(following=["jvns", "no-longer-in-the-catalog"])
    cycles, embeds, changes = [], [], []

    async def refresh(store, due):
        cycles.append([s.id for s in due])
        if len(cycles) == 1:
            raise RuntimeError("network down")
        store.save_fetch("jvns", [], None, None)

    async def embed(self):
        embeds.append(self.fetching)
        await asyncio.sleep(60)  # a long one doesn't hold up the fetching

    monkeypatch.setattr(fetch, "refresh", refresh)
    monkeypatch.setattr(fetch.Refresher, "embed", embed)
    monkeypatch.setattr(fetch, "TICK_SECONDS", 0.01)

    async def run():
        refresher = fetch.Refresher(store, BY_ID, lambda *what: changes.extend(what))
        loop = asyncio.create_task(refresher.run())
        await asyncio.sleep(0.1)  # the failed cycle, then one that fetches
        monkeypatch.setattr(store, "due", lambda selected: selected if len(cycles) < 3 else [])  # due again
        refresher.wake.set()
        await asyncio.sleep(0.1)
        loop.cancel()

    asyncio.run(run())
    assert cycles == [["jvns"]] * 3 and embeds == [False] and changes == ["stories", "stories"]


def test_what_went_wrong_is_short():
    answer = httpx.HTTPStatusError("a long story", request=None, response=httpx.Response(403))
    assert fetch.what_went_wrong(answer) == "The site answered with an error (403)."
    assert fetch.what_went_wrong(httpx.ConnectTimeout("")) == "The site didn't answer."
    assert fetch.what_went_wrong(TimeoutError()) == "The site didn't answer."
    assert fetch.what_went_wrong(ValueError("unparseable feed")) == "Couldn't read its feed."


def test_entries_without_a_title_are_skipped():
    assert parse_hf_papers([{"paper": {"id": "2610.1"}}, {"title": "No id"}], now=NOW) == []
    assert parse_hn_algolia({"hits": [{"objectID": "1", "title": ""}]}, now=NOW) == []
