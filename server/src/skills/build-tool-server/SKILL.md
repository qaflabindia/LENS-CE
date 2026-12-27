---
name: build-tool-server
description: >
  This skill should be used when the user asks to "build a tool server",
  "design a capability server for AI agents", "spec a tool provider",
  "build an MCP-style server", "design a tool server for this agent",
  "spec a capability endpoint for AI", "design a tool provider service",
  "build a server that exposes tools to AI agents", "spec these tools as a server",
  "design an agent tool backend", "produce a tool server specification",
  or "spec the tool server for this integration".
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

# Build Tool Server Skill

## Purpose

Designs and specifies a tool/capability server that exposes functions to AI
agents. Produces: tool definitions (name, description, input schema, output
contract), server architecture, transport spec, and implementation scaffold.
Platform-agnostic — applies to any tool-use protocol (MCP, function calling,
plugin APIs, custom REST tool endpoints).

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (capability descriptions, existing
API docs, integration specs).

If insufficient capability description:
```
hold_task({ reason: "Capabilities unclear. Describe what tools the server should expose — names, what each does, and what inputs/outputs are needed." })
```

Identify:
- Tools to expose (names and purposes)
- Upstream systems the server wraps
- Auth requirements
- Transport: stdio / HTTP SSE / WebSocket / REST

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool server spec started",
  payload: { toolCount: [N], transport: "[transport]", upstreamSystems: [N] }})
```

### Step 2 — Produce Tool Server Specification

```
# Tool Server Specification — [Server Name]
**Transport:** [stdio / HTTP / WebSocket]
**Upstream:** [what this server wraps]
**Tools exposed:** [N]

---

## Tool Definitions

### Tool: [tool_name]
**Description:** [What this tool does — written for an AI agent to understand]
**When to use:** [trigger conditions — when should an agent call this?]

**Input schema:**
\`\`\`json
{
  "type": "object",
  "properties": {
    "[param]": {
      "type": "[string|number|boolean|array|object]",
      "description": "[what this parameter means]"
    }
  },
  "required": ["[required params]"]
}
\`\`\`

**Output contract:**
\`\`\`json
{
  "[field]": "[type — description of what this returns]"
}
\`\`\`

**Error cases:**
| Condition | Error returned |
|-----------|---------------|
| [condition] | [error message / code] |

---

## Server Architecture

### Module structure
\`\`\`
[server-name]/
  index.ts          — entry point, transport setup
  tools/
    [tool_name].ts  — handler for each tool
  lib/
    [client].ts     — upstream system client
  config.ts         — environment config
\`\`\`

### Transport setup
[How the server listens: stdio read/write loop / HTTP endpoint / WebSocket handler]

### Auth
[How the server authenticates calls and/or authenticates to upstream systems]

---

## Implementation Scaffold

\`\`\`typescript
// index.ts — entry point

const server = new ToolServer({
  name: '[server-name]',
  version: '1.0.0',
});

server.registerTool('[tool_name]', {
  description: '[description]',
  inputSchema: { /* as defined above */ },
  handler: async (input) => {
    // [implementation note]
    return { /* output contract */ };
  },
});

server.start(); // starts stdio or HTTP transport
\`\`\`

---

## Testing Notes
- Test each tool in isolation with mock upstream
- Test error handling for each defined error case
- Test schema validation (invalid input → graceful error, not crash)
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Tool server spec complete",
  payload: { tools: [N], transport: "[transport]" }})
```

### Step 3 — Generate Report

```
generate_report("[capability spec file]", "summary", "tool server spec — [server name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of tools specified
- `narration`: server name, transport, tools count, upstream systems, auth approach
- `output`: complete tool server specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Every tool has a description, input schema, output contract, and error cases
2. Transport is specified
3. Module structure is present
4. Implementation scaffold compiles conceptually
5. No tool descriptions that only a human would understand — written for agent consumption

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Tool descriptions must be written so an AI agent can decide when to use them.
- Input schemas must use JSON Schema types.
- `actualQty` = number of tools defined in the specification.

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
