# Plugin Layout Examples

## Minimal Plugin (hooks only)

```
safety-plugin/
├── plugin.json
├── README.md
└── hooks/
    ├── block-destructive.sh
    └── session-audit.sh
```

**plugin.json:**
```json
{
  "name": "safety-plugin",
  "version": "1.0.0",
  "description": "Blocks dangerous commands and audits sessions",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/block-destructive.sh" }
    ],
    "SessionEnd": [
      { "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/session-audit.sh" }
    ]
  }
}
```

---

## Standard Plugin (commands + agents + skills)

```
devtools-plugin/
├── plugin.json
├── README.md
├── hooks/
│   └── pre-tool.sh
├── commands/
│   ├── audit.md
│   ├── profile.md
│   └── explain.md
├── agents/
│   ├── security-reviewer.md
│   └── doc-writer.md
├── skills/
│   ├── code-review.md
│   └── dependency-audit.md
└── tests/
    └── test-hooks.sh
```

**plugin.json:**
```json
{
  "name": "devtools-plugin",
  "version": "1.0.0",
  "description": "Developer tools: security audits, profiling, documentation",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/pre-tool.sh" }
    ]
  },
  "commands": [
    { "name": "devtools:audit",   "file": "${CLAUDE_PLUGIN_ROOT}/commands/audit.md" },
    { "name": "devtools:profile", "file": "${CLAUDE_PLUGIN_ROOT}/commands/profile.md" },
    { "name": "devtools:explain", "file": "${CLAUDE_PLUGIN_ROOT}/commands/explain.md" }
  ],
  "agents": [
    { "name": "security-reviewer", "file": "${CLAUDE_PLUGIN_ROOT}/agents/security-reviewer.md" },
    { "name": "doc-writer",        "file": "${CLAUDE_PLUGIN_ROOT}/agents/doc-writer.md" }
  ],
  "skills": [
    { "name": "code-review",      "file": "${CLAUDE_PLUGIN_ROOT}/skills/code-review.md" },
    { "name": "dependency-audit", "file": "${CLAUDE_PLUGIN_ROOT}/skills/dependency-audit.md" }
  ]
}
```

---

## Advanced Plugin (includes MCP server)

```
enterprise-plugin/
├── plugin.json
├── README.md
├── hooks/
│   ├── pre-bash.sh
│   ├── pre-write.sh
│   └── session-end.py
├── commands/
│   ├── search.md
│   └── report.md
├── agents/
│   └── analyst.md
├── skills/
│   └── data-analysis.md
├── servers/
│   └── enterprise-api/
│       ├── package.json
│       ├── index.js
│       └── tools/
│           ├── search.js
│           └── report.js
├── settings/
│   └── defaults.md
└── tests/
    ├── test-hooks.sh
    └── test-mcp.sh
```

**plugin.json:**
```json
{
  "name": "enterprise-plugin",
  "version": "1.0.0",
  "description": "Enterprise tools: internal search, data reporting, AI analysis",
  "minClaudeVersion": ">=1.0.0",
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash",  "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/pre-bash.sh" },
      { "matcher": "Write", "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/pre-write.sh" }
    ],
    "SessionEnd": [
      { "handler": "${CLAUDE_PLUGIN_ROOT}/hooks/session-end.py" }
    ]
  },
  "commands": [
    { "name": "enterprise:search", "file": "${CLAUDE_PLUGIN_ROOT}/commands/search.md" },
    { "name": "enterprise:report", "file": "${CLAUDE_PLUGIN_ROOT}/commands/report.md" }
  ],
  "agents": [
    { "name": "analyst", "file": "${CLAUDE_PLUGIN_ROOT}/agents/analyst.md" }
  ],
  "skills": [
    { "name": "data-analysis", "file": "${CLAUDE_PLUGIN_ROOT}/skills/data-analysis.md" }
  ],
  "mcp_servers": {
    "enterprise-api": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/servers/enterprise-api/index.js"],
      "env": {
        "API_BASE_URL": "${ENTERPRISE_API_URL}",
        "API_KEY": "${ENTERPRISE_API_KEY}"
      }
    }
  }
}
```
