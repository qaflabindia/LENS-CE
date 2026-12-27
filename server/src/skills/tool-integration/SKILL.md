---
name: tool-integration
description: >
  This skill should be used when the user asks to "integrate this tool with the agent",
  "connect this external tool to my agent", "add a tool to this agent", "wire up this API as an agent tool",
  "spec the integration between this agent and this tool", "integrate this service as an agent capability",
  "design how the agent should use this tool", "add this capability to the agent via a tool",
  "spec the tool connection for this agent", "build the integration layer for this agent tool",
  "connect this agent to this external service",
  or "design the tool integration for this agentic workflow".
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

# Tool Integration Skill

## Purpose

Designs and specifies how an AI agent integrates with an external tool, service,
or API — producing a complete integration plan: tool definition (how the agent
sees it), connection layer (how to reach it), auth handling, error translation,
and a test harness outline. Platform-agnostic — covers any agent tool-use protocol.

---

## Integration Patterns

| Pattern | When to use |
|---------|------------|
| Direct function call | Tool is a local library or in-process module |
| HTTP REST | Tool exposes a REST API |
| GraphQL | Tool uses a GraphQL endpoint |
| stdio tool server | Tool runs as a subprocess communicating over stdio |
| WebSocket | Tool requires persistent connection / streaming |
| Event bus | Tool publishes/subscribes to events |
| File-based | Tool reads/writes files in a shared directory |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (API docs, tool specs, existing code).

If the tool and agent capability requirements are unclear:
```
hold_task({ reason: "Integration unclear. Describe: what external tool to integrate, what capabilities it should give the agent, and how the tool is currently accessible (API, library, service)." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool integration spec started",
  payload: { tool: "[tool name]", pattern: "[pattern]", capabilitiesNeeded: [N] }})
```

### Step 2 — Produce Tool Integration Specification

```
# Tool Integration Specification — [Tool Name] ↔ [Agent Name]
**Tool:** [tool name and version]
**Integration pattern:** [pattern from table above]
**Capabilities exposed to agent:** [N]

---

## Agent-Facing Tool Definition

### Capability: [capability_name]
**Description (for agent):** [what this capability does — written so an agent understands when to use it]
**When to call:** [trigger conditions]

**Input schema:**
\`\`\`json
{
  "type": "object",
  "properties": {
    "[param]": { "type": "[type]", "description": "[what this param means]" }
  },
  "required": ["[required]"]
}
\`\`\`

**Output:**
\`\`\`json
{ "[field]": "[type — description]" }
\`\`\`

*(Repeat for each capability)*

---

## Connection Layer

**Endpoint / entry point:** [URL / command / import path]
**Protocol:** [HTTP / stdio / WebSocket / function call]
**Base configuration:**
\`\`\`
BASE_URL=[url or path]
TIMEOUT=[milliseconds]
RETRY_ATTEMPTS=[N]
\`\`\`

---

## Auth Handling

**Scheme:** [API key / OAuth 2.0 / Bearer token / Basic / None]
**Credential storage:** [environment variable name(s)]
**Token lifecycle:** [static / refreshable / session-scoped]
**Injection point:** [request header / query param / request body / connection init]

---

## Request/Response Mapping

For each capability:

### [capability_name]
**Agent input → tool request:**
| Agent field | Tool field | Transformation |
|------------|-----------|---------------|
| `[agent.field]` | `[tool.field]` | [e.g. "ISO date → Unix timestamp", "passthrough"] |

**Tool response → agent output:**
| Tool field | Agent field | Transformation |
|-----------|------------|---------------|
| `[tool.field]` | `[agent.field]` | [transformation or "passthrough"] |

---

## Error Translation

| Tool error | Code | Agent-facing message |
|-----------|------|---------------------|
| Authentication failure | 401/403 | "Tool authentication failed — check [env var]" |
| Rate limited | 429 | "Tool rate limit reached — retry after [N] seconds" |
| Not found | 404 | "[resource] not found — verify [parameter]" |
| Timeout | — | "Tool did not respond within [N]ms — retry or check connectivity" |
| [tool-specific error] | [code] | "[clear, actionable message]" |

---

## Implementation Scaffold

\`\`\`typescript
class [ToolName]Integration {
  private config: { baseUrl: string; apiKey: string; timeout: number };

  async [capabilityName](input: [InputType]): Promise<[OutputType]> {
    const response = await fetch(`${this.config.baseUrl}/[endpoint]`, {
      method: '[METHOD]',
      headers: { Authorization: `Bearer ${this.config.apiKey}` },
      body: JSON.stringify(this.mapInput(input)),
      signal: AbortSignal.timeout(this.config.timeout),
    });
    if (!response.ok) throw new IntegrationError(response.status, await response.text());
    return this.mapOutput(await response.json());
  }
}
\`\`\`

---

## Testing Notes

| Test type | What to verify |
|-----------|---------------|
| Unit | Input/output mapping, error translation logic |
| Integration (mock) | Auth headers injected correctly, retries on 429 |
| Integration (live) | Happy path against real tool endpoint |
| Contract | Agent-facing schema matches actual tool responses |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool integration spec complete",
  payload: { tool: "[name]", capabilities: [N], errorCases: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[tool spec file]", "summary", "tool integration — [tool name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of capabilities integrated
- `narration`: tool name, integration pattern, capabilities, auth scheme, error translation complexity
- `output`: complete integration specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Each capability has agent-facing description, input schema, output contract
2. Auth handling and credential storage are explicit
3. Request/response mapping table present for each capability
4. Error translation covers at minimum auth failure, rate limit, timeout
5. Tool descriptions are written for an agent, not a human developer

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Tool descriptions must be written so an agent can decide when to call them.
- Credential names must reference environment variables, never hardcoded values.
- `actualQty` = number of capabilities defined.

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
