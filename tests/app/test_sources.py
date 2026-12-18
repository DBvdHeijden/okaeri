import json

import pytest

from app import sources
from app.sources import BY_ID, SOURCES, in_tab, known_media, known_sources, known_tags, medium_of, speaks, tab_covers
from tests.conftest import article


def test_the_catalog_loads_with_unique_ids():
    assert len(BY_ID) == len(SOURCES) > 50
    assert all(s.medium in sources.MEDIA and s.language in sources.LANGUAGES for s in SOURCES)


def test_unknown_tags_media_and_sources_are_dropped_with_a_warning(caplog):
    assert known_tags(["ai", "nope"], "tab 'x'") == ("ai",)
    assert known_media(["blog", "zine"], "tab 'x'") == ("blog",)
    assert known_sources(["hn", "gone"], "tab 'x'") == ("hn",)
    assert all(word in caplog.text for word in ("'nope'", "'zine'", "'gone'"))


def test_a_source_needs_a_known_medium_and_language():
    raw = {"id": "x", "name": "X", "medium": "blog", "tags": ["ai", "nope"], "url": "u", "site": "s", "language": "en"}
    assert sources._source(raw).tags == ("ai",)
    with pytest.raises(ValueError, match="unknown medium"):
        sources._source(raw | {"medium": "zine"})
    with pytest.raises(ValueError, match="unknown language"):
        sources._source(raw | {"language": "xx"})


def test_tab_covers_narrows_by_each_part_that_has_something_picked():
    simonw = BY_ID["simonw"]  # a blog about ai and software
    assert tab_covers(simonw, {})
    assert tab_covers(simonw, {"media": ["blog"], "topics": ["ai", "space"], "sources": ["simonw"]})
    assert not tab_covers(simonw, {"media": ["paper"]})
    assert not tab_covers(simonw, {"topics": ["space"]})
    assert not tab_covers(simonw, {"sources": ["jvns"]})


def test_a_story_is_in_a_tab_if_any_of_its_sources_is():
    story = article("a", "hn", source_ids=("hn", "simonw"))
    assert in_tab(story, {"sources": ["simonw"]}) and not in_tab(story, {"sources": ["jvns"]})
    assert medium_of(story) == "forum"


def test_speaks():
    assert speaks(BY_ID["nos"], ["en", "nl"]) and not speaks(BY_ID["nos"], ["en"])


@pytest.fixture
def custom(tmp_path, monkeypatch):
    monkeypatch.setattr(sources, "CUSTOM_SOURCES_PATH", tmp_path / "catalog" / "custom_sources.json")
    monkeypatch.setattr(sources, "CUSTOM_PROBLEMS", [])
    before = list(SOURCES), dict(BY_ID)
    yield sources.CUSTOM_SOURCES_PATH
    SOURCES[:] = before[0]
    BY_ID.clear()
    BY_ID.update(before[1])


FEED = {
    "id": "mine",
    "name": "Mine",
    "medium": "blog",
    "tags": [],
    "url": "https://mine.example/feed",
    "site": "mine.example",
    "language": "en",
}


def test_add_custom_source_saves_it_once(custom):
    added = sources.add_custom_source(FEED)
    assert added.custom and BY_ID["mine"] is added and SOURCES[-1] is added
    assert sources.add_custom_source(FEED) is added  # the same URL again
    assert sources.add_custom_source(FEED | {"url": "https://mine.example/other"}).id == "mine"  # the same id
    assert [s["url"] for s in json.loads(custom.read_text())] == [FEED["url"]]
    assert [s.id for s in sources._custom_sources()] == ["mine"]


def test_a_feed_in_the_catalog_is_not_added_again(custom):
    assert sources.add_custom_source(FEED | {"url": BY_ID["jvns"].url}) is BY_ID["jvns"]
    assert not custom.exists()


def test_a_broken_custom_file_is_reported_not_fatal(custom):
    custom.parent.mkdir()
    custom.write_text("{not json")
    assert sources._custom_sources() == [] and "failed to load" in sources.CUSTOM_PROBLEMS[0]
    custom.write_text(json.dumps([FEED, {"name": "Half"}, FEED | {"id": "bad", "medium": "zine"}]))
    assert [s.id for s in sources._custom_sources()] == ["mine"]
    assert "'Half'" in sources.CUSTOM_PROBLEMS[1] and "unknown medium" in sources.CUSTOM_PROBLEMS[2]
