from datetime import UTC, datetime, timedelta

import pytest

from app import settings, topics
from app.embed import MODEL
from app.models import Article, FetchedItem
from app.sources import BY_ID
from app.store import Store, open_store


async def no_model(texts: list[str]):
    raise AssertionError(f"a test would run the embedding model, for {texts}")


@pytest.fixture
def store(tmp_path, monkeypatch) -> Store:
    monkeypatch.setattr(settings, "PATH", tmp_path / "settings.json")
    path = tmp_path / "okaeri.db"
    monkeypatch.setenv("OKAERI_DB", str(path))
    monkeypatch.setattr(topics.live, "embed", no_model)
    return open_store(path)


def item(url: str, title: str = "", hours_ago: float = 1, **kw) -> FetchedItem:
    from app.fetch import item_key

    return FetchedItem(
        key=item_key(url),
        url=url,
        title=title or url,
        published_at=datetime.now(UTC) - timedelta(hours=hours_ago),
        **kw,
    )


def article(key: str, source_id: str = "jvns", hours_ago: float = 1, **kw) -> Article:
    return Article(
        id=key,
        title=key,
        url=f"https://{key}",
        source=BY_ID[source_id].name,
        source_id=source_id,
        published_at=datetime.now(UTC) - timedelta(hours=hours_ago),
        key=key,
        **{"source_ids": (source_id,), **kw},
    )


def embed(store: Store, vectors: dict[str, list[float]]) -> None:
    """Store made-up vectors, as the embedding model would its own."""
    import numpy as np

    store.save_embeddings(MODEL, [(key, np.array(v, np.float32).tobytes()) for key, v in vectors.items()])
