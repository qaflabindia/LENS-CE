---
name: plugin-settings
description: >
  This skill should be used when the user asks to "add plugin settings", "configure plugin settings",
  "plugin local settings", "plugin configuration file", ".claude plugin settings",
  "plugin-name.local.md", "how to read plugin settings", "parse plugin settings",
  "user-configurable plugin options", "plugin settings schema", "plugin defaults",
  "design plugin settings", "spec plugin configuration", "settings for my Claude Code plugin".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [plugin-settings, claude-code, plugin-development, configuration]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure]
    evolution:
      mutable_sections: [Settings File Format, Parsing Techniques]
      immutable_sections: [Secret Handling Rules]
---

# Plugin Settings

Plugin settings allow users to configure a plugin's behaviour without modifying its source.
The canonical storage format for Claude Code plugin settings is `.claude/<plugin-name>.local.md`.

## Settings File Format

Create `.claude/<plugin-name>.local.md` in the user's home directory or the project root.
The file uses YAML frontmatter for structured settings and a markdown body for documentation.

```markdown
---
# Settings for my-plugin
api_endpoint: https://api.example.com
max_results: 10
debug_mode: false
output_format: markdown
# Secrets: reference env vars, never paste values here
api_key: "${MY_PLUGIN_API_KEY}"
---

## My Plugin — Local Settings

Adjust the values in the frontmatter above to configure the plugin.

### api_endpoint
Base URL for the external API. Must include scheme (https://).

### max_results
Maximum number of results to return per query. Range: 1–100. Default: 10.

### api_key
Set via environment variable MY_PLUGIN_API_KEY. Never paste the key directly here.
```

The file at `~/.claude/<plugin-name>.local.md` is user-global.
The file at `.claude/<plugin-name>.local.md` (project root) is project-scoped and takes precedence.

## Reading Settings from a Hook or Script

### Bash — parse frontmatter with sed/awk

```bash
#!/usr/bin/env bash
SETTINGS_FILE="${HOME}/.claude/my-plugin.local.md"

if [[ ! -f "$SETTINGS_FILE" ]]; then
  echo "No settings file found. Using defaults." >&2
  API_ENDPOINT="https://api.example.com"
  MAX_RESULTS=10
else
  # Extract frontmatter block (between first and second ---)
  FRONTMATTER=$(awk '/^---/{c++;next} c==1' "$SETTINGS_FILE")
  
  API_ENDPOINT=$(echo "$FRONTMATTER" | grep '^api_endpoint:' | sed 's/api_endpoint: *//')
  MAX_RESULTS=$(echo "$FRONTMATTER" | grep '^max_results:' | sed 's/max_results: *//')
  
  # Expand env var references
  API_KEY=$(eval echo "${API_KEY:-${MY_PLUGIN_API_KEY:-}}")
fi

# Defaults
API_ENDPOINT="${API_ENDPOINT:-https://api.example.com}"
MAX_RESULTS="${MAX_RESULTS:-10}"
```

### Python — parse frontmatter

```python
import re, os

def load_settings(plugin_name: str) -> dict:
    paths = [
        f".claude/{plugin_name}.local.md",
        os.path.expanduser(f"~/.claude/{plugin_name}.local.md"),
    ]
    for path in paths:
        if os.path.exists(path):
            with open(path) as f:
                content = f.read()
            # Extract YAML frontmatter
            match = re.match(r'^---\n(.*?)\n---', content, re.DOTALL)
            if match:
                import yaml
                raw = yaml.safe_load(match.group(1)) or {}
                # Expand env var references like "${VAR}"
                return {
                    k: os.path.expandvars(str(v)) if isinstance(v, str) else v
                    for k, v in raw.items()
                }
    return {}

settings = load_settings("my-plugin")
api_key = settings.get("api_key", os.environ.get("MY_PLUGIN_API_KEY", ""))
```

### Node.js — parse frontmatter

```javascript
const fs = require('fs');
const path = require('path');

function loadSettings(pluginName) {
  const paths = [
    path.join('.claude', `${pluginName}.local.md`),
    path.join(process.env.HOME, '.claude', `${pluginName}.local.md`),
  ];
  for (const p of paths) {
    if (fs.existsSync(p)) {
      const content = fs.readFileSync(p, 'utf8');
      const match = content.match(/^---\n([\s\S]*?)\n---/);
      if (match) {
        // Simple YAML key: value parser (no nested objects)
        return Object.fromEntries(
          match[1].split('\n')
            .filter(l => l.includes(':') && !l.startsWith('#'))
            .map(l => {
              const [k, ...rest] = l.split(':');
              const v = rest.join(':').trim().replace(/\$\{(\w+)\}/g, (_, n) => process.env[n] || '');
              return [k.trim(), v];
            })
        );
      }
    }
  }
  return {};
}
```

## Settings Schema Declaration

Document the settings schema in `plugin.json` so tooling can validate and auto-complete:

```json
{
  "name": "my-plugin",
  "settings": {
    "schema": {
      "api_endpoint": { "type": "string", "default": "https://api.example.com" },
      "max_results":  { "type": "integer", "default": 10, "min": 1, "max": 100 },
      "debug_mode":   { "type": "boolean", "default": false },
      "api_key":      { "type": "string", "secret": true, "envVar": "MY_PLUGIN_API_KEY" }
    },
    "file": "${CLAUDE_PLUGIN_ROOT}/../../.claude/my-plugin.local.md"
  }
}
```

## Flag Files

For simple on/off feature flags, use empty flag files instead of settings:

```bash
# Enable a feature
touch ~/.claude/my-plugin.debug-mode.flag

# Check if enabled
if [[ -f "${HOME}/.claude/my-plugin.debug-mode.flag" ]]; then
  DEBUG=true
fi

# Disable
rm -f ~/.claude/my-plugin.debug-mode.flag
```

## Secret Handling Rules

- Never paste API keys or tokens in settings files — use `${ENV_VAR}` references.
- Never log secret field values — log only whether they are set (present/absent).
- Include `"secret": true` in the schema for any field that holds credentials.
- Document the required environment variable name in README.md.
- Add `*.local.md` to `.gitignore` to prevent accidental secret commits.

## References

See `references/settings-examples.md` for complete settings file examples and parse scripts.
See `references/settings-validation.md` for a validation script that checks required fields and types.
