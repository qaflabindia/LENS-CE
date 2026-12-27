#!/usr/bin/env bash
# LENS production database maintenance for the GCP Compute Engine stack.
#
# Examples:
#   bash scripts/prod-db-maintenance.sh verify
#   bash scripts/prod-db-maintenance.sh seed
#   bash scripts/prod-db-maintenance.sh flush --confirm-prod-flush
#   bash scripts/prod-db-maintenance.sh flush-and-seed --confirm-prod-flush

set -euo pipefail

DEFAULT_PROJECT="${GCP_PROJECT:-}"
DEFAULT_ZONE="${GCP_ZONE:-asia-south1-a}"
DEFAULT_VM="${VM_NAME:-lens-vm}"
DEFAULT_REMOTE_DIR="${LENS_REMOTE_DIR:-}"

PROJECT="$DEFAULT_PROJECT"
ZONE="$DEFAULT_ZONE"
VM="$DEFAULT_VM"
REMOTE_DIR="$DEFAULT_REMOTE_DIR"
OPERATION=""
CONFIRM_PROD_FLUSH=false

usage() {
  cat <<EOF
Usage:
  bash scripts/prod-db-maintenance.sh <operation> [options]

Operations:
  verify          Print DB/service/workspace status.
  seed            Seed LENS and synchronize Lixedin.
  flush           Flush LENS + Lixedin DBs and uploaded workspace files.
  flush-and-seed  Flush everything, then seed and synchronize Lixedin.

Options:
  --project ID              GCP project. Required, or set GCP_PROJECT.
  --zone ZONE               GCP zone. Default: ${DEFAULT_ZONE}
  --vm NAME                 Compute Engine VM. Default: ${DEFAULT_VM}
  --remote-dir PATH         LENS directory on VM. Default: \$HOME/lens
  --confirm-prod-flush      Required for flush and flush-and-seed.
  -h, --help                Show this help.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    verify|seed|flush|flush-and-seed)
      OPERATION="$1"
      shift
      ;;
    --project=*)
      PROJECT="${1#*=}"
      shift
      ;;
    --project)
      PROJECT="${2:?Missing value for --project}"
      shift 2
      ;;
    --zone=*)
      ZONE="${1#*=}"
      shift
      ;;
    --zone)
      ZONE="${2:?Missing value for --zone}"
      shift 2
      ;;
    --vm=*)
      VM="${1#*=}"
      shift
      ;;
    --vm)
      VM="${2:?Missing value for --vm}"
      shift 2
      ;;
    --remote-dir=*)
      REMOTE_DIR="${1#*=}"
      shift
      ;;
    --remote-dir)
      REMOTE_DIR="${2:?Missing value for --remote-dir}"
      shift 2
      ;;
    --confirm-prod-flush)
      CONFIRM_PROD_FLUSH=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -z "$OPERATION" ]]; then
  usage >&2
  exit 2
fi

if [[ -z "$PROJECT" ]]; then
  echo "Set the GCP project with --project or GCP_PROJECT." >&2
  exit 2
fi

if [[ "$OPERATION" == "flush" || "$OPERATION" == "flush-and-seed" ]]; then
  if [[ "$CONFIRM_PROD_FLUSH" != true ]]; then
    echo "Refusing destructive prod flush without --confirm-prod-flush." >&2
    echo "Target would be: project=${PROJECT}, zone=${ZONE}, vm=${VM}, remote_dir=${REMOTE_DIR:-\$HOME/lens}" >&2
    exit 3
  fi
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "gcloud is required." >&2
  exit 1
fi

shell_quote() {
  printf "%q" "$1"
}

REMOTE_SCRIPT="$(mktemp "${TMPDIR:-/tmp}/lens-prod-db-maintenance.XXXXXX.sh")"
trap 'rm -f "$REMOTE_SCRIPT"' EXIT

cat > "$REMOTE_SCRIPT" <<'REMOTE'
#!/usr/bin/env bash
set -euo pipefail

OPERATION="${OPERATION:?OPERATION is required}"
LENS_REMOTE_DIR="${LENS_REMOTE_DIR:-$HOME/lens}"

cd "$LENS_REMOTE_DIR"
LENS_REMOTE_DIR="$(pwd)"

COMPOSE=(sudo docker compose -f docker-compose.yml -f docker-compose.gcp.yml --profile dlt)

log() {
  echo "== $* =="
}

run_migrations() {
  log "Applying migrations"
  "${COMPOSE[@]}" run -T --rm --no-deps \
    -e DATABASE_URL=postgresql://lens_user:lens_password@postgres:5432/lens_db \
    api npx prisma migrate deploy --schema /app/prisma/schema.prisma

  "${COMPOSE[@]}" run -T --rm --no-deps \
    -e DATABASE_URL=postgresql://lixedin:lixedin@lixedin_postgres:5432/lixedin_db \
    lixedin_api npx prisma migrate deploy --schema /app/prisma/schema.prisma
}

