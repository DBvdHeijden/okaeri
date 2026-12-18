"""Which version this is, the latest release on GitHub, and starting an update from Settings.
`uv run main.py update` does the updating itself."""

import json
import subprocess
import sys
import urllib.request

from app import ROOT

REPO = "DBvdHeijden/okaeri"
VERSION = ROOT / "VERSION"  # the release an installer download came from; git checkouts don't have it
LOG = ROOT / "data" / "okaeri.log"


def managed() -> bool:
    """Installed by the installer, so okaeri can replace its own code. A git checkout updates with git."""
    return VERSION.exists()


def current() -> str:
    if managed():
        version = VERSION.read_text().strip()
        return version if version.startswith("v") else version[:7]  # before releases it held a commit
    return subprocess.run(
        ["git", "log", "-1", "--format=%h (%cs)"], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout.strip()


def latest_release() -> str:
    """The newest release's tag, like v0.2.0. OSError when GitHub can't be reached or there's no release."""
    with urllib.request.urlopen(f"https://api.github.com/repos/{REPO}/releases/latest", timeout=30) as response:
        return json.load(response)["tag_name"]


def start() -> None:
    """Run `main.py update` beside the server: it downloads the release, then restarts the service (and so us)."""
    LOG.parent.mkdir(exist_ok=True)
    # On Windows the update first ends the service's task, which would take a child in its job along.
    flags = subprocess.CREATE_BREAKAWAY_FROM_JOB | subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform == "win32" else 0
    with LOG.open("ab") as log:
        subprocess.Popen(
            [sys.executable, str(ROOT / "main.py"), "update"],
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
            start_new_session=True,
            creationflags=flags,
        )
