---
name: api-docs
description: >
  This skill should be used when the user asks to "generate OpenAPI docs",
  "produce an API specification", "generate Swagger docs for this API",
  "create an OpenAPI spec from this code", "document this API as OpenAPI",
  "produce an OpenAPI 3.0 spec", "generate API documentation from these routes",
  "create a Swagger specification", "produce an API reference in OpenAPI format",
  "document these endpoints as OpenAPI YAML",
  or "generate an API spec from this controller code".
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

# API Documentation Skill

## Purpose

Generates an OpenAPI 3.0 specification (YAML) from uploaded route, controller,
or schema files. Distinct from `update-docs` (which produces markdown API
reference); this skill produces a machine-readable OpenAPI spec ready for
import into Swagger UI, Postman, or code generation tools.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

Look for:
- Route definitions (Express, FastAPI, Django, Rails, etc.)
- Controller / handler files
- Request/response schema files (Zod, Joi, Pydantic, TypeScript interfaces)
- Existing partial OpenAPI spec (to update)

If no code files:
```
hold_task({ reason: "No API code provided. Upload route files, controller files, or schema definitions to generate the OpenAPI spec." })
```

Extract:
- HTTP method + path for each endpoint
- Request parameters (path, query, header, body)
- Response schemas
- Auth requirements
- Tags / groupings

Log:
```
log_event({ eventType: "PROGRESS", message: "API endpoints identified",
  payload: { endpointCount: [N], files: [N], authSchemes: ["[scheme]"] }})
```

### Step 2 — Produce OpenAPI 3.0 Spec

```yaml
openapi: 3.0.3
info:
  title: [API title from task description or file]
  version: [version from file or "1.0.0"]
  description: [brief description]

servers:
  - url: [base URL from task description or "/api"]
    description: [environment]

components:
  securitySchemes:
    [scheme name]:
      type: [http / apiKey / oauth2 / openIdConnect]
      scheme: [bearer / basic — if http]
      bearerFormat: [JWT — if bearer]

  schemas:
    [SchemaName]:
      type: object
      properties:
        [field]:
          type: [string / integer / boolean / array / object]
          description: [description]
          example: [example value]
      required:
        - [required fields]

paths:
  [/path/{param}]:
    [get/post/put/patch/delete]:
      summary: [short description]
      description: [longer description if needed]
      operationId: [camelCase unique ID]
      tags:
        - [tag]
      security:
        - [scheme name]: []
      parameters:
        - name: [param name]
          in: [path / query / header]
          required: [true / false]
          schema:
            type: [type]
          description: [description]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/[SchemaName]'
      responses:
        '200':
          description: [success description]
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/[ResponseSchema]'
        '400':
          description: Bad request
        '401':
          description: Unauthorized
        '404':
          description: Not found
        '500':
          description: Internal server error
```

After the YAML, append a human-readable endpoint inventory:

```
## Endpoint Inventory
| Method | Path | Auth | Summary |
|--------|------|------|---------|
| GET | /path | Required / None | [summary] |
```

Flag any gaps:
```
## Gaps
| Endpoint | Missing |
|----------|---------|
| [endpoint] | Response schema / Request body / Auth requirement |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "OpenAPI spec produced",
  payload: { endpointCount: [N], schemaCount: [N], gapsFound: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary route file]", "summary", "OpenAPI spec generation")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of endpoints documented
- `narration`: API name, endpoint count, auth scheme, schema count, gaps noted
- `output`: complete OpenAPI YAML + endpoint inventory as markdown

## Review Procedure (REVIEWER)

Check:
1. Every endpoint from the uploaded code has a path entry in the spec
2. All path parameters are declared in `parameters`
3. Auth schemes match what is in the uploaded code
4. Gaps section present and complete
5. No fabricated endpoints

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never invent endpoints, schemas, or auth schemes not in the uploaded code.
- Use `[REQUIRES: ...]` placeholders for fields that cannot be derived from the source.
- `actualQty` = number of endpoints documented.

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
