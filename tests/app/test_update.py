import io
import subprocess
import sys

import pytest

from app import update


@pytest.fixture
def version_file(tmp_path, monkeypatch):
    monkeypatch.setattr(update, "VERSION", tmp_path / "VERSION")
    return update.VERSION


def test_an_install_knows_its_release(version_file):
    assert not update.managed()
    version_file.write_text("v0.2.0\n")
    assert update.managed() and update.current() == "v0.2.0"
    version_file.write_text("4b19d1b7c0ffee4b19d1b7c0ffee4b19d1b7c0ff\n")  # from before there were releases
    assert update.current() == "4b19d1b"


def test_a_git_checkout_shows_its_commit(version_file):
    commit, date = update.current().split()
    assert len(commit) >= 7 and date.startswith("(20")


def test_latest_release_reads_the_tag(monkeypatch):
    asked = []

    def urlopen(url, timeout):
        asked.append(url)
        return io.BytesIO(b'{"tag_name": "v0.3.0", "name": "0.3.0"}')

    monkeypatch.setattr(update.urllib.request, "urlopen", urlopen)
    assert update.latest_release() == "v0.3.0"
    assert asked == ["https://api.github.com/repos/DBvdHeijden/okaeri/releases/latest"]


def test_start_runs_the_updater_apart_from_the_server(tmp_path, monkeypatch):
    monkeypatch.setattr(update, "LOG", tmp_path / "data" / "okaeri.log")
    started = []
    monkeypatch.setattr(subprocess, "Popen", lambda args, **kwargs: started.append((args, kwargs)))
    update.start()
    ((args, kwargs),) = started
    assert args == [sys.executable, str(update.ROOT / "main.py"), "update"]
    assert kwargs["start_new_session"] and kwargs["stdout"].name == str(update.LOG)
