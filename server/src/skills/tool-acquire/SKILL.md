---
name: tool-acquire
description: >
  This skill should be used when the agent needs a capability that is not already
  available, when the user asks the agent to "find or build a tool", "add a tool
  after approval", "discover tooling options", "search local or internet tools",
  "clone or build an MCP server", "register an agent tool", or "create a tool
  acquisition proposal".
version: 1.0.0
author: LENS Runtime
metadata:
  lens:
    role: DOER
    tags: [tooling, mcp, connectors, discovery, governance]
    category: engineering
---

# Tool Acquire

## Purpose

Acquire missing agent tooling through a governed loop:

1. Discover real available tools.
2. Explain the discovery outcome and strategy.
3. Request human concurrence for any new tool registration, clone, install, or build.
4. Build or register only after concurrence.
5. Validate and record evidence before using the new tool for task work.

This skill is for the LENS agent runtime. It is not permission to silently install,
clone, execute, or register third-party code.

## Non-Negotiable Guardrails

- Treat discovery as READ work.
- Treat `add_mcp_server`, `register_connector`, `code_write_file`, `code_run_script`, and `skill_manage` as WRITE work requiring proportionate evidence.
- Do not clone, install, execute, or register new tooling before the user/admin concurs with the proposal.
- Do not build outside `shared/{orgId}/workspace`.
- Do not place tenant data, secrets, or credentials in tool source code, logs, prompts, or skill bodies.
- Prefer MCP or HTTP connectors over first-class LENS runtime capabilities unless the tool must become part of the platform.
- Prefer already-running local services over public packages when they satisfy the task.
- Prefer official or verified sources. The official MCP Registry is metadata only; it does not prove code safety by itself.

## Discovery Order

### 1. Current LENS Capability Discovery

Call `discover_capabilities` with `filter: "all"` and `checkAvailability: true`.

If an existing capability can complete the task, use it and do not acquire a new tool.

### 2. Registered MCP Tool Discovery

Call `list_mcp_tools` with `include_schemas: true`.

If the required tool exists, call `call_mcp_tool` only after confirming the target tool name and arguments from the schema.

If the MCP toolset is unavailable, call `request_capability_setup` for `mcp` and continue with other discovery paths.

### 3. Local Service Discovery

Call `discover_local_services` with a focused `search` term when possible.

Look for:

- Docker containers exposing candidate URLs.
- MCP endpoints such as `/mcp`.
- Local REST APIs that can be wrapped by `register_connector`.

Do not register a discovered endpoint until the proposal is approved.

### 4. Public Tool Discovery

When internet access is available, call `web_search` for:

- Official MCP Registry entries.
- Official vendor docs.
- GitHub repositories only when no registry entry or local service satisfies the task.

Use `web_fetch` to inspect the official MCP Registry API response or project documentation. For MCP Registry lookup, fetch:

```text
https://registry.modelcontextprotocol.io/v0.1/servers?search=<capability-or-tool-name>
```

If internet search or fetch is unavailable, call `request_capability_setup` for the missing toolset and continue with local discovery.

## Proposal Before Concurrence

Before any tool registration, clone, install, or build, produce a proposal in this structure:

```markdown
# Tool Acquisition Proposal

## Tool Gap
[Capability needed and why current tools do not satisfy it.]

## Discovery Outcome
| Source | Candidate | Fit | Risk | Notes |
|---|---|---:|---:|---|
| LENS capabilities | [name] | [high/medium/low] | [risk] | [notes] |
| MCP tools | [server.tool] | [high/medium/low] | [risk] | [notes] |
| Local services | [url/container] | [high/medium/low] | [risk] | [notes] |
| MCP Registry / GitHub | [package/repo] | [high/medium/low] | [risk] | [notes] |

## Recommended Strategy
[Use existing / register local MCP / register connector / build workspace MCP adapter / request platform capability.]

## Alternatives Rejected
[Why each weaker option was rejected.]

## Security, RBAC, and Tenant Scope
[Roles allowed, tenant path boundaries, data access, secrets handling.]

## Implementation Plan
1. [Task]
2. [Task]
3. [Task]

## Validation Plan
[Smoke tests, build checks, schema checks, rollback.]

## Concurrence Request
[Exact action requiring approval.]
```

Log the proposal with `log_event`.

If the next step needs concurrence, call `hold_task` with a concise reason that includes the recommended action and the approval needed.

## Build or Register After Concurrence

When resumed with concurrence:

- For an approved local MCP endpoint, call `add_mcp_server`, then `list_mcp_tools` with `refresh: true`, then run one minimal `call_mcp_tool` smoke test when safe.
- For an approved HTTP API, call `register_connector`, then call `use_connector` against a read-only endpoint when available.
- For an approved build-own path, create files only with `code_write_file` inside existing directories under `shared/{orgId}/workspace`.
- For approved scripts or adapters, run tests with `code_run_script` only after explaining what will execute and why.
- If the approved path requires package installation, git clone, Docker build, or shell execution and no approved capability exists for that action, call `request_capability_setup` or `hold_task` instead of improvising.

## Validation Evidence

Before using the acquired tool for real task output, record:

- Registered server or connector name.
- Discovered tool or endpoint list.
- Smoke test input and result.
- Remaining restrictions or setup requirements.
- Rollback/removal instruction.

Use `log_event` for this evidence. Submit task output only after the tool is validated or the limitation is clearly documented.
