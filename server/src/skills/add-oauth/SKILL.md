---
name: add-oauth
description: >
  This skill should be used when the user asks to "add OAuth to this API",
  "implement OAuth 2.0 for this integration", "add OAuth authentication", "design OAuth flow for this service",
  "spec OAuth 2.0 for this application", "add OAuth login to this app", "implement OAuth for this API client",
  "design the OAuth integration for this service", "add OAuth 2.0 authorization code flow",
  "spec the OAuth flow for this third-party integration", "add OAuth to this backend",
  or "design how OAuth should work for this integration".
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

# Add OAuth Skill

## Purpose

Designs and specifies the addition of OAuth 2.0 authentication to an API integration
or application. Produces: flow selection rationale, sequence diagram, endpoint design,
token lifecycle spec, security controls, and implementation scaffold. Covers the
most common OAuth 2.0 grant types and produces actionable implementation guidance.

---

## OAuth 2.0 Grant Types

| Grant type | When to use |
|-----------|------------|
| Authorization Code + PKCE | Web app with redirect; user-facing login |
| Authorization Code (server) | Server-side web app where secret can be kept |
| Client Credentials | Machine-to-machine; no user involved |
| Device Code | CLI tools, TV/IoT devices with no browser |
| Refresh Token | Extend sessions without re-prompting user |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (API docs, existing auth code, app architecture notes).

If the integration context is unclear:
```
hold_task({ reason: "OAuth context unclear. Describe: which service to authenticate with, whether users log in (user-facing) or it's machine-to-machine, and the application type (web app, backend service, CLI)." })
```

Determine:
- Grant type (from table above)
- Scopes needed
- Token storage approach

Log:
```
log_event({ eventType: "PROGRESS", message: "OAuth spec started",
  payload: { grantType: "[type]", service: "[service name]" }})
```

### Step 2 — Produce OAuth Specification

```
# OAuth 2.0 Integration Specification — [Service Name]
**Grant type:** [selected grant type and rationale]
**Flow:** [user-facing / machine-to-machine]
**Scopes required:** [list of OAuth scopes]

---

## Flow Sequence

\`\`\`
[Actor / component]
  1. [Step 1 — e.g. "User clicks 'Connect [Service]'"]
  2. [Step 2 — e.g. "App redirects to /oauth/authorize?..."]
  3. [Step 3 — e.g. "User grants permission at service"]
  4. [Step 4 — e.g. "Service redirects to /callback?code=ABC"]
  5. [Step 5 — e.g. "App exchanges code for token"]
  6. [Step 6 — e.g. "Service returns access_token + refresh_token"]
  7. [Step 7 — e.g. "App stores tokens, user is authenticated"]
\`\`\`

---

## Endpoint Design

### Authorization endpoint (user-facing flows only)
\`\`\`
GET /oauth/authorize
→ Redirect to: [service authorization URL]
   ?client_id=[CLIENT_ID]
   &redirect_uri=[REDIRECT_URI]
   &scope=[SCOPES]
   &response_type=code
   &state=[CSRF_TOKEN]
   &code_challenge=[PKCE_CHALLENGE]       (if PKCE)
   &code_challenge_method=S256            (if PKCE)
\`\`\`

### Callback endpoint (user-facing flows only)
\`\`\`
GET /oauth/callback?code=[code]&state=[state]
→ Validate state (CSRF check)
→ Exchange code for tokens
→ Store tokens
→ Redirect to application
\`\`\`

### Token exchange (all flows)
\`\`\`
POST [service token URL]
Content-Type: application/x-www-form-urlencoded

grant_type=[grant_type]
code=[code]                    (Authorization Code only)
redirect_uri=[REDIRECT_URI]    (Authorization Code only)
client_id=[CLIENT_ID]
client_secret=[CLIENT_SECRET]  (server-side only; not in PKCE public clients)
code_verifier=[PKCE_VERIFIER]  (PKCE only)
\`\`\`

---

## Token Lifecycle

| Token | Lifetime | Storage | Refresh |
|-------|---------|---------|---------|
| access_token | [N minutes — from service docs] | [memory / encrypted DB / secure cookie] | On expiry |
| refresh_token | [N days — from service docs] | [encrypted DB / secure storage] | Not refreshable — re-auth |
| id_token (if OIDC) | [same as access_token] | [memory only] | N/A |

**Refresh procedure:**
1. Detect access_token expiry (check `expires_at` before each API call)
2. Call token endpoint with `grant_type=refresh_token`
3. Store new access_token and updated refresh_token
4. Retry original request

---

## Security Controls

| Control | Implementation |
|---------|---------------|
| CSRF protection | `state` parameter — random nonce, verified on callback |
| PKCE | `code_challenge` + `code_verifier` (S256 method) — required for public clients |
| Token storage | Never store tokens in localStorage; use httpOnly cookies or encrypted DB |
| Secret protection | `client_secret` in environment variable only; never in client-side code |
| Scope minimisation | Request only the scopes needed; document why each is required |
| Token rotation | Rotate refresh tokens on use if service supports it |

---

## Environment Variables

```
[SERVICE]_CLIENT_ID=
[SERVICE]_CLIENT_SECRET=
[SERVICE]_REDIRECT_URI=
[SERVICE]_AUTHORIZATION_URL=
[SERVICE]_TOKEN_URL=
[SERVICE]_SCOPES=
```

---

## Implementation Scaffold

```typescript
class [Service]OAuthClient {
  async getAuthorizationUrl(state: string, codeChallenge?: string): Promise<string> {
    const params = new URLSearchParams({
      client_id: process.env.[SERVICE]_CLIENT_ID!,
      redirect_uri: process.env.[SERVICE]_REDIRECT_URI!,
      scope: process.env.[SERVICE]_SCOPES!,
      response_type: 'code',
      state,
      ...(codeChallenge && { code_challenge: codeChallenge, code_challenge_method: 'S256' }),
    });
    return `${process.env.[SERVICE]_AUTHORIZATION_URL}?${params}`;
  }

  async exchangeCode(code: string, codeVerifier?: string): Promise<TokenSet> {
    const response = await fetch(process.env.[SERVICE]_TOKEN_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.[SERVICE]_REDIRECT_URI!,
        client_id: process.env.[SERVICE]_CLIENT_ID!,
        client_secret: process.env.[SERVICE]_CLIENT_SECRET!,
        ...(codeVerifier && { code_verifier: codeVerifier }),
      }),
    });
    if (!response.ok) throw new OAuthError(await response.text());
    return response.json();
  }

  async refreshAccessToken(refreshToken: string): Promise<TokenSet> {
    // [same structure, grant_type=refresh_token]
  }
}
```
```

Log:
```
log_event({ eventType: "PROGRESS", message: "OAuth spec complete",
  payload: { grantType: "[type]", securityControls: [N], scopes: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[API docs or architecture file]", "summary", "OAuth integration — [service name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of OAuth endpoints specified
- `narration`: service name, grant type, scopes, security controls, token lifecycle
- `output`: complete OAuth specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Grant type selection is justified
2. CSRF protection specified for user-facing flows
3. PKCE specified for public clients
4. Token storage security addressed
5. `client_secret` is environment variable only, never client-side

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never recommend localStorage for token storage.
- `client_secret` must always be marked as server-side only.
- `actualQty` = number of OAuth endpoints designed.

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
