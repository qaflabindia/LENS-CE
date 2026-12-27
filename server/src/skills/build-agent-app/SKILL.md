---
name: build-agent-app
description: >
  This skill should be used when the user asks to "build an AI agent application",
  "design an app that uses AI agents", "spec an agentic application",
  "design this app with AI agent capabilities", "produce a spec for this AI app",
  "build an application that runs AI agents", "design the architecture for this agent app",
  "spec the user interface for this AI agent", "produce an agentic app design",
  "design an AI-powered application", "spec this agent-enabled product",
  or "produce an architecture for this AI agent application".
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

# Build Agent Application Skill

## Purpose

Designs and specifies applications that integrate AI agent capabilities.
Produces: application architecture, agent capability requirements, user
interaction model, data flow, and deployment considerations. Platform-agnostic
— applies to any agentic application (chat apps, autonomous workflow apps,
AI-assisted tools).

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

If the application purpose is unclear:
```
hold_task({ reason: "Application purpose unclear. Describe: what the app does, who uses it, what the AI agent should do within it, and any existing system it integrates with." })
```

Identify:
- Application purpose and primary user
- Agent role: assistant / autonomous executor / reviewer / both
- Key user interactions involving the agent
- Backend systems the agent needs to access

Log:
```
log_event({ eventType: "PROGRESS", message: "Agent app spec started",
  payload: { appType: "[type]", agentRole: "[role]", userFlows: [N] }})
```

### Step 2 — Produce Application Specification

```
# Agent Application Specification — [App Name]
**Purpose:** [what the app does]
**Primary user:** [who uses it]
**Agent role:** [assistant / autonomous / reviewer]

---

## System Architecture

### Component Overview
\`\`\`
[User interface]
       ↓
[Application layer — routes, session, auth]
       ↓
[Agent orchestration layer — context, tool routing, history]
       ↓
[Tool servers] ← → [External systems / APIs]
       ↓
[Storage — session, memory, audit log]
\`\`\`

### Component Responsibilities
| Component | Responsibility |
|-----------|---------------|
| UI layer | [what it handles] |
| Agent orchestration | [context management, tool dispatch, response streaming] |
| Tool servers | [which tools, what each accesses] |
| Storage | [what is persisted and why] |

---

## Agent Capability Requirements
| Capability | Why needed | Tool server / integration |
|-----------|-----------|--------------------------|
| [capability] | [user story it supports] | [which tool server provides it] |

---

## User Interaction Model

### Key flows
| Flow | User action | Agent behaviour | Output |
|------|------------|----------------|--------|
| [flow name] | [what user does] | [what agent does] | [what user sees] |

### Context management
[How context is passed to the agent: session history / injected docs / user profile]

### Human-in-the-loop checkpoints
| Decision type | Checkpoint | User action required |
|--------------|-----------|---------------------|
| [decision] | [when agent pauses] | [approve / provide input / override] |

---

## Data Flow
[How data moves from user → agent → tool → agent → user.
Describe what is stored at each stage and for how long.]

---

## Security and Governance
- Auth: [how users authenticate]
- Agent permissions: [what the agent can access without approval vs what requires confirmation]
- Audit: [what is logged for each agent action]
- Data retention: [how long conversation and output data is kept]

---

## Deployment Notes
- [Stateless vs stateful agent sessions]
- [Streaming requirements for agent responses]
- [Rate limiting considerations]

---

## Implementation Phases
| Phase | What is delivered | Agent capabilities included |
|-------|-----------------|---------------------------|
| Phase 1 | [MVP] | [basic agent capabilities] |
| Phase 2 | [Extended] | [additional capabilities] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Agent app spec complete",
  payload: { components: [N], userFlows: [N], capabilities: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[input spec file]", "summary", "agent app spec — [app name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of user flows specified
- `narration`: app name, agent role, capability count, human-in-loop checkpoints, phases
- `output`: complete application specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Agent role is clearly defined (not vague "AI-powered")
2. Human-in-the-loop checkpoints present
3. Audit logging addressed
4. Data flow documented
5. Security section covers agent permission scope

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never specify a particular AI provider or model — keep platform-agnostic.
- `actualQty` = number of distinct user flows specified.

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
