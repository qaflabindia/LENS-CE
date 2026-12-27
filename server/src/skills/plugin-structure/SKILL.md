---
name: plugin-structure
description: >
  This skill should be used when the user asks to "create plugin structure", "scaffold a plugin",
  "set up plugin directory", "plugin.json format", "plugin manifest", "plugin layout",
  "what goes in plugin.json", "Claude Code plugin directory structure", "plugin auto-discovery",
  "design the plugin structure", "spec the architecture for this agent plugin",
  "produce a plugin scaffold", "plugin component organisation", "CLAUDE_PLUGIN_ROOT".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [plugin-structure, claude-code, plugin-development, manifest]
    category: developer-tools
    related_skills: [plugin-dev, hook-development, mcp-integration]
    evolution:
      mutable_sections: [Directory Layouts, plugin.json Schema]
      immutable_sections: [Auto-Discovery Rules, CLAUDE_PLUGIN_ROOT]
---

# Plugin Structure

A Claude Code plugin is a directory that Claude Code auto-discovers and loads on startup.
Every plugin must contain `plugin.json` at its root.

## Auto-Discovery

Claude Code loads plugins from:
1. `~/.claude/plugins/` — user-global plugin directory
2. Any additional paths configured via `claude config set pluginsDir <path>`

Each subdirectory under the plugins root that contains a valid `plugin.json` is loaded as a plugin.
Symlinks are followed — use them to develop a plugin outside the plugins directory.

## plugin.json Schema

```json
{
  "name": "my-plugin",
  "version": "1.0.0",
  "description": "What this plugin does",
  "minClaudeVersion": ">=1.0.0",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/pre-bash.sh" }
    ]
  },
  "commands": [
    { "name": "my-command", "file": "${CLAUDE_PLUGIN_ROOT}/commands/my-command.md" }
  ],
  "agents": [
    { "name": "my-agent", "file": "${CLAUDE_PLUGIN_ROOT}/agents/my-agent.md" }
  ],
  "skills": [
    { "name": "my-skill", "file": "${CLAUDE_PLUGIN_ROOT}/skills/my-skill.md" }
  ],
  "mcp_servers": {
    "my-tools": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/my-tools/index.js"],
      "env": { "API_KEY": "${MY_API_KEY}" }
    }
  }
}
```

## CLAUDE_PLUGIN_ROOT

`${CLAUDE_PLUGIN_ROOT}` expands to the absolute path of the plugin directory at runtime.
Use it for **all** file references in `plugin.json` — never hardcode absolute paths.

## Directory Layouts

### Minimal plugin (hooks only)

```
my-plugin/
├── plugin.json
└── hooks/
    └── pre-bash.sh
```

### Standard plugin (commands + agents + skills)

```
my-plugin/
├── plugin.json
├── README.md
├── hooks/
│   ├── pre-tool.sh
│   └── post-tool.py
├── commands/
│   ├── my-command.md
│   └── another-command.md
├── agents/
│   └── my-agent.md
├── skills/
│   └── my-skill.md
└── tests/
    └── test-hooks.sh
```

### Advanced plugin (includes MCP server)

```
my-plugin/
├── plugin.json
├── README.md
├── hooks/
├── commands/
├── agents/
├── skills/
├── servers/
│   └── my-tools/
│       ├── package.json
│       ├── index.js
│       └── tools/
│           └── search.js
├── settings/
│   └── defaults.md
└── tests/
```

## plugin.json Fields Reference

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | yes | Kebab-case plugin identifier |
| `version` | string | yes | SemVer version string |
| `description` | string | yes | One-sentence description |
| `minClaudeVersion` | string | no | Minimum Claude Code version required |
| `hooks` | object | no | Event hook declarations (see hook-development) |
| `commands` | array | no | Slash command declarations |
| `agents` | array | no | Agent persona declarations |
| `skills` | array | no | Skill file declarations |
| `mcp_servers` | object | no | MCP server declarations (see mcp-integration) |

## Validation

Validate `plugin.json` before committing:

```bash
# Check JSON is valid
node -e "JSON.parse(require('fs').readFileSync('plugin.json','utf8')); console.log('valid');"

# Check required fields
node -e "
const p = require('./plugin.json');
['name','version','description'].forEach(k => {
  if (!p[k]) console.error('MISSING:', k);
  else console.log('ok:', k, '=', p[k]);
});
"

# Verify all referenced files exist
node -e "
const p = require('./plugin.json');
const dir = __dirname;
(p.hooks ? Object.values(p.hooks).flat() : []).forEach(h => {
  const f = h.handler.replace('\${CLAUDE_PLUGIN_ROOT}', dir);
  require('fs').accessSync(f);
  console.log('exists:', h.handler);
});
"
```

## Naming Rules

- Plugin `name`: kebab-case, lowercase, no spaces (e.g. `my-dev-tools`)
- Hook handlers: kebab-case `.sh` or `.py` files in `hooks/`
- Commands: kebab-case `.md` files in `commands/`
- Agents: kebab-case `.md` files in `agents/`
- Skills: kebab-case `.md` files in `skills/`

## References

See `references/plugin-layouts.md` for minimal, standard, and advanced complete plugin examples.
