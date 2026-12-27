---
name: holiday-governance
description: >
  This skill should be used when the user asks to "create a holiday calendar",
  "manage holiday sets", "add statutory holidays", "configure public holidays",
  "assign holiday calendar to user", "update holiday calendar", "delete holiday calendar",
  "import holidays", "setup holidays for fair scheduler", or "manage holidays for the admin".
version: 1.0.0
domain: administration
policy: HOLIDAY_GOVERNANCE_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_mcp_tools
      - call_mcp_tool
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

# Holiday Governance Skill

## Purpose

Enables autonomous agents to administer organization holiday calendars (`HolidaySet`) and statutory holiday dates (`Holiday`) for the Hub administrator. These calendars govern the **Fair Scheduler**, which computes recurring workdays and propagation dates (`m+n`, `m-n`, `q+n`, `w[1-7]`, `d`) by skipping assigned holidays and weekends.

## Tools Overview

All calendar operations execute through the **LENS MCP Server** using `call_mcp_tool`:

| Operation | MCP Tool Name | Purpose |
|---|---|---|
| List calendars | `lens.holiday_set.list` | List all calendars with holiday count and assigned user count. |
| Get calendar details | `lens.holiday_set.get` | Fetch calendar details and full list of statutory holidays. |
| Create calendar | `lens.holiday_set.create` | Create a new calendar with optional timezone, code, and default flag. |
| Update calendar | `lens.holiday_set.update` | Update calendar name, code, description, timezone, or default flag. |
| Delete calendar | `lens.holiday_set.delete` | Delete calendar (requires no active assigned users). |
| Add holidays | `lens.holiday.add` | Add batch or single statutory holidays to an existing calendar. |
| Update holiday | `lens.holiday.update` | Update holiday title, date, or mandatory flag. |
| Delete holiday | `lens.holiday.delete` | Remove an individual holiday date from a calendar. |
| Assign to users | `lens.holiday_set.assign_user` | Map calendar UUID to one or more user profiles. |

## Execution Procedures

### Step 1 — Inspect Existing Calendars

Call `list_mcp_tools` to confirm availability of holiday tools. Then call `call_mcp_tool` with `lens.holiday_set.list`:

```json
call_mcp_tool({
  "tool": "lens.holiday_set.list",
  "arguments": {}
})
```

### Step 2 — Create or Update a Calendar

To create a new calendar for a region or branch office:

```json
call_mcp_tool({
  "tool": "lens.holiday_set.create",
  "arguments": {
    "name": "UK Regional Calendar",
    "code": "UK_LDN",
    "timezone": "Europe/London",
    "isDefault": false,
    "holidays": [
      { "name": "New Year's Day", "date": "2026-01-01", "isMandatory": true },
      { "name": "Good Friday", "date": "2026-04-03", "isMandatory": true },
      { "name": "Easter Monday", "date": "2026-04-06", "isMandatory": true }
    ]
  }
})
```

### Step 3 — Add Holidays in Batch

To append annual public holidays to an existing calendar:

```json
call_mcp_tool({
  "tool": "lens.holiday.add",
  "arguments": {
    "holidaySetId": "<calendar-uuid>",
    "holidays": [
      { "name": "Early May Bank Holiday", "date": "2026-05-04", "isMandatory": true },
      { "name": "Spring Bank Holiday", "date": "2026-05-25", "isMandatory": true },
      { "name": "Summer Bank Holiday", "date": "2026-08-31", "isMandatory": true }
    ]
  }
})
```

### Step 4 — Assign Calendar to User Profiles

Assign the calendar to employees or team members so their recurring missions automatically skip their local holidays:

```json
call_mcp_tool({
  "tool": "lens.holiday_set.assign_user",
  "arguments": {
    "userIds": ["<user-uuid-1>", "<user-uuid-2>"],
    "holidaySetId": "<calendar-uuid>"
  }
})
```

To unassign and revert a user to the Hub default calendar, pass `holidaySetId: null`.

### Step 5 — Verify Fair Scheduler Impact

Retrieve the user profile via `lens.user.get` or inspect schedule occurrences via `lens.occurrence.list` to verify that workdays landing on configured statutory holidays advance or step back to the next valid working business day.
