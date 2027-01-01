import asyncio
import time
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app import pages
from app.embed import MODEL
from app.pages import Page, describe, describe_stories, parsed, read_page, refuse_private
from app.sources import BY_ID
from tests.conftest import embed, item

LONG = "A long first paragraph that says what the post is about, in enough words to be more than a caption."
ABOUT = "What this one post is about, in its author's own words."


def test_a_page_is_described_by_its_own_description_or_its_first_paragraph():
    meta = f'<meta property="og:description" content="{ABOUT}"><p>{LONG}</p>'
    assert describe(parsed(meta), "Title", Page()) == ABOUT
    assert describe(parsed(meta), ABOUT, Page()) == LONG  # only repeats the title
    assert describe(parsed(meta), "Title", parsed(meta)) == LONG  # the same on every page of the site
    menu = f"<nav><p>{LONG} Menu.</p></nav><p>1 January<p>{LONG}<div>More</div>"
    assert describe(parsed(menu), "Title", Page()) == LONG
    assert describe(parsed("<p>Short.</p>"), "Title", Page()) == ""


def test_github_says_what_a_repository_is_and_no_more():
    page = '<meta name="description" content="A news page for your own computer, calm and quick. {}">'
    page = page.format("Contribute to a/b development by creating an account on GitHub.")
    assert describe(parsed(page), "a/b", Page()) == "A news page for your own computer, calm and quick."


def test_private_addresses_are_refused():
    with pytest.raises(httpx.ConnectError):
        asyncio.run(refuse_private(httpx.Request("GET", "http://127.0.0.1:12362/")))
    asyncio.run(refuse_private(httpx.Request("GET", "http://1.1.1.1/")))


@pytest.mark.parametrize("filler", [" ", "<", "&lt;"])
def test_a_page_made_to_be_slow_is_read_as_fast_as_any(filler):
    started = time.monotonic()
    describe(parsed(f'<meta name="description" content="{filler * 200_000}"><p>{filler * 200_000}'), "Title", Page())
    assert time.monotonic() - started < 5  # it took minutes


def test_a_page_that_never_ends_is_given_up_on(monkeypatch):
    async def forever(client, url):
        await asyncio.sleep(3600)

    monkeypatch.setattr(pages, "download", forever)
    monkeypatch.setattr(pages, "PAGE_SECONDS", 0.01)
    assert asyncio.run(read_page(None, "https://a.com/")).paragraphs == []


def test_stories_without_a_summary_get_one_from_their_page(store, monkeypatch):
    asked = []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(str(request.url))
        if request.url.path == "/post":
            return httpx.Response(200, html=f"<p>{LONG}</p>")
        if request.url.path == "/paper":
            return httpx.Response(200, content=b"%PDF", headers={"content-type": "application/pdf"})
        return httpx.Response(404)

    client = httpx.AsyncClient
    monkeypatch.setattr(pages.httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(answer)))
    thread = "https://news.ycombinator.com/item?id=1"
    titles = [item("https://a.com/post"), item("https://a.com/paper"), item(thread, discussion_url=thread)]
    store.save_fetch("hn", [*titles, item("https://b.com/known", summary="Known")], None, None)
    embed(store, {"a.com/post": [1.0], "b.com/known": [1.0]})
    hn = {"hn": BY_ID["hn"]}

    assert asyncio.run(describe_stories(store, hn)) == 1
    assert sorted(asked) == ["https://a.com/", "https://a.com/paper", "https://a.com/post"]
    store.save_fetch("hn", titles, None, None)  # the feed still has no summary
    assert {a.key: a.summary for a in store.articles(hn)}["a.com/post"] == LONG
    assert store.embedded_keys(MODEL) == {"b.com/known"}  # read again, now with its summary

    assert asyncio.run(describe_stories(store, hn)) == 0
    assert len(asked) == 3  # the PDF isn't asked for again so soon
    assert store.pages_read(datetime.now(UTC) + timedelta(hours=1)) == set()
