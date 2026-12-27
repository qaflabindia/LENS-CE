---
name: plugin-dev
description: >
  This skill should be used when the user asks to "create a Claude Code plugin",
  "build a plugin", "scaffold a plugin", "start a new plugin project",
  "help me develop a plugin", "plugin development", "/plugin-dev:create-plugin",
  "set up plugin development", "create a complete plugin".
version: 1.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [plugin-development, claude-code, scaffold, workflow]
    category: developer-tools
    related_skills: [hook-development, mcp-integration, plugin-structure, plugin-settings, command-development, agent-development, skill-development]
    evolution:
      mutable_sections: [Plugin Creation Workflow, Phase Details]
      immutable_sections: [Plugin Architecture Overview]
---

# Plugin Development Toolkit

A complete 8-phase workflow for developing, validating, and shipping Claude Code plugins.
Load sub-skills on demand using `skill_view` as each phase requires them.

## Plugin Architecture Overview

A Claude Code plugin is a directory placed inside `~/.claude/plugins/` (or the path set in `claude config`).
Claude Code auto-discovers plugins on startup from that directory.

A complete plugin contains:

| Component | File/Dir | Description |
|-----------|----------|-------------|
| Manifest | `plugin.json` | Name, version, entry points |
| Hooks | `hooks/` | Event-driven handlers (PreToolUse, PostToolUse, etc.) |
| Commands | `commands/` | Slash commands (`.md` files) |
| Agents | `agents/` | Persona files with system prompts |
| Skills | `skills/` | Reusable skill instruction sets |
| MCP servers | declared in `plugin.json` | Registered MCP servers |
| Settings | `.claude/<plugin>.local.md` | User-configurable runtime settings |

Use `${CLAUDE_PLUGIN_ROOT}` in all paths within `plugin.json` — it expands to the plugin directory at runtime.

## Plugin Creation Workflow

### Phase 1 — Discovery

Ask the user for:
- Plugin name (kebab-case, e.g. `my-plugin`)
- Primary purpose (one sentence)
- Target Claude Code version (`>=1.0.0` or specific)
- Components needed: hooks / commands / agents / skills / MCP servers / settings

Load `skill_view({ name: 'plugin-structure' })` before proceeding.

Output a component checklist — confirm with the user before Phase 2.

### Phase 2 — Component Planning

For each confirmed component, define:

**Hooks**: list each event type needed, the blocking/non-blocking mode, input/output contract
**Commands**: list command names, arguments, whether they reference files or inline content
**Agents**: list agent names, model requirements, key tool restrictions
**Skills**: list skill names and trigger descriptions (must be specific enough to match LLM intent)
**MCP servers**: list server names, transport type (stdio/SSE/HTTP), tools they expose
**Settings**: list key names, types, defaults, whether user-configurable

Load `skill_view({ name: 'hook-development' })` if hooks are needed.
Load `skill_view({ name: 'mcp-integration' })` if MCP servers are needed.
Load `skill_view({ name: 'command-development' })` if commands are needed.
Load `skill_view({ name: 'agent-development' })` if agents are needed.
Load `skill_view({ name: 'skill-development' })` if skills are needed.
Load `skill_view({ name: 'plugin-settings' })` if settings are needed.

### Phase 3 — Detailed Design

Produce a spec document for each component:

```
Plugin: <name>
Version: 1.0.0

Hooks:
  - <event>: <handler-file>, <blocking|non-blocking>, <purpose>

Commands:
  - /<name>: <description>, args: <arg-names>

Agents:
  - <name>: <model>, <key-tools>, <purpose>

Skills:
  - <name>: <trigger-phrases>

MCP Servers:
  - <name>: <transport>, <tools>

Settings:
  - <key>: <type> = <default> — <description>
```

Get explicit user approval on the spec before generating any code.

### Phase 4 — Structure Creation

Create the directory skeleton:

```
<plugin-name>/
├── plugin.json
├── README.md
├── hooks/
├── commands/
├── agents/
├── skills/
└── settings/
```

Generate `plugin.json` first — it is the structural contract for all other components.
Reference the manifest schema in `references/plugin-json-schema.md`.

### Phase 5 — Component Implementation

Implement each component in dependency order:
1. Settings (other components may read them)
2. Hooks (lowest-level, event-driven)
3. Commands (reference hooks and agents)
4. Agents (reference skills)
5. Skills (standalone, no dependencies)
6. MCP configuration (declared in plugin.json, servers are external)

For each component, generate the file, then show it to the user for review before moving to the next.

### Phase 6 — Validation

Run validation checks:

```bash
# Validate plugin.json schema
node -e "const p = require('./<plugin>/plugin.json'); console.log('manifest ok');"

# Check all hook handlers are executable
ls -la <plugin>/hooks/*.{sh,py,js,ts} 2>/dev/null | awk '{print $1, $9}'

# Validate command frontmatter
for f in <plugin>/commands/*.md; do
  head -10 "$f" | grep -q "^description:" && echo "ok: $f" || echo "MISSING description: $f"
done

# Validate agent frontmatter
for f in <plugin>/agents/*.md; do
  head -10 "$f" | grep -q "^name:" && echo "ok: $f" || echo "MISSING name: $f"
done
```

Fix all validation failures before Phase 7.

### Phase 7 — Testing

Generate a test plan for each hook and command:

**Hook tests**: construct the JSON input Claude Code sends, run the handler, verify the output JSON.
**Command tests**: describe the expected agent behavior when the slash command is invoked.
**Agent tests**: define 2-3 representative user inputs and expected agent responses.
**MCP tests**: list `tools/list` and `tools/call` expected results for each MCP server.

Provide test scripts in `<plugin>/tests/`.

### Phase 8 — Documentation

Generate `README.md` with:
- Plugin name and purpose
- Installation: `cp -r <plugin> ~/.claude/plugins/`
- Component inventory (hooks, commands, agents, skills, MCP servers)
- Configuration reference (all settings keys with types and defaults)
- Usage examples for each command
- Hook behaviors (what gets blocked/modified and when)
- Troubleshooting section

## Working Principles

- Never generate code without reviewing the design spec with the user first.
- Always validate plugin.json before generating dependent components.
- If the user skips a phase, note what was skipped and what risks that introduces.
- Settings keys must be namespaced: `<plugin-name>.<key>` — never bare keys.
- Hook handlers must be idempotent — Claude Code may call them multiple times.
- Fail safe: if a hook crashes, Claude Code continues. Log errors; do not silently swallow them.
