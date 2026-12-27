---
name: browser-automation
description: >
  This skill should be used when the user asks to "automate this browser flow",
  "write browser automation for this", "automate this web workflow",
  "produce a browser script for this task", "automate this web interaction",
  "write Playwright steps for this", "write Puppeteer automation",
  "produce browser automation code for this flow", "automate this user journey",
  "script this browser interaction", "produce browser automation steps",
  "auto-browse this workflow", "automate this form submission flow",
  or "produce a browser automation specification".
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

# Browser Automation Skill

## Purpose

Produces browser automation scripts and step-by-step interaction specifications
from uploaded HTML, recorded session exports, or flow descriptions. Covers
full-page automation, form workflows, multi-step user journeys, and scraping
flows. Output is runnable Playwright (TypeScript) or Puppeteer (JavaScript)
code — not executed, produced as text.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| GENERATE | Task description / HTML / flow spec | Playwright/Puppeteer automation script |
| ANALYSE | Uploaded session recording, HAR file, or recorded steps | Cleaned automation script from the recording |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

Determine:
- **Mode**: GENERATE (no recording, build from description) or ANALYSE (recording/HAR provided)
- **Framework**: Playwright (default) or Puppeteer (if specified)
- **Flow type**: form / navigation / scraping / test / login / multi-step workflow

If neither a recording nor a flow description:
```
hold_task({ reason: "No automation input provided. Describe the browser flow to automate, or upload a session recording, HAR file, or HTML pages from the target site." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Browser automation task assessed",
  payload: { mode: "generate|analyse", framework: "playwright|puppeteer", flowType: "[type]" }})
```

### Step 2 — Produce Automation Script

**Playwright (TypeScript) — default output:**

```
## Browser Automation — [Flow Name]
**Framework:** Playwright (TypeScript) | **Flow type:** [type]

\`\`\`typescript
import { chromium, Page } from 'playwright';

async function [flowFunctionName](): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page: Page = await context.newPage();

  // Step 1: Navigate
  await page.goto('[URL from task or file]');
  await page.waitForLoadState('networkidle');

  // Step 2: [Action description]
  await page.locator('[selector]').fill('[value]');
  // OR: await page.locator('[selector]').click();
  // OR: await page.locator('[selector]').selectOption('[value]');

  // Step 3: [Next action]
  await page.locator('[submit selector]').click();
  await page.waitForURL('**/[expected-path]**');

  // Step N: Extract result (if scraping)
  const result = await page.locator('[data selector]').allTextContents();

  await browser.close();
  return result;
}
\`\`\`

### Selector Reference
| Purpose | Selector | Notes |
|---------|---------|-------|
| [field name] | [CSS/role selector] | [context] |

### Error handling
\`\`\`typescript
// Recommended: wrap steps in try/catch with screenshot on failure
try {
  await page.locator('[selector]').click({ timeout: 5000 });
} catch (e) {
  await page.screenshot({ path: 'error.png' });
  throw e;
}
\`\`\`

### Configuration notes
- Set `slowMo: 100` in `launch()` during debugging
- Use `page.waitForSelector()` before interactions on dynamic pages
- For auth flows: store session in `context.storageState()` after login
```

If ANALYSE mode, add a step-by-step reconstruction from the recording:
```
### Reconstructed flow from recording
| Step | Action | Selector | Value |
|------|--------|---------|-------|
| 1 | navigate | — | [URL] |
| 2 | click | [selector] | — |
| 3 | fill | [selector] | [value] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Automation script produced",
  payload: { framework: "[framework]", steps: [N], selectorsUsed: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of automation steps in the script
- `narration`: framework, flow type, step count, selectors derived from, any assumptions noted
- `output`: complete automation script as markdown

## Review Procedure (REVIEWER)

Check:
1. All steps from the flow description are covered in the script
2. `waitForLoadState` or `waitForSelector` present before dependent interactions
3. Error handling guidance included
4. Selectors reference table present
5. No fabricated selectors beyond what is in the uploaded HTML or description

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never execute scripts — output as text only.
- Selectors derived from uploaded HTML are more reliable than guessed ones; note which are guessed.
- `actualQty` = number of distinct automation steps in the script.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
