---
name: understand-dashboard
description: >
  This skill should be used when the user asks to "produce a system overview",
  "create a health dashboard for the codebase", "generate a project status overview",
  "produce a system structure report", "summarise the system health",
  "create a technical dashboard", "map the system components",
  "produce a system inventory", "generate a project health report",
  or "build a system overview dashboard".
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

# System Overview Dashboard Skill

## Purpose

Produces a structured system health and structure overview from uploaded source
files or a pre-built knowledge graph. The output is a dashboard-style markdown
report covering component inventory, layer health, complexity distribution, and
open risks — suitable for engineering leadership, sprint planning, or onboarding
review.

## Processing Procedure (DOER)

### Step 1 — Claim and Locate Files

Call `claim_task`. Call `list_shared_files`.

Priority order for reading:
1. `knowledge-graph.json` — pre-built graph from `understand` skill (most efficient)
2. Source code files — direct scan if no graph exists

If nothing is uploaded:
```
hold_task({ reason: "No files found. Upload source code or a knowledge-graph.json file." })
```

### Step 2 — Read and Extract Structure

**If knowledge-graph.json exists:**
Call `read_shared_file("knowledge-graph.json")`. Extract:
- Project name, languages, frameworks, `analyzedAt`
- Node inventory by type (file, function, class, config, service, table)
- Layer definitions and their node counts
- Complexity distribution across nodes (simple / moderate / complex)
- Edge counts by type

**If source files only:**
Call `read_shared_file` on each. Extract components, layers, and dependencies
as in the `understand` skill. This is a lighter pass — focus on structure, not deep logic.

Log the extraction:
```
log_event({ eventType: "PROGRESS", message: "Structure extracted",
  payload: { source: "knowledge-graph|source-files", componentCount: [N], layerCount: [N] }})
```

### Step 3 — Produce the Dashboard Report

```
# System Overview Dashboard — [Project Name]
**Generated:** [date] | **Source:** [knowledge-graph.json | direct scan]
**Languages:** [list] | **Frameworks:** [list]

---

## Component Inventory
| Type | Count | % of total |
|------|-------|------------|
| Source files | [N] | [%] |
| Functions / methods | [N] | [%] |
| Classes / interfaces | [N] | [%] |
| Config files | [N] | [%] |
| Services | [N] | [%] |
| Database tables | [N] | [%] |
| **Total** | **[N]** | 100% |

---

## Architecture Layers
| Layer | Components | Complexity | Notes |
|-------|-----------|------------|-------|
| [layer name] | [N] | [avg complexity] | [observation] |

---

## Complexity Distribution
| Complexity | Count | % | Key files |
|-----------|-------|---|-----------|
| Simple | [N] | [%] | [examples] |
| Moderate | [N] | [%] | [examples] |
| Complex | [N] | [%] | [examples — these need attention] |

---

## Dependency Health
| Metric | Value | Status |
|--------|-------|--------|
| Total edges / relationships | [N] | — |
| Most connected component | [name] | ⚠️ / ✅ |
| Orphaned components (no edges) | [N] | ⚠️ / ✅ |
| Cross-layer dependencies | [N] | ⚠️ / ✅ |

---

## Open Risks
| # | Risk | Severity | Affected components |
|---|------|----------|---------------------|
| 1 | [description] | High / Medium / Low | [files or layers] |

---

## Summary
[3–5 sentence plain-English assessment: what's the overall health, what needs
attention, what's well-structured, and what the team should focus on first.]
```

### Step 4 — Generate Report

Call `generate_report` on the primary source file for an appended summary:
```
generate_report("[knowledge-graph.json or main file]", "summary", "system structure overview dashboard")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total component count surfaced
- `narration`: project name, layer count, component count, complexity distribution summary, top risks
- `output`: complete dashboard report as markdown

## Review Procedure (REVIEWER)

Check:
1. Component inventory counts are present and sum correctly
2. All architectural layers are listed
3. Open risks are specific — not vague ("complex codebase")
4. Summary paragraph is actionable — directs attention to concrete areas
5. All data derived from uploaded files — no fabricated metrics

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate component counts — derive from actual file inventory.
- If complexity data is unavailable (source files only, no graph), note: `[estimated from file size and structure]`.
- Orphaned component count must reflect actual graph edges, not an assumption.
- `actualQty` = total component count reported in the inventory table.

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
