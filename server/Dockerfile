FROM node:20-slim AS base

WORKDIR /app

# ── System packages ──────────────────────────────────────────────────────────
# python3-venv is mandatory: without it, 'python3 -m venv' on Debian slim
# produces a venv with no pip (ensurepip is gated behind the package).
# Every agent task that writes a .py script and installs dependencies via the
# python_environment capability would fail silently without this package.
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    python3 \
    python3-pip \
    python3-venv \
    python3-setuptools \
    make \
    g++ \
    docker.io \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# ── Docker Compose plugin ────────────────────────────────────────────────────
# The docker.io apt package does not ship the compose plugin; install it manually.
RUN curl -SL "https://github.com/docker/compose/releases/download/v2.24.6/docker-compose-linux-aarch64" \
    -o /usr/local/bin/docker-compose \
    && chmod +x /usr/local/bin/docker-compose \
    && ln -s /usr/local/bin/docker-compose /usr/local/lib/docker/cli-plugins/docker-compose 2>/dev/null || true

# ── Python seed environment ──────────────────────────────────────────────────
# Two artefacts are baked into this image layer:
#
#   /opt/lens-python/
#       A fully isolated venv containing every Python package agents may need.
#       Used directly by the GEPA / skill-evolution pipeline (which runs inside
#       the API process, not in a tenant workspace).
#
#   /opt/lens-python-wheels/
#       A pre-downloaded wheel cache.  When an agent task calls
#       python_environment { action: "install" }, pip resolves packages from
#       this cache first (--find-links) before hitting PyPI, so installs are
#       fast and work in network-restricted deployments.
#
# Keep the core analytics versions in requirements-agent-baseline.txt. Add other
# shared packages to both commands below, then rebuild the image.

RUN python3 -m venv /opt/lens-python \
    && /opt/lens-python/bin/pip install --quiet --upgrade pip setuptools wheel

COPY requirements-agent-baseline.txt /opt/lens-python-baseline.txt

RUN /opt/lens-python/bin/pip install --quiet --no-cache-dir \
    # ── Data processing & spreadsheets ──────────────────────────────────────
    --requirement /opt/lens-python-baseline.txt \
    # ── Visualisation ────────────────────────────────────────────────────────
    # ── Machine learning & statistics ────────────────────────────────────────
    scikit-learn \
    scipy \
    # ── LLM SDK & GEPA skill-evolution ───────────────────────────────────────
    dspy-ai \
    anthropic \
    # ── Config, CLI, terminal output ─────────────────────────────────────────
    pyyaml \
    click \
    rich \
    python-dotenv \
    # ── HTTP clients ─────────────────────────────────────────────────────────
    requests \
    httpx \
    # ── Database connectors ──────────────────────────────────────────────────
    psycopg2-binary \
    # ── Document generation ──────────────────────────────────────────────────
    python-docx \
    reportlab \
    pillow \
    # ── Utilities ────────────────────────────────────────────────────────────
    tabulate \
    jinja2 \
    tqdm

# Pre-download the same set as wheel files so tenant venvs can install offline.
# Wheels are built for the current platform; the cache is safe to share across
# all tenant venvs on the same host.
RUN /opt/lens-python/bin/pip download --quiet \
    --dest /opt/lens-python-wheels \
    --requirement /opt/lens-python-baseline.txt \
    scikit-learn scipy \
    dspy-ai anthropic \
    pyyaml click rich python-dotenv \
    requests httpx \
    psycopg2-binary \
    python-docx reportlab pillow \
    tabulate jinja2 tqdm \
    && echo "[lens-python] seed venv ready — $(ls /opt/lens-python-wheels | wc -l) wheels cached"

# ── Node.js application ──────────────────────────────────────────────────────
COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci

COPY . .

RUN npx prisma generate

# Compile TypeScript
RUN npm run build

# Copy non-TypeScript assets (SKILL.md files, prompts) into dist/ so the
# runtime path resolution (../skills relative to dist/services/) works.
RUN cp -r src/skills dist/skills && cp -r src/prompts dist/prompts

EXPOSE 3000

CMD ["node", "dist/index.js"]
