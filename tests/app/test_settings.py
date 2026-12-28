import json

from app import settings
from app.sources import BY_ID


def names(loaded: dict) -> list[str]:
    return [t["name"] for t in loaded["topics"]]


def test_a_new_install_gets_the_defaults_with_the_welcome_popup_to_come(store):
    loaded = settings.load()
    assert loaded["guide"] == "welcome" and settings.PATH.exists() and names(loaded) == ["All", "History"]
    assert settings.following() == settings.starters() and set(settings.starters()) <= BY_ID.keys()


def test_defaults_fill_in_what_settings_json_lacks(store):
    settings.PATH.write_text(json.dumps({"name": "Ada", "ranking": {"like": 0.2}}))
    loaded = settings.load()
    assert loaded["name"] == "Ada" and loaded["guide"] == "done"  # from before there was a popup
    assert loaded["ranking"]["like"] == 0.2 and "fresh" in loaded["ranking"]


def test_change_leaves_the_rest_alone(store):
    before = settings.load()
    settings.change(name="Ada")
    assert settings.load() == before | {"name": "Ada"}


# What v0.3.0 wrote, with a topic from each time.
OLD = {
    "name": "Ada",
    "links": "same",
    "about": ["black holes"],
    "about_media": [],
    "languages": ["en"],
    "ranking": {"like": 0.8, "hidden": 0.5, "fresh": 0.5, "popular": 0.1, "random": 0.5},
    "sources": {"enabled": ["universetoday", "jvns", "simonw", "arxiv-cs.lg"]},
    "added_sources": [],
    "tabs": [
        {"builtin": "all", "hidden": False, "sort": "latest"},
        {"name": "Black holes", "sources": ["universetoday", "arxiv-astro-ph"], "sort": "latest", "unmatched": False},
        {"name": "AI blogs", "media": ["blog"], "topics": ["ai"], "sources": [], "hidden": True},
        {"name": "Papers", "tags": ["paper"]},
        {"name": "Knitting", "sources": [], "unmatched": True},
        {"builtin": "history", "hidden": True},
    ],
    "guide": "open",
    "guide_seen": [],
    "about_dropped": [],
}


def test_settings_from_v0_3_keep_everything_you_chose(store):
    settings.PATH.write_text(json.dumps(OLD))
    loaded = settings.load()
    assert [loaded[k] for k in ("name", "links", "languages", "ranking")] == [
        OLD[k] for k in ("name", "links", "languages", "ranking")
    ]
    assert loaded["following"] == OLD["sources"]["enabled"] and loaded["guide"] == "done"
    everything, space, blogs, papers, knitting, history = loaded["topics"]
    assert everything["sort"] == "latest" and history["hidden"] and history["sort"] == "latest"
    # The id is what its address had, so a bookmark still works.
    assert (space["id"], space["name"], space["about"]) == ("black-holes", "Black holes", ["Black holes"])
    assert space["sources"] == ["universetoday"] and space["sort"] == "latest"  # it showed only what you follow
    assert blogs["sources"] == ["simonw"] and blogs["hidden"] and blogs["sort"] == "recommended"
    assert papers["sources"] == ["arxiv-cs.lg"] and knitting["sources"] == []


def test_the_old_settings_stay_beside_the_new_ones(store):
    settings.PATH.write_text(json.dumps(OLD))
    loaded = settings.load()
    assert json.loads(settings.PATH.with_name("settings.old.json").read_text()) == OLD
    assert settings.load() == loaded and "tabs" not in json.loads(settings.PATH.read_text())


def test_a_popup_answered_before_the_model_was_here_still_makes_its_topics(store):
    settings.PATH.write_text(json.dumps(OLD | {"guide": "picking", "about": ["compilers"], "tabs": []}))
    loaded = settings.load()
    assert names(loaded) == ["All", "compilers", "History"] and loaded["guide"] == "done"
    assert loaded["topics"][1]["sources"] == []  # the refresher finds them


def test_a_new_install_of_v0_3_still_gets_the_popup(store):
    settings.PATH.write_text(json.dumps({"guide": "welcome", "tabs": []}))
    assert settings.load()["guide"] == "welcome" and settings.following() == settings.starters()


def test_reset_goes_back_to_a_new_install(store):
    settings.change(name="Ada", guide="done")
    settings.reset()
    assert settings.load()["name"] == "" and settings.load()["guide"] == "welcome"
