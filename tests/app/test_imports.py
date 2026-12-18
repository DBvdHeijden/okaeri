import httpx
import pytest

from app import imports
from app.imports import feeds_in, glance_feeds, opml_feeds, source_from_url

OPML = """<opml><body>
<outline text="Blogs"><outline title="Julia" xmlUrl="https://jvns.ca/atom.xml"/>
<outline text="No title" xmlUrl="https://example.org/feed"/><outline xmlUrl="https://example.org/bare"/></outline>
</body></opml>"""


def test_source_from_url():
    source = source_from_url("https://www.Example.org/feed.xml", tag="ai")
    assert source["name"] == source["site"] == "example.org" and source["tags"] == ["ai"]
    assert source["id"].startswith("example-org-") and source["medium"] == "blog"
    other = source_from_url("https://www.example.org/other.xml", name="Other")
    assert other["id"] != source["id"] and other["name"] == "Other" and other["tags"] == []
    assert source_from_url("example.org/feed")["site"] == "example.org"  # no scheme
    assert source_from_url("https://example.org/feed", medium="forum")["medium"] == "forum"


def test_opml_feeds_are_found_at_any_depth_with_the_best_title():
    assert opml_feeds(OPML) == [
        ("https://jvns.ca/atom.xml", "Julia"),
        ("https://example.org/feed", "No title"),
        ("https://example.org/bare", ""),
    ]


def test_glance_feeds_skip_what_is_not_a_feed():
    config = {"pages": [{"widgets": [{"type": "rss", "feeds": [{"url": "https://a/x", "title": "A"}, "text", {}]}]}, 3]}
    assert glance_feeds(config) == [("https://a/x", "A")]
    assert glance_feeds("just text") == []


def test_feeds_in_goes_by_the_file_name():
    assert feeds_in("glance.yaml", "feeds:\n  - url: https://a/x") == [("https://a/x", "")]
    assert feeds_in("feeds.opml", OPML)[0] == ("https://jvns.ca/atom.xml", "Julia")


PAGE = b"""<html><head><link rel="stylesheet" href="/s.css">
<link rel="alternate" type="application/atom+xml" title="Posts" href="/feed.xml"></head><body>Hello</body></html>"""
FEED = b"""<?xml version="1.0"?><rss version="2.0"><channel><title>Ada&#39;s   notes</title>
<item><title>One</title><link>https://ada.example/one</link></item></channel></rss>"""


def serve(monkeypatch, pages: dict[str, bytes]) -> list[str]:
    """Answer imports' requests from `pages` (address -> body); anything else is a 404."""
    asked = []

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append(str(request.url))
        body = pages.get(str(request.url))
        return httpx.Response(200, content=body) if body else httpx.Response(404)

    client = httpx.Client
    monkeypatch.setattr(
        imports.httpx, "Client", lambda **kwargs: client(transport=httpx.MockTransport(handler), **kwargs)
    )
    return asked


def test_linked_feed_reads_the_pages_own_link():
    assert imports.linked_feed(PAGE.decode(), "https://ada.example/blog/") == "https://ada.example/feed.xml"
    assert imports.linked_feed("<link rel='alternate' type='text/html' href='/x'>", "https://a.example") is None


def test_find_feed_takes_a_feed_or_the_one_its_page_links_to(monkeypatch):
    asked = serve(monkeypatch, {"https://ada.example/": PAGE, "https://ada.example/feed.xml": FEED})
    assert imports.find_feed("ada.example/") == ("https://ada.example/feed.xml", "Ada's notes")  # no scheme typed
    assert asked == ["https://ada.example/", "https://ada.example/feed.xml"]
    assert imports.find_feed("https://ada.example/feed.xml")[0] == "https://ada.example/feed.xml"


def test_find_feed_says_when_there_is_none(monkeypatch):
    serve(monkeypatch, {"https://plain.example/": b"<html><body>No feed here</body></html>"})
    with pytest.raises(ValueError, match="no feed"):
        imports.find_feed("https://plain.example/")
    with pytest.raises(httpx.HTTPStatusError):
        imports.find_feed("https://plain.example/missing")
