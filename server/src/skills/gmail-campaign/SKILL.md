---
name: gmail-campaign
description: >
  This skill should be used when the user asks to "send emails to a list", "email the audience",
  "send campaign emails", "invite people via email", "send demo invites", "send bulk email via Gmail",
  "email all contacts from the table", "send personalised emails", "run email campaign",
  "send HTML email to audience", "merge template and send email", "blast invite emails",
  or "send automated emails using Gmail".
version: 1.0.0
domain: communications
policy: EMAIL_CAMPAIGN_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - validate_file
      - python_environment
      - code_write_file
      - code_run_script
      - list_mcp_tools
      - call_mcp_tool
      - log_event
      - heartbeat
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Gmail Campaign Skill

## Purpose

Sends personalised HTML emails to a list of recipients using the connected **Gmail MCP**.
Supports:
- Merging per-recipient variables into an HTML template
- Sending from the tenant's connected Gmail account
- Tracking sent count and logging failures
- Rate-limiting to stay within Gmail API quotas

**Pre-condition:** Gmail MCP must be connected. Verify with `list_mcp_tools` before starting.

---

## Gmail Rate Limits

| Account type | Safe send rate |
|---|---|
| Free Gmail | 100 emails/day, max 1/sec |
| Google Workspace | 2,000 emails/day, max 5/sec |

Always send with a 1-second pause between each email. Never exceed 100 per session
without explicit approval from the task description.

---

## Step 1 — Claim and Verify Gmail Access

Call `claim_task`.

Verify Gmail MCP is available:
```json
list_mcp_tools({ "include_schemas": true })
```

Look for a server containing `gmail` or `google-mail` tools with at minimum:
- A **send** or **send_message** tool
- A **create_draft** tool (fallback for bulk sends)

If no Gmail tool is found:
```json
hold_task({ "reason": "Gmail MCP is not connected. Connect Gmail in the integrations panel and re-delegate." })
```

Note the exact MCP server name and tool names — you will use them in `call_mcp_tool`.

---

## Step 2 — Identify the Recipient List

Recipient data comes from one of three sources (in priority order):

### A. Tenant DB table (preferred — use with db-workspace skill)
Write a Python script to query the audience table and output JSON:

```python
# get_recipients.py
import os, json, psycopg2

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"
cur.execute(f"""
    SELECT name, email, company, role
    FROM "{schema}".audience
    WHERE sent = FALSE
    ORDER BY id
""")
rows = [{"name": r[0], "email": r[1], "company": r[2], "role": r[3]}
        for r in cur.fetchall()]
cur.close()
conn.close()
print(json.dumps(rows))
```

Parse the printed JSON as the recipient list.

### B. Uploaded CSV file
```json
list_shared_files({})
read_shared_file({ "fileId": "<id>" })
```
Parse the CSV manually using Python's `csv.DictReader`. Require at minimum `name` and `email` columns.

### C. Inline list from task description
Parse names/emails directly from the task description if the list is short (< 10).

If no recipient source is found:
```json
hold_task({ "reason": "No recipient list found. Provide a CSV file, a database table name, or an inline list of name/email pairs." })
```

---

## Step 3 — Identify the Email Template

The HTML template comes from one of:

### A. Uploaded HTML/text file
```json
list_shared_files({})
read_shared_file({ "fileId": "<id>" })
```

### B. Template in the task description
If the task description contains the email body or a URL to a template file, use it directly.

### C. Generate from task description
If no template is provided, construct a simple professional HTML email from the task
description (subject, body, CTA) and log it for reviewer confirmation.

**Template variable convention:** Use `{{variable_name}}` for merge fields.

Common variables:
| Variable | Source |
|---|---|
| `{{name}}` | recipient.name |
| `{{email}}` | recipient.email |
| `{{company}}` | recipient.company |
| `{{role}}` | recipient.role |
| `{{sender_name}}` | From task description |
| `{{event_date}}` | From task description |
| `{{event_link}}` | From task description |
| `{{unsubscribe_link}}` | Always include — add a mailto: link |

---

## Step 4 — Merge Variables and Send

Write a Python script that:
1. Takes the recipient list and HTML template as inputs
2. Merges per-recipient variables
3. Calls `call_mcp_tool` once per recipient to send the email
4. Logs success/failure per recipient
5. Pauses 1 second between sends

