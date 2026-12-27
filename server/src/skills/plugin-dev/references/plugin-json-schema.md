# plugin.json Schema Reference

## Top-level fields

```json
{
  "name": "string (required) — kebab-case plugin identifier",
  "version": "string (required) — SemVer",
  "description": "string (required) — one-sentence description",
  "minClaudeVersion": "string (optional) — e.g. >=1.0.0",
  "hooks": "object (optional) — see Hooks section",
  "commands": "array (optional) — see Commands section",
  "agents": "array (optional) — see Agents section",
  "skills": "array (optional) — see Skills section",
  "mcp_servers": "object (optional) — see MCP Servers section",
  "settings": "object (optional) — see Settings section"
}
```

## Hooks

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "string — tool name or glob (* for all)",
        "handler": "string — ${CLAUDE_PLUGIN_ROOT}/... path to executable"
      }
    ],
    "PostToolUse": [ { "matcher": "...", "handler": "..." } ],
    "Stop": [ { "handler": "..." } ],
    "SubagentStop": [ { "handler": "..." } ],
    "SessionStart": [ { "handler": "..." } ],
    "SessionEnd": [ { "handler": "..." } ],
    "UserPromptSubmit": [ { "handler": "..." } ],
    "PreCompact": [ { "handler": "..." } ],
    "Notification": [ { "handler": "..." } ]
  }
}
```

Notes:
- `matcher` is only valid for PreToolUse and PostToolUse
- Session/lifecycle hooks must omit `matcher`
- Multiple handlers per event type are supported and run in order

## Commands

```json
{
  "commands": [
    {
      "name": "string — command name (slash prefix added automatically)",
      "file": "string — ${CLAUDE_PLUGIN_ROOT}/commands/name.md"
    }
  ]
}
```

For namespaced commands, include the namespace in `name`:
```json
{ "name": "myplugin:mycommand", "file": "${CLAUDE_PLUGIN_ROOT}/commands/mycommand.md" }
```

## Agents

```json
{
  "agents": [
    {
      "name": "string — agent identifier (kebab-case)",
      "file": "string — ${CLAUDE_PLUGIN_ROOT}/agents/name.md"
    }
  ]
}
```

## Skills

```json
{
  "skills": [
    {
      "name": "string — skill name matching frontmatter name field",
      "file": "string — ${CLAUDE_PLUGIN_ROOT}/skills/name.md"
    }
  ]
}
```

## MCP Servers

### stdio
```json
{
  "mcp_servers": {
    "server-name": {
      "type": "stdio",
      "command": "node|python|...",
      "args": ["arg1", "arg2"],
      "env": { "VAR": "${ENV_VAR}" }
    }
  }
}
```

### SSE
```json
{
  "mcp_servers": {
    "server-name": {
      "type": "sse",
      "url": "https://...",
      "headers": { "Authorization": "Bearer ${TOKEN}" }
    }
  }
}
```

### HTTP
```json
{
  "mcp_servers": {
    "server-name": {
      "type": "http",
      "url": "https://...",
      "headers": { "X-Api-Key": "${API_KEY}" }
    }
  }
}
```

### WebSocket
```json
{
  "mcp_servers": {
    "server-name": {
      "type": "websocket",
      "url": "wss://..."
    }
  }
}
```

## Settings

```json
{
  "settings": {
    "schema": {
      "field_name": {
        "type": "string|number|integer|boolean",
        "default": "value",
        "description": "What this field controls",
        "secret": true,
        "envVar": "ENV_VAR_NAME",
        "min": 1,
        "max": 100
      }
    },
    "file": "${CLAUDE_PLUGIN_ROOT}/../../.claude/plugin-name.local.md"
  }
}
```

## ${CLAUDE_PLUGIN_ROOT}

The `${CLAUDE_PLUGIN_ROOT}` variable expands to the absolute path of the directory
containing `plugin.json`. Use it for all file path references inside `plugin.json`.

Never use relative paths like `./hooks/...` — they resolve relative to the Claude Code
working directory, not the plugin directory.

Never hardcode absolute paths like `/Users/name/.claude/plugins/...` — these break
across machines and users.
