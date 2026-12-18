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

おかえり ("welcome back"): okaeri is a calm homepage on your own computer with the latest papers, blogs, forums and news in
science and tech. It learns what you like, and ranks your feed accordingly. You stay in control of your own data and algorithm.

![The okaeri homepage: a list of today's stories, with a slowly turning Lorenz figure beside it](.github/main_page.png)

## How it works

- You say what you like to read about. Each topic becomes a tab with its own sources.
- okaeri fetches those sources in the background.
- A tab shows stories newest first, or recommended. Recommended learns from what you open, like and hide.
- A small embedding model embeds all feeds and a ranker sorts the stories on your machine

More in [docs/](docs/README.md).

## Install

You need macOS, Linux or Windows, about 500 MB of disk, and internet for the first run.

macOS and Linux, in a terminal (or [read install.sh](install.sh) first):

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

The installer:

1. Installs [uv](https://docs.astral.sh/uv/) if you don't have it.
2. Puts okaeri in `~/okaeri` (`%USERPROFILE%\okaeri` on Windows).
3. Starts it as a background service that runs whenever you log in.
4. Opens http://okaeri.localhost:12362 in your browser and set it to your homepage

Then:

1. Answer the one question in the popup: what you like to read about.
2. Set the page as your browser's homepage.

The first run downloads the embedding model (~330 MB) and indexes your stories. That takes a few minutes.

## Good to know

- okaeri keeps running in the background. When new stories come in, a separate process ranks them. It uses up to
  two CPU cores and about 1.3 GB of memory for a short while, then exits.
- It only goes online to fetch your feeds, download the model once, and update itself when you ask
- It listens on `127.0.0.1` only: you open it on the computer it runs on.
- Windows support is new. Please [report problems](https://github.com/DBvdHeijden/okaeri/issues).
- okaeri comes as is. You run it at your own risk.

## Commands

Run these from the okaeri folder (`cd ~/okaeri`).

```sh
uv run main.py update     # get the latest version and restart
uv run main.py status     # share this when asking for help
uv run main.py logs       # the last 50 lines of the log
uv run main.py restart    # restart the services
uv run main.py uninstall  # removes the background service, keeps your data
```

Your data is `data/` and `settings.json` in the okaeri folder. Delete the folder to remove everything.

## Docs

| Page | About |
|---|---|
| [docs/architecture.md](docs/architecture.md) | The parts and the data |
| [docs/topics.md](docs/topics.md) | The welcome popup, topics and the setup guide |
| [docs/sources.md](docs/sources.md) | The catalog of about 160 sources, and adding your own |
| [docs/ranking.md](docs/ranking.md) | How Recommended scores a story |
| [docs/settings.md](docs/settings.md) | `settings.json` |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Run it for development, send a change |

## License

okaeri is free software under the [GNU Affero General Public License v3.0](LICENSE). If you share a changed
version, or run one for others as a service, you share its source under the same license. Contributions are
welcome and are licensed the same way.

Stories are embedded with [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2), licensed under the
[Apache License 2.0](https://ai.google.dev/gemma/docs/gemma_4_license).
