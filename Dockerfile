# The site: static files, built with Node and served by Caddy.
FROM node:26-slim AS build
WORKDIR /src
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci
COPY app/static app/static
COPY catalog catalog
COPY web web
# The release, shown in Settings › About.
ARG VERSION
RUN cd web && VITE_VERSION=$VERSION npm run build

FROM caddy:2-alpine AS web
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/web/dist /srv

# The publisher: fetches the feeds and embeds new stories, every 30 minutes.
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS publisher
WORKDIR /app
ENV UV_LINK_MODE=copy PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY app app
COPY catalog catalog
COPY scripts scripts
RUN useradd --create-home okaeri && mkdir -p data /stories && chown okaeri data /stories
USER okaeri
CMD ["sh", "-c", "while true; do .venv/bin/python scripts/publish_stories.py /stories || echo 'run failed, trying again in 30 minutes'; sleep 1800; done"]
