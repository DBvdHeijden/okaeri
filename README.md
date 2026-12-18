<p align="center">
  <img src=".github/lorenz.svg" alt="A Lorenz attractor, the figure on the okaeri homepage" width="300">
</p>

<h1 align="center">okaeri</h1>

<p align="center">
  <a href="https://github.com/DBvdHeijden/okaeri/actions/workflows/ci.yml"><img src="https://github.com/DBvdHeijden/okaeri/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <img src="https://img.shields.io/badge/python-3.12%2B-3776AB?logo=python&logoColor=white" alt="Python 3.12 or newer">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-C25A1E" alt="License: AGPL-3.0-or-later"></a>
  <a href="https://github.com/astral-sh/ruff"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/astral-sh/ruff/main/assets/badge/v2.json" alt="Ruff"></a>
</p>

<p align="center">
  おかえり ("welcome back"): okaeri is a calm homepage on your own computer for what's new in science and tech.<br>
  It learns what you like and ranks your feed. Your data and the algorithm stay locally on your machine.
</p>

![The okaeri homepage: tabs for your topics, a list of today's stories, and a slowly turning Lorenz figure beside it](.github/main_page.png)

You type out during the onboarding what you like to read about. Each topic becomes a tab with its own sources. A small embedding & ranking model on your machine ranks the stories by what you open, like and hide.

## Install

macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/DBvdHeijden/okaeri/main/install.sh | sh
```

Windows, in PowerShell:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/DBvdHeijden/okaeri/main/install.ps1 | iex"
```

With git:

```sh
git clone https://github.com/DBvdHeijden/okaeri.git && cd okaeri && uv run main.py install
```

The installer puts okaeri in `~/okaeri`, starts it as a background service and opens http://okaeri.localhost:12362. Set that page as your browser's homepage.

The first run downloads the embedding model (~330 MB) and indexes your stories. That takes a few minutes.

## Commands

Run these from the okaeri folder (`cd ~/okaeri`).

```sh
uv run main.py update     # get the latest release and restart (or: Settings › General)
uv run main.py status     # share this when asking for help
uv run main.py logs       # the last 50 lines of the log
uv run main.py restart    # restart the services
uv run main.py uninstall  # removes the background service, keeps your data
```

Your data is `data/` and `settings.json` in the okaeri folder. Delete the folder to remove everything.

## Good to know

- It goes online only to fetch your feeds, download the model once, and update itself when you ask.
- It listens on `127.0.0.1` only: you open it on the computer it runs on.
- Ranking new stories uses up to two CPU cores and about 1.3 GB of memory for a short while.
- Windows support is new. Please [report problems](https://github.com/DBvdHeijden/okaeri/issues).

## More

- [docs/](docs/README.md): how it works.
- [CONTRIBUTING.md](CONTRIBUTING.md): run it for development, send a change.
- License: [AGPL-3.0-or-later](LICENSE). Stories are embedded with
  [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2)
  ([Apache 2.0](https://ai.google.dev/gemma/docs/gemma_4_license)). okaeri comes as is.
