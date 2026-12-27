---
name: browser-auth-flow
description: >
  This skill should be used when the user asks to "review this auth flow",
  "test the authentication flow", "produce test cases for this login flow",
  "review this OAuth flow", "create test scenarios for authentication",
  "validate this auth implementation spec", "produce an auth flow test plan",
  "review this SSO flow", "check this authentication design for gaps",
  "write test scenarios for this login implementation",
  or "produce an authentication flow review".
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

# Auth Flow Review Skill

## Purpose

Reviews uploaded authentication flow specifications, OpenAPI security schemas,
implementation code, or flow diagrams and produces: a test scenario plan,
an issue list covering common auth vulnerabilities, and a flow walkthrough.
Works from uploaded files — does not execute browser sessions.

## Auth Flow Types

| Flow type | What to check |
|-----------|--------------|
| Username/password | Credential handling, lockout, reset flow, session token |
| OAuth 2.0 / OIDC | PKCE, state parameter, token storage, redirect URI validation |
| SSO / SAML | Assertion validation, replay protection, attribute mapping |
| API key / JWT | Token expiry, signing algorithm, revocation mechanism |
| MFA | Second factor delivery, bypass paths, recovery codes |

## Common Auth Vulnerabilities (check against)

| Vulnerability | What to look for |
|--------------|----------------|
| Missing brute-force protection | No lockout after N failures, no rate limiting |
| Insecure token storage | Tokens in localStorage, non-httpOnly cookies |
| Weak session management | Long expiry, no revocation on logout, no rotation |
| Open redirect | Unvalidated `redirect_uri` or `next` parameter |
| CSRF | Missing state parameter in OAuth, no CSRF token |
| Privilege escalation | Role not re-validated after token refresh |
| Credential leakage | Passwords or tokens in logs, URLs, error messages |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files:
- Auth flow spec / design doc → flow steps and requirements
- OpenAPI security schema → token types and scopes
- Implementation code (auth routes, middleware) → actual implementation
- Sequence diagram (as text/markdown) → flow walkthrough

If no files and no description:
```
hold_task({ reason: "No auth flow material provided. Upload the auth spec, OpenAPI security schema, implementation code, or describe the flow." })
```

Determine flow type from content.

Log:
```
log_event({ eventType: "PROGRESS", message: "Auth flow assessed",
  payload: { flowType: "[type]", sourceFiles: [N] }})
```

### Step 2 — Produce the Review

```
# Auth Flow Review — [Flow Name / Type]
**Flow type:** [OAuth / username-password / SSO / JWT / MFA]
**Review date:** [today]

## Flow Walkthrough
[Step-by-step description of what the flow does, numbered list]

## Vulnerabilities Found
| # | Vulnerability | Location | Severity | Recommendation |
|---|--------------|---------|---------|---------------|
| 1 | [vulnerability] | [file/step] | CRITICAL/HIGH/MEDIUM/LOW | [fix] |

## Security Properties Check
| Property | Status | Note |
|---------|--------|------|
| Brute-force protection | ✅ Present / ❌ Missing / ⚠️ Partial | [detail] |
| Secure token storage | ✅ / ❌ / ⚠️ | [detail] |
| Session expiry & rotation | ✅ / ❌ / ⚠️ | [detail] |
| CSRF protection | ✅ / ❌ / ⚠️ | [detail] |
| Redirect URI validation | ✅ / ❌ / ⚠️ / N/A | [detail] |
| Credential leak prevention | ✅ / ❌ / ⚠️ | [detail] |

## Test Scenarios
| # | Scenario | Steps | Expected result | Type |
|---|---------|-------|----------------|------|
| 1 | Happy path login | [steps] | [expected] | Positive |
| 2 | Invalid credentials | [steps] | [expected] | Negative |
| 3 | Lockout after N failures | [steps] | [expected] | Security |
| 4 | [Flow-specific edge case] | [steps] | [expected] | Edge case |

## Recommendations
1. [Priority fix with specific change required]
2. [Next fix]
```

### Step 3 — Generate Report

```
generate_report("[auth spec file]", "both", "auth flow review — [flow type]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of vulnerabilities found + test scenarios produced
- `narration`: flow type, vulnerabilities found, CRITICAL/HIGH count, test scenario count
- `output`: complete review as markdown

## Review Procedure (REVIEWER)

Check:
1. Flow type correctly identified
2. All 7 security properties are assessed (not skipped)
3. Test scenarios include both positive and negative cases
4. CRITICAL findings have specific remediation steps

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate code or flow steps not present in source material.
- If flow type cannot be determined, note it and review against all flow types.
- `actualQty` = vulnerabilities found + test scenarios written.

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
