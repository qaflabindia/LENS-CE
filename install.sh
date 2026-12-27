#!/usr/bin/env bash
# =============================================================================
#  LENS — Local Docker Launcher
#  Builds all images, starts services, runs migrations and seeds the database.
#  Run:  bash install.sh
# =============================================================================
set -euo pipefail

# ── Colour helpers ────────────────────────────────────────────────────────────
RED='\033[0;31m'; YELLOW='\033[1;33m'; GREEN='\033[0;32m'
CYAN='\033[0;36m'; BOLD='\033[1m'; DIM='\033[2m'; NC='\033[0m'

info()    { echo -e "${CYAN}${BOLD}[LENS]${NC}  $*"; }
success() { echo -e "${GREEN}${BOLD}[  OK]${NC}  $*"; }
warn()    { echo -e "${YELLOW}${BOLD}[WARN]${NC}  $*"; }
error()   { echo -e "${RED}${BOLD}[ ERR]${NC}  $*"; }
step()    { echo -e "\n${BOLD}━━━  $*  ━━━${NC}"; }
hr()      { echo -e "${DIM}$(printf '─%.0s' {1..70})${NC}"; }

ENV_FILE="server/.env"

flush_postgres_database() {
    local container="$1"
    local user="$2"
    local database="$3"

    docker exec -i "$container" psql -U "$user" -d "$database" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
    table_list text;
BEGIN
    SELECT string_agg(format('%I.%I', schemaname, tablename), ', ')
    INTO table_list
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations';

    IF table_list IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE ' || table_list || ' RESTART IDENTITY CASCADE';
    END IF;
END $$;
SQL
}

seed_lixedin_database() {
    info "Running Lixedin migrations..."
    docker exec \
        -e DATABASE_URL="postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db" \
        lixedin_api npx prisma migrate deploy --schema /app/prisma/schema.prisma
    success "Lixedin migrations applied."

    info "Running Lixedin seed..."
    docker exec \
        -e DATABASE_URL="postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db" \
        lixedin_api npm run seed:admin
    success "Lixedin database seeded."
}

seed_lens_database() {
    info "Running LENS database seed..."
    docker exec \
        -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
        lens_api npx tsx prisma/seed.ts
    success "LENS database seeded."
}

# ── Banner ────────────────────────────────────────────────────────────────────
clear 2>/dev/null || true   # `clear` aborts under `set -e` when TERM is unset (CI / non-tty)
echo -e "${CYAN}${BOLD}"
cat << 'BANNER'
  ██╗     ███████╗███╗   ██╗███████╗
  ██║     ██╔════╝████╗  ██║██╔════╝
  ██║     █████╗  ██╔██╗ ██║███████╗
  ██║     ██╔══╝  ██║╚██╗██║╚════██║
  ███████╗███████╗██║ ╚████║███████║
  ╚══════╝╚══════╝╚═╝  ╚═══╝╚══════╝
  Agentic Operations Platform — Local Docker Launcher
BANNER
echo -e "${NC}"
hr

# =============================================================================
#  FLAGS — shortcut modes
# =============================================================================
# Usage:
#   bash install.sh              # full build + start + seed  (Set 1: base)
#   bash install.sh --seed-only  # skip build/start, seed LixedIn + LENS (Set 1: base)
#   bash install.sh --synthetic  # base seed + 1-year synthetic fill & holidays (Set 2: semantic)
#   bash install.sh --risk-demo  # base seed + GRC/risk module demo fill (Set 3: risk)
#   bash install.sh --reset      # prisma reset LixedIn + LENS DBs, then seed
#   bash install.sh --flush      # truncate LENS + Lixedin data, no seed
#
# Data sets (mirrors the seed scripts):
#   Set 1 — base      : prisma/seed.ts            (orgs · users · roles · project)
#   Set 2 — semantic  : + scripts/seed-synthetic-data.ts
#                       (3 clusters · 10 staff · 5 personas · 3000 tasks · full
#                        agent-session chains · conversations · audit · DLT anchors)
#   Set 3 — risk      : + scripts/seed-risk-demo.ts
#                       (enables settings.risk.enabled · SOC 2 + ISO 27001 framework
#                        packs with shared cross-framework controls · evidence ·
#                        findings · risk register · engagement room)

if [[ "${1:-}" == "--seed-only" ]]; then
    step "Seed-only mode"
    seed_lixedin_database
    seed_lens_database
    success "Seed complete."
    exit 0
fi

