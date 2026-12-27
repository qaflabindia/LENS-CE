---
name: prediction-markets
description: >
  This skill should be used when the user asks to "check prediction market odds",
  "what does Polymarket say about X", "look up prediction market probabilities",
  "find market odds for an event", "check the probability of X happening",
  "research prediction markets", "monitor Polymarket prices",
  "analyse prediction market data", "what is the market saying about X",
  or "produce a prediction market research report".
version: 1.0.0
domain: research
policy: RESEARCH_OPS_V1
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

# Prediction Market Research Skill

## Purpose

Researches prediction market data from Polymarket — current odds, market
questions, price history, and market interpretation. Works from uploaded market
data exports (JSON/CSV) or produces a structured research guide from task
description. Covers market probability interpretation, comparison across events,
and contextual analysis.

## Key Concepts

- **Markets** are binary outcomes with Yes/No probabilities between 0.00 and 1.00
- Prices ARE probabilities: 0.65 = 65% likely, 0.35 = 35% likely
- **Events** contain one or more **Markets** (1:many)
- Volume is in USDC (USD equivalent) — higher volume = more reliable signal
- Markets are read-only from this skill — no trading is executed

## Polymarket API Reference (for context)

The Polymarket public APIs (no authentication required):
- **Gamma API**: `gamma-api.polymarket.com` — market discovery, search
- **CLOB API**: `clob.polymarket.com` — real-time prices, orderbooks
- **Data API**: `data-api.polymarket.com` — trades, open interest

Key endpoints:
- Search: `GET https://gamma-api.polymarket.com/events?q=QUERY`
- Market prices: `GET https://clob.polymarket.com/prices?token_id=TOKEN_ID`
- Price history: `GET https://clob.polymarket.com/prices-history?market=CONDITION_ID`

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Input

Call `claim_task`. Call `list_shared_files`.

Check for uploaded files:
- JSON exports from Polymarket API
- CSV market data exports
- Screenshots or text files with market data

If files are present → read them and produce the analysis.
If no files are present → produce a research guide and query template based on
the task description, so the user can retrieve the data and return it.

Log:
```
log_event({ eventType: "PROGRESS", message: "Input identified",
  payload: { hasUploadedData: [true/false], topic: "[from task description]" }})
```

### Step 2 — Read Uploaded Market Data (if available)

Call `read_shared_file` on each uploaded data file.

For JSON market data, extract:
- Event title
- Market question (Yes/No framing)
- Current `outcomePrices` — parse `["0.65", "0.35"]` as Yes: 65% / No: 35%
- Volume in USDC
- `conditionId` and `clobTokenIds` for reference
- `endDate` — when the market resolves

For CSV data, extract the same fields from corresponding columns.

Log extraction:
```
log_event({ eventType: "PROGRESS", message: "Market data extracted",
  payload: { marketsFound: [N], totalVolume: "[USD]" }})
```

### Step 3 — Produce the Research Report

**If market data was uploaded:**

```
# Prediction Market Research — [Topic]
**Source:** Polymarket | **Data date:** [date from file or today] | **Markets analysed:** [N]

---

## Market Summary
| Market question | Yes % | No % | Volume (USDC) | Resolves |
|----------------|-------|------|--------------|---------|
| [question] | [%] | [%] | $[N] | [date] |

---

## Interpretation

### What the markets believe
[Plain-language summary of what the aggregate market probability implies.
"The market assigns a [X]% probability that [event] will occur."]

### Confidence signals
| Market | Volume tier | Signal reliability |
|--------|------------|-------------------|
| [question] | High (>$1M) / Medium ($100K–$1M) / Low (<$100K) | High / Medium / Low |

### Notable observations
- [Any market with unusually high or low probability vs common expectation]
- [Any market with very low volume — treat with caution]
- [Any related markets that tell a more complete story when combined]

---

## Limitations
- Prediction markets reflect crowd wisdom but are not guarantees
- Low-volume markets are less reliable — small trades move the price
- Market resolution conditions matter — a "Yes" may require specific criteria
- Geographic restrictions may affect market participation and price discovery
```

**If no data uploaded — produce query template:**

```
# Prediction Market Research Guide — [Topic]

To retrieve Polymarket data for this topic, use the following queries:

## 1. Search for relevant markets
GET https://gamma-api.polymarket.com/events?q=[SEARCH TERMS]&limit=10

## 2. Parse the response
Key fields to extract:
- `title` — event name
- `markets[].question` — the binary market question
- `markets[].outcomePrices` — parse as JSON array: [Yes price, No price]
- `markets[].volume` — trading volume in USDC
- `markets[].endDate` — resolution date

## 3. Interpret prices
outcomePrices ["0.72", "0.28"] = Yes: 72% likely, No: 28% likely

## 4. Upload the result
Return the API JSON response as a shared file and re-run this task.
```

### Step 4 — Generate Report

Call `generate_report` on the uploaded data file (if present):
```
generate_report("[data filename]", "both", "prediction market analysis for [topic]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of markets analysed (0 if guide-only)
- `narration`: topic, markets found, total volume, highest-confidence market question and odds
- `output`: complete research report as markdown

## Review Procedure (REVIEWER)

Check:
1. Market probabilities are correctly interpreted (prices as percentages)
2. Volume is used to assess reliability — high volume = more reliable
3. Limitations section is present
4. No trading recommendations — this skill is read-only research
5. If guide-only, query template is actionable

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (RESEARCH_OPS_V1)

- Never recommend placing trades or making financial decisions based solely on market odds.
- Always note volume when citing probabilities — low-volume markets are unreliable.
- This skill is read-only: it queries and analyses, never executes transactions.
- `actualQty` = number of distinct market questions analysed.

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
