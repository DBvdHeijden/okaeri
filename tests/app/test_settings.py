import json

from app import settings


def tab_names() -> list[str]:
    return [t["name"] for t in settings.all_tabs()]


def test_a_new_install_gets_the_defaults_with_the_welcome_popup_to_come(store):
    assert settings.guide() == "welcome" and settings.PATH.exists()
    assert tab_names() == ["All", "History"] and settings.links() == "new" and settings.name() == ""


def test_defaults_fill_in_what_settings_json_lacks(store):
    settings.PATH.write_text(json.dumps({"name": "Ada", "ranking": {"like": 0.2}}))
    loaded = settings.load()
    assert loaded["name"] == "Ada" and loaded["guide"] == "done"  # from before there was a guide
    assert loaded["ranking"]["like"] == 0.2 and "fresh" in loaded["ranking"]


def test_older_settings_are_read_in_the_new_shape(store):
    old = {"interests": {"formats": ["blog"]}, "tabs": [{"name": "AI blogs", "tags": ["blog", "ai", "nope"]}]}
    upgraded = settings.upgrade(old)
    assert upgraded["interests"] == {"media": ["blog"], "topics": []}
    assert upgraded["tabs"] == [{"name": "AI blogs", "media": ["blog"], "topics": ["ai", "nope"]}]


def test_guide_state_and_steps(store):
    settings.set_guide("open")
    settings.see_guide_step("settings")
    settings.see_guide_step("settings")
    assert settings.guide() == "open" and settings.guide_seen() == ["settings"]


def test_slug():
    assert settings.slug("  Black Holes & Rust! ") == "black-holes-rust"


def test_name_is_trimmed_and_cut(store):
    settings.set_name("  " + "x" * 60)
    assert settings.name() == "x" * 40


def test_links_languages_and_weights(store):
    settings.set_links("same")
    settings.set_languages(["en", "nl"])
    settings.set_weights({"like": 0.44, "hidden": 7, "fresh": -1, "popular": 0.25, "random": 1})
    assert settings.links() == "same" and settings.languages() == ["en", "nl"]
    assert settings.weights() == {"like": 0.4, "hidden": 1.0, "fresh": 0.0, "popular": 0.2, "random": 1.0}


def test_about_is_cleaned_and_capped(store):
    settings.set_about([" black holes ", "", "black holes", *(f"topic {i}" for i in range(9))], ["hn"])
    assert settings.about()[:2] == ["black holes", "topic 0"] and len(settings.about()) == settings.MAX_INTERESTS
    assert settings.about_dropped() == ["hn"]


def test_add_topic_adds_a_tab_and_follows_its_sources(store):
    before = settings.enabled_sources()
    settings.add_topic("space", ["universetoday", before[0]])
    settings.add_topic("nothing covers this", [])
    assert settings.enabled_sources() == [*before, "universetoday"]
    assert settings.about() == ["space", "nothing covers this"]
    space, nothing = settings.all_tabs()[1:3]
    assert (space["slug"], space["sources"], space["unmatched"]) == ("space", ("universetoday", before[0]), False)
    assert nothing["unmatched"] and nothing["sort"] == "recommended"


def test_added_sources_are_followed_once(store):
    settings.set_enabled_sources(["hn"])
    settings.add_sources(["jvns", "hn"])
    settings.add_sources(["jvns"])
    assert settings.added_sources() == ["jvns", "hn"] and settings.enabled_sources() == ["hn", "jvns"]


def test_set_sort(store):
    settings.add_topic("space", ["universetoday"])
    assert settings.set_sort("space", "latest") and settings.set_sort("all", "latest")
    assert [t["sort"] for t in settings.all_tabs()] == ["latest", "latest", "latest"]  # History's never changes
    assert not settings.set_sort("history", "recommended") and not settings.set_sort("nope", "latest")


def test_set_tabs_keeps_what_is_valid(store):
    settings.set_tabs(
        [
            {"builtin": "history", "hidden": True},
            {"name": "Space", "sources": ["universetoday", "nope"], "sort": "latest"},
            {"name": "space", "sources": ["hn"]},  # the same name again
            {"name": "  "},
            {"name": "All"},  # taken by the built-in tab
            {"name": "Empty", "hidden": True},
            {"name": "Old kind", "media": ["blog", "nope"], "topics": ["ai"], "sources": ["jvns", "simonw"]},
            {"builtin": "all", "sort": "latest"},
        ]
    )
    all_tab, space, empty, old, history = settings.all_tabs()
    assert (all_tab["sort"], all_tab["hidden"], history["hidden"]) == ("latest", False, True)
    assert (space["name"], space["sources"], space["sort"], space["unmatched"]) == (
        "Space",
        ("universetoday",),
        "latest",
        False,
    )
    assert empty["unmatched"] and empty["hidden"]
    # jvns writes about software, not AI: the tab's topics leave it out.
    assert (old["media"], old["topics"], old["sources"]) == (("blog",), ("ai",), ("simonw",))
    assert [t["name"] for t in settings.tabs()] == ["All", "Space", "Old kind"]


def test_set_tabs_caps_the_topics_and_drops_interests_without_a_tab(store):
    settings.set_about(["a", "gone"], [])
    settings.set_tabs([{"name": n} for n in "abcdefgh"])
    assert tab_names() == ["All", *"abcdef", "History"] and settings.about() == ["a"]


def test_interests_stay_while_their_tabs_are_still_to_come(store):
    settings.set_about(["black holes"], [])
    settings.set_guide("picking")
    settings.set_tabs([{"builtin": "all"}])
    assert settings.about() == ["black holes"]


def test_more_tabs_than_allowed_in_the_file_show_the_first(store, caplog):
    settings.save(settings.load() | {"tabs": [{"name": f"T{i}"} for i in range(8)]})
    assert tab_names() == ["All", *(f"T{i}" for i in range(6)), "History"]
    assert "ignoring ['T6', 'T7']" in caplog.text


def test_with_every_tab_hidden_all_still_shows(store):
    settings.set_tabs([{"builtin": "all", "hidden": True}, {"builtin": "history", "hidden": True}])
    assert [t["slug"] for t in settings.tabs()] == ["all"]


def test_reset_goes_back_to_a_new_install(store):
    settings.set_name("Ada")
    settings.set_guide("done")
    settings.reset()
    assert settings.name() == "" and settings.guide() == "welcome"
