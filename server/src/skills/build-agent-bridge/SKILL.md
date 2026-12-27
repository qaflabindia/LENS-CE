---
name: build-agent-bridge
description: >
  This skill should be used when the user asks to "build an agent bridge",
  "connect this AI agent to an external system", "design a bridge between this agent and this API",
  "spec an integration bridge for this agent", "build a connector between this AI and this system",
  "design an agent proxy for this service", "produce a bridge specification",
  "spec the integration layer between this agent and this backend",
  "design an adapter that lets the agent use this system",
  "build a translation layer between the agent and this API",
  or "spec the bridge for this agent integration".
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

# Build Agent Bridge Skill

## Purpose

Designs an integration bridge that connects an AI agent to an external system —
wrapping a complex API, legacy service, or internal tool into an agent-friendly
interface. Produces: bridge architecture, transformation spec (agent ↔ external
format), auth handling, error translation, and tool definition. The bridge
simplifies what the agent must understand — hiding complexity behind
well-named tools.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (external API docs, system specs, existing integration code).

If external system is not described:
```
hold_task({ reason: "External system unclear. Describe the system to bridge: what it does, its API style (REST/GraphQL/gRPC/proprietary), and what agent capabilities should be exposed through it." })
```

Identify:
- External system type and API style
- Agent capabilities to expose
- Auth scheme between bridge and external system
- Data transformations required

Log:
```
log_event({ eventType: "PROGRESS", message: "Bridge spec started",
  payload: { externalSystem: "[name]", apiStyle: "[style]", capabilitiesToExpose: [N] }})
```

### Step 2 — Produce Bridge Specification

```
# Agent Bridge Specification — [Bridge Name]
**External system:** [system name and type]
**API style:** [REST / GraphQL / gRPC / proprietary]
**Capabilities exposed to agent:** [N]

---

## Bridge Architecture

\`\`\`
Agent
  ↓ (tool call with agent-friendly params)
Bridge
  ├── Auth manager (handles credentials, token refresh)
  ├── Request transformer (agent params → external API format)
  ├── External system client (makes the actual call)
  ├── Response transformer (external response → agent-friendly output)
  └── Error translator (external errors → meaningful agent messages)
  ↓
External system ([name])
\`\`\`

---

## Capability Mapping

| Agent capability | External endpoint(s) | Transformation needed |
|-----------------|---------------------|----------------------|
| [capability_name] | [METHOD /path] | [what needs changing] |

---

## Transformation Spec

### Request transformation (agent → external)
For each capability:
\`\`\`
Agent input: { [field]: [type] }
External request: { [transformed_field]: [transformed_value] }
Transformation: [describe the mapping or computation]
\`\`\`

### Response transformation (external → agent)
\`\`\`
External response: { [external_field]: [type] }
Agent output: { [friendly_field]: [type] }
Transformation: [describe the mapping or filtering]
\`\`\`

---

## Auth Handling
**Scheme:** [API key / OAuth 2.0 / Basic / Custom]
**Where credentials live:** [environment variable / secret store]
**Token refresh:** [required / not required / automatic]
**Bridge-level caching:** [session tokens cached for N minutes]

---

## Error Translation
| External error | HTTP status / code | Agent-facing message |
|---------------|-------------------|---------------------|
| [external error] | [code] | "[clear message the agent can act on]" |
| Rate limited | 429 | "External system rate limit reached — retry after [N] seconds" |
| Auth failure | 401/403 | "Bridge authentication failed — check credentials" |

---

## Tool Definition (agent-facing)

\`\`\`json
{
  "name": "[capability_name]",
  "description": "[what this does — written for an agent]",
  "inputSchema": {
    "type": "object",
    "properties": {
      "[param]": { "type": "[type]", "description": "[description]" }
    },
    "required": ["[required]"]
  }
}
\`\`\`

---

## Implementation Scaffold

\`\`\`typescript
class [BridgeName]Bridge {
  private client: [ExternalSystemClient];

  async [capabilityName](input: [InputType]): Promise<[OutputType]> {
    const request = this.transformRequest(input);
    const response = await this.client.[method](request);
    return this.transformResponse(response);
  }

  private transformRequest(input: [InputType]): [ExternalRequestType] {
    // [transformation logic]
  }

  private transformResponse(response: [ExternalResponseType]): [OutputType] {
    // [transformation logic]
  }
}
\`\`\`
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Bridge spec complete",
  payload: { capabilities: [N], transformations: [N], errorCases: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[external API spec file]", "summary", "agent bridge spec — [system name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of capabilities bridged
- `narration`: external system, API style, capabilities count, auth scheme, transformation complexity
- `output`: complete bridge specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Request and response transformation specified for each capability
2. Error translation table present
3. Auth handling addressed
4. Tool definitions are agent-readable (not technical jargon in description)
5. No capabilities fabricated beyond those in the source material

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Tool descriptions must be written for an AI agent — no raw API jargon.
- `actualQty` = number of capabilities defined in the bridge spec.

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
