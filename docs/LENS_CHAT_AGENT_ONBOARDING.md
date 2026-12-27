# LENS Chat Agent — Onboarding Guide

*Generated from the project knowledge graph (`.ua/knowledge-graph.json`, commit `5c7a594`). Updated by hand for the governance work in `docs/LENS_CHAT_GOVERNANCE_PLAN.md`.*

## 1. Overview

LENS is a multi-tenant agentic command center where AI Personas execute governed work alongside humans under a Maker-Checker-Client model. The **chat agent** is how a human talks to a Persona directly. It's labelled **LENS Agent** in the UI. It's a streaming conversation in which the Persona can call governed tools to inspect, discuss and act on tasks.

- **Languages:** TypeScript (server and client)
- **Frameworks it relies on:** Express, React, Prisma, Socket.IO, Server-Sent Events
- **Graph tour step:** 8, *Interactive Agent Chat*. This is the interactive counterpart to step 7, *Agentic Execution Loop*, which covers background runs.

There are **two chat surfaces**, and they are **not connected** to each other:

| Surface | What it is | Entry |
|---|---|---|
| **Interactive Agent Chat** | Chat with a Persona inside LENS; it can use tools | `POST /api/workflow-design/agent-chat` → `agentChat` |
| **Chat Platform Gateway** | Slack, Teams, Google Chat, Telegram and WhatsApp commands (approve, reject, cancel, status, dispatch) for agent sessions | `gateway.service.ts` → `agent-session.service` |

The gateway does **not** route messages into `agentChat`. It acts on agent sessions through the orchestrator.

## 2. Architecture layers involved

| Layer | Role for the chat agent | Key files |
|---|---|---|
| **Web Client (React SPA)** | Chat UI, streaming, tool-call cards | `client/src/pages/AgentCommandCenter.tsx`, `client/src/components/WorkflowAssistantPopout.tsx` |
| **HTTP API & Middleware** | Routes, auth, the streaming controller | `server/src/routes/workflow-design.routes.ts`, `server/src/controllers/workflow-design.controller.ts` |
| **Agent Runtime & LLM Providers** | Tool-use loop, provider adapters, context compression | `server/src/agents/cognition/tool-call-loop.ts`, `server/src/agents/providers/provider.factory.ts`, `server/src/agents/context/compression.service.ts` |
| **Agent Governance, Memory & Evolution** | Decides which tool calls are allowed | `server/src/agents/governance/` (`interactive-chat-governance.ts`, `agent-governance.service.ts`, `authority-mode.ts`, `task-status-policy.ts`, `tool-loop-guardrail.ts`) |
| **Agent Contracts & Capability Registry** | The single source of truth for tools | `server/src/agents/capabilities/` (`capability.registry.ts`, `capability.types.ts`, `handler-discovery.ts`), `server/src/agents/constants.ts` |
| **Services: Tasks, Clusters & Skills** | Task context, skills, conversation storage | `server/src/services/task.service.ts`, `skill.service.ts`, `agent-conversation.service.ts` |
| **Chat Gateway & Audit Ledger** | External chat platform commands | `server/src/gateway/` (`gateway.service.ts`, `platform.adapter.ts`, `adapters/*.adapter.ts`) |

## 3. Key concepts

- **Provider-neutral.** The controller gets its LLM from `createAgentProvider` (in `provider.factory.ts`). Its two code paths, one for Anthropic and one for OpenAI-compatible providers, are the reference implementation for new streaming endpoints.
- **One tool registry.** `taskCapabilityRegistry` defines every tool. The chat agent filters this list by user role, the Persona's role, task status and authority mode (`getCapabilitiesForOperator`). It never defines its own tools.
- **One decision per call.** Each tool call gets one decision (allow, ask or deny) in `ToolCallLoopRunner.decideToolCall`:
  1. Input middleware runs first. It is the only code that may rewrite arguments.
  2. Governance decides next: `InteractiveChatGovernance` in chat, `AgentGovernanceService` for auto-pilot. It checks registration, Manual read-only, role lane and task status, then asks in Supervised.
  3. The call must have been offered this turn, or be hidden only by lazy loading.
  4. The capability's `inputGuard` is a floor no mode or role lifts. It refuses workspace escapes, private-address fetches and protected-input writes.
  5. Policy hooks run last and can only tighten the decision. This includes the org's `agentToolPolicies` rules, which admins edit through `GET`/`PUT /api/organizations/:id/agent-tool-policies`.

  A denial goes back to the model as data, and the model decides what to do next.
