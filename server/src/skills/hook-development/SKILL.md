---
name: hook-development
description: >
  This skill should be used when the user asks to "create a hook", "add a hook",
  "write a PreToolUse hook", "write a PostToolUse hook", "validate tool use",
  "block dangerous commands", "intercept agent actions", "hook into Claude Code events",
  "create a Stop hook", "create a SessionStart hook", "create a UserPromptSubmit hook",
  "CLAUDE_PLUGIN_ROOT hook", "hook handler", "event hook for Claude Code",
  "design an agent hook", "spec an event handler", "build a lifecycle hook".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [hooks, claude-code, plugin-development, event-driven]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure]
    evolution:
      mutable_sections: [Hook Types, Handler Implementation]
      immutable_sections: [Hook Contract, Safety Rules]
---

# Hook Development

Hooks are event-driven handlers that Claude Code calls at defined lifecycle points.
Hooks are declared in `plugin.json` and implemented as executable scripts.

## Hook Contract

Claude Code passes context to every hook as JSON on **stdin**. The hook writes its decision to **stdout** as JSON.

```
stdin  → JSON context object (event-specific shape)
stdout → JSON response object (event-specific shape)
exit 0 → success
exit 1 → failure (blocking hooks halt the action; non-blocking hooks log and continue)
```

Never write to stdout except for the hook response JSON. Use stderr for diagnostics.

## Hook Types

### PreToolUse — blocking

Fires before a tool call. Return `block: true` to prevent it.

**Input:** `{ "tool_name": "Bash", "tool_input": {...}, "session_id": "...", "timestamp": "..." }`

**Output (allow):** `{ "allow": true }`
**Output (block):** `{ "block": true, "reason": "Dangerous pattern detected." }`
**Output (modify):** `{ "allow": true, "modified_input": { "command": "safe-version" } }`

### PostToolUse — non-blocking

Fires after a tool call completes. Cannot cancel; can modify output.

**Input:** `{ "tool_name": "Bash", "tool_input": {...}, "tool_output": "...", "exit_code": 0, "session_id": "..." }`

**Output (passthrough):** `{ "continue": true }`
**Output (modify):** `{ "continue": true, "modified_output": "[REDACTED]" }`

### Stop — blocking

Fires when the agent wants to stop. Return `block: true` to force continued reasoning.

**Input:** `{ "stop_reason": "end_turn", "session_id": "...", "last_message": "..." }`

**Output (allow stop):** `{ "allow": true }`
**Output (force continue):** `{ "block": true, "reason": "Validation failed — retry required." }`

### SubagentStop — blocking

Same shape as Stop; fires on sub-agent completion. Use to validate sub-agent work.

### SessionStart — non-blocking

Fires once when a session begins. Used for initialization.

**Input:** `{ "session_id": "...", "timestamp": "..." }`
**Output:** `{ "continue": true }`

### SessionEnd — non-blocking

Fires once when a session ends. Used for cleanup and audit logging.

**Input:** `{ "session_id": "...", "end_reason": "user_exit", "duration_seconds": 342 }`
**Output:** `{ "continue": true }`

### UserPromptSubmit — blocking

Fires when the user submits a message, before LLM processing.

**Input:** `{ "prompt": "Delete all logs", "session_id": "..." }`

**Output (allow):** `{ "allow": true }`
**Output (modify):** `{ "allow": true, "modified_prompt": "List log files, do not delete." }`
**Output (block):** `{ "block": true, "reason": "Matched unsafe pattern." }`

### PreCompact — non-blocking

Fires before Claude Code compacts context. Use to inject pinned content.

**Input:** `{ "session_id": "...", "token_count": 180000 }`
**Output:** `{ "continue": true, "pinned_context": "Always use TypeScript strict mode." }`

### Notification — non-blocking

Fires on Claude Code notifications (permission requests, errors, completions).

**Input:** `{ "notification_type": "permission_request", "message": "...", "session_id": "..." }`
**Output:** `{ "continue": true }`

## Handler Implementation

### Bash handler

```bash
#!/usr/bin/env bash
set -euo pipefail
input=$(cat)
tool_name=$(echo "$input" | jq -r '.tool_name // ""')
command=$(echo "$input" | jq -r '.tool_input.command // ""')

if echo "$command" | grep -qE 'rm\s+-rf\s+/'; then
  printf '{"block":true,"reason":"rm -rf / is prohibited."}\n'
  exit 0
fi
printf '{"allow":true}\n'
```

### Python handler

```python
#!/usr/bin/env python3
import json, sys, re

data = json.load(sys.stdin)
command = data.get("tool_input", {}).get("command", "")
DANGEROUS = re.compile(r"rm\s+-rf\s+/|>\s*/etc/passwd")

if DANGEROUS.search(command):
    print(json.dumps({"block": True, "reason": "Dangerous command pattern."}))
    sys.exit(0)

print(json.dumps({"allow": True}))
```

### Declaring hooks in plugin.json

```json
{
  "name": "my-plugin",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/pre-bash.sh" }
    ],
    "PostToolUse": [
      { "matcher": "*", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/post-log.py" }
    ],
    "SessionStart": [
      { "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/session-init.sh" }
    ]
  }
}
```

`matcher` is a glob or exact tool name. Use `"*"` to match all tools.
Omit `matcher` for session lifecycle hooks (SessionStart, SessionEnd, Stop, SubagentStop).

## Safety Rules

- Read stdin fully before writing stdout.
- Always produce valid JSON on stdout. Malformed output = hook treated as failed.
- Keep PreToolUse handlers under 500 ms — slow hooks block the entire agent turn.
- Use `${CLAUDE_PLUGIN_ROOT}` for all file paths.
- Make handlers idempotent — Claude Code may retry on transient errors.
- Write diagnostics to stderr only, never stdout.

## References

See `references/hook-examples.md` for complete runnable hook implementations.
See `references/hook-validation.md` for validation and testing scripts.
