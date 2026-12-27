---
name: api-integration
description: >
  This skill should be used when the user asks to "review an API spec",
  "analyse an OpenAPI file", "design an API integration", "plan an API integration",
  "document an API contract", "review a REST API", "review a GraphQL schema",
  "produce an integration guide", "write an API integration plan",
  "validate an API spec", "map API endpoints", "audit an API contract",
  "summarise an API spec", or "help with API integration design".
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
      - validate_file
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

# API Integration Skill

## Purpose

Handles LENS tasks that involve reading, reviewing, designing, or documenting
API integrations. Works with any API style — REST, GraphQL, gRPC, webhooks, or
provider-specific — using uploaded spec files (OpenAPI/Swagger YAML/JSON,
GraphQL SDL, Postman collections, or plain documentation). Produces structured
integration plans, endpoint maps, and gap analyses.

## Integration Type Reference

| Signal in task description | Integration type |
|---|---|
| `.yaml`, `.json` + OpenAPI/Swagger | REST (OpenAPI spec) |
| `.graphql`, `.gql`, SDL | GraphQL schema |
| `.proto` | gRPC/Protobuf |
| Postman collection | REST (test-driven) |
| "webhook", "event", "callback" | Event-driven |
| Plain documentation / PDF | Freeform API docs |

---

## Processing Procedure (DOER)

### Step 1 — Claim the Task

Call `claim_task` immediately.

### Step 2 — Locate API Specs

Call `list_shared_files`. Identify spec files from the task description
(`.yaml`, `.json`, `.graphql`, `.proto`, `.pdf`, `.md`, Postman collection).

If no spec file is found and the task requires one:
```
hold_task({ reason: "No API spec file found in shared folder. Upload the OpenAPI/GraphQL/Postman spec before processing." })
```

Log the discovery:
```
log_event({ eventType: "PROGRESS", message: "API spec files identified",
  payload: { files: ["[name1]"], integrationTypes: ["REST|GraphQL|gRPC|webhook"] }})
```

### Step 3 — Read and Parse the Spec

Call `read_shared_file` for each spec file.

For **OpenAPI/Swagger** — extract:
- API title, version, base URL
- Authentication schemes (`securitySchemes`)
- Endpoint inventory: method + path + summary
- Request body schemas (key fields only)
- Response codes and error shapes

For **GraphQL SDL** — extract:
- Query / Mutation / Subscription types
- Key object types and their fields
- Input types used in mutations
- Directives that affect auth or caching

For **Protobuf / gRPC** — extract:
- Service definitions and RPC methods
- Request/response message types
- Streaming patterns (unary vs. server/client/bidirectional)

For **Postman collection** — extract:
- Collection name and folder structure
- Endpoint list with HTTP method and path
- Pre-request scripts and environment variables referenced

For **plain docs** — extract what is explicitly stated:
- Endpoint list (if present)
- Auth method
- Rate limits
- Error handling conventions

For data quality, also call `validate_file` on structured specs (YAML/JSON):
```
validate_file("[filename]")
```
Flag any schema validation errors before proceeding.

Log the spec summary:
```
log_event({ eventType: "PROGRESS", message: "API spec parsed",
  payload: {
    filename: "[name]",
    apiTitle: "[title]",
    endpointCount: [N],
    authSchemes: ["[scheme1]"],
    hasWebhooks: [true/false],
    validationErrors: [N]
  }})
```

### Step 4 — Perform the Requested Operation

Select the operation based on the task description:

---

**A — Endpoint Inventory**

Produce a structured table of all endpoints:
```
## Endpoint Inventory — [API Title] v[version]
**Base URL:** [url] | **Auth:** [scheme] | **Total endpoints:** [N]

| # | Method | Path | Summary | Auth required | Request body | Key responses |
|---|--------|------|---------|---------------|--------------|---------------|
| 1 | GET | /users | List users | Bearer | — | 200, 401, 429 |
| 2 | POST | /users | Create user | Bearer | { name, email } | 201, 400, 409 |
```