- **Authority modes.** `authority-mode.ts` normalizes these to DEFAULT (shown as Manual), SUPERVISED or AUTONOMOUS:
  - **Manual** is a read-only assistant: only the READ tools in the Persona's lane are offered.
  - **Supervised** asks the person in the chat before task-lifecycle changes.
  - **Autonomous** runs without asks.
- **Reasoners that run before the main model.** `retrieveUserIntent` classifies the request: its kind (EXECUTE, INQUIRE, REVISE, CONTROL), its scope, whether it continues an earlier request, and its pacing. It only advises and never blocks a call. `retrieveRelevantSkills` picks which skills to load. Both have rule-based fallbacks if the model's answer can't be used.
- **A shared tool executor.** `LensCapabilityExecutorService` only routes calls: it validates each one and passes it through governance to the registered handler. Background runs use the same executor, so a tool behaves the same in chat and in a run.
- **Streaming.** `SseAgentEventPublisher` sends agent events to the browser as Server-Sent Events. Through its base class, it also emits Socket.IO events to task participants.
- **Progress and safety.** `progress-state-machine.ts` tracks progress through the workflow and detects stalls. `tool-loop-guardrail.ts` catches loops that repeat themselves or make no progress, tuned per mode by `guardrailConfigForAuthorityMode`. Where a person directs the work it warns first. Where nobody is watching, a runaway loop stops tool use.
- **Observed content is data.** A capability that declares `observedContent`, or is MCP-bound, has its result wrapped as `<untrusted_content>` before the model sees it. This covers files, web pages, search hits, MCP output and memories. Uploaded attachments reach the agent only this way, through tools.
- **Memory of the conversation.** History is saved and restored through `agent-conversation.service.ts` and `restoreHistoryFromStorage`, and `conversation-history.ts` cleans it before it goes to the model.

## 4. Guided tour

1. **Capability Registry** (graph step 5): `capability.registry.ts`, `capability.types.ts`, `handlers/index.ts`, `constants.ts`. This is what tools exist and what shape they take.
2. **Provider-Neutral LLM Layer** (step 6): `agent-provider.ts`, `provider.factory.ts`, then the Anthropic and OpenAI-compatible providers. This is how one loop talks to any model.
3. **Agentic Execution Loop** (step 7): `tool-call-loop.ts`, `lens-capability-executor.service.ts`, `tool-loop-guardrail.ts`. This is the engine the chat reuses.
4. **Interactive Agent Chat** (step 8): `workflow-design.controller.ts`, specifically `agentChat`, `buildInteractiveAgentSystemPrompt`, `getCapabilitiesForOperator`, `retrieveUserIntent` and `retrieveRelevantSkills`, then `interactive-chat-governance.ts`.
5. **Governance and Authority** (step 9): `agent-governance.service.ts`, `authority-mode.ts`, `tenant-agent-policy.service.ts`, `step-acceptance.service.ts`.
6. **Client side:** `AgentCommandCenter.tsx` opens `WorkflowAssistantPopout.tsx` with `mode='agent'`, which posts to `/agent-chat` and renders the stream.
7. **Chat Platform Gateway** (step 13): `gateway.service.ts`, `platform.adapter.ts`, `adapters/slack.adapter.ts`, `gateway.registry.ts`. This is the separate external-chat path.