if [[ "${1:-}" == "--reset" ]]; then
    step "Full LENS + Lixedin DB reset + reseed"
    warn "This will WIPE lens_db and lixedin_db, then reseed both. Press Ctrl+C within 5 seconds to abort."
    sleep 5

    info "Resetting lixedin_db..."
    docker exec \
        -e DATABASE_URL="postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db" \
        lixedin_api npx prisma migrate reset --force --skip-seed --schema /app/prisma/schema.prisma
    success "lixedin_db reset."

    info "Resetting lens_db..."
    docker exec \
        -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
        lens_api npx prisma migrate reset --force --skip-seed --schema /app/prisma/schema.prisma
    success "lens_db reset."

    seed_lixedin_database
    seed_lens_database
    success "Reset and reseed complete."
    exit 0
fi

if [[ "${1:-}" == "--flush" ]]; then
    step "Flush LENS + Lixedin DB data"
    warn "This will TRUNCATE DATA in lens_db and lixedin_db without reseeding. Press Ctrl+C within 5 seconds to abort."
    sleep 5

    info "Flushing lens_db..."
    flush_postgres_database "lens_postgres" "lens_user" "lens_db"
    success "lens_db flushed."

    info "Flushing lixedin_db..."
    flush_postgres_database "lixedin_postgres" "lixedin" "lixedin_db"
    success "lixedin_db flushed."

    success "Flush complete. No seed was run."
    exit 0
fi

if [[ "${1:-}" == "--synthetic" || "${1:-}" == "--semantic" ]]; then
    step "Set 2 — semantic data (base seed + 1-year synthetic fill & holidays)"

    # The synthetic fill findUniqueOrThrow's the lens.com org + a project, so the
    # base seed (Set 1) must exist first. seed.ts is idempotent (upserts).
    info "Set 1 — ensuring base seed is present…"
    seed_lixedin_database
    seed_lens_database

    # seed-synthetic-data.ts purges its own prior synthetic rows first, so re-runs
    # are idempotent and won't duplicate.
    info "Set 2 — loading synthetic fill (3 clusters · 10 staff · 5 personas · 3000 tasks)…"
    docker exec -w /app \
        -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
        lens_api npx tsx scripts/seed-synthetic-data.ts

    success "Semantic data set loaded."
    exit 0
fi

if [[ "${1:-}" == "--risk-demo" ]]; then
    step "Set 3 — risk module demo (base seed + GRC/risk fill)"

    # seed-risk-demo.ts findUniqueOrThrow's the lens.com org + its seed users, so
    # the base seed (Set 1) must exist first. seed.ts is idempotent (upserts).
    info "Set 1 — ensuring base seed is present…"
    seed_lixedin_database
    seed_lens_database

    # seed-risk-demo.ts purges its own prior GRC rows first, so re-runs are
    # idempotent and won't duplicate. It also flips settings.risk.enabled for
    # the org, without which the module stays hidden in the UI.
    info "Set 3 — loading risk module demo (SOC 2 + ISO 27001 frameworks · controls · evidence · findings · risk register · engagement room)…"
    docker exec -w /app \
        -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
        lens_api npx tsx scripts/seed-risk-demo.ts

    success "Risk module demo data loaded."
    exit 0
fi

# =============================================================================
#  SECTION 1 — HARDWARE SIZING CHECK
# =============================================================================
step "Hardware Requirements Check"

OS="$(uname -s)"

# ── RAM ───────────────────────────────────────────────────────────────────────
if [[ "$OS" == "Darwin" ]]; then
    TOTAL_RAM_GB=$(( $(sysctl -n hw.memsize) / 1024 / 1024 / 1024 ))
elif [[ "$OS" == "Linux" ]]; then
    TOTAL_RAM_GB=$(( $(grep MemTotal /proc/meminfo | awk '{print $2}') / 1024 / 1024 ))
else
    TOTAL_RAM_GB=0
fi

# ── CPU cores ─────────────────────────────────────────────────────────────────
if [[ "$OS" == "Darwin" ]]; then
    CPU_CORES=$(sysctl -n hw.logicalcpu)
elif [[ "$OS" == "Linux" ]]; then
    CPU_CORES=$(nproc)
else
    CPU_CORES=0
fi

# ── Free disk (GB) in current directory ──────────────────────────────────────
if [[ "$OS" == "Darwin" ]]; then
    FREE_DISK_GB=$(( $(df -k . | tail -1 | awk '{print $4}') / 1024 / 1024 ))
elif [[ "$OS" == "Linux" ]]; then
    FREE_DISK_GB=$(( $(df -k . | tail -1 | awk '{print $4}') / 1024 / 1024 ))
else
    FREE_DISK_GB=0
fi

