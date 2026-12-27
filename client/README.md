# LENS Client

React + TypeScript + Vite frontend for the LENS Hub, command center, workflow, skills, tools, workspace, and Lixedin Exchange control surfaces.

## Application Surfaces

Routes are defined in `src/App.tsx` and guarded by authentication, verification, and role wrappers.

| Surface | Route | Notes |
|---|---|---|
| Home / Calendar | `/` | Role-aware Hub home with task calendar and realtime task refresh. |
| Dashboard | `/dashboard` | Operational rollups for tasks, clusters, workforce, sessions, and Lixedin state. |
| Audit Queue | `/review-queue` | Reviewer/Admin queue for governed approvals and rework. |
| Clusters | `/teams` | Legacy route name; UI language should say Clusters. |
| Task Detail | `/tasks/:taskId` | Workflow sequence, agent chat, run console, checkpoints, and lifecycle actions. |
| Command Center | `/command-center` | Agent session control surface and execution console. |
| Workforce | `/workforce` | Human-agent workforce visibility. |
| Skills Hub | `/skills` | System/org skills and skill operations. |
| Tools Hub | `/tools-hub` | Admin toolset and provider-management entry points. |
| Workspace | `/workspace` | Shared workspace file explorer and runtime artifacts. |
| Exchange | `/exchange` | Private LENS-side PIO and Persona Passport management for Lixedin publication. |
| Lixedin SSO | `/lixedin-sso` | Bridges an authenticated LENS user into the standalone Lixedin UI. |

## Design Language

Use the product vocabulary from `AGENTS.md` in user-facing copy:

- Clusters, not Teams
- Personas, not Agents, except where the domain is explicitly runtime execution
- Hub, not Dashboard, when referring to the agent/skill management area
- Sovereign Admin, not Super Admin
- Deployed, not Published/Live, for deployment labels
- Audit Queue, not Review Queue, in labels and headings

CSS should prefer the shared Tailwind/design tokens already used in the app: `glass-card`, `text-primary`, `bg-primary/10`, `border-primary/30`, and `rounded-xl` buttons. Keep route/file names literal when documenting implementation details, even if the visible label uses newer product language.

## Realtime Data

The app uses `socket.io-client` through `src/lib/socket.ts` and feature hooks such as `useTaskSocket`. Task mutation events refresh the calendar, dashboard, task detail, notification toast, and command center without replacing the screen with loading skeletons.

## Charts

Dashboard and Insights use ECharts through `echarts-for-react` as the primary canvas renderer, with Recharts fallbacks wrapped by `ChartFallback`. `useChartTheme` resolves CSS variables into concrete colors before handing options to ECharts.

## API Client

`src/lib/api.ts` centralizes Axios configuration, auth headers, active Hub context, and refresh handling. Most page code calls relative API paths such as `/tasks`, `/lix/profile`, or `/intelligence-exchange/profiles`; the base API URL is supplied by Vite/runtime configuration.

## Local Development

```bash
npm install
npm run dev
```

The Vite dev server defaults to `http://localhost:5173`. The backend API defaults to `http://localhost:3000`, and the standalone Lixedin UI defaults to `http://localhost:4002`.

## Build And Check

```bash
npm run build
npm run lint
npm run preview
```

`npm run build` runs TypeScript project references before producing the Vite bundle.
