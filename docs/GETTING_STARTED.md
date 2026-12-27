# LENS — Getting Started

Complete guide to bringing up the full LENS stack locally or on GCP.

---

## Option A — One-command local install

```bash
bash install.sh
```

This is the recommended first-time setup path. The script:

1. Checks your hardware against minimum requirements (RAM, CPU, disk, Docker RAM)
2. Validates all required env vars in `server/.env`
3. Builds all Docker images
4. Starts `lens_postgres`, `lens_redis`, `lens_api`, `lens_client`, `lens_ollama`
5. Waits for PostgreSQL to be ready
6. Runs `prisma migrate deploy` inside the container
7. Runs `prisma/seed.ts` to seed default users, personas, and project

After the script completes, LENS is live at:

- **UI** → http://localhost:5173
- **API** → http://localhost:3000

### Seed credentials

| Role | Email | Password |
|---|---|---|
| Sovereign Admin | `sovereign@lens.com` | Password encrypted into `SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED` |
| Tenant Admin | `admin@lens.com` | Generated, printed once by the seed |
| Doer | `doer@lens.com` | Generated, printed once by the seed |
| Reviewer | `reviewer@lens.com` | Generated, printed once by the seed |
| Client | `client@lens.com` | Generated, printed once by the seed |

The seed generates a random password for each new user and prints it once, so save the output. Existing users keep their password. The same applies to the Lixedin admin unless `ADMIN_PASSWORD` is set.

Community Edition includes one tenant and ten active people in it. The people created by the seed count towards the ten. Built-in agents do not.

### Flags

```bash
bash install.sh                # full build + start + migrate + seed
bash install.sh --seed-only    # re-seed LixedIn + LENS in running containers
bash install.sh --reset        # wipe LixedIn + LENS DBs + reseed (5-second abort window)

# or via Makefile
make install
make seed
make reset
```

---

## Option B — GCP Compute Engine

```bash
bash install-gcp.sh
```

Runs entirely from your local machine. Requires `gcloud` CLI authenticated (`gcloud auth login`).

The script:
1. Shows a sizing table (e2-standard-2 → n2-standard-8, $/month estimates)
2. Prompts for project ID, zone, VM name, machine type, disk size
3. Reads secrets from your local `server/.env` (or prompts for each)
4. Creates the VM with Ubuntu 22.04 LTS + SSD boot disk
5. Opens firewall rules for ports 80/443, 3000, 5173
6. SSHs into the VM and runs the bootstrap:
   - Installs Docker Engine
   - Clones the LENS repo
   - Writes `server/.env` with production values
   - `docker compose build && up -d`
   - Waits for Postgres, runs migrations, seeds
   - Installs `lens-docker.service` for auto-start on reboot

```bash
bash install-gcp.sh --teardown   # delete VM + firewall rules
```

---

## Manual setup (if not using install.sh)

### Prerequisites

| Requirement | Version |
|---|---|
| Docker Desktop | 4.x+ (with Compose v2) |
| Node.js | 20+ (optional — only for running outside Docker) |

### 1. Environment

Edit `server/.env`. Minimum required:

```env
ANTHROPIC_API_KEY=sk-ant-...
JWT_SECRET=<openssl rand -hex 32>
JWT_REFRESH_SECRET=<openssl rand -hex 32>
LENS_SECRET_VAULT_KEY=<openssl rand -hex 32>
SOVEREIGN_ADMIN_PASSWORD_KEY=<written to .env by scripts/create-admin-password.mjs>
SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED=<written to .env by scripts/create-admin-password.mjs>
LENS_MAX_TENANTS=1
LENS_ENABLED_TOOLSETS=code_executor,internet_access,pdf_renderer
```

Generate secrets quickly:

```bash
openssl rand -hex 32   # use three times for JWT_SECRET, JWT_REFRESH_SECRET, LENS_SECRET_VAULT_KEY
```

Create the encrypted Sovereign Admin password with `node scripts/create-admin-password.mjs`. It writes both values to the root `.env`, which the API container reads.

### 2. Build and start

```bash
bash scripts/ensure-lixedin-secrets.sh
docker compose build
docker compose up -d
```

### 3. Migrate and seed

```bash
# Migrate inside running container
docker exec \
  -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
  lens_api npx prisma migrate deploy --schema /app/prisma/schema.prisma

# Seed LixedIn admin/migrations first
docker exec \
  -e DATABASE_URL="postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db" \
  lixedin_api npm run seed:admin

# Seed LENS, which publishes public profiles into LixedIn
docker exec \
  -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
  -e SOVEREIGN_ADMIN_PASSWORD_KEY=<generated-key> \
  -e SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED=<encrypted-password> \
  lens_api npx tsx prisma/seed.ts
```

### 4. Verify

```bash
curl http://localhost:3000/health
# → {"status":"ok"}
```

---