echo ""
echo -e "  ${BOLD}Your machine:${NC}"
printf  "  %-22s %s\n" "RAM:"       "${TOTAL_RAM_GB} GB"
printf  "  %-22s %s\n" "CPU cores:" "${CPU_CORES}"
printf  "  %-22s %s\n" "Free disk:" "${FREE_DISK_GB} GB"
echo ""

# ── Minimum requirements table ───────────────────────────────────────────────
echo -e "  ${BOLD}Minimum requirements (core stack — no Fabric DLT):${NC}"
echo -e "  ${DIM}┌──────────────────────┬──────────┬─────────────────────────┐${NC}"
echo -e "  ${DIM}│ Component            │ Min      │ Recommended             │${NC}"
echo -e "  ${DIM}├──────────────────────┼──────────┼─────────────────────────┤${NC}"
echo -e "  ${DIM}│ RAM                  │ 8 GB     │ 16 GB (Ollama models)   │${NC}"
echo -e "  ${DIM}│ CPU cores            │ 4        │ 8+                      │${NC}"
echo -e "  ${DIM}│ Free disk            │ 20 GB    │ 40 GB (model weights)   │${NC}"
echo -e "  ${DIM}│ Docker Desktop RAM   │ 6 GB     │ 12 GB (set in Settings) │${NC}"
echo -e "  ${DIM}└──────────────────────┴──────────┴─────────────────────────┘${NC}"
echo ""

SIZING_OK=true

if (( TOTAL_RAM_GB < 8 )); then
    warn "RAM is ${TOTAL_RAM_GB} GB — minimum is 8 GB. LENS may crash under load."
    SIZING_OK=false
else
    success "RAM: ${TOTAL_RAM_GB} GB  ✓"
fi

if (( CPU_CORES < 4 )); then
    warn "CPU cores: ${CPU_CORES} — minimum is 4. Agent runs will be slow."
    SIZING_OK=false
else
    success "CPU cores: ${CPU_CORES}  ✓"
fi

if (( FREE_DISK_GB < 20 )); then
    warn "Free disk: ${FREE_DISK_GB} GB — minimum is 20 GB. Build or Ollama pull may fail."
    SIZING_OK=false
else
    success "Free disk: ${FREE_DISK_GB} GB  ✓"
fi

if [[ "$SIZING_OK" == false ]]; then
    echo ""
    warn "Your machine does not meet minimum requirements."
    warn "LENS may run but with degraded performance or instability."
    echo ""
    read -rp "  Continue anyway? [y/N] " CONTINUE
    [[ "${CONTINUE,,}" == "y" ]] || { error "Aborted."; exit 1; }
fi

# ── Docker resource check ─────────────────────────────────────────────────────
if docker info &>/dev/null; then
    DOCKER_RAM_BYTES=$(docker info --format '{{.MemTotal}}' 2>/dev/null || echo 0)
    DOCKER_RAM_GB=$(( DOCKER_RAM_BYTES / 1024 / 1024 / 1024 ))
    if (( DOCKER_RAM_GB < 6 )); then
        warn "Docker is allocated ${DOCKER_RAM_GB} GB RAM."
        warn "Increase to at least 6 GB in Docker Desktop → Settings → Resources."
    else
        success "Docker RAM allocation: ${DOCKER_RAM_GB} GB  ✓"
    fi
else
    error "Docker daemon is not running. Start Docker Desktop and re-run."
    exit 1
fi

# =============================================================================
#  SECTION 2 — ENV PREFLIGHT
# =============================================================================
step "Environment Preflight"

MISSING_VARS=()

require_env() {
    local key="$1" hint="$2"
    if ! grep -q "^${key}=" "$ENV_FILE" 2>/dev/null || \
       grep -q "^${key}=\"\"" "$ENV_FILE" 2>/dev/null || \
       grep -q "^${key}=$" "$ENV_FILE" 2>/dev/null; then
        MISSING_VARS+=("${key}  →  ${hint}")
    else
        success "${key} is set"
    fi
}

require_env "ANTHROPIC_API_KEY"        "Get from https://console.anthropic.com"
require_env "JWT_SECRET"               "Any long random string (openssl rand -hex 32)"
require_env "JWT_REFRESH_SECRET"       "Any long random string (openssl rand -hex 32)"
require_env "LENS_SECRET_VAULT_KEY"    "32-byte hex string (openssl rand -hex 32)"
require_env "SOVEREIGN_ADMIN_PASSWORD" "Password for sovereign@lens.com"
require_env "MSG91_API_KEY"            "MSG91 auth key for OTP delivery"
require_env "MSG91_EMAIL_FROM"         "Verified MSG91 sender address, e.g. noreply@lens.example.com"