flush_db() {
  local container="$1" user="$2" db="$3" label="$4"
  log "Flushing ${label} DB"

  local tables
  tables=$(sudo docker exec "$container" psql -U "$user" -d "$db" -Atc "SELECT string_agg(format('%I.%I', schemaname, tablename), ', ') FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';")

  if [[ -n "$tables" ]]; then
    sudo docker exec "$container" psql -U "$user" -d "$db" -v ON_ERROR_STOP=1 \
      -c "TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE;"
  else
    echo "No application tables found for ${label}."
  fi

  verify_empty_db "$container" "$user" "$db" "$label"
  sudo docker exec "$container" psql -U "$user" -d "$db" -Atc \
    "SELECT count(*) FROM \"_prisma_migrations\";" | sed "s/^/${label} migration rows preserved: /"
}

verify_empty_db() {
  local container="$1" user="$2" db="$3" label="$4"
  local check_sql
  check_sql=$(sudo docker exec "$container" psql -U "$user" -d "$db" -Atc "SELECT string_agg(format('SELECT %L AS table_name, count(*)::bigint AS row_count FROM %I.%I', tablename, schemaname, tablename), ' UNION ALL ') FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';")

  if [[ -n "$check_sql" ]]; then
    sudo docker exec "$container" psql -U "$user" -d "$db" -Atc \
      "WITH counts AS (${check_sql}) SELECT count(*) FROM counts WHERE row_count <> 0;" |
      sed "s/^/${label} non-empty app tables: /"
  fi
}

purge_shared_workspace() {
  log "Purging uploaded workspace files"
  sudo rm -rf "$LENS_REMOTE_DIR/shared"
  mkdir -p "$LENS_REMOTE_DIR/shared"

  if find "$LENS_REMOTE_DIR/shared" -mindepth 1 -print -quit | grep -q .; then
    echo "Shared workspace still has entries." >&2
    exit 1
  fi

  echo "Shared workspace empty"
}

start_services() {
  log "Starting app services"
  "${COMPOSE[@]}" up -d api client lixedin_api lixedin_ui

  for service in lens_api lens_client lixedin_api lixedin_ui; do
    local retries=40
    until [[ "$(sudo docker inspect "$service" --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' 2>/dev/null || true)" == "healthy" ]]; do
      retries=$((retries - 1))
      if [[ "$retries" -le 0 ]]; then
        echo "${service} did not become healthy in time." >&2
        sudo docker ps -a --format "{{.Names}}\t{{.Status}}" | grep -E "^(lens_api|lens_client|lixedin_api|lixedin_ui|lens_postgres|lixedin_postgres)" || true
        exit 1
      fi
      sleep 5
    done
  done
}

