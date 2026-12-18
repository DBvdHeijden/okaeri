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