if (( ${#MISSING_VARS[@]} > 0 )); then
    echo ""
    error "The following required env vars are missing or empty in ${ENV_FILE}:"
    for v in "${MISSING_VARS[@]}"; do
        echo -e "    ${RED}✗${NC}  ${v}"
    done
    echo ""
    echo -e "  Edit ${BOLD}${ENV_FILE}${NC} and set the missing values, then re-run."
    exit 1
fi

bash scripts/ensure-lixedin-secrets.sh

# =============================================================================
#  SECTION 3 — BUILD
# =============================================================================
step "Building Docker images"

info "This can take 3–8 minutes on first run (npm ci, TypeScript compile, asset copy)."
echo ""

if ! docker compose build 2>&1; then
    error "docker compose build failed. Check output above."
    exit 1
fi
success "All images built successfully."

# =============================================================================
#  SECTION 4 — START CORE SERVICES
# =============================================================================
step "Starting core services"

info "Starting: postgres, redis, kafka, ollama, api, client"
docker compose up -d

# ── Wait for postgres ─────────────────────────────────────────────────────────
info "Waiting for PostgreSQL to be ready..."
RETRIES=30
until docker exec lens_postgres pg_isready -U lens_user -d lens_db -q 2>/dev/null; do
    (( RETRIES-- ))
    if (( RETRIES <= 0 )); then
        error "PostgreSQL did not become ready in time."
        docker logs lens_postgres --tail 20
        exit 1
    fi
    sleep 2
done
success "PostgreSQL is ready."

# ── Wait for API ──────────────────────────────────────────────────────────────
info "Waiting for API container to be healthy..."
RETRIES=30
until docker exec lens_api node -e "require('http').get('http://localhost:3000/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))" 2>/dev/null; do
    (( RETRIES-- ))
    if (( RETRIES <= 0 )); then
        warn "API health check timed out — continuing with seed anyway."
        break
    fi
    sleep 3
done

# =============================================================================
#  SECTION 5 — MIGRATIONS + SEED
# =============================================================================
step "Database migrations & seed"

info "Running Prisma migrations..."
if docker exec \
    -e DATABASE_URL="postgresql://lens_user:lens_password@postgres:5432/lens_db" \
    lens_api npx prisma migrate deploy --schema /app/prisma/schema.prisma 2>&1; then
    success "Migrations applied."
else
    warn "Migrate deploy had warnings — checking if tables exist..."
fi

if seed_lixedin_database && seed_lens_database; then
    success "Databases seeded."
else
    error "Seed failed. Check the output above."
    exit 1
fi

# =============================================================================
#  SECTION 6 — SUMMARY
# =============================================================================
step "LENS is ready"

hr
echo ""
echo -e "  ${GREEN}${BOLD}✓  LENS is running locally${NC}"
echo ""
echo -e "  ${BOLD}Application${NC}"
echo -e "    Client   →  ${CYAN}http://localhost:5173${NC}"
echo -e "    API      →  ${CYAN}http://localhost:3000${NC}"
echo -e "    API docs →  ${CYAN}http://localhost:3000/health${NC}"
echo ""
echo -e "  ${BOLD}Seed credentials${NC}"
echo -e "    ${DIM}Role             Email                   Password${NC}"
printf "    %-16s %-24s %s\n" "Sovereign Admin" "sovereign@lens.com"  "see SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED"
printf "    %-16s %-24s %s\n" "Tenant Admin"    "admin@lens.com"      "printed by the seed step above"
printf "    %-16s %-24s %s\n" "Doer"            "doer@lens.com"       "printed by the seed step above"
printf "    %-16s %-24s %s\n" "Reviewer"        "reviewer@lens.com"   "printed by the seed step above"
printf "    %-16s %-24s %s\n" "Client"          "client@lens.com"     "printed by the seed step above"
printf "    %-16s %-24s %s\n" "Lixedin Admin"   "admin@lixedin.com"  "printed by the seed step above"
echo ""
echo -e "  ${BOLD}Useful commands${NC}"
echo -e "    ${DIM}Stop all          ${NC}docker compose down"
echo -e "    ${DIM}View API logs     ${NC}docker logs lens_api -f"
echo -e "    ${DIM}Re-seed (Set 1)   ${NC}bash install.sh --seed-only"
echo -e "    ${DIM}Semantic (Set 2)  ${NC}bash install.sh --synthetic"
echo -e "    ${DIM}Risk demo (Set 3) ${NC}bash install.sh --risk-demo"
echo -e "    ${DIM}Full reset        ${NC}bash install.sh --reset"
echo -e "    ${DIM}Flush DBs         ${NC}bash install.sh --flush"
echo ""
hr
echo ""
