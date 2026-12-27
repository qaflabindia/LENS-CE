# lens-doctor

LENS platform health CLI — diagnose, monitor, alert, fix, and configure the full LENS stack.

---

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Environments: dev / prod](#environments)
4. [Morning Dashboard](#morning-dashboard)
5. [Deep Trace (--deep)](#deep-trace)
6. [Log Diagnosis (--logs)](#log-diagnosis)
7. [ETA Alerts (--eta)](#eta-alerts)
8. [Security Audit (--security)](#security-audit)
9. [Fix Mode (--fix)](#fix-mode)
10. [Config Mode (--config)](#config-mode)
    - [Container Resource Limits](#container-resource-limits)
    - [VM Resize](#vm-resize)
    - [Warning Tiers](#warning-tiers)
    - [Blocked Operations](#blocked-operations)
11. [Service Reference](#service-reference)
12. [State File & ETA Model](#state-file--eta-model)
13. [Exit Codes](#exit-codes)
14. [Flag Reference](#flag-reference)
15. [Admin Workflow Playbook](#admin-workflow-playbook)

---

## Overview

`lens-doctor` is a single-command operations companion for the LENS platform admin. It covers the full service graph:

| Service | What it checks |
|---|---|
| **API** (`lens_api`) | HTTP health, response time |
| **PostgreSQL** (`lens_postgres`) | Connectivity, migrations, slow queries, connection pool, table sizes |
| **Redis** (`lens_redis`) | PING, memory usage vs limit, eviction policy |
| **BullMQ** | `agent-tasks` and `agent-recovery` queue depths, failed and stalled jobs |
| **Kafka** (`lens_kafka`) | Broker reachability, topic existence, consumer group lag |
| **KuzuDB** | Graph DB directory, disk size, lock file detection, node count |
| **DLT / Hyperledger Fabric** | Peer + orderer ops endpoints, CouchDB, anchoring queue depth, last anchor age |
| **Agent sessions** | Stuck RUNNING/QUEUED sessions, orphaned leases, daily failure + guardrail rate |
| **Security** | npm audit, secret entropy, env var completeness, port exposure |
| **Logs** | Per-service error digest, anomaly detection, causal chain correlation |
| **ETA** | Predictive capacity alerts via linear regression over historical readings |

---

## Quick Start

```bash
# From the server/ directory:

# Morning dashboard (dev)
npm run doctor dev

# Morning dashboard (prod — connects via gcloud ssh)
npm run doctor prod

# Full trace with logs + ETA
npm run doctor prod -- --deep

# Fix detected issues
npm run doctor prod -- --fix

# Security audit
npm run doctor prod -- --security

# Show current VM and container resources
npm run doctor prod -- --config
```

---

## Environments

### `dev`

Runs all checks against the local docker-compose stack. Commands execute directly on the host.

- API: `http://localhost:3000`
- Docker commands run locally: `docker exec lens_api ...`
- State file: `~/.lens-doctor/state-dev.json`

### `prod`

All docker commands tunnel through `gcloud compute ssh`:

```
gcloud compute ssh lens-vm --project $GCP_PROJECT --zone asia-south1-a --command '...'
```

Requires `gcloud` CLI to be authenticated (`gcloud auth login`) and your project set with `export GCP_PROJECT=<your-project-id>`.

- State file: `~/.lens-doctor/state-prod.json` (stored locally, not on the VM)
- GCP instance: `lens-vm`, zone: `asia-south1-a`, project: from `GCP_PROJECT`

---

## Morning Dashboard

**Default mode** — no flags required. Answers: *"Is my platform healthy enough to start the day?"*

```
lens-doctor prod
```

Sample output:

```
LENS Health  18/06/2026, 09:00:00  [prod]
────────────────────────────────────────────────────────────
✓  API          healthy · 38ms
✓  POSTGRES     connected · 0 pending migrations · 0 slow queries · 38 / 100 connections
✓  REDIS        responsive · 347MB used · no maxmemory limit set
⚠  BULLMQ       [agent-tasks] 8 failed jobs
✓  KAFKA        broker reachable · 1 topics · consumer group lag: 0
✓  KUZU         graph DB accessible · 1.2 GB on disk · 1,200,000 nodes in graph
✗  DLT          peer unreachable · anchoring queue: 104 pending events · last anchor: 2.4h ago
⚠  AGENTS       2 session(s) stuck RUNNING > 120min · 0 orphaned leases
────────────────────────────────────────────────────────────
1 critical  ·  2 warnings
Run with --fix to remediate  ·  --deep for full trace
```

The exit code is `1` when any critical issue is detected — suitable for monitoring scripts.

---

## Deep Trace

```bash
lens-doctor prod --deep
```

`--deep` is equivalent to `--logs --eta` combined with the standard checks. Runs:
1. All health checks
2. Log digest for last 24h across all services
3. ETA capacity projections

Use this when investigating an incident or before a maintenance window.

---

## Log Diagnosis

```bash
lens-doctor prod --logs
lens-doctor prod --logs --since 4h
lens-doctor prod --logs --service kafka
lens-doctor prod --logs --since 7d --errors-only
```

### What it produces

**Per-service error digest:**

```
Log Digest  [last 24h]  [prod]
────────────────────────────────────────────────────────────

✗  API
   ERROR ×847  ← ANOMALY
   ↳ "Cannot read properties of undefined (reading 'findFirst')" ×612  rate:35/hr  first:03:14  last:08:47
   ↳ "ECONNREFUSED kafka:9092" ×23  rate:1/hr  first:02:10  last:02:34

✓  KAFKA
   No errors or warnings

⚠  POSTGRES
   WARN ×2
   ↳ "duration: 7234 ms ..." ×2  rate:0/hr  first:06:11  last:07:03

✓  REDIS
   No errors or warnings

✗  DLT
   ERROR ×3
   ↳ "failed to connect to orderer" ×3  rate:1/hr  first:08:10  last:08:47
```

**Causal chain detection** — correlates errors across services by timestamp proximity (5-minute window):

```
Causal Chains Detected:

  2026-06-18T02:08:14 — VM OOM killer killed Kafka → API lost Kafka connection
    └─► 02:08:14  VM      OOM command: kill process 1234 (kafka) ...
    └─► 02:10:03  API     ECONNREFUSED kafka:9092
    └─► 02:34:12  API     ECONNREFUSED kafka:9092 (last occurrence — Kafka recovered)
```

### Log flags

| Flag | Default | Description |
|---|---|---|
| `--since` | `24h` | Window: `1h`, `4h`, `24h`, `7d` |
| `--service` | all | Filter to one service: `api`, `kafka`, `postgres`, `redis`, `dlt`, `kuzu` |
| `--errors-only` | false | Suppress WARN lines |

---

## ETA Alerts

```bash
lens-doctor prod --eta
```

ETA alerts predict when a metric will reach its threshold using **linear regression over historical readings**. Each `lens-doctor` run appends a reading to `~/.lens-doctor/state-{env}.json`. Accuracy improves with more readings.

```
ETA Alerts
────────────────────────────────────────────────────────────
🔴  DISK FULL                       ~18h
    Current: 15.2 GB   Cap: 20.0 GB   Trend: +847 MB/hr
    → docker system prune  OR  expand disk  OR  reduce Kafka retention

🟡  KAFKA LAG → CRITICAL            ~1h 45min
    Current: lag: 142   Cap: threshold: 1000   Trend: +5.0/hr
    → Investigate consumer group; restart lens_api if consumer is stuck

🟡  AGENTEVENT TABLE BLOAT          ~12d
    Current: 6.2M rows   Cap: 8M row threshold   Trend: +280,000 rows/day
    → Schedule AgentEvent archival job — run lens-doctor --fix

✓   REDIS MEMORY LIMIT              stable
✓   BULLMQ FAILURE BACKLOG          stable
✓   DLT ANCHORING QUEUE             stable
✓   POSTGRES CONNECTIONS            stable
────────────────────────────────────────────────────────────
ETA accuracy improves with more readings — run doctor periodically
```

### Tracked metrics

| Metric | Warning threshold | Critical |
|---|---|---|
| VM disk used | 80% of total | ETA < 24h |
| Redis memory | 80% of `maxmemory` | 85% |
| Kafka consumer lag | 100 | 1000 |
| `AgentEvent` row count | 6M | 8M |
| BullMQ failed jobs | 5 | 20 |
| DLT anchoring queue | 50 | 500 |
| Postgres connections | 65% of `max_connections` | 85% |

---

## Security Audit

```bash
lens-doctor prod --security
```

Checks:

| Check | Pass condition |
|---|---|
| `npm audit` | 0 critical, 0 high vulnerabilities |
| `JWT_SECRET` entropy | ≥ 32 chars, not a placeholder value |
| `JWT_REFRESH_SECRET` entropy | Same |
| `LENS_SECRET_VAULT_KEY` entropy | Same |
| Required env vars present | `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `LENS_SECRET_VAULT_KEY` |
| Port exposure | Postgres and Kafka not bound to `0.0.0.0` in production |

Placeholder patterns detected: `changeme`, `secret`, `password`, `12345...`, `admin`, `lens-secret`, `your_*`, `replace_*`, `todo*`.

---

## Fix Mode

```bash
lens-doctor prod --fix
```

`--fix` always shows a plan and asks for confirmation before executing. It **never** modifies env vars, secrets, or VM resources.

### Auto-remediable issues

| Issue | Action | Confirmation |
|---|---|---|
| Stuck RUNNING sessions | `UPDATE AgentSession SET status='FAILED'` | `y/N` |
| Orphaned execution leases | `UPDATE ExecutionLease SET releasedAt=NOW()` | `y/N` |
| Failed BullMQ jobs | `job.retry()` via `bullmq` in container | `y/N` |
| Pending DB migrations | `prisma migrate deploy` | requires `--run-migrations` flag |

### Plan output

```
Fix Plan
────────────────────────────────────────────────────────────
  [1] Mark 2 stuck RUNNING session(s) → FAILED
      Irreversible per session; agents will need to be re-triggered by workflow.
  [2] Retry 8 failed BullMQ job(s) across all queues
      Jobs are re-queued; if the underlying error persists they will fail again.
────────────────────────────────────────────────────────────
  VM / container changes require: --config (separate command)
  Secrets / env changes: manual only

Proceed? [y/N]
```

After confirmation:

```
  ✓ [mark-stuck-sessions-failed] 2 session(s) marked FAILED
  ✓ [retry-failed-bullmq-jobs] 8 job(s) re-queued — [agent-tasks]: 8 retried

Re-running affected checks...
```

### `--fix` and `--config` are mutually exclusive

You cannot apply both in the same invocation. Fix first, re-assess, then configure.

---

## Config Mode

```bash
lens-doctor prod --config
```

Shows the current VM machine type and all container resource usage, then accepts resource change flags.

### Container Resource Limits

```bash
# Set memory limit on lens_api
lens-doctor prod --config --container lens_api --mem 2g --apply

# Set CPU limit on lens_kafka
lens-doctor prod --config --container lens_kafka --cpus 2 --apply

# Dry run (no changes)
lens-doctor prod --config --container lens_kuzu --mem 1g
```

Without `--apply`, changes are shown as a plan only.

### VM Resize

```bash
lens-doctor prod --config --vm-cpu 4 --vm-ram 16 --confirm-vm-restart
```

VM resize requires `--confirm-vm-restart` because it causes **full stack downtime** (3–8 minutes). The command will also require you to type a confirmation phrase.

Produces a `gcloud compute instances set-machine-type` call using a custom machine type (`custom-4-16384`).

### Warning Tiers

Every config change goes through the warning system before applying:

#### ⚡ ADVISORY
Non-destructive change. Brief container restart (< 5s). Displayed but no confirmation needed.

```
⚡ ADVISORY — container will be recreated
  lens_api will be stopped and restarted with new limits.
  Brief service interruption (< 5 seconds typically).
```

#### ⚠ WARNING
Service interruption or low memory margin. Requires `y/N` confirmation.

```
⚠  WARNING — LOW MEMORY MARGIN
  Current usage:  347 MB
  Proposed limit: 512 MB   (only 165 MB margin)
  Recommendation: Set limit to at least 520 MB (1.5× current).
  Under load, lens_redis may approach the limit and trigger eviction / OOM.
  Redis eviction policy will remove BullMQ job data if memory is exceeded.

Proceed? [y/N]
```

#### ⛔ CRITICAL
Risk of data loss, OOM, or full downtime. Requires typing a specific confirmation phrase.

**Memory below current usage:**
```
⛔ CRITICAL — PROPOSED LIMIT IS BELOW CURRENT USAGE
  Current usage:    412 MB
  Proposed limit:   256 MB  ← BELOW current usage
  This will cause an immediate OOM kill the next time lens_kuzu exceeds 256 MB.
  lens_kuzu does not have a graceful degradation mode — it will crash.
  Recommended minimum: 618 MB (1.5× current)

Type "I accept oom risk for lens_kuzu" to proceed, or Ctrl-C to abort:
>
```

**VM resize:**
```
⛔ CRITICAL — VM RESIZE (FULL STACK DOWNTIME)
  This will STOP the entire VM (lens-vm · asia-south1-a).
  All services will be offline for approximately 3–8 minutes.

  Impact during downtime:
    • lens_api → all HTTP requests fail
    • lens_kafka → in-flight messages lost (not yet persisted)
    • lens_redis → active BullMQ jobs become orphaned
    • DLT peer → open gRPC streams terminated; resync needed on restart
    • KuzuDB → WAL flushed on clean shutdown (data safe)
    • Postgres → clean shutdown (data safe)

  Recovery risk:
    If GCP resize fails, the VM may not restart automatically.
    You will need to access the GCP console to diagnose.

  There is no rollback once the VM stop command is issued.

Type "resize lens-vm" to proceed, or Ctrl-C to abort:
>
```

**DLT peer resource change:**
```
⛔ CRITICAL — DLT PEER RESOURCE CHANGE
  Changing Fabric peer resources requires a container restart.
  Any block currently being committed will be interrupted.
  Peer will need to re-sync from orderer on restart (duration: unknown).
  During re-sync, DLT anchoring will fail silently — events will queue.
  Only change Fabric peer resources during a maintenance window.

Type "restart peer0.org1.example.com" to proceed, or Ctrl-C to abort:
>
```

### Blocked Operations

These are **constitutionally blocked** and cannot be applied regardless of confirmation:

| Condition | Block reason |
|---|---|
| `lens_postgres` memory < 512 MB | Postgres shared_buffers + connections minimum |
| `peer0.org1.example.com` memory < 512 MB | Hyperledger Fabric peer operating floor |
| `peer0.org2.example.com` memory < 512 MB | Same |
| `lens_kafka` memory < 512 MB | Kafka JVM heap + page cache minimum |
| `lens_kuzu` memory < 256 MB | KuzuDB working set minimum |
| VM resize while RUNNING sessions exist | Active sessions must be drained first |

```
🚫 BLOCKED: lens_postgres memory below safe minimum
  Proposed: 256 MB
  Minimum:  512 MB
  Postgres shared_buffers + active connections require at least 512 MB
  lens-doctor will not apply this value.
```

### Pre-flight Gate

Before any `--config --apply` executes, a pre-flight check runs:

```
Pre-flight checks before applying config changes:
  ⚠  2 active BullMQ job(s) — may be disrupted
  ✗  3 RUNNING agent session(s) — drain with --fix before VM resize
```

If blockers exist and `--apply` is set, the command exits without making changes.

---

## Service Reference

### PostgreSQL

Container: `lens_postgres`  
Port (host): `5433`  
Credentials: `lens_user` / `lens_password` / `lens_db`  
Volume: `postgres_data`

Checks use `psql` via `docker exec`. Key tables monitored: `AgentEvent`, `AgentSession`, `ExecutionLease`, `_prisma_migrations`, `AgentLedgerAnchor`.

### Redis

Container: `lens_redis`  
Port: `6379`  
Volume: `redis_data`

Checks use `redis-cli` via `docker exec`. BullMQ queues: `bull:agent-tasks:*`, `bull:agent-recovery:*`.

### Kafka

Container: `lens_kafka`  
Image: `apache/kafka:3.7.0`  
Port: `9092` (PLAINTEXT), `9093` (CONTROLLER internal)  
Volume: `kafka_data` → `/var/lib/kafka/data`  
Topics: `lens.supervision.events`  
Consumer group: `lens-supervision-metrics`

Checks use `/opt/kafka/bin/kafka-topics.sh` and `kafka-consumer-groups.sh` via `docker exec`.

### KuzuDB

Embedded in `lens_api`. Not a separate container.  
Data path inside container: `/app/data/kuzu`  
Mounted from host: `./server/data/kuzu`

### DLT / Hyperledger Fabric

Containers (docker profile `dlt`):
- `peer0.org1.example.com` — ops port `9444`
- `peer0.org2.example.com` — ops port `9445`
- `orderer.example.com` — ops port `9443`
- `couchdb0` — state DB for org1 (port `5984`)
- `couchdb1` — state DB for org2 (port `7984`)
- `ca_org1`, `ca_org2`, `ca_orderer` — fabric CAs

When `ENABLE_LEDGER_MOCK=true` (default in dev), DLT checks report mock mode and skip connectivity checks.

Channel: `mychannel`  
Chaincode: `agentic-ledger`

---

## State File & ETA Model

The ETA projection system stores readings in `~/.lens-doctor/state-{env}.json`:

```json
{
  "readings": [
    {
      "ts": "2026-06-18T09:00:00.000Z",
      "diskUsedGb": 15.2,
      "redisMb": 347,
      "kafkaLagTotal": 0,
      "agentEventRows": 6200000,
      "bullmqFailed": 0,
      "dltQueueDepth": 0,
      "pgConnections": 38,
      "kafkaDirMb": 847
    }
  ],
  "baselines": {
    "apiErrorsPerDay": 281,
    "failedSessionsPerDay": 3.2
  }
}
```

- Up to 30 readings are kept.
- ETA uses ordinary least squares (OLS) linear regression over all readings for a metric.
- A single reading shows the current value. Projections appear after 2+ readings.
- For best accuracy, run `lens-doctor` on a regular schedule (e.g., daily cron or `/schedule`).

---

## Exit Codes

| Code | Meaning |
|---|---|
| `0` | All checks passed (ok or warn only) |
| `1` | At least one `critical` check |
| `2` | Fatal error (gcloud unavailable, docker not running, etc.) |

---

## Flag Reference

```
lens-doctor <env> [flags]

Environments:
  dev                        Local docker-compose stack
  prod                       GCP lens-vm via gcloud compute ssh

Mode flags:
  --security                 Security audit
  --fix                      Plan + confirm + execute safe remediations
  --config                   Resource configuration mode
  --deep                     --logs + --eta + all checks
  --logs                     Per-service log digest + causal chain detection
  --eta                      ETA capacity projections

Output flags:
  --json                     Machine-readable JSON to stdout
  --watch                    Live log tail (with --logs)
  --errors-only              Suppress WARN lines (with --logs)

Log options:
  --since <T>                1h | 4h | 24h | 7d  (default: 24h)
  --service <NAME>           Filter to: api | kafka | postgres | redis | dlt | kuzu

Agent options:
  --threshold <N>            Stuck-session age in minutes (default: 120)

Config options:
  --vm-cpu <N>               vCPU count for VM resize
  --vm-ram <N>               RAM in GB for VM resize
  --confirm-vm-restart       Required gate for VM resize
  --container <NAME>         Container for resource limits
  --mem <SIZE>               Memory limit (512m, 1g, 2g …)
  --cpus <N>                 CPU limit (0.5, 1.0, 2.0 …)
  --apply                    Execute container changes

Fix options:
  --run-migrations           Allow prisma migrate deploy
```

---

## Admin Workflow Playbook

### Morning standup

```bash
lens-doctor prod
# Exit 0 = start day normally
# Exit 1 = investigate before starting work
```

### Something is broken

```bash
lens-doctor prod --deep                          # full diagnostic
lens-doctor prod --logs --since 4h --service dlt  # isolate DLT
lens-doctor prod --fix                           # remediate
```

### Before a maintenance window

```bash
lens-doctor prod --deep                          # baseline everything
lens-doctor prod --fix --run-migrations          # drain issues + run migrations
lens-doctor prod --config                        # confirm resources look right
```

### VM resource scaling (e.g., onboarding large tenant)

```bash
# Step 1: drain active work
lens-doctor prod --fix

# Step 2: check active sessions are 0
lens-doctor prod

# Step 3: resize
lens-doctor prod --config --vm-cpu 4 --vm-ram 16 --confirm-vm-restart

# Step 4: verify post-resize
lens-doctor prod
```

### Container memory tuning

```bash
# Dry run first — see warnings before committing
lens-doctor prod --config --container lens_api --mem 2g

# Apply after reviewing warnings
lens-doctor prod --config --container lens_api --mem 2g --apply
```

### Weekly security pass

```bash
lens-doctor prod --security --json > /tmp/lens-security-$(date +%F).json
```

### Monitoring integration (cron / CI)

```bash
# Returns exit 1 on critical issues — suitable for alerting
lens-doctor prod --json 2>&1 | tee /var/log/lens-doctor.json
```

---

*lens-doctor is implemented in `server/src/cli/doctor/`. Run `npm run doctor -- --help` for inline usage.*