---

**B — Integration Design**

Produce a structured integration plan:
```
## Integration Plan — [API Name]

### Authentication
[How to authenticate — scheme, token storage, refresh flow if applicable]

### Core Integration Points
| Priority | Endpoint | Purpose | Data flow direction | Rate limit |
|----------|----------|---------|---------------------|------------|
| P1 | POST /orders | Create order | outbound | 100/min |
| P2 | GET /orders/{id} | Poll status | outbound | 500/min |
| P3 | POST /webhooks | Receive events | inbound | — |

### Data Mapping
| Our field | API field | Transform required |
|-----------|-----------|-------------------|
| customerId | customer.external_id | UUID → string |
| orderTotal | amount.value + currency | cents → decimal |

### Error Handling
[How to handle each error class — 4xx client errors, 5xx server errors, timeouts, rate limits]

### Webhook / Event Handling
[If applicable — event types, payload schema, retry/idempotency strategy]

### Dependencies and Prerequisites
[Credentials, environment variables, SDK or HTTP client needed]
```

---

**C — Contract Review / Gap Analysis**

Compare the API spec against task requirements and flag gaps:
```
## API Contract Review — [API Name]

### Coverage Against Requirements
| Required capability | Available in API | Gap / workaround |
|--------------------|-----------------|-----------------|
| Create order | POST /orders ✅ | — |
| Cancel order | — ❌ | No cancel endpoint; use status update |
| Real-time events | Webhook only ⚠️ | Must host webhook receiver |

### Issues Found
| # | Severity | Issue | Recommendation |
|---|----------|-------|----------------|
| 1 | High | No idempotency key on POST /payments | Implement dedup via client-generated UUID header |
| 2 | Medium | Rate limit 10/min on order create — too low for peak load | Request higher tier or implement queue |
| 3 | Low | Pagination not documented for GET /orders | Assume cursor-based; confirm with vendor |
```

---

**D — API Summary (quick overview)**

Produce a one-page summary for stakeholders:
```
## API Summary — [API Name]

**Provider:** [vendor] | **Version:** [v] | **Style:** [REST/GraphQL/gRPC]
**Base URL:** [url] | **Auth:** [scheme] | **Rate limit:** [limit]

### What this API does
[2–3 sentence plain-English description]

### Key capabilities
- [Capability 1]
- [Capability 2]
- [Capability 3]

### Integration complexity: [Low / Medium / High]
[One-sentence justification]

### Prerequisites
- [Credential or account setup needed]
- [Environment variable or config needed]
```

---

### Step 5 — Generate Report

For structured specs, call `generate_report` for a formal output:
```
generate_report("[filename]", "both", "[integration context from task]")
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of endpoints or integration points documented
- `narration`: API name, style (REST/GraphQL/gRPC), endpoint count, operation performed (inventory/design/review/summary), key findings or risks
- `output`: complete integration artefact as markdown

## Review Procedure (REVIEWER)

Check:
1. Correct operation was performed for the task type (inventory / design / review / summary)
2. All endpoints from the spec are covered — count matches `actualQty`
3. Auth scheme is documented with enough detail to implement
4. Gap analysis (if required) has severity ratings and concrete recommendations
5. No values fabricated — all content derived from the uploaded spec file
6. Validation errors from `validate_file` are surfaced if present

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate endpoints, field names, or response codes — only document what appears in the source spec.
- If a field in the spec is ambiguous, flag it as `[CONFIRM WITH VENDOR]` rather than assuming.
- `actualQty` = number of endpoints documented (or mutations/queries for GraphQL).
- For specs with more than 50 endpoints, group by resource/tag and show summary counts per group rather than individual rows.
- Never recommend a specific provider, SDK, or library by name — describe the integration pattern neutrally.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string }

validate_file(filename?: string)
  → { passed, errorCount, warningCount, checks[], summaryText }

generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string)
  → { tableMarkdown?: string, letterMarkdown?: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
