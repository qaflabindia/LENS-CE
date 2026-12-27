---
name: command-development
description: >
  This skill should be used when the user asks to "create a slash command", "add a command",
  "write a Claude Code command", "custom command for Claude Code", "slash command file",
  "command frontmatter", "allowed-tools for command", "argument-hint", "command description",
  "namespaced command", "plugin slash command", "create a /my-command command",
  "design an agent command", "spec a slash command", "build a command for Claude Code".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [commands, claude-code, plugin-development, slash-commands]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure, agent-development]
    evolution:
      mutable_sections: [Command File Format, Dynamic Arguments]
      immutable_sections: [Frontmatter Fields, Namespacing Rules]
---

# Command Development

Claude Code slash commands are `.md` files with YAML frontmatter.
They are invoked as `/command-name` or `/namespace:command-name`.

## Command File Format

```markdown
---
description: Performs a security audit of the current file or directory.
argument-hint: "[path]"
allowed-tools:
  - Read
  - Bash
  - Grep
---

# Security Audit

Perform a thorough security audit of the target path: $ARGUMENTS

## What to check

1. Check for hardcoded secrets (API keys, passwords, tokens)
2. Identify injection vulnerabilities (SQL, shell, template)
3. Look for insecure cryptography usage
4. Flag missing input validation
5. Check authentication and authorization logic

Report findings as a prioritised list with severity (CRITICAL / HIGH / MEDIUM / LOW).
```

Save this file as `commands/security-audit.md` inside the plugin directory.
Declare it in `plugin.json`:
```json
{
  "commands": [
    { "name": "security-audit", "file": "${CLAUDE_PLUGIN_ROOT}/commands/security-audit.md" }
  ]
}
```
Invoked as `/security-audit src/auth.ts`

## Frontmatter Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `description` | string | yes | Shown in the command palette — be specific |
| `argument-hint` | string | no | Placeholder shown when user types the command (e.g. `[file-path]`) |
| `allowed-tools` | array | no | Restricts which tools the agent may use while executing this command |

The `allowed-tools` list accepts any Claude Code tool name: `Read`, `Write`, `Edit`, `Bash`, `Grep`, `WebFetch`, `WebSearch`, `TodoRead`, `TodoWrite`, `Task`, `mcp__<server>__<tool>`.

Omit `allowed-tools` to allow all tools.

## Dynamic Arguments

Use `$ARGUMENTS` in the command body to insert whatever the user typed after the command name.

```markdown
---
description: Translate a file to the specified language.
argument-hint: "[file-path] [language]"
allowed-tools:
  - Read
  - Write
---

Translate the file at the first argument to the language at the second argument.

Arguments received: $ARGUMENTS

Parse the first argument as the file path and the second as the target language code (ISO 639-1).
Read the file, translate its content preserving formatting, and write the translated version
to a new file with `-[lang]` appended before the extension.
```

For more complex argument parsing, include parsing instructions in the command body:

```markdown
---
description: Create a GitHub issue with title and labels.
argument-hint: "[title] [--label label1,label2]"
---

Create a GitHub issue using the Bash tool (gh CLI).

Arguments: $ARGUMENTS

Parse the arguments:
- Everything before `--label` is the issue title
- `--label` followed by comma-separated values are the labels

Run: `gh issue create --title "<title>" --label "<labels>"`
```

## Namespacing

Prefix command names with the plugin name to avoid conflicts:

```
plugin name: devtools
command files: audit.md, profile.md, lint.md
invoked as: /devtools:audit, /devtools:profile, /devtools:lint
```

Declare namespaced commands in `plugin.json`:
```json
{
  "name": "devtools",
  "commands": [
    { "name": "devtools:audit",   "file": "${CLAUDE_PLUGIN_ROOT}/commands/audit.md" },
    { "name": "devtools:profile", "file": "${CLAUDE_PLUGIN_ROOT}/commands/profile.md" }
  ]
}
```

## File References in Commands

Reference files relative to the plugin root using `${CLAUDE_PLUGIN_ROOT}`:

```markdown
---
description: Run the project's standard code review checklist.
allowed-tools:
  - Read
  - Grep
---

Load the review checklist from ${CLAUDE_PLUGIN_ROOT}/resources/review-checklist.md
and apply each criterion to the current conversation context.
```

## Description Writing Rules

The `description` is what the user sees in the command palette. Write it so the user immediately understands what the command does:

- Start with a verb: "Performs", "Creates", "Audits", "Generates", "Reviews"
- Be specific: "Performs a security audit" beats "Does security stuff"
- Include the output type: "Generates a structured report", "Creates a GitHub issue"
- Mention the argument role: "Audits the specified file or directory path"

## Examples

### No-argument command

```markdown
---
description: Shows project structure, key files, and active git branch.
allowed-tools:
  - Bash
  - Read
---

Run `git branch --show-current` and `find . -maxdepth 2 -type f -name "*.json" | head -20`.
Summarise the project structure from the output.
```

### File-targeting command

```markdown
---
description: Explains a file in plain English — what it does, why it exists, key dependencies.
argument-hint: "[file-path]"
allowed-tools:
  - Read
  - Grep
---

Read the file at: $ARGUMENTS

Explain it in plain English:
1. What does this file do?
2. Why does it exist (what problem does it solve)?
3. What are its key dependencies?
4. What would break if it were deleted?
```

## References

See `references/command-examples.md` for complete command examples by type.
See `references/allowed-tools-reference.md` for the full list of Claude Code tool names.