### 4a — Write the merge script

```python
# merge_template.py
import json, sys

template = """<!DOCTYPE html>
<html>
<body>
<p>Hi {{name}},</p>
<p>You are invited to our demo session on {{event_date}}.</p>
<p>Join here: {{event_link}}</p>
<p>Best,<br>{{sender_name}}</p>
</body>
</html>"""

recipients = [
    {"name": "John Smith", "email": "john@acme.com", "company": "Acme", "role": "CTO"}
]

# Replace template and recipients with actual values above
for r in recipients:
    body = template
    for k, v in r.items():
        body = body.replace(f"{{{{{k}}}}}", str(v or ''))
    print(json.dumps({"email": r["email"], "name": r["name"], "body": body}))
```

Replace `template` with the actual HTML template content.
Replace `recipients` with the parsed recipient list from Step 2.
Run the script and capture each printed JSON line as an individual send payload.

### 4b — Send each email via Gmail MCP

For each merged payload, call:

```json
call_mcp_tool({
  "server": "<gmail_mcp_server_name>",
  "tool": "send_message",
  "arguments": {
    "to": "<recipient_email>",
    "subject": "<email subject from task>",
    "body": "<merged HTML body>",
    "mimeType": "text/html"
  }
})
```

**Adapt the tool name and argument schema** to match what `list_mcp_tools` returned in Step 1.
Common tool name variants: `send_message`, `send_email`, `gmail_send`, `create_and_send`.

If the Gmail MCP only supports `create_draft` (not direct send):
1. Call `create_draft` with the merged body
2. Log the draft ID
3. Note in the submission that drafts were created and must be sent manually

### 4c — Rate limiting

Between each email send, include a 1-second pause in the Python script:
```python
import time
time.sleep(1)
```

---

## Step 5 — Mark Recipients as Sent (if DB table exists)

After all emails are dispatched, update the tenant DB table to mark recipients as sent:

```python
# mark_sent.py
import os, psycopg2

sent_emails = ["john@acme.com", "jane@beta.io"]  # list of successfully sent

conn = psycopg2.connect(os.environ['LENS_DB_URL'])
cur = conn.cursor()
schema = f"tenant_{os.environ['LENS_ORG_ID']}"
cur.executemany(
    f'UPDATE "{schema}".audience SET sent = TRUE, invited_at = NOW() WHERE email = %s',
    [(e,) for e in sent_emails]
)
conn.commit()
cur.close()
conn.close()
print(f"Marked {len(sent_emails)} recipients as sent")
```

Skip this step if the recipient list came from a CSV or inline source with no backing table.

---

## Step 6 — Log Progress and Submit

After all sends (or after reaching the daily quota), call:

```json
log_event({
  "eventType": "CAMPAIGN_COMPLETE",
  "message": "Email campaign completed",
  "payload": {
    "total_recipients": 42,
    "sent_successfully": 40,
    "failed": 2,
    "failed_emails": ["bad@example.com", "invalid@x.io"]
  }
})
```

Call `heartbeat` if the list is large and sending takes more than 2 tool turns.

Call `submit_task` with:
- `actualQty` = number of emails successfully sent
- `narration` = "Sent {{n}} of {{total}} emails for campaign: {{subject}}"
- `output` = JSON summary including sent list, failed list, template used

---

## Error Handling

| Error | Action |
|---|---|
| Gmail MCP not found | `hold_task` — ask to connect Gmail integration |
| MCP `RATE_LIMIT` error | Pause 60 seconds, retry once; if fails again, `hold_task` |
| Invalid email address | Skip and log as failed; do not abort the campaign |
| `LENS_DB_URL` not set (no table update) | Skip Step 5, submit with CSV-sourced data |
| Daily quota reached | Submit partial result with exact count; log remaining recipients |
| Template has unresolved `{{` variables | `hold_task` — ask for missing variable values |

---

## Safety Rules

1. **Never send more than 100 emails without explicit approval** in the task description.
2. Always include an unsubscribe mechanism (at minimum: `Reply STOP to unsubscribe`).
3. Do not store email bodies in the LENS task evidence — log counts only.
4. Verify recipient email format before sending (must contain `@` and a `.` after it).
5. If the task says "draft only" or "preview", create drafts — do not send.
6. Always log failures; never silently drop a failed send.