## Local AI — Ollama

LENS ships with Ollama in Docker. Primary model: **qwen3:4b** · Fallback: **phi4:mini**.

```bash
docker compose up -d lens_ollama
# The lens_ollama_pull one-shot container pulls both models (~5 GB, ~5 min on first run)

docker exec lens_ollama ollama list
# NAME         SIZE
# qwen3:4b     2.5 GB
# phi4:mini    2.5 GB
```

Configure the Ollama provider in LENS at **Admin → Provider Configuration**:

| Field | Value |
|---|---|
| Provider Kind | `Ollama` |
| Provider Model | `qwen3:4b` |
| Provider Base URL | `http://ollama:11434/v1` |
| Vault Alias | `OLLAMA_API_KEY` |
| API Key | `ollama` (any string) |

> Use `http://ollama:11434/v1` (Docker container name), not `localhost:11434`.

---

## DLT — Hyperledger Fabric (optional)

LENS uses a two-org Fabric network for GASTI trust anchoring. Skip this unless you need immutable DLT records.

```bash
# Create DLT volumes (once)
docker volume create compose_orderer.example.com
docker volume create compose_peer0.org1.example.com
docker volume create compose_peer0.org2.example.com

# Start with DLT profile
docker compose --profile dlt up -d

# Create channel + deploy chaincode (first time)
cd ../agentic-ledger/fabric-samples/test-network
bash network.sh createChannel -c mychannel
bash network.sh deployCC -ccn agentic-ledger -ccp ../../chaincode-js -ccl javascript
```

Enable real ledger mode in `server/.env`:

```env
ENABLE_LEDGER_MOCK=false
```

---

## Kuzu Graph Explorer (optional)

```bash
ORG_ID=$(docker exec lens_postgres psql -U lens_user -d lens_db -t \
  -c "SELECT id FROM organizations WHERE name != 'SYSTEM' LIMIT 1;" | tr -d ' \n')

KUZU_ORG_ID=$ORG_ID KUZU_EXPLORER_MODE=READ_WRITE \
  docker compose -f docker-compose.kuzu.yml up -d
```

Explorer → http://localhost:8000

---

## Service Reference

| Container | Purpose | URL |
|---|---|---|
| `lens_api` | LENS backend API | `localhost:3000` |
| `lens_client` | LENS React UI | `localhost:5173` |
| `lens_postgres` | Primary database (pgvector enabled) | `localhost:5433` |
| `lens_redis` | Queue + cache (BullMQ) | `localhost:6379` |
| `lens_ollama` | Local AI inference | `localhost:11434` |
| `lens_kuzu_explorer` | Kuzu graph explorer | `localhost:8000` |
| `orderer.example.com` | Fabric orderer | `localhost:7050` |
| `peer0.org1.example.com` | Fabric peer Org1 | `localhost:7051` |
| `peer0.org2.example.com` | Fabric peer Org2 | `localhost:9051` |

---

## Admin — Personas

The **Personas** tab (Admin → Personas) is a unified view with a **Human / AI Agent** segmented control.

**Human** — DOER, REVIEWER, CLIENT, ADMIN roles. Full identity (email, password, login). Create via form or bulk CSV import.

**AI Agent** — two sub-sections:
- **Built-in LENS AI Agents** — auto-provisioned at org setup (`agent-doer@…`, `agent-reviewer@…`). Read-only (Provisioned lock badge). These are **AGI** — unrestricted skill access.
- **Custom AI Personas** — create with name, lane role (DOER/REVIEWER only), title, budget limit, and **skill pool** (typeahead multi-select). These are **ASI** — loop enforces the assigned skill whitelist.

---

## Admin — Skills Hub

Navigate to **Skills Hub** in the sidebar to browse, view, and manage the 150+ system skills. Skills live on disk at `server/src/skills/{name}/SKILL.md` and are volume-mounted to `/app/dist/skills/` in the container — edits are live immediately without rebuild.

Key skills:

| Skill | When to use |
|---|---|
| `db-workspace` | Create tables, import CSV, query data in the tenant-scoped Postgres schema |
| `gmail-campaign` | Send personalised HTML emails via Gmail MCP to a recipient list |
| `google-workspace` | Process Google Doc/Sheet/Slides exports |
| `coding` | General coding tasks |
| `deep-research` | Multi-source research and synthesis |

---

## Useful Commands

```bash
# All Makefile targets
make help

# API logs (live)
docker logs lens_api -f

# Re-seed without rebuild
make seed

# Full DB wipe + reseed
make reset

# Rebuild API only
docker compose build lens_api && docker compose up -d lens_api

# Check all container health
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

# Check Ollama models
docker exec lens_ollama ollama list

# Prune stale Fabric chaincode images
make prune-chaincode-images

# Tear down Fabric test-network + prune chaincode images
make fabric-down

# Stop all services
make dev-down
```
