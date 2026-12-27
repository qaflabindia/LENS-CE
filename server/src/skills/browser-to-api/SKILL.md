---
name: browser-to-api
description: >
  This skill should be used when the user asks to "convert this browser flow to an API call",
  "turn this UI interaction into an API request", "find the API behind this browser action",
  "convert this HAR file to API calls", "reverse-engineer the API from this browser session",
  "produce API calls from this network log", "extract the REST API from this HAR",
  "convert browser interactions to API requests", "produce an API client from this HAR",
  "turn these network requests into an API specification",
  "replace this UI workflow with direct API calls",
  or "extract API endpoints from this browser recording".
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

# Browser-to-API Skill

## Purpose

Reads uploaded HAR files, network logs, or browser session exports and
reverse-engineers the underlying API calls. Produces: an API endpoint
inventory, equivalent cURL / fetch commands, an API client code snippet, and
an API specification. Enables replacing browser-dependent workflows with
direct, automatable API calls.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each. For JSON (HAR) files, also
call `validate_file`.

If no session data or network log:
```
hold_task({ reason: "No browser session data provided. Upload a HAR file (browser DevTools → Network → Export HAR), a network log, or a list of the API requests observed in the browser." })
```

Determine:
- Source type: HAR file / Charles Proxy export / Fiddler trace / manual log
- Target action: what the browser flow achieves
- Auth pattern: cookies / bearer token / API key / session header

Log:
```
log_event({ eventType: "PROGRESS", message: "Browser session data loaded",
  payload: { sourceType: "[type]", requestCount: [N] }})
```

### Step 2 — Extract API Calls

From the uploaded data, identify:
- All XHR/fetch requests (filter out static assets: `.js`, `.css`, `.png`, etc.)
- For each request: method, URL, request headers, request body, response status, response structure
- Auth headers / cookies used
- Request sequence and dependencies

### Step 3 — Produce API Specification

```
# API Extraction Report — [Flow Name]
**Source:** [HAR / network log] | **Flow:** [what the browser was doing]
**Requests extracted:** [N (after filtering static assets)]

---

## Auth Pattern
**Method:** [Bearer token / Cookie session / API key / None detected]
**Header / field:** [specific header name or cookie name]
**How to obtain:** [login flow / token endpoint / manual retrieval]

---

## API Endpoint Inventory
| # | Method | Endpoint | Purpose | Auth required |
|---|--------|---------|---------|--------------|
| 1 | [METHOD] | [/path] | [what it does] | Yes / No |
| 2 | [METHOD] | [/path] | [purpose] | Yes / No |

---

## Equivalent API Calls

### [1] — [Endpoint purpose]
**Request:**
\`\`\`
[METHOD] [full URL]
Authorization: [auth value or Bearer <token>]
Content-Type: application/json

[request body if POST/PUT/PATCH]
\`\`\`

**cURL:**
\`\`\`bash
curl -X [METHOD] '[URL]' \\
  -H 'Authorization: Bearer <TOKEN>' \\
  -H 'Content-Type: application/json' \\
  -d '[body]'
\`\`\`

**Response (observed):**
\`\`\`json
[response structure — with actual values replaced by type descriptions]
\`\`\`

---

### [2] — [Next endpoint]
[Same format]

---

## API Client Code (TypeScript fetch)

\`\`\`typescript
const BASE_URL = '[base URL]';

async function [flowFunctionName](token: string): Promise<[ReturnType]> {
  // Step 1: [purpose]
  const step1 = await fetch(`${BASE_URL}/[path]`, {
    method: '[METHOD]',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([body]),
  });
  const data1 = await step1.json();

  // Step 2: [purpose] — uses data from step 1
  const step2 = await fetch(`${BASE_URL}/[path]/${data1.[field]}`, {
    method: '[METHOD]',
    headers: { 'Authorization': `Bearer ${token}` },
  });

  return step2.json();
}
\`\`\`

---

## Sequence Dependency Map
| Step | Endpoint | Depends on | Data passed |
|------|---------|-----------|------------|
| 1 | [endpoint] | — | — |
| 2 | [endpoint] | Step 1 | [field from step 1 response] |

---

## Limitations and Caveats
- [Any request with opaque payloads or compressed bodies that could not be fully decoded]
- [CSRF tokens or nonces that may need to be refreshed between calls]
- [Rate limiting indicators observed in the session]
- [Any anti-automation signals detected (device fingerprinting, etc.)]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "API extraction complete",
  payload: { endpointsExtracted: [N], authPattern: "[pattern]" }})
```

### Step 4 — Generate Report

```
generate_report("[HAR file]", "both", "browser-to-API extraction — [flow name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: API endpoints extracted
- `narration`: flow name, source type, endpoint count, auth pattern, sequence dependencies
- `output`: complete API extraction as markdown

## Review Procedure (REVIEWER)

Check:
1. Static assets filtered out — only XHR/API requests in the inventory
2. Auth pattern documented with retrieval method
3. Sequence dependencies identified
4. Limitations noted — especially CSRF, fingerprinting, or opaque payloads
5. cURL commands are syntactically correct

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Mask actual tokens and credentials in output — use `<TOKEN>` placeholders.
- Note if any endpoint appears to be a private / undocumented internal API.
- Never fabricate endpoint paths not present in the uploaded session data.
- `actualQty` = number of distinct API endpoints extracted.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
validate_file(filename?: string) → { passed, errorCount, warningCount, checks[], summaryText }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
