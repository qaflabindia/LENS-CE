---
name: event-prospecting
description: >
  This skill should be used when the user asks to "find events to attend",
  "prospect for relevant conferences", "identify events for this industry",
  "review these event listings", "find speaking opportunities",
  "prospect for trade shows", "identify networking events",
  "review this events calendar", "find events for lead generation",
  "analyse these event listings for prospects", "identify relevant conferences from this list",
  or "produce an event prospecting report from these listings".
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

# Event Prospecting Skill

## Purpose

Analyses uploaded event listings, conference schedules, or trade show exports
to identify high-value opportunities for attendance, speaking, sponsorship,
or lead generation. Scores and ranks events by relevance, produces an action
plan. When no listings are provided, produces an event prospecting framework
and search strategy.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| ANALYSE | Uploaded event list (CSV, JSON, text) | Scored event ranking + action plan |
| PLAN | Task description only | Event prospecting framework + search guidance |

## Event Scoring Dimensions

| Dimension | Weight | What to assess |
|-----------|--------|---------------|
| Audience fit | High | Does the attendee profile match the target? |
| Industry relevance | High | Is the event in the right sector? |
| Scale / reach | Medium | Event size, expected attendance |
| Timing | Medium | Date fits availability / sales cycle |
| Format fit | Medium | Attendance / speaking / sponsorship opportunity available |
| Geographic accessibility | Low | Location, travel requirement |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each. For CSV/JSON, also call `validate_file`.

If no files → PLAN mode.
If files uploaded → ANALYSE mode.

Extract from task description:
- **Target audience** (buyers, developers, executives, etc.)
- **Industry / vertical**
- **Purpose** (attendance / speaking / sponsorship / lead gen)
- **Timeline** (which quarter / year)

If ANALYSE mode but no scoring criteria in task:
```
hold_task({ reason: "Event listings found but scoring criteria unclear. Describe: target audience, industry, purpose (attend/speak/sponsor), and timeline." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Event prospecting inputs assessed",
  payload: { mode: "analyse|plan", eventsFound: [N], purpose: "[purpose]" }})
```

### Step 2A — ANALYSE Mode

Score each event across the dimensions above (1–5 per dimension).
Compute a weighted overall score. Rank all events.

```
# Event Prospecting Report — [Industry / Audience]
**Purpose:** [attend / speak / sponsor / lead gen]
**Timeline:** [quarter / year] | **Events analysed:** [N]

## Top Opportunities
| Rank | Event | Date | Location | Score | Action |
|------|-------|------|---------|-------|--------|
| 1 | [event name] | [date] | [location] | [X/25] | Attend / Submit talk / Sponsor |
| 2 | [event] | [date] | [location] | [X/25] | [action] |
| 3 | [event] | [date] | [location] | [X/25] | [action] |

## Scoring Breakdown (top 5)
| Event | Audience fit | Industry | Scale | Timing | Format | Location | Total |
|-------|-------------|---------|-------|--------|--------|---------|-------|
| [event] | [1–5] | [1–5] | [1–5] | [1–5] | [1–5] | [1–5] | [N] |

## Full Event List
| # | Event | Date | Location | Score | Notes |
|---|-------|------|---------|-------|-------|
| [N] | [event] | [date] | [location] | [score] | [brief note] |

## Action Plan
| Priority | Event | Action | Deadline | Owner role |
|----------|-------|--------|---------|-----------|
| 1 | [event] | [Register / Submit abstract by DD/MM / Contact sponsor team] | [date] | [role] |

## Events to Skip
| Event | Reason |
|-------|--------|
| [event] | [why not relevant] |
```

### Step 2B — PLAN Mode

```
# Event Prospecting Framework — [Industry / Audience]
**Purpose:** [purpose] | **Timeline:** [quarter/year]

## Target Event Profile
| Dimension | Criteria |
|-----------|---------|
| Audience | [target attendee profile] |
| Industry | [sector/vertical] |
| Event type | [conference / trade show / meetup / webinar] |
| Size | [attendee range] |
| Geography | [regions] |

## Search Strategy
### Sources to check
1. [Industry association event calendars]
2. [Relevant conference series names from task description]
3. [LinkedIn Events for the industry]
4. [Trade publication event directories]

### Search queries to use
- `"[industry] conference [year]"`
- `"[target audience] summit [year]"`
- `"[technology/topic] event [year] [region]"`

## Evaluation Checklist (for each event found)
- [ ] Attendee profile matches target audience
- [ ] Submission / registration deadline has not passed
- [ ] Budget range is within scope
- [ ] Speaking or sponsorship slots available
```

### Step 3 — Generate Report

```
generate_report("[events file or 'event-prospecting-plan']", "both", "event prospecting — [industry]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: events analysed (ANALYSE) or criteria defined (PLAN)
- `narration`: mode, industry, purpose, top-ranked event, action items count
- `output`: complete prospecting report or plan as markdown

## Review Procedure (REVIEWER)

Check:
1. Scoring criteria are stated and consistent
2. Top opportunities have specific action items with deadlines
3. Events to skip include reasons
4. PLAN mode includes actionable search queries
5. No fabricated event names or dates

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate event names, dates, or attendance figures.
- Scores must be consistent — same event type scored the same way across the list.
- `actualQty` = events analysed or criteria items in the prospecting framework.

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
