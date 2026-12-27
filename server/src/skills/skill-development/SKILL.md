---
name: skill-development
description: >
  This skill should be used when the user asks to "write a new skill", "create a skill file",
  "Claude Code skill", "skill frontmatter", "skill description triggers", "SKILL.md format",
  "add a skill to my plugin", "create a reusable skill", "skill trigger phrases",
  "write a new agent skill", "produce a SKILL.md", "skill for Claude Code",
  "bundled skill resources", "skill with examples", "skill progressive disclosure".
version: 2.0.0
author: LENS Runtime
license: MIT
metadata:
  lens:
    role: DOER
    tags: [skills, claude-code, plugin-development, reusable-instructions]
    category: developer-tools
    related_skills: [plugin-dev, plugin-structure, agent-development]
    evolution:
      mutable_sections: [Skill File Format, Trigger Writing]
      immutable_sections: [Required Frontmatter, Description Rules]
---

# Skill Development

Claude Code skills are `.md` files with YAML frontmatter that provide reusable instruction sets.
Claude Code activates a skill when the user's intent matches the skill's `description` field.

## Skill File Format

```markdown
---
name: my-skill
description: >
  This skill should be used when the user asks to "do X", "help with Y",
  "build a Z", "how to set up W", "create a Q".
version: 1.0.0
author: My Plugin
---

# My Skill Title

Brief one-paragraph overview of what this skill does and when to use it.

## Step 1 — [First Action]

[Imperative instructions. Write "Do X", not "You should do X".]

## Step 2 — [Core Work]

[Detailed instructions. Use tables, code blocks, examples.]

## Step 3 — [Output]

[What to produce, in what format, with what quality criteria.]
```

Save as `skills/my-skill.md`. Declare in `plugin.json`:
```json
{
  "skills": [
    { "name": "my-skill", "file": "${CLAUDE_PLUGIN_ROOT}/skills/my-skill.md" }
  ]
}
```

## Required Frontmatter

| Field | Required | Rules |
|-------|----------|-------|
| `name` | yes | Kebab-case. Must match the directory/file name. |
| `description` | yes | **Required** — `SkillService.parseFrontmatter()` returns null and silently drops the skill without it. |
| `version` | yes | SemVer string (e.g. `1.0.0`) |
| `author` | no | Plugin or team name |

## Description Trigger Writing

The `description` is how Claude Code decides when to activate the skill.
Write it so activation is unambiguous and covers the natural ways users ask for this help.

**Rules:**
1. Start each trigger phrase with a lowercase verb: "do", "create", "build", "explain", "review"
2. Include at least 4–6 distinct phrasings — users ask the same thing many ways
3. Include synonyms and variants: "write tests" / "add unit tests" / "TDD" / "test coverage"
4. Be specific enough that two different skills do not match the same trigger
5. Avoid vague triggers like "help with code" — too broad, will match unintended situations

**Good description:**
```yaml
description: >
  This skill should be used when the user asks to "create a database migration",
  "write a migration file", "add a migration for this schema change",
  "generate a Prisma migration", "write an Alembic migration",
  "schema migration", "add a new table via migration".
```

**Weak description (too vague):**
```yaml
description: >
  This skill should be used when the user asks to "help with the database"
  or "do database stuff".
```

## Writing the Skill Body

Write in **imperative form** — never second person:

| Write this | Not this |
|-----------|---------|
| `Call validate_file first` | `You should call validate_file first` |
| `Check for required fields` | `The agent should check for required fields` |
| `Return an error if X` | `You need to return an error if X` |

Structure the body with progressive disclosure:
1. **Overview** — one paragraph: what this skill does and the output it produces
2. **Steps** — numbered sections, each with a clear action and specific instructions
3. **Output format** — exact structure of what to produce
4. **Edge cases** — what to do when inputs are missing, malformed, or out of scope

## Bundled Resources

Place supporting files in a `resources/` subdirectory next to the skill:

```
skills/
├── my-skill.md
└── my-skill-resources/
    ├── template.md
    ├── checklist.txt
    └── example-output.md
```

Reference them using `${CLAUDE_PLUGIN_ROOT}`:
```markdown
Load the checklist from ${CLAUDE_PLUGIN_ROOT}/skills/my-skill-resources/checklist.txt
```

## Skill Length and Detail

- Keep the main skill body under 2,000 words.
- Move detailed reference material to `resources/` subdirectory.
- If a skill needs more than 2,000 words, consider splitting it into two skills with a parent skill that loads sub-skills on demand.

## Complete Example: Code Review Skill

```markdown
---
name: code-review
description: >
  This skill should be used when the user asks to "review this code",
  "code review", "review the changes", "check my PR", "review this diff",
  "give me feedback on this code", "review before merging".
version: 1.0.0
author: devtools-plugin
---

# Code Review

Perform a structured code review that evaluates correctness, maintainability, security, and performance.

## Step 1 — Read the Target

Read the file(s) to review using the Read tool. If a diff or PR is referenced, use Bash to run `git diff` or fetch the PR changes.

## Step 2 — Evaluate Across 4 Dimensions

**Correctness:** Does the code do what it claims? Are there off-by-one errors, null dereferences, or logic bugs?

**Maintainability:** Is the code readable? Are names clear? Is complexity appropriate? Is duplication avoided?

**Security:** Are there injection vectors, hardcoded secrets, or insecure patterns?

**Performance:** Are there unnecessary N+1 queries, blocking operations, or memory leaks?

## Step 3 — Produce Structured Review

```
## Code Review: [filename or PR title]

### Summary
[2-3 sentences: overall quality and most important finding]

### Findings

| # | Severity | Location | Issue | Suggestion |
|---|---------|---------|-------|-----------|
| 1 | CRITICAL | line 42 | [issue] | [fix] |
| 2 | HIGH | [loc] | [issue] | [fix] |

### Approved / Changes Requested
[Decision with rationale]
```
```

## Validation

Validate a skill file before deploying:

```bash
#!/usr/bin/env bash
SKILL="$1"
echo "Validating: $SKILL"

# Check required frontmatter fields
for field in name description version; do
  if ! grep -q "^${field}:" "$SKILL"; then
    echo "MISSING required field: $field"
    exit 1
  fi
done

# Check description has trigger phrases
if ! grep -q '"' "$SKILL" | head -5 | grep -q '"'; then
  echo "WARNING: description may be missing quoted trigger phrases"
fi

# Check body length
words=$(wc -w < "$SKILL")
if [[ $words -gt 2500 ]]; then
  echo "WARNING: skill body is $words words (target: under 2000)"
fi

echo "Validation passed."
```

## References

See `references/skill-examples.md` for complete skill files across different domains.
See `references/skill-validation.sh` for the full validation script.
