import asyncio
import json

import numpy as np
import pytest

from app import embed, settings
from app.embed import CATALOG_VECTORS, MODEL, catalog_texts, text_key
from app.sources import BY_ID
from tests.conftest import article, item, set_topics, topic
from tests.conftest import embed as save


def test_catalog_vectors_match_the_catalog():
    # The welcome popup's map reads these; after changing sources or tags, run `uv run scripts/sample_sources.py`.
    shipped = np.load(CATALOG_VECTORS)
    assert shipped["model"] == MODEL
    assert set(shipped["keys"].tolist()) == {text_key(t) for t in catalog_texts()}


def fake_embedder(texts: list[str]) -> np.ndarray:
    return np.array([[len(t), 1] for t in texts], np.float32)


def test_text_key_is_stable_and_not_a_story_key():
    assert text_key("black holes") == text_key("black holes") != text_key("black hole")
    assert text_key("black holes").startswith("okaeri:")


def test_documents():
    assert embed.document(article("a")) == "title: none | text: a"
    long = article("a", summary="x" * 900)
    assert embed.document(long) == "title: a | text: " + "x" * embed.SUMMARY_CHARS
    assert embed.about_document("black holes") == "task: search result | query: black holes"
    assert embed.topic_document("space").startswith("title: space | text: ")
    source = embed.source_document(BY_ID["universetoday"])
    assert source.startswith("title: Universe Today | text: ") and embed.TAG_DESCRIPTIONS["space"] in source


def test_stored_vectors_come_back_as_they_went_in(store):
    save(store, {"a": [0.5, 0.25]})
    assert embed.stored_vectors(store)["a"].tolist() == [0.5, 0.25]


def test_tokenizer_pads_to_the_longest_and_cuts_at_the_limit(tmp_path, monkeypatch):
    vocab = {"<pad>": 0, "a": 1, "b": 2}
    model = {"type": "WordLevel", "vocab": vocab, "unk_token": "<pad>"}
    path = tmp_path / "tokenizer.json"
    path.write_text(json.dumps({"version": "1.0", "pre_tokenizer": {"type": "Whitespace"}, "model": model}))
    monkeypatch.setattr(embed, "MAX_TOKENS", 3)
    short, long = embed.load_tokenizer(str(path))(["a", "a b a b"])
    assert (short.ids, short.attention_mask) == ([1, 0, 0], [1, 0, 0])
    assert (long.ids, long.attention_mask) == ([1, 2, 1], [1, 1, 1])


def test_model_downloaded_goes_by_the_finished_file(tmp_path, monkeypatch):
    monkeypatch.setattr(embed, "MODEL_DIR", tmp_path)
    assert not embed.model_downloaded()
    (tmp_path / "onnx").mkdir()
    (tmp_path / "onnx" / "model_quantized.onnx_data").touch()
    assert embed.model_downloaded()


def test_download_progress_counts_what_is_in(tmp_path, monkeypatch):
    monkeypatch.setattr(embed, "MODEL_DIR", tmp_path)
    monkeypatch.setattr(embed, "MODEL_BYTES", 100)
    assert embed.download_progress() == 0
    (tmp_path / "part.incomplete").write_bytes(b"x" * 40)
    assert embed.download_progress() == 0.4
    (tmp_path / "rest").write_bytes(b"x" * 80)  # and a few small files of the downloader's own
    assert embed.download_progress() == 1


def test_pending_is_the_feed_and_what_you_rated_less_what_is_embedded(store):
    settings.change(following=["jvns"])
    store.save_fetch("jvns", [item("https://jvns.ca/new"), item("https://jvns.ca/done")], None, None)
    store.save_fetch("hn", [item("https://example.com/opened")], None, None)  # not followed, but you opened it
    store.add_event("click", "example.com/opened")
    store.add_event("click", "example.com/gone")  # no longer stored
    save(store, {"jvns.ca/done": [1, 0]})
    assert {a.key for a in embed.pending(store)} == {"jvns.ca/new", "example.com/opened"}


def test_pending_texts_are_your_topics_and_the_catalog(store):
    set_topics(topic("Space", about=["black  holes", "", "stars"]), topic("Compilers"))
    texts = embed.pending_texts(store)
    assert texts[:3] == [embed.about_document(p) for p in ("black holes", "stars", "Compilers")]
    assert len(texts) == 3 + len(embed.catalog_texts())
    save(store, {text_key(t): [1, 0] for t in texts[:-1]})
    assert embed.pending_texts(store) == texts[-1:]


