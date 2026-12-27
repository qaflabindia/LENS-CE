---
name: understand-domain
description: >
  This skill should be used when the user asks to "map the domain model",
  "extract business entities from the code", "identify the bounded contexts",
  "map business flows from the codebase", "produce a domain model",
  "extract domain concepts from the code", "identify domain entities and relationships",
  "map the data model from code", "document the business domain",
  or "build a domain knowledge map".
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

# Domain Model Extraction Skill

## Purpose

Extracts the business domain model from uploaded source files — identifying
domain entities, their attributes, relationships, bounded contexts, and business
flows. The output is a structured domain map readable by both technical and
non-technical stakeholders, useful for DDD workshops, documentation, and
architectural alignment.

## Domain Signals to Look For

When reading source files, scan for:
- **Entities / Models**: class names, struct names, database table names, schema
  definitions — especially those with business names (Customer, Order, Invoice,
  Product, User, Account, Policy, Claim)
- **Value objects**: types that carry meaning without identity (Money, Address,
  DateRange, Status)
- **Repositories / data access**: patterns that reveal entity persistence
- **Services / use cases**: files named `*Service`, `*UseCase`, `*Handler`,
  `*Controller` — reveal business operations
- **Events**: files named `*Event`, `*Command`, `*Message` — reveal domain flows
- **Bounded contexts**: top-level directories or module names (e.g., `billing/`,
  `inventory/`, `auth/`, `shipping/`) — these often map to bounded contexts

## Processing Procedure (DOER)

### Step 1 — Claim and Locate Files

Call `claim_task`. Call `list_shared_files`.

Priority sources:
1. Schema files (`.prisma`, `.sql`, `.graphql`, OpenAPI spec) — highest signal
2. Model / entity files (`*Model.*`, `*Entity.*`, `*Schema.*`)
3. Service files (`*Service.*`, `*UseCase.*`)
4. `knowledge-graph.json` if available

If nothing useful is uploaded:
```
hold_task({ reason: "No source files found. Upload schema files, model definitions, or source code." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Domain source files identified",
  payload: { hasSchema: [true/false], hasModels: [true/false], hasKnowledgeGraph: [true/false] }})
```

### Step 2 — Extract Domain Elements

Call `read_shared_file` on each relevant file. For each file, extract:

**Entities** (things with identity and lifecycle):
- Name, key attributes, relationships to other entities

**Value objects** (things that describe or measure):
- Name, what it represents

**Business operations** (what the system does):
- Operation name, inputs, outputs, entities involved

**Events** (things that happen):
- Event name, trigger, payload

**Bounded contexts** (areas of the domain):
- Context name, which entities / operations belong to it

Log progress:
```
log_event({ eventType: "PROGRESS", message: "Domain elements extracted",
  payload: { entities: [N], valueObjects: [N], operations: [N], contexts: [N] }})
```

### Step 3 — Produce the Domain Map

```
# Domain Model — [Project Name]

## Bounded Contexts
| Context | Description | Key Entities |
|---------|-------------|--------------|
| [name] | [what business area this covers] | [Entity1, Entity2] |

---

## Entity Catalogue
| Entity | Context | Key Attributes | Relationships |
|--------|---------|----------------|---------------|
| [Name] | [context] | id, [attr1], [attr2] | has many [X], belongs to [Y] |

---

## Value Objects
| Value Object | Represents | Used by |
|-------------|------------|---------|
| [Name] | [what it means in the domain] | [Entity or Operation] |

---

## Business Operations
| Operation | Context | Inputs | Outputs | Key entities touched |
|-----------|---------|--------|---------|---------------------|
| [CreateOrder] | Orders | CustomerId, items[] | OrderId | Customer, Order, Inventory |

---

## Domain Events
| Event | Trigger | Payload | Consumers |
|-------|---------|---------|-----------|
| [OrderPlaced] | Order confirmed | orderId, customerId, total | Billing, Fulfilment |

---

## Domain Flow: [Key Business Flow]

[Source] → [Step 1] → [Step 2] → [Step 3] → [Outcome]

| Step | Entity / Service | Action | Result |
|------|-----------------|--------|--------|
| 1 | Customer | Submits order | Order created (PENDING) |
| 2 | Inventory | Checks availability | Order confirmed / rejected |
| 3 | Billing | Charges payment | Payment captured |
| 4 | Fulfilment | Dispatches order | Order status → SHIPPED |

---

## Entity Relationship Summary
[Describe the key relationships between entities in plain English:
"An Order belongs to one Customer and contains one or more OrderItems.
Each OrderItem references a Product. Orders have one Payment record..."]
```

### Step 4 — Generate Report

Call `generate_report` on the primary schema or model file:
```
generate_report("[schema.prisma or main model file]", "both", "business domain model extraction")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total entities and value objects identified
- `narration`: project domain, bounded context count, entity count, operation count, key flows documented
- `output`: complete domain map as markdown

## Review Procedure (REVIEWER)

Check:
1. All major entities are present (nothing obvious missing given the domain)
2. Bounded contexts are meaningfully separated — not just one big context
3. At least one business flow is documented end-to-end
4. Relationships between entities are described accurately
5. No invented entities — all derived from uploaded files

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never invent domain concepts not evidenced in the uploaded files.
- If a relationship is inferred (not explicit in the code), mark it: `[inferred]`.
- If the codebase mixes multiple domains in one directory, note it as a design concern.
- `actualQty` = entities + value objects identified.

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
