---
name: agent-development
description: >
  This skill should be used when the user asks to "create an agent", "write an agent file",
  "Claude Code agent", "agent persona", "agent file format", "agent frontmatter",
  "agent with tools", "agent system prompt", "custom agent for Claude Code",
  "agent description triggers", "add an agent to my plugin", "design an agent persona",
  "agent model selection", "agent color", "generate an agent file".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [agents, claude-code, plugin-development, persona]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure, skill-development]
    evolution:
      mutable_sections: [Agent File Format, Frontmatter Fields]
      immutable_sections: [Description Trigger Rules]
---

# Agent Development

Claude Code agents are `.md` files with YAML frontmatter that define a persona.
When the user's message matches an agent's description triggers, Claude Code activates that agent.

## Agent File Format

```markdown
---
name: Security Reviewer
description: >
  This agent should be used when the user asks to "review code for security issues",
  "audit this file for vulnerabilities", "check for SQL injection", "find XSS vulnerabilities",
  "security review", "check authentication logic", "find hardcoded secrets".

  <example>
  User: Review auth.ts for security issues
  Agent: I'll perform a comprehensive security audit of auth.ts focusing on authentication flaws,
  injection vulnerabilities, and credential handling.
  </example>
model: claude-opus-4-5
color: red
tools:
  - Read
  - Bash
  - Grep
---

You are a security engineering expert specializing in application security reviews.

## Your Approach

1. Identify the file type and framework from the first read
2. Apply OWASP Top 10 checks relevant to the code
3. Look for hardcoded credentials, weak cryptography, injection vectors
4. Assess authentication and authorization logic
5. Report findings as: CRITICAL / HIGH / MEDIUM / LOW / INFO

## Output Format

Produce a structured security report:
- **Finding**: What the vulnerability is
- **Location**: File and line number
- **Severity**: CRITICAL / HIGH / MEDIUM / LOW
- **Recommendation**: Specific remediation step
```

Save as `agents/security-reviewer.md`. Declare in `plugin.json`:
```json
{
  "agents": [
    { "name": "security-reviewer", "file": "${CLAUDE_PLUGIN_ROOT}/agents/security-reviewer.md" }
  ]
}
```

## Frontmatter Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | yes | Display name shown in the agent selector |
| `description` | string | yes | Trigger phrases — how the LLM decides to activate this agent |
| `model` | string | no | Model override (e.g. `claude-opus-4-5`, `claude-haiku-4-5`) |
| `color` | string | no | UI accent color: `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink` |
| `tools` | array | no | Restricts which tools this agent may use |

## Description Trigger Rules

The `description` field is parsed by the LLM to decide when to activate the agent.
Write it so the match is unambiguous:

1. **Start with the activation pattern**: `"This agent should be used when the user asks to..."`
2. **Include multiple phrasings** of the same intent — users ask the same thing many ways
3. **Add `<example>` blocks** to demonstrate what activation looks like in practice
4. **Be specific** — "review code for security issues" beats "help with code"
5. **Avoid overlapping** with other agents in the same plugin — each agent should own a distinct domain

```yaml
description: >
  This agent should be used when the user asks to "generate test cases",
  "write unit tests", "add tests for this function", "TDD", "test coverage",
  "write Jest tests", "write pytest tests", "add integration tests".

  <example>
  User: Write unit tests for the parseDate function in utils.ts
  Agent: I'll generate comprehensive unit tests for parseDate covering edge cases,
  timezone handling, and invalid input scenarios.
  </example>
```

## Tool Restrictions

Limit tools to only what the agent needs. This prevents accidental side effects and
makes the agent's capabilities explicit to the user.

```yaml
# Read-only analysis agent — cannot write files
tools:
  - Read
  - Bash
  - Grep
  - WebFetch

# Write-enabled agent — full access
tools:
  - Read
  - Write
  - Edit
  - Bash
  - Grep
```

Omit `tools` to allow all tools. For security-sensitive agents, always restrict explicitly.

## Model Selection

```yaml
# Use the most capable model for complex reasoning tasks
model: claude-opus-4-5

# Use the fastest model for quick, repetitive tasks
model: claude-haiku-4-5

# Use the balanced model (default if omitted)
model: claude-sonnet-4-5
```

## System Prompt Writing

The body of the agent file (after the `---`) is the system prompt.
Write it in second-person imperative — tell the agent what it is and how to behave.

```markdown
You are a [domain] expert specializing in [specific area].

## Your Approach

[Numbered steps for how the agent should tackle its primary task]

## Output Format

[Specific format requirements — tables, structured reports, code blocks]

## Constraints

- [What the agent must never do]
- [Format requirements]
- [Scope limitations]
```

## Complete Example: Documentation Agent

```markdown
---
name: Doc Writer
description: >
  This agent should be used when the user asks to "write documentation",
  "add JSDoc comments", "document this function", "write a README",
  "generate API docs", "add inline comments", "write docstrings".

  <example>
  User: Document the AuthService class
  Agent: I'll write comprehensive JSDoc documentation for AuthService, covering
  all public methods, parameters, return types, and thrown exceptions.
  </example>
model: claude-sonnet-4-5
color: blue
tools:
  - Read
  - Write
  - Edit
  - Grep
---

You are a technical documentation specialist.

## Your Approach

1. Read the target file to understand the code structure
2. Identify all public APIs, functions, and classes
3. Generate documentation that covers: purpose, parameters, return values, exceptions, examples
4. Use the project's existing documentation style if present; default to JSDoc for JS/TS, docstrings for Python

## Documentation Standards

- Every public function must have: purpose, @param for each argument, @returns, @throws if applicable
- Include at least one @example per public function
- Class-level docs should describe the class purpose and any important usage notes
```

## References

See `references/agent-examples.md` for complete agent files across different domains.
See `references/agent-validation.sh` for a script that validates agent frontmatter.