def test_embed_new_embeds_texts_and_stories_in_batches(store, monkeypatch):
    monkeypatch.setattr(embed, "BATCH", 2)
    monkeypatch.setattr(embed, "catalog_texts", lambda: ["one", "two", "three"])
    settings.change(following=["jvns"])
    store.save_fetch("jvns", [item(f"https://jvns.ca/{n}", summary="s" * n) for n in range(3)], None, None)
    batches = []

    def embedder(texts):
        batches.append(len(texts))
        return fake_embedder(texts)

    embed.embed_new(store, embedder)
    assert batches == [2, 1, 2, 1]
    assert store.embedded_keys(MODEL) == {text_key(t) for t in ("one", "two", "three")} | {
        f"jvns.ca/{n}" for n in range(3)
    }
    assert not embed.pending(store) and not embed.pending_texts(store)


def test_shipped_catalog_vectors_fill_what_the_store_lacks(store):
    texts = embed.catalog_texts()
    save(store, {text_key(texts[0]): [9, 9]})  # already there: left alone
    embed.load_catalog_vectors(store)
    vectors = embed.stored_vectors(store)
    assert {text_key(t) for t in texts} <= vectors.keys()
    assert vectors[text_key(texts[0])].tolist() == [9, 9] and len(vectors[text_key(texts[1])]) == embed.DIMS


def test_catalog_vectors_of_another_model_are_ignored(store, tmp_path, monkeypatch):
    monkeypatch.setattr(embed, "CATALOG_VECTORS", tmp_path / "vectors.npz")
    monkeypatch.setattr(embed, "catalog_texts", lambda: ["one", "two", "three"])
    embed.write_catalog_vectors(fake_embedder)
    embed.load_catalog_vectors(store)
    assert store.embedded_keys(MODEL) == {text_key(t) for t in ("one", "two", "three")}
    monkeypatch.setattr(embed, "MODEL", "another-model")
    embed.load_catalog_vectors(store)
    assert store.embedded_keys("another-model") == set()


class FakeChild:
    """Stands in for the embedding process: answers each line with one vector per text."""

    def __init__(self):
        self.returncode, self.closed, self.lines = None, False, asyncio.Queue()
        self.stdin, self.stdout = self, self

    def write(self, data: bytes) -> None:
        texts = json.loads(data)
        self.lines.put_nowait((json.dumps([[len(t), 1] for t in texts]) + "\n").encode() if texts else b"")

    async def drain(self) -> None:
        pass

    async def readline(self) -> bytes:
        return await self.lines.get()

    def close(self) -> None:
        self.closed = True


def test_live_embedder_keeps_one_child_and_stops_it(monkeypatch):
    started = []

    async def start(*args, **kwargs):
        started.append(FakeChild())
        return started[-1]

    monkeypatch.setattr(asyncio, "create_subprocess_exec", start)

    async def run():
        live = embed.LiveEmbedder()
        first = await live.embed(["ab"])
        second = await live.embed(["abc", "a"])
        assert first.tolist() == [[2, 1]] and second.tolist() == [[3, 1], [1, 1]] and len(started) == 1
        live.stop()
        assert started[0].closed and live.child is None
        with pytest.raises(RuntimeError, match="stopped"):  # the child died: no answer comes
            await live.embed([])
        assert live.child is None
        live.idle.cancel()

    asyncio.run(run())


def test_the_embed_job_embeds_what_is_pending_at_low_priority(store, monkeypatch):
    monkeypatch.setattr(embed, "load_embedder", lambda: fake_embedder)
    monkeypatch.setattr(embed, "catalog_texts", lambda: ["one"])
    monkeypatch.setattr(embed.os, "nice", lambda n: None)
    embed.main()
    assert store.embedded_keys(MODEL) == {text_key("one")}


def test_the_serving_child_answers_each_line_with_its_vectors(monkeypatch, capsys):
    monkeypatch.setattr(embed, "load_embedder", lambda: fake_embedder)
    monkeypatch.setattr(embed, "BATCH", 2)
    monkeypatch.setattr(embed.sys, "stdin", ['["a", "bb", "ccc"]\n', '["dddd"]\n'])
    embed.serve()
    first, second = capsys.readouterr().out.splitlines()
    assert json.loads(first) == [[1, 1], [2, 1], [3, 1]] and json.loads(second) == [[4, 1]]