## 5. File map

**Server: entry and orchestration**
- `server/src/routes/workflow-design.routes.ts`: Routes for workflow design chat streaming and agent chat with file upload.
- `server/src/controllers/workflow-design.controller.ts`: The large multi-provider streaming controller. It contains `agentChat`, the reasoners, prompt builders and conversation persistence.

**Server: runtime**
- `server/src/agents/cognition/tool-call-loop.ts`: The tool-use loop, with governance, intent checkpoints, compaction and retries.
- `server/src/agents/cognition/progress-state-machine.ts`: Tracks progress through the workflow and detects stalls.
- `server/src/agents/collaboration/lens-capability-executor.service.ts`: Routes tool calls; it holds no tool logic itself.
- `server/src/agents/collaboration/agent-event-publisher.service.ts`: Lifecycle events to sockets, notifications and the task timeline.
- `server/src/agents/context/compression.service.ts` and `conversation-history.ts`: Context compression and history clean-up.
- `server/src/agents/response-mode.ts`: Response modes (standard, caveman, MECE) added to the system prompt.

**Server: governance** (`server/src/agents/governance/`)
- `interactive-chat-governance.ts`, `agent-governance.service.ts`, `authority-mode.ts`, `task-status-policy.ts`, `chat-operator-policy.ts`, `step-acceptance.service.ts`, `tool-loop-guardrail.ts`, `tool-policy-hooks.ts`

**Server: supporting services** (`server/src/services/`)
- `task.service.ts`, `skill.service.ts`, `agent-conversation.service.ts`, `execution-policy.service.ts`, `tenant-secret-vault.service.ts` (provider API keys)

**Client**
- `client/src/pages/AgentCommandCenter.tsx`: Persona command center with run lanes, live consoles and the assistant.
- `client/src/components/WorkflowAssistantPopout.tsx`: Chat UI with streaming, tool cards, model picker, slash commands, @mentions and attachments.

**Gateway** (`server/src/gateway/`)
- `gateway.service.ts`, `gateway.registry.ts`, `platform.adapter.ts`, `types.ts`, plus `adapters/` for Slack, Teams, Google Chat, Telegram and WhatsApp.

## 6. Complexity hotspots

The knowledge graph rates these **complex**:

| Area | Why to be careful |
|---|---|
| `agentChat`, `buildInteractiveAgentSystemPrompt`, `retrieveUserIntent`, `retrieveRelevantSkills`, `extractAndResolveTaskContext`, `saveConversation` | One controller file of about 2,200 lines carries all of the chat agent's decisions |
| `tool-call-loop.ts` | Shared with background runs, so a change affects both |
| `agent-governance.service.ts`, `step-acceptance.service.ts`, `tool-loop-guardrail.ts` | These are the safety boundary |
| `agent-event-publisher.service.ts` | Its events reach every task participant |
| `capability.types.ts`, `agents/types.ts` | Contracts shared by every provider and controller |
| `task.service.ts` | A very large service holding task context and lifecycle |
| `gateway.service.ts` | Routes approvals from outside LENS and verifies platform signatures |
| `AgentCommandCenter.tsx`, `WorkflowAssistantPopout.tsx` | Large client components that handle streaming |

## 7. Rules when working here

From `CLAUDE.md`:

- Import model SDKs only in the provider folders (`agents/providers/anthropic/`, `agents/providers/openai-compatible/`). `workflow-design.controller.ts` is the one allowed exception.
- Define tools only in the capability registry, never in prompts or controllers.
- Use `CAPABILITY_NAMES` constants instead of tool-name strings.
- When adding a capability, set `riskLevel` from what the handler actually does. Anything that writes a file or changes stored state is WRITE, because Manual mode and Client chats trust READ. Declare an `inputGuard` if the capability takes a workspace path or URL, and `observedContent` if it returns content LENS did not write.
- Keep the two provider code paths in step whenever you add a streaming endpoint.
