---
name: security-code-review
description: >
  This skill should be used when the user asks to "security review this code",
  "check this code for vulnerabilities", "OWASP review this code",
  "find security issues in this code", "security audit this file",
  "check for SQL injection or XSS in this code", "review this for authentication flaws",
  "identify security risks in this codebase", "check this API for security issues",
  "review this code for sensitive data exposure", "security scan this source file",
  or "produce a security finding report for this code".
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

# Security Code Review Skill

## Purpose

Reviews uploaded source code files for security vulnerabilities using the OWASP
Top 10 as a framework, extended with common API and authentication issues.
Produces a structured findings report with severity, location, evidence, and
remediation guidance.

## OWASP Top 10 Checklist

| Category | What to look for |
|---------|----------------|
| A01 Broken Access Control | Missing auth checks, IDOR, privilege escalation, path traversal |
| A02 Cryptographic Failures | Plaintext secrets, weak algorithms (MD5/SHA1 for passwords), unencrypted sensitive data |
| A03 Injection | SQL injection, command injection, LDAP injection, template injection |
| A04 Insecure Design | Missing rate limiting, no input validation, business logic flaws |
| A05 Security Misconfiguration | Debug mode enabled, default credentials, open CORS, stack traces exposed |
| A06 Vulnerable Components | Hardcoded dependency versions known to have CVEs (flag for manual check) |
| A07 Auth Failures | Weak session tokens, missing MFA checks, insecure password storage |
| A08 Integrity Failures | Unsigned code execution, unverified deserialisation |
| A09 Logging Failures | Sensitive data in logs, insufficient audit logging, no error logging |
| A10 SSRF | Unvalidated URLs passed to HTTP clients, internal service access from user input |

## Extended Checks (non-OWASP)

| Category | What to look for |
|---------|----------------|
| XSS | Unescaped user content in HTML/template output |
| Secrets in code | API keys, tokens, passwords hardcoded or in config files |
| Insecure direct object refs | Sequential IDs exposed in URLs or API responses |
| Mass assignment | Unfiltered user input bound to data models |
| Timing attacks | Non-constant-time string comparisons for secrets |

## Severity Scale

| Severity | Definition |
|---------|------------|
| CRITICAL | Direct exploitability; data breach or RCE risk |
| HIGH | Likely exploitable under realistic conditions |
| MEDIUM | Exploitable under specific conditions or with chaining |
| LOW | Best-practice gap; unlikely to be exploited alone |
| INFO | Observation; no direct security impact |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded source files: `read_shared_file` on each.

If no code files uploaded:
```
hold_task({ reason: "No source code provided. Upload the source files, API routes, or controller files to review." })
```

Note:
- Language(s) detected
- File types (route handlers, models, controllers, config, templates)
- Estimated lines of code

Log:
```
log_event({ eventType: "PROGRESS", message: "Code files loaded",
  payload: { files: [N], languages: ["[lang]"], linesOfCode: [N] }})
```

### Step 2 — Review Each File

For each file, scan against the OWASP checklist and extended checks.

For every finding, record:
- File name and line/function
- Category (OWASP or extended)
- Evidence: the specific code pattern
- Severity
- Remediation: concrete fix

Log progress:
```
log_event({ eventType: "PROGRESS", message: "File reviewed",
  payload: { file: "[name]", findingsCount: [N] }})
```

### Step 3 — Produce Security Report

```
# Security Code Review — [Project / File Set]
**Files reviewed:** [N] | **Lines of code:** [N] | **Languages:** [langs]
**Review date:** [today]

---

## Executive Summary
**Overall risk:** CRITICAL / HIGH / MEDIUM / LOW / CLEAN
[2–3 sentences: highest severity issue, scope of review, key risk theme]

## Finding Summary
| Severity | Count |
|---------|-------|
| CRITICAL | [N] |
| HIGH | [N] |
| MEDIUM | [N] |
| LOW | [N] |
| INFO | [N] |

---

## Findings

### CRITICAL

#### [C1] [Short finding title]
**File:** `[filename]` | **Line/Function:** [location]
**Category:** [OWASP category or extended check]

**Evidence:**
\`\`\`[language]
[relevant code snippet — the vulnerable pattern]
\`\`\`

**Why it matters:** [plain-language explanation of the risk]

**Remediation:**
\`\`\`[language]
[corrected code or pseudocode showing the fix]
\`\`\`

---

### HIGH
[Same format]

### MEDIUM
[Same format]

### LOW
[Compact table format for low-severity items:]

| # | File | Issue | Category | Recommendation |
|---|------|-------|---------|---------------|
| 1 | [file] | [issue] | [category] | [fix summary] |

### INFO
| # | File | Observation |
|---|------|------------|
| 1 | [file] | [note] |

---

## OWASP Coverage

| Category | Checked | Findings |
|---------|---------|---------|
| A01 Broken Access Control | ✅ | [N] |
| A02 Cryptographic Failures | ✅ | [N] |
| A03 Injection | ✅ | [N] |
| A04 Insecure Design | ✅ | [N] |
| A05 Security Misconfiguration | ✅ | [N] |
| A06 Vulnerable Components | ⚠️ Manual check required | — |
| A07 Auth Failures | ✅ | [N] |
| A08 Integrity Failures | ✅ | [N] |
| A09 Logging Failures | ✅ | [N] |
| A10 SSRF | ✅ | [N] |

---

## Remediation Priority

| Priority | Finding | Effort |
|----------|---------|--------|
| 1 | [CRITICAL finding] | [Low / Medium / High] |
| 2 | [next HIGH] | [effort] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Security review complete",
  payload: { critical: [N], high: [N], medium: [N], low: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "both", "security code review")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total findings (all severities)
- `narration`: files reviewed, languages, CRITICAL count, HIGH count, top finding, overall risk level
- `output`: complete security report as markdown

## Review Procedure (REVIEWER)

Check:
1. CRITICAL and HIGH findings include code evidence and concrete remediation
2. OWASP coverage table is complete
3. No false positives where the code is clearly safe
4. Secrets/keys are not reproduced verbatim in the report (mask them: `API_KEY=***`)
5. Remediation guidance is specific — not generic "use parameterised queries" without context

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never reproduce actual credentials, tokens, or keys in findings — mask with `***`.
- Do not fabricate vulnerabilities — only report patterns clearly present in the uploaded code.
- A06 (Vulnerable Components) requires manual CVE lookup — flag it as requiring external verification.
- `actualQty` = total findings across all severity levels.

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
