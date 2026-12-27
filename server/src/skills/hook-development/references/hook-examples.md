# Hook Examples

## Example 1: Block rm -rf (Bash, PreToolUse)

**File:** `hooks/block-destructive.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail

input=$(cat)
tool_name=$(echo "$input" | jq -r '.tool_name // ""')
command=$(echo "$input" | jq -r '.tool_input.command // ""')

if [[ "$tool_name" != "Bash" ]]; then
  printf '{"allow":true}\n'
  exit 0
fi

if echo "$command" | grep -qE 'rm\s+-rf\s+/|rm\s+--no-preserve-root|:\s*>\s*/etc/'; then
  printf '{"block":true,"reason":"Destructive command pattern detected and blocked."}\n'
  exit 0
fi

printf '{"allow":true}\n'
```

**plugin.json entry:**
```json
"PreToolUse": [
  { "matcher": "Bash", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/block-destructive.sh" }
]
```

---

## Example 2: PII Redaction (Python, PostToolUse)

**File:** `hooks/redact-pii.py`

```python
#!/usr/bin/env python3
import json, sys, re

data = json.load(sys.stdin)
output = data.get("tool_output", "")

PATTERNS = [
    (re.compile(r'\b\d{3}-\d{2}-\d{4}\b'), '[SSN REDACTED]'),
    (re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b'), '[EMAIL REDACTED]'),
    (re.compile(r'\b(?:\d[ -]?){13,16}\b'), '[CARD REDACTED]'),
]

redacted = output
for pattern, replacement in PATTERNS:
    redacted = pattern.sub(replacement, redacted)

if redacted != output:
    print(json.dumps({"continue": True, "modified_output": redacted}))
else:
    print(json.dumps({"continue": True}))
```

**plugin.json entry:**
```json
"PostToolUse": [
  { "matcher": "*", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/redact-pii.py" }
]
```

---

## Example 3: Session Audit Logger (Bash, SessionEnd)

**File:** `hooks/session-audit.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail

input=$(cat)
session_id=$(echo "$input" | jq -r '.session_id // "unknown"')
end_reason=$(echo "$input" | jq -r '.end_reason // "unknown"')
duration=$(echo "$input" | jq -r '.duration_seconds // 0')

LOG_DIR="${HOME}/.claude/audit-logs"
mkdir -p "$LOG_DIR"

timestamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
echo "${timestamp} session=${session_id} reason=${end_reason} duration=${duration}s" >> "${LOG_DIR}/sessions.log"

printf '{"continue":true}\n'
```

**plugin.json entry:**
```json
"SessionEnd": [
  { "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/session-audit.sh" }
]
```