register_lixedin_publisher() {
  log "Registering Lixedin trusted publisher"
  python3 - <<'PYEOF'
import subprocess
from pathlib import Path

env = {}
for line in Path(".env").read_text().splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    env[key] = value

tenant_did = env.get("LIXEDIN_TENANT_DID", "").strip()
private_key_raw = env.get("LIXEDIN_PRIVATE_KEY_PEM", "")
if not tenant_did:
    raise SystemExit("LIXEDIN_TENANT_DID is missing from .env")
if not private_key_raw:
    raise SystemExit("LIXEDIN_PRIVATE_KEY_PEM is missing from .env")

private_key = private_key_raw.replace("\\n", "\n")
private_path = Path("/tmp/lens-prod-publisher.pem")
public_path = Path("/tmp/lens-prod-publisher.pub")
private_path.write_text(private_key)
private_path.chmod(0o600)

subprocess.run(
    ["openssl", "rsa", "-in", str(private_path), "-pubout", "-out", str(public_path)],
    check=True,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)
pub_key = public_path.read_text()
tenant_sql = tenant_did.replace("'", "''")

sql = f"""
INSERT INTO trusted_publishers ("id","tenantDid","name","publicKeyPem","status","trustedScopes","registeredAt","publicationCount")
VALUES (
  'lens-production-publisher',
  '{tenant_sql}',
  'LENS Production Publisher',
  $pk${pub_key}$pk$,
  'ACTIVE',
  '{{}}',
  NOW(),
  0
)
ON CONFLICT ("tenantDid") DO UPDATE SET
  "name" = EXCLUDED."name",
  "publicKeyPem" = EXCLUDED."publicKeyPem",
  "status" = 'ACTIVE',
  "trustedScopes" = '{{}}';
"""

subprocess.run(
    ["sudo", "docker", "exec", "-i", "lixedin_postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "lixedin", "-d", "lixedin_db"],
    input=sql.encode(),
    check=True,
)

private_path.unlink(missing_ok=True)
public_path.unlink(missing_ok=True)
PYEOF
}

seed_lens() {
  register_lixedin_publisher

  log "Seeding LENS"
  sudo docker exec \
    -e DATABASE_URL=postgresql://lens_user:lens_password@postgres:5432/lens_db \
    lens_api npx tsx prisma/seed.ts

  log "Resetting retryable Lixedin outbox rows"
  sudo docker exec lens_postgres psql -U lens_user -d lens_db -v ON_ERROR_STOP=1 -c \
    "UPDATE lixedin_publication_outbox SET status='PENDING',\"retryCount\"=0,\"lastError\"=NULL,\"scheduledAt\"=NOW() WHERE status IN ('FAILED','PROCESSING');"

  log "Draining Lixedin outbox"
  sudo docker exec \
    -e DATABASE_URL=postgresql://lens_user:lens_password@postgres:5432/lens_db \
    lens_api npx tsx -e "import { lixedinOutboxService } from './src/services/lixedin-outbox.service.ts'; (async () => { for (let i = 0; i < 5; i += 1) await lixedinOutboxService.drain(); })().catch((err) => { console.error(err); process.exit(1); });"
}

verify_seeded() {
  log "Seed verification"
  sudo docker exec lens_postgres psql -U lens_user -d lens_db -Atc "SELECT 'organizations=' || count(*) FROM organizations;"
  sudo docker exec lens_postgres psql -U lens_user -d lens_db -Atc "SELECT 'users=' || count(*) FROM users;"
  sudo docker exec lens_postgres psql -U lens_user -d lens_db -Atc "SELECT 'professional_identity_objects=' || count(*) FROM professional_identity_objects;"
  sudo docker exec lens_postgres psql -U lens_user -d lens_db -Atc "SELECT status || '=' || count(*) FROM lixedin_publication_outbox GROUP BY status ORDER BY status;"
  sudo docker exec lixedin_postgres psql -U lixedin -d lixedin_db -Atc "SELECT 'trusted_publishers=' || count(*) FROM trusted_publishers;"
  sudo docker exec lixedin_postgres psql -U lixedin -d lixedin_db -Atc "SELECT 'public_profiles=' || count(*) FROM public_profiles;"
  sudo docker exec lixedin_postgres psql -U lixedin -d lixedin_db -Atc "SELECT 'publication_event_logs=' || count(*) FROM publication_event_logs;"
}

verify_current() {
  log "Current status"
  sudo docker ps -a --format "{{.Names}}\t{{.Status}}" |
    grep -E "^(lens_api|lens_client|lixedin_api|lixedin_ui|lens_postgres|lixedin_postgres)" || true

  if [[ -d "$LENS_REMOTE_DIR/shared" ]] && find "$LENS_REMOTE_DIR/shared" -mindepth 1 -print -quit | grep -q .; then
    echo "Shared workspace has entries"
  else
    echo "Shared workspace empty"
  fi

  sudo docker exec lens_postgres psql -U lens_user -d lens_db -Atc "SELECT 'lens_migrations=' || count(*) FROM \"_prisma_migrations\";" || true
  sudo docker exec lixedin_postgres psql -U lixedin -d lixedin_db -Atc "SELECT 'lixedin_migrations=' || count(*) FROM \"_prisma_migrations\";" || true
  verify_seeded || true
}

flush_all() {
  run_migrations
  flush_db lens_postgres lens_user lens_db LENS
  flush_db lixedin_postgres lixedin lixedin_db Lixedin
  purge_shared_workspace
  start_services
}

case "$OPERATION" in
  verify)
    verify_current
    ;;
  seed)
    start_services
    seed_lens
    verify_seeded
    verify_current
    ;;
  flush)
    flush_all
    verify_current
    ;;
  flush-and-seed)
    flush_all
    seed_lens
    verify_seeded
    verify_current
    ;;
  *)
    echo "Unknown remote operation: $OPERATION" >&2
    exit 2
    ;;
esac
REMOTE

echo "Target: project=${PROJECT}, zone=${ZONE}, vm=${VM}, remote_dir=${REMOTE_DIR:-\$HOME/lens}"
echo "Operation: ${OPERATION}"

gcloud compute scp "$REMOTE_SCRIPT" "${VM}:/tmp/lens-prod-db-maintenance.sh" \
  --project="$PROJECT" \
  --zone="$ZONE"

REMOTE_COMMAND="OPERATION=$(shell_quote "$OPERATION")"
if [[ -n "$REMOTE_DIR" ]]; then
  REMOTE_COMMAND+=" LENS_REMOTE_DIR=$(shell_quote "$REMOTE_DIR")"
fi
REMOTE_COMMAND+=" bash /tmp/lens-prod-db-maintenance.sh"

gcloud compute ssh "$VM" \
  --project="$PROJECT" \
  --zone="$ZONE" \
  --command="$REMOTE_COMMAND"
