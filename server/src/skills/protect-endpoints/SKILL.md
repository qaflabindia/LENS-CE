---
name: protect-endpoints
description: >
  This skill should be used when the user asks to "protect these API endpoints",
  "add authentication to these routes", "add authorization to this API", "secure these endpoints",
  "add auth middleware to these routes", "design auth guards for this API",
  "spec authentication for these endpoints", "add access control to this API",
  "design role-based access for these routes", "add JWT auth to these endpoints",
  "secure this API with token authentication", "design endpoint protection",
  or "add authorization rules to these API routes".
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

# Protect Endpoints Skill

## Purpose

Designs and specifies authentication and authorization for API endpoints —
producing an endpoint protection matrix, auth middleware spec, role/permission
model, and implementation scaffold. Covers common auth patterns: JWT bearer,
session cookies, API keys, and role-based access control (RBAC). Platform-agnostic.

---

## Auth Patterns

| Pattern | When to use |
|---------|------------|
| JWT Bearer | Stateless API; mobile or SPA clients |
| Session cookie | Traditional web app; server maintains session |
| API key | Service-to-service; developer/machine clients |
| OAuth 2.0 token | Third-party delegated access |
| mTLS | High-security service mesh; internal services |

## Authorization Models

| Model | When to use |
|-------|------------|
| RBAC (Role-Based) | Users have roles; roles grant permissions |
| ABAC (Attribute-Based) | Access based on resource + requester attributes |
| Ownership | User can only access their own resources |
| Flat (authenticated = authorized) | Simple APIs; all authenticated users are equal |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (route definitions, controller code, existing auth code, API spec).

If endpoints and auth requirements are unclear:
```
hold_task({ reason: "Endpoints unclear. Upload: the route definitions or API spec, and describe who should access which endpoints (e.g. admin only, authenticated users, public)." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Endpoint protection spec started",
  payload: { endpointCount: [N], authPattern: "[pattern]" }})
```

### Step 2 — Produce Endpoint Protection Specification

```
# Endpoint Protection Specification — [API Name]
**Auth pattern:** [JWT / session / API key / OAuth / mTLS]
**Authorization model:** [RBAC / ABAC / ownership / flat]

---

## Endpoint Protection Matrix

| Method | Path | Auth required | Roles / permissions | Notes |
|--------|------|--------------|---------------------|-------|
| GET | /public/health | No | — | Public health check |
| GET | /api/[resource] | Yes | [role] | [note] |
| POST | /api/[resource] | Yes | [role] | [note] |
| PUT | /api/[resource]/:id | Yes | [role] + ownership | [note] |
| DELETE | /api/[resource]/:id | Yes | admin | [note] |

---

## Auth Middleware Spec

### Authentication middleware
**Purpose:** Verify identity — confirm the caller is who they claim to be.

**For JWT:**
1. Extract token from `Authorization: Bearer <token>` header
2. Verify signature against secret / public key
3. Check expiry (`exp` claim)
4. Check issuer (`iss` claim) if applicable
5. Attach decoded payload to request context
6. On failure: return `401 Unauthorized` with `{ error: "invalid_token" }`

**For API key:**
1. Extract key from header (`X-API-Key`) or query param (`api_key`)
2. Look up key in store; verify it is active and not revoked
3. Attach associated identity to request context
4. On failure: return `401 Unauthorized`

### Authorization middleware (RBAC)
**Purpose:** Enforce permissions — confirm the caller may perform this action.

1. Read roles from request context (populated by auth middleware)
2. Check if any role has the required permission for this route
3. For ownership checks: compare resource owner ID with authenticated user ID
4. On failure: return `403 Forbidden` with `{ error: "insufficient_permissions" }`

---

## Role / Permission Model

| Role | Description | Permissions |
|------|-------------|------------|
| `admin` | Full access | All operations |
| `[role]` | [description] | [permission list] |
| `viewer` | Read-only | GET only |

**Permissions inventory:**
| Permission | Description |
|-----------|-------------|
| `[resource]:read` | Read [resource] records |
| `[resource]:write` | Create and update [resource] |
| `[resource]:delete` | Delete [resource] |
| `[resource]:admin` | All [resource] operations |

---

## Implementation Scaffold

```typescript
// authenticate.middleware.ts
export async function authenticate(req, res, next): Promise<void> {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return void res.status(401).json({ error: 'missing_token' });
  try {
    const payload = verifyJwt(token, process.env.JWT_SECRET!);
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'invalid_token' });
  }
}

// authorize.middleware.ts
export function authorize(...requiredRoles: string[]) {
  return (req, res, next): void => {
    if (!req.user) return void res.status(401).json({ error: 'unauthenticated' });
    const hasRole = requiredRoles.some(r => req.user.roles.includes(r));
    if (!hasRole) return void res.status(403).json({ error: 'insufficient_permissions' });
    next();
  };
}

// routes — usage
router.get('/resource', authenticate, authorize('viewer', 'admin'), handler);
router.delete('/resource/:id', authenticate, authorize('admin'), handler);
```

---

## Security Notes

| Concern | Mitigation |
|---------|-----------|
| Token leakage | Use HTTPS only; set short expiry (15–60 min) |
| Replay attacks | Include `jti` (JWT ID) claim; track used tokens |
| Privilege escalation | Never derive permissions from user-supplied input |
| Mass assignment | Validate and whitelist fields in request body |
| IDOR | Always verify ownership before returning resource |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Endpoint protection spec complete",
  payload: { endpoints: [N], roles: [N], permissions: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[route definitions file]", "summary", "endpoint protection — [API name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of endpoints in the protection matrix
- `narration`: API name, auth pattern, authorization model, roles, permissions, endpoints protected
- `output`: complete endpoint protection specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Every endpoint appears in the protection matrix
2. Both authentication and authorization middleware are specified
3. Role/permission model is present
4. 401 vs 403 distinction is correct throughout
5. Security notes section present

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never recommend HTTP (non-TLS) for token transmission.
- 401 = not authenticated; 403 = authenticated but not authorized — never swap these.
- `actualQty` = number of endpoints in the protection matrix.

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
