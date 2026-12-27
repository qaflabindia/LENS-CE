---
name: setup-tool-servers
description: >
  This skill should be used when the user asks to "set up tool servers for this agent",
  "configure tool servers for this AI system", "design the tool server setup for this agent",
  "spec the tool server configuration for this workflow", "set up capability servers for this agent",
  "design the tool provider setup for this AI", "configure tool endpoints for this agent",
  "produce a tool server setup guide", "spec how to run tool servers for this agent",
  "design the tool server architecture for this agentic system",
  "set up the capability infrastructure for this agent",
  or "produce a tool server configuration plan".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - generate_report
      - log_event
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Setup Tool Servers Skill

## Purpose

Designs and specifies the setup and configuration of tool servers for an AI agent
system — covering server inventory, transport selection, connection configuration,
startup/shutdown sequencing, environment variables, health checks, and a
deployment runbook. Platform-agnostic — applies to any agent tool-use architecture.

---

## Tool Server Transport Options

| Transport | When to use | Tradeoffs |
|-----------|------------|-----------|
| stdio | Local dev; single-process; simple | No network overhead; not distributable |
| HTTP SSE | Multi-client; distributable; streaming responses | More infrastructure; requires HTTP server |
| WebSocket | Bidirectional streaming; real-time | More complex lifecycle; stateful connection |
| In-process function | Same-process integration; no serialisation | Tight coupling; no isolation |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (agent architecture docs, existing tool server code, requirements).

If the agent and required capabilities are unclear:
```
hold_task({ reason: "Setup context unclear. Describe: which agent system these tool servers support, what capabilities are needed, and where the agent and tool servers will run (local / cloud / container)." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool server setup spec started",
  payload: { serverCount: [N], transport: "[transport]" }})
```

### Step 2 — Produce Tool Server Setup Specification

```
# Tool Server Setup Specification — [Agent System Name]
**Agent:** [agent name and role]
**Deployment environment:** [local dev / container / cloud / on-prem]
**Total tool servers:** [N]

---

## Server Inventory

| Server name | Transport | Capabilities exposed | Port / path |
|------------|---------|---------------------|------------|
| [server-name] | [transport] | [capability list] | [port or stdio] |

---

## Configuration

### Environment Variables

```
# [server-name] — tool server config
[SERVER]_PORT=[port]                    # (HTTP/WS only)
[SERVER]_LOG_LEVEL=info                 # debug / info / warn / error
[SERVER]_AUTH_TOKEN=[token]             # if server requires auth
[SERVER]_UPSTREAM_URL=[url]             # if server proxies an upstream API
[SERVER]_UPSTREAM_API_KEY=[key]         # upstream credentials
[SERVER]_TIMEOUT_MS=30000               # per-tool call timeout
```

### Agent-side connection config

```json
{
  "toolServers": [
    {
      "name": "[server-name]",
      "transport": "[stdio | http | ws]",
      "command": "[startup command — stdio only]",
      "url": "[base URL — HTTP/WS only]",
      "authToken": "${[SERVER]_AUTH_TOKEN}",
      "timeout": 30000
    }
  ]
}
```

---

## Startup Sequence

1. **Start upstream dependencies** (databases, external APIs) — verify connectivity
2. **Start tool servers** (in order if there are dependencies between them):
   - `[server-name]`: [startup command]
   - `[server-name]`: [startup command]
3. **Verify health** — hit each server's health endpoint (or send a ping tool call)
4. **Start agent** — agent discovers and connects to tool servers
5. **Verify tool registration** — confirm agent lists expected tools

---

## Health Checks

| Server | Health check | Expected response | Interval |
|--------|-------------|------------------|---------|
| [server-name] | `GET /health` (HTTP) or `ping` tool call | `{ status: "ok" }` | 30s |

---

## Shutdown Sequence

1. **Stop agent** — drain in-flight requests; disconnect from tool servers
2. **Stop tool servers** — send SIGTERM; wait for graceful shutdown (timeout: [N]s)
3. **Stop upstream dependencies** if managed

---

## Startup Command Reference

```bash
# Development — start all tool servers
[server-1-start-command]
[server-2-start-command]

# Production — with process manager
[process-manager-command] [config-file]
```

---

## Runbook

### Adding a new tool server
1. Implement and test the server locally
2. Add environment variables to `.env` / secrets store
3. Register in agent connection config
4. Add to startup sequence and health checks
5. Restart agent to pick up new server

### Debugging a tool server connection failure
1. Check server process is running: `[check command]`
2. Check health endpoint / ping
3. Check auth token matches between server config and agent config
4. Check firewall/network rules (HTTP/WS transports)
5. Check server logs for startup errors: `[log command]`

### Rolling restart (zero-downtime)
1. Start new server instance on alternate port
2. Update agent config to point to new instance
3. Signal agent to reload config (or restart agent)
4. Stop old server instance
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool server setup spec complete",
  payload: { servers: [N], transport: "[transport]", healthChecks: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[agent architecture file]", "summary", "tool server setup — [agent name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of tool servers in the inventory
- `narration`: agent system, server count, transport, environment variables, runbook steps
- `output`: complete tool server setup specification as markdown

## Review Procedure (REVIEWER)

Check:
1. All servers appear in inventory and startup sequence
2. Environment variables are documented for each server
3. Health checks are specified
4. Shutdown sequence is present
5. Runbook covers: add new server, debug connection failure

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Auth tokens must reference environment variables — never hardcoded values.
- Every server must have a health check.
- `actualQty` = number of tool servers in the inventory.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
