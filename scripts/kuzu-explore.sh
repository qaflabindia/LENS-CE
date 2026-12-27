#!/usr/bin/env bash
# Launch Kuzu Explorer pointed at a specific org's graph database.
#
# Usage:
#   ./scripts/kuzu-explore.sh              # auto-discovers the first org
#   ./scripts/kuzu-explore.sh <orgId>      # targets a specific org
#   ./scripts/kuzu-explore.sh --list       # list available org directories
#   KUZU_EXPLORER_MODE=READ_WRITE ./scripts/kuzu-explore.sh  # writable (server must be stopped)

set -euo pipefail

KUZU_DATA_DIR="./server/data/kuzu"
COMPOSE_FILE="./docker-compose.kuzu.yml"

# ── List mode ─────────────────────────────────────────────────────────────────
if [[ "${1:-}" == "--list" ]]; then
    echo "Available Kuzu org directories:"
    ls -1 "$KUZU_DATA_DIR" 2>/dev/null | sed 's/^/  /' || echo "  (none — run the server first to create data)"
    exit 0
fi

# ── Resolve org ID ────────────────────────────────────────────────────────────
ORG_ID="${1:-}"

if [[ -z "$ORG_ID" ]]; then
    # Try Postgres first (requires psql and DATABASE_URL from .env)
    if [[ -f ".env" ]]; then
        set -a; source .env; set +a
    fi

    if command -v psql &>/dev/null && [[ -n "${DATABASE_URL:-}" ]]; then
        ORG_ID=$(psql "$DATABASE_URL" -tAc 'SELECT id FROM "Organization" ORDER BY "createdAt" LIMIT 1' 2>/dev/null || true)
    fi

    # Fallback: pick the first non-empty directory under the kuzu data dir
    if [[ -z "$ORG_ID" ]]; then
        for dir in "$KUZU_DATA_DIR"/*/; do
            [[ -d "$dir" ]] || continue
            candidate=$(basename "$dir")
            # Skip empty directories — Kuzu DB has at least a catalog file
            if [[ -n "$(ls -A "$dir" 2>/dev/null)" ]]; then
                ORG_ID="$candidate"
                break
            fi
        done
    fi
fi

if [[ -z "$ORG_ID" ]]; then
    # Last resort: try node + @prisma/client on host to query the org
    if [[ -f "server/node_modules/.prisma/client/index.js" ]]; then
        ORG_ID=$(node --input-type=module <<'JSEOF' 2>/dev/null
import { PrismaClient } from './server/node_modules/.prisma/client/index.js';
const p = new PrismaClient();
const org = await p.organization.findFirst({
    where: { domain: { not: 'system.lens.internal' } },
    orderBy: { createdAt: 'asc' },
    select: { id: true }
});
await p.$disconnect();
if (org) console.log(org.id);
JSEOF
        )
    fi
fi

if [[ -z "$ORG_ID" ]]; then
    echo "ERROR: Could not determine org ID."
    echo ""
    echo "  Pass the org ID explicitly: $0 <orgId>"
    echo "  List available orgs: $0 --list"
    exit 1
fi

DB_PATH="$KUZU_DATA_DIR/$ORG_ID"
INIT_SCRIPT="$(dirname "$0")/init-kuzu-db.mjs"

# Auto-init the DB on the host if the directory is empty or missing.
# The kuzu native binary is incompatible with the Docker image, so we must
# initialise here (on the macOS/Linux host) rather than inside the container.
if [[ ! -d "$DB_PATH" ]] || [[ -z "$(ls -A "$DB_PATH" 2>/dev/null)" ]]; then
    echo "Kuzu DB not found for org '$ORG_ID' — initialising on host..."
    node "$INIT_SCRIPT" "$ORG_ID" "$KUZU_DATA_DIR"
fi

MODE="${KUZU_EXPLORER_MODE:-READ_ONLY}"

echo "Kuzu Explorer"
echo "  org:  $ORG_ID"
echo "  path: $DB_PATH"
echo "  mode: $MODE"
echo "  url:  http://localhost:8000"
echo ""

KUZU_ORG_ID="$ORG_ID" KUZU_EXPLORER_MODE="$MODE" \
    docker compose -f "$COMPOSE_FILE" up
