# LENS — Codex Instruction Set

## 1. LLM Provider Rule (non-negotiable)

**LENS is provider-agnostic. Never assume Codex/Anthropic is the only LLM.**

Supported providers: `anthropic`, `openai`, `openrouter`, `huggingface`, `groq`, `together`, `ollama`, `google-ai`.  
All provider keys, default models, and base URLs are defined in `server/src/agents/constants.ts`.

### Where SDK imports are allowed

| Location | Rule |
|---|---|
| `server/src/agents/providers/anthropic/` | Only place allowed to import `@anthropic-ai/sdk` |
| `server/src/agents/providers/openai-compatible/` | Only place allowed to import `openai` SDK |
| `server/src/controllers/workflow-design.controller.ts` | Explicitly allowed as a multi-provider streaming façade |
| Everywhere else | Use `createAgentProvider(providerKey, apiKey, settings)` from `provider.factory.ts` |

### Tool format differences (critical)

- **Anthropic**: `{ name, description, input_schema: { type: 'object', properties, required } }`
- **OpenAI-compatible**: `{ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }`

When building tool lists for the agent chat loop, branch on `providerKey`:
```typescript
const isAnthropic = providerKey === ANTHROPIC_PROVIDER_KEY;
const tools = isAnthropic ? toAnthropicToolList(caps) : toOpenAIToolList(caps);
```

### Tool-use loop differences

| Aspect | Anthropic | OpenAI-compatible |
|---|---|---|
| Stop signal | `stop_reason === 'tool_use'` | `finish_reason === 'tool_calls'` |
| Tool calls in | `finalMessage.content` (blocks with `type === 'tool_use'`) | `message.tool_calls` array |
| Tool result role | `{ type: 'tool_result', tool_use_id, content }` in a `user` turn | `{ role: 'tool', tool_call_id, content }` |

The two-path pattern in `workflowDesignChat` is the reference implementation — follow it for any new streaming endpoint.

---

## 2. Capability Registry

`taskCapabilityRegistry` in `server/src/agents/capabilities/capability.registry.ts` is the **single source of truth** for all agent tool schemas.

- Add a new capability by creating a handler in `server/src/agents/capabilities/handlers/` and importing it in `handlers/index.ts`.
- Never duplicate tool definitions in controllers or prompts.
- All capability names are exported from `CAPABILITY_NAMES` in `constants.ts` — use those constants, never string literals.

---

## 3. SKILL.md Authoring Rules

Skills live at `server/src/skills/{name}/SKILL.md` (system) or `server/src/skills/agent-skills/{orgId}/{name}/SKILL.md` (agent-created).

### Required frontmatter
```yaml
---
name: skill-name          # matches directory name, kebab-case
description: >            # REQUIRED — used for auto-discovery; must be third-person
  This skill should be used when the user asks to "phrase 1", "phrase 2".
version: 1.0.0
---
```

### Rules
- `description` is **required** — `SkillService.parseFrontmatter()` returns `null` without it and the skill is silently dropped.
- Write the body in **imperative/infinitive form** — not second person. Write `Call validate_file`, not `You should call validate_file`.
- All tool names in skill bodies **must match** `CAPABILITY_NAMES` in `constants.ts`. Do not invent tool names.
- Keep the body under 2,000 words. Move detailed reference material to a `references/` subdirectory.
- The `metadata.lens` block is LENS-specific and parsed by `SkillService` only — it is not part of the Codex native skill spec.

---

## 4. Agentic Runtime

- **`ToolCallLoopRunner`** (`server/src/agents/cognition/tool-call-loop.ts`) — background agentic execution engine.
- **`LensCapabilityExecutorService`** — pure dispatcher; never contains tool logic.
- **`AgentCapabilityCall` + `CapabilityExecutionContext`** — call contracts; use these types, not ad-hoc objects.
- Interactive agent chat goes through `agentChat` in `workflow-design.controller.ts`, which routes tool calls through `LensCapabilityExecutorService`.

---

## 5. UI Design Language

| Term to use | Do not use |
|---|---|
| Clusters | Teams |
| Personas | Agents (in UI) |
| Hub | Dashboard (when referring to the agent/skill management area) |
| Sovereign Admin | Super Admin |
| Deployed | Published / Live |
| Audit Queue | Review Queue (in labels and headings) |

- CSS: use `glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30` — do not hard-code hex values.
- Buttons: `rounded-xl`, not `rounded-lg` or `rounded-full`.
- All sidebar nav items use `font-semibold text-sm`.
- Dark background is `#030612`; code/editor panels use `#0a1020`.

---

## 6. Code Style

- **TypeScript strict**: no `any` except at third-party API boundaries; use inline `LensUser` type for `req.user` where the `Express.User` namespace is not extended.
- **No comments** unless the WHY is non-obvious (hidden constraint, workaround, subtle invariant).
- **No backwards-compat shims** — if something is unused, delete it.
- **No error handling for impossible cases** — only validate at system boundaries (request input, external APIs).
- Route handlers: return `void`, call `res.json()` / `res.status().json()` once, no implicit returns.
- Prisma: use `prisma` singleton from `server/src/lib/prisma.ts`; never instantiate `PrismaClient` directly.

---

## 7. Working Mode

Before touching code: read the relevant files, identify the exact lines, state the change. Label findings as **Decision / Verified fact / Open question** before acting.

Stabilise before expanding — do not add new capabilities to a file that has open TypeScript errors.

Never write code in a git worktree branch without an explicit user request to do so.

---

## 8. Modularity & File Size Cap (Hard Constraint)

- **Hard cap on file length is 1,000 lines** (enforced by ESLint `max-lines`). Target file length is modular and concise (< 400-600 lines).
- If a file approaches or exceeds 900-1,000 lines, extract helper methods, domain services, or sub-components into dedicated modules.
- Controllers must focus on HTTP request parsing, response formatting, and status codes. Complex business logic belongs in domain services.
- React components must separate UI rendering from complex data-fetching hooks or sub-dialogs. Extract distinct sub-views or cards into separate component files.

