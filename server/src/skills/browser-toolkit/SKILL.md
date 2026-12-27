---
name: browser-toolkit
description: >
  This skill should be used when the user asks to "analyse this browser trace",
  "review this HAR file for performance", "audit browser cookies and sessions",
  "review browser security settings", "produce a browser safety checklist",
  "write browser automation functions", "produce a UI test plan",
  "review this browser infrastructure", "analyse this network trace",
  "produce a cookie synchronisation plan", "review browser session security",
  "write reusable browser helper functions", "produce a UI end-to-end test specification",
  or "review this browser configuration for security".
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

# Browser Infrastructure Skill

## Purpose

A multi-mode browser infrastructure skill covering: network trace analysis
(HAR files), cookie and session configuration review, browser security
checklists, reusable automation helper functions, and UI end-to-end test
plan generation. Select mode from the task description.

## Modes

| Mode | Trigger | Input |
|------|---------|-------|
| TRACE | "analyse trace", "HAR analysis", "network performance" | HAR file / network log |
| COOKIE | "cookie audit", "session review", "cookie sync" | Cookie export / config file |
| SECURITY | "browser safety", "safe browser", "browser security checklist" | Config or task description |
| FUNCTIONS | "browser helper functions", "automation utilities", "reusable browser functions" | Task description / existing scripts |
| UITEST | "UI test plan", "end-to-end tests", "E2E spec" | App spec / uploaded UI flows |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each. For JSON/CSV, also call `validate_file`.

Determine mode from task description.

If mode cannot be determined and no files provided:
```
hold_task({ reason: "Mode unclear. Specify what you need: trace analysis (upload HAR), cookie audit (upload cookie export), browser security checklist, browser helper functions, or a UI test plan." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Browser infra task assessed",
  payload: { mode: "[mode]", files: [N] }})
```

---

### Step 2 — Produce Output by Mode

**TRACE — HAR/Network Performance Analysis:**
```
## Network Trace Analysis — [source file]
**Requests:** [N total] | **Period:** [duration]

### Performance Summary
| Metric | Value |
|--------|-------|
| Total requests | [N] |
| Total data transferred | [size] |
| Slowest request | [URL — Xms] |
| Fastest request | [URL — Xms] |
| Requests > 1s | [N] |

### Request Breakdown by Type
| Type | Count | Total size | Avg duration |
|------|-------|-----------|--------------|
| XHR/Fetch | [N] | [size] | [ms] |
| JS | [N] | [size] | [ms] |
| CSS | [N] | [size] | [ms] |
| Images | [N] | [size] | [ms] |

### Performance Issues
| # | Request | Duration | Issue | Recommendation |
|---|---------|---------|-------|---------------|
| 1 | [URL] | [ms] | [large payload / slow TTFB / blocking] | [fix] |

### API Calls Observed
| Endpoint | Method | Status | Duration |
|---------|--------|--------|---------|
| [path] | GET/POST | [status] | [ms] |
```

**COOKIE — Cookie and Session Audit:**
```
## Cookie Audit — [domain / source]
**Cookies found:** [N] | **Review date:** [today]

### Cookie Inventory
| Name | Domain | Path | Secure | HttpOnly | SameSite | Expiry | Risk |
|------|--------|------|--------|---------|---------|--------|------|
| [name] | [domain] | [path] | ✅/❌ | ✅/❌ | Strict/Lax/None | [expiry] | LOW/MEDIUM/HIGH |

### Issues Found
| # | Cookie | Issue | Recommendation |
|---|--------|-------|---------------|
| 1 | [name] | Missing HttpOnly / SameSite=None without Secure / over-broad domain | [fix] |

### Recommendations
1. [Priority fix]
2. [Next fix]
```

**SECURITY — Browser Security Checklist:**
```
## Browser Security Checklist — [Application / Context]

### Content Security Policy
- [ ] CSP header present
- [ ] `default-src 'none'` or restrictive base
- [ ] `script-src` does not include `unsafe-inline` or `unsafe-eval`
- [ ] `frame-ancestors` set to prevent clickjacking

### Cookie Security
- [ ] Session cookies: HttpOnly + Secure + SameSite=Strict
- [ ] No sensitive data in localStorage (XSS-accessible)
- [ ] Auth token not in URL parameters

### HTTPS
- [ ] HSTS header present (`max-age ≥ 31536000`)
- [ ] No mixed content (HTTP resources on HTTPS pages)
- [ ] Certificate valid and not self-signed in production

### Input and Output
- [ ] All user input sanitised before DOM insertion
- [ ] `innerHTML` not used with user-controlled data
- [ ] `postMessage` origin validated before processing

### Third-party scripts
- [ ] SRI (subresource integrity) on CDN-hosted scripts
- [ ] Third-party script domains scoped in CSP

### Status: [PASS / FAIL — N issues / PARTIAL]
```

**FUNCTIONS — Reusable Browser Automation Helpers:**
```
## Browser Helper Functions

\`\`\`typescript
// [Description of the helper set]

export async function waitAndClick(page: Page, selector: string): Promise<void> {
  await page.waitForSelector(selector, { state: 'visible' });
  await page.locator(selector).click();
}

export async function fillForm(page: Page, fields: Record<string, string>): Promise<void> {
  for (const [selector, value] of Object.entries(fields)) {
    await page.locator(selector).fill(value);
  }
}

export async function expectUrl(page: Page, pattern: string | RegExp): Promise<void> {
  await page.waitForURL(pattern, { timeout: 10000 });
}

export async function takeScreenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `screenshots/${name}-${Date.now()}.png` });
}

// [Additional helpers derived from task description]
\`\`\`
```

**UITEST — UI End-to-End Test Plan:**
```
## UI End-to-End Test Plan — [Application]
**Framework:** Playwright | **Coverage target:** [features/flows]

### Test Suite Structure
| Suite | Tests | Priority |
|-------|-------|---------|
| [feature] | [N] | P1/P2 |

### Test Scenarios
| # | Test name | Steps | Expected | Suite |
|---|-----------|-------|---------|-------|
| 1 | [test name] | [steps] | [expected outcome] | [suite] |

### Shared Fixtures
- `authenticated user` — login once, reuse session
- `test data` — seed data for each test run
- `base URL` — from environment variable

### CI Integration Notes
[How to run in CI: `npx playwright test`, headless mode, screenshot on fail]
```

Log on completion:
```
log_event({ eventType: "PROGRESS", message: "Browser infra task complete",
  payload: { mode: "[mode]", outputItems: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[source file or mode-label]", "summary", "browser infra — [mode]: [context]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: items produced (requests analysed / cookies audited / checks / functions / tests)
- `narration`: mode, source, key findings or output summary
- `output`: complete output as markdown

## Review Procedure (REVIEWER)

Check:
1. Mode correctly identified from task description
2. TRACE: issues have specific recommendations
3. COOKIE: each cookie in the inventory has a risk rating
4. SECURITY: all checklist sections present with pass/fail status
5. UITEST: test names are descriptive and outcomes are specific

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never reproduce actual session tokens or cookie values — mask with `<VALUE>`.
- TRACE mode: filter static assets before analysis; note if filtered.
- `actualQty` = primary output items for the mode selected.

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
