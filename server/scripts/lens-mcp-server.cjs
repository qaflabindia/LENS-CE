#!/usr/bin/env node
/*
 LENS MCP Server (stdio transport)
 - Zero dependencies (Node.js built-ins only)
 - JSON-RPC 2.0 over stdin/stdout (MCP protocol version 2025-11-25)
 - Wraps the LENS REST API as MCP tools
 - Add with: claude mcp add lens -- node /path/to/lens-mcp-server.cjs

 Environment:
   LENS_BASE_URL   Base URL of the LENS server (default: http://localhost:3000)
   LENS_JWT        Pre-authenticated JWT Bearer token
   LENS_EMAIL      Email for auto-login (used if LENS_JWT is absent)
   LENS_PASSWORD   Password for auto-login (used if LENS_JWT is absent)
   LENS_SESSION_KEY Optional agent session key for self-scoped session tools
   LENS_TENANT_ID   Optional tenant override for Sovereign Admin sessions
*/

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// ---------------------------------------------------------------------------
// Config & auth
// ---------------------------------------------------------------------------

const BASE_URL = (process.env.LENS_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const SESSION_KEY = process.env.LENS_SESSION_KEY || process.env.LENS_AGENT_SESSION_KEY || '';
const TENANT_ID = process.env.LENS_TENANT_ID || '';

let _cachedJwt = process.env.LENS_JWT || '';

async function getJwt() {
  if (_cachedJwt) return _cachedJwt;

  const email = process.env.LENS_EMAIL;
  const password = process.env.LENS_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'No authentication configured. Set LENS_JWT or both LENS_EMAIL and LENS_PASSWORD.'
    );
  }

  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || `Login failed: HTTP ${res.status}`);
  _cachedJwt = data.data?.tokens?.accessToken || data.data?.accessToken || data.accessToken || data.tokens?.accessToken || '';
  if (!_cachedJwt) throw new Error('Login succeeded but no accessToken returned');
  return _cachedJwt;
}

// ---------------------------------------------------------------------------
// HTTP client
// ---------------------------------------------------------------------------

async function api(method, route, body) {
  const jwt = await getJwt();
  const headers = {
    Accept: 'application/json',
    Authorization: `Bearer ${jwt}`,
  };
  if (SESSION_KEY) headers['x-agent-session-key'] = SESSION_KEY;
  if (TENANT_ID) headers['x-lens-tenant-id'] = TENANT_ID;

  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const url = `${BASE_URL}${route.startsWith('/') ? route : `/${route}`}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch(url, { method, headers, body: payload, signal: controller.signal });
    clearTimeout(timer);
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) {
      if (res.status === 401) _cachedJwt = ''; // clear expired token
      throw new Error(data.message || data.error || `HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') throw new Error('Request timeout (30s)');
    throw err;
  }
}

function traceEnvelope(data, dltTxId) {
  return {
    data,
    trace: {
      traceId: randomUUID(),
      sessionKey: SESSION_KEY || null,
      dltTxId: dltTxId || null,
      timestamp: new Date().toISOString(),
    },
  };
}

function responseData(response) {
  if (!response || typeof response !== 'object') return response;
  if (Object.prototype.hasOwnProperty.call(response, 'data')) return response.data;
  return response;
}

function objectQuery(args = {}, allowed = []) {
  const params = new URLSearchParams();
  for (const key of allowed) {
    if (args[key] !== undefined && args[key] !== null && args[key] !== '') {
      params.set(key, String(args[key]));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

function required(value, name) {
  if (value === undefined || value === null || value === '') {
    throw new Error(`${name} is required`);
  }
  return value;
}

async function getSessionByIdOrKey(idOrKey) {
  const id = required(idOrKey, 'idOrKey');
  try {
    return responseData(await api('GET', `/api/agents/sessions/${encodeURIComponent(id)}`));
  } catch (err) {
    const sessions = responseData(await api('GET', '/api/agents/sessions?limit=200')) || [];
    const session = Array.isArray(sessions)
      ? sessions.find(s => s.id === id || s.sessionKey === id)
      : null;
    if (!session) throw err;
    return session;
  }
}

async function getSelfSession() {
  if (!SESSION_KEY) {
    throw new Error('Set LENS_SESSION_KEY or LENS_AGENT_SESSION_KEY to use self-scoped session tools.');
  }
  return getSessionByIdOrKey(SESSION_KEY);
}

function taskListFrom(response) {
  const data = responseData(response);
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.tasks)) return data.tasks;
  return [];
}

function taskDate(task) {
  return task.scheduledDate || task.dueDate || task.createdAt || null;
}

function isSameUtcDay(value, dateString) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === dateString;
}

function unavailable(domain, reason, nextStep) {
  return {
    available: false,
    domain,
    reason,
    nextStep,
  };
}

// ---------------------------------------------------------------------------
// Skills filesystem helpers
// ---------------------------------------------------------------------------

const SKILLS_DIR = path.join(__dirname, '..', 'src', 'skills');

function listSkillsFromFs() {
  const results = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name));
      } else if (entry.name === 'SKILL.md') {
        const filePath = path.join(dir, entry.name);
        const content = fs.readFileSync(filePath, 'utf8');
        const nameMatch = content.match(/^name:\s*(.+)$/m);
        const descMatch = content.match(/^description:\s*["']?(.+?)["']?$/m);
        const skillName = nameMatch ? nameMatch[1].trim() : path.basename(dir);
        const description = descMatch ? descMatch[1].trim() : '';
        results.push({ name: skillName, path: path.relative(SKILLS_DIR, filePath), description });
      }
    }
  }
  walk(SKILLS_DIR);
  return results;
}

function readSkillFromFs(name) {
  function walk(dir) {
    if (!fs.existsSync(dir)) return null;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const result = walk(path.join(dir, entry.name));
        if (result) return result;
      } else if (entry.name === 'SKILL.md') {
        const filePath = path.join(dir, entry.name);
        const content = fs.readFileSync(filePath, 'utf8');
        const nameMatch = content.match(/^name:\s*(.+)$/m);
        const skillName = nameMatch ? nameMatch[1].trim() : path.basename(dir);
        if (skillName === name || path.basename(dir) === name) {
          return { name: skillName, path: path.relative(SKILLS_DIR, filePath), content };
        }
      }
    }
    return null;
  }
  return walk(SKILLS_DIR);
}

// ---------------------------------------------------------------------------
// Annotation helpers (MCP spec 2025-11-25 — ToolAnnotations are hints only)
// ---------------------------------------------------------------------------

const RO  = { readOnlyHint: true,  destructiveHint: false, idempotentHint: true  };  // safe read
const MUT = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };  // creates/appends
const IDM = { readOnlyHint: false, destructiveHint: false, idempotentHint: true  };  // upsert / idempotent write
const DEL = { readOnlyHint: false, destructiveHint: true,  idempotentHint: false };  // destructive / irreversible

// ---------------------------------------------------------------------------
// Tool definitions (name + title + description + inputSchema + annotations)
// ---------------------------------------------------------------------------

const TOOLS = [

  // ── Auth ──────────────────────────────────────────────────────────────────

  {
    name: 'lens_whoami',
    title: 'Who Am I',
    description: 'Return the currently authenticated LENS user. Use this to confirm authentication is working and to retrieve the caller\'s userId, orgId, and role.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Who Am I', ...RO },
    handler: async () => api('GET', '/api/users/me'),
  },

  // ── Tasks ─────────────────────────────────────────────────────────────────

  {
    name: 'lens_list_tasks',
    title: 'List Tasks',
    description: 'List tasks in the org with optional filters for status, type, assignee, and date window. Returns the authenticated user\'s visible task queue.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Filter by task status: ASSIGNED, IN_PROGRESS, PENDING_REVIEW, APPROVED, REJECTED, ON_HOLD, CANCELLED',
        },
        type: {
          type: 'string',
          description: 'Filter by task type: SLA, ADHOC, PROJECT, CALL, MEETING, TRAINING, DOWNTIME',
        },
        start: { type: 'string', description: 'ISO 8601 window start (e.g. 2026-05-01T00:00:00Z)' },
        end:   { type: 'string', description: 'ISO 8601 window end' },
        assignedTo: { type: 'string', description: 'Filter by assignee user UUID' },
      },
    },
    annotations: { title: 'List Tasks', ...RO },
    handler: async (args = {}) => {
      const params = new URLSearchParams();
      if (args.status)     params.set('status', args.status);
      if (args.type)       params.set('type', args.type);
      if (args.start)      params.set('start', args.start);
      if (args.end)        params.set('end', args.end);
      if (args.assignedTo) params.set('assignedTo', args.assignedTo);
      const qs = params.toString() ? `?${params}` : '';
      return api('GET', `/api/tasks${qs}`);
    },
  },

  {
    name: 'lens_get_task',
    title: 'Get Task',
    description: 'Fetch full detail for a single LENS task by UUID, including status history, feedback, and delegation state.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task UUID' },
      },
      required: ['id'],
    },
    annotations: { title: 'Get Task', ...RO },
    handler: async ({ id }) => api('GET', `/api/tasks/${id}`),
  },

  {
    name: 'lens_create_task',
    title: 'Create Task',
    description: 'Create a new LENS task. Type defaults to ADHOC, priority to MEDIUM. For DOER-role callers, the server self-assigns; ADMIN/CLIENT must supply assignedTo.',
    inputSchema: {
      type: 'object',
      properties: {
        title:         { type: 'string',  description: 'Task title' },
        description:   { type: 'string',  description: 'Task description' },
        narration:     { type: 'string',  description: 'Instructions for the doer' },
        type: {
          type: 'string',
          description: 'Task type: SLA | ADHOC | PROJECT | CALL | MEETING | TRAINING | DOWNTIME',
        },
        priority:      { type: 'string',  description: 'LOW | MEDIUM | HIGH | CRITICAL' },
        standardQty:   { type: 'number',  description: 'Expected quantity to complete' },
        standardTime:  { type: 'number',  description: 'Expected duration in minutes' },
        projectId:     { type: 'string',  description: 'Project UUID (required by server)' },
        assignedTo:    { type: 'string',  description: 'Assignee user UUID (ADMIN/CLIENT only)' },
        dueDate:       { type: 'string',  description: 'Due date ISO 8601' },
        scheduledDate: { type: 'string',  description: 'Scheduled start ISO 8601 (CALL/MEETING/TRAINING/DOWNTIME)' },
      },
      required: ['title', 'projectId'],
    },
    annotations: { title: 'Create Task', ...MUT },
    handler: async (args) => api('POST', '/api/tasks', args),
  },

  {
    name: 'lens_update_task_status',
    title: 'Update Task Status',
    description: 'Transition a LENS task to a new status. Moving to PENDING_REVIEW requires actualHours and actualQty. APPROVED/REJECTED require feedback.',
    inputSchema: {
      type: 'object',
      properties: {
        id:          { type: 'string',  description: 'Task UUID' },
        status: {
          type: 'string',
          description: 'Target status: IN_PROGRESS | PENDING_REVIEW | APPROVED | REJECTED | ON_HOLD | CANCELLED',
        },
        narration:   { type: 'string',  description: 'Notes for the status change' },
        actualHours: { type: 'number',  description: 'Actual hours spent (required for PENDING_REVIEW)' },
        actualQty:   { type: 'number',  description: 'Actual quantity completed (required for PENDING_REVIEW)' },
        output:      { type: 'string',  description: 'Output artifact or result summary' },
        feedback:    { type: 'string',  description: 'Reviewer feedback (APPROVED / REJECTED)' },
      },
      required: ['id', 'status'],
    },
    annotations: { title: 'Update Task Status', ...DEL },
    handler: async ({ id, ...body }) => api('PATCH', `/api/tasks/${id}/status`, body),
  },

  {
    name: 'lens_reassign_task',
    title: 'Reassign Task',
    description: 'Reassign a task to a different user. ADMIN or REVIEWER role required.',
    inputSchema: {
      type: 'object',
      properties: {
        id:         { type: 'string', description: 'Task UUID' },
        assignedTo: { type: 'string', description: 'New assignee user UUID' },
        reason:     { type: 'string', description: 'Reason for reassignment' },
      },
      required: ['id', 'assignedTo'],
    },
    annotations: { title: 'Reassign Task', ...DEL },
    handler: async ({ id, ...body }) => api('POST', `/api/tasks/${id}/reassign`, body),
  },

  {
    name: 'lens_add_task_feedback',
    title: 'Add Task Feedback',
    description: 'Append feedback or a quality rating to a task. Feedback is appended to the audit trail and cannot be removed.',
    inputSchema: {
      type: 'object',
      properties: {
        id:       { type: 'string', description: 'Task UUID' },
        feedback: { type: 'string', description: 'Feedback text' },
        rating:   { type: 'number', description: 'Optional quality rating 1–5' },
      },
      required: ['id', 'feedback'],
    },
    annotations: { title: 'Add Task Feedback', ...MUT },
    handler: async ({ id, ...body }) => api('POST', `/api/tasks/${id}/feedback`, body),
  },

  {
    name: 'lens_task_metrics',
    title: 'Task Metrics',
    description: 'Aggregate task metrics for the org: counts by status, type, priority, and SLA compliance rate.',
    inputSchema: {
      type: 'object',
      properties: {
        start: { type: 'string', description: 'ISO 8601 window start' },
        end:   { type: 'string', description: 'ISO 8601 window end' },
      },
    },
    annotations: { title: 'Task Metrics', ...RO },
    handler: async (args = {}) => {
      const params = new URLSearchParams();
      if (args.start) params.set('start', args.start);
      if (args.end)   params.set('end', args.end);
      const qs = params.toString() ? `?${params}` : '';
      return api('GET', `/api/tasks/metrics${qs}`);
    },
  },

  // ── Scheduler ─────────────────────────────────────────────────────────────

  {
    name: 'lens_create_schedule',
    title: 'Create Recurring Schedule',
    description:
      'Bulk-propagate recurring tasks using LENS frequency notation. ' +
      'Patterns: m+N = Nth workday of month · m-N = Nth from month end · ' +
      'wN = weekly weekday N (1=Sun…7=Sat) · q+N = Nth workday of quarter · a+N = Nth workday of Financial Year.',
    inputSchema: {
      type: 'object',
      properties: {
        title:        { type: 'string', description: 'Task title for all generated instances' },
        description:  { type: 'string', description: 'Task description' },
        narration:    { type: 'string', description: 'Standard instructions for doers' },
        type: {
          type: 'string',
          description: 'Task type: SLA | ADHOC | PROJECT | CALL | MEETING | TRAINING | DOWNTIME',
        },
        priority:     { type: 'string', description: 'LOW | MEDIUM | HIGH | CRITICAL' },
        standardQty:  { type: 'number', description: 'Expected quantity per instance' },
        standardTime: { type: 'number', description: 'Expected duration per instance in minutes' },
        frequency:    { type: 'string', description: 'Recurrence pattern: m+1, m-5, w2, q+1, a+1, …' },
        startDate:    { type: 'string', description: 'Window start YYYY-MM-DD' },
        endDate:      { type: 'string', description: 'Window end YYYY-MM-DD' },
        projectId:    { type: 'string', description: 'Project UUID (required)' },
      },
      required: ['title', 'frequency', 'startDate', 'endDate', 'projectId'],
    },
    annotations: { title: 'Create Recurring Schedule', ...MUT },
    handler: async (args) => api('POST', '/api/scheduler', args),
  },

  {
    name: 'lens_list_schedules',
    title: 'List Schedules',
    description: 'List all propagation runs / recurring schedules created in the org.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Schedules', ...RO },
    handler: async () => api('GET', '/api/scheduler'),
  },

  {
    name: 'lens_rollback_schedule',
    title: 'Rollback Schedule',
    description: 'Delete a propagated schedule and all tasks it generated. This is destructive and cannot be undone.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Schedule UUID to roll back' },
      },
      required: ['id'],
    },
    annotations: { title: 'Rollback Schedule', ...DEL },
    handler: async ({ id }) => api('DELETE', `/api/scheduler/${id}`),
  },

  // ── Reports / Insights ────────────────────────────────────────────────────

  {
    name: 'lens_get_insights',
    title: 'Get Productivity Insights',
    description: 'Productivity and SLA insights for the org: task volume, completion rates, average cycle time, and SLA adherence over a configurable lookback window.',
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'number', description: 'Lookback in days (default 30, max 365)' },
      },
    },
    annotations: { title: 'Get Productivity Insights', ...RO },
    handler: async (args = {}) => {
      const params = new URLSearchParams();
      if (args.period) params.set('period', String(args.period));
      const qs = params.toString() ? `?${params}` : '';
      return api('GET', `/api/reports/insights${qs}`);
    },
  },

  {
    name: 'lens_export_data',
    title: 'Export Task Data',
    description: 'Export raw task data as JSON for external analysis or reporting pipelines.',
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'number', description: 'Lookback in days (default 30, max 365)' },
      },
    },
    annotations: { title: 'Export Task Data', ...RO },
    handler: async (args = {}) => {
      const params = new URLSearchParams();
      if (args.period) params.set('period', String(args.period));
      const qs = params.toString() ? `?${params}` : '';
      return api('GET', `/api/reports/export${qs}`);
    },
  },

  // ── Workforce ─────────────────────────────────────────────────────────────

  {
    name: 'lens_workforce_liveness',
    title: 'Workforce Liveness',
    description: 'Real-time presence status for all workforce members — who is online, idle, or offline right now.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Workforce Liveness', ...RO },
    handler: async () => api('GET', '/api/workforce/liveness'),
  },

  {
    name: 'lens_workforce_performance',
    title: 'Workforce Performance',
    description: 'Per-member performance metrics: task completion rates, SLA adherence, error rates, and quality scores. ADMIN role required.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max members to return (default 50, max 200)' },
      },
    },
    annotations: { title: 'Workforce Performance', ...RO },
    handler: async (args = {}) => {
      const params = new URLSearchParams();
      if (args.limit) params.set('limit', String(args.limit));
      const qs = params.toString() ? `?${params}` : '';
      return api('GET', `/api/workforce/performance${qs}`);
    },
  },

  {
    name: 'lens_workforce_my_day',
    title: 'My Day Summary',
    description: "The caller's day summary: tasks due today, time allocations, capacity used, and workload health.",
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'My Day Summary', ...RO },
    handler: async () => api('GET', '/api/workforce/my-day'),
  },

  {
    name: 'lens_workforce_exceptions',
    title: 'Workforce Exceptions',
    description: 'Exception and risk flags across the workforce: overdue tasks, SLA breaches, and idle members. ADMIN role required.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Workforce Exceptions', ...RO },
    handler: async () => api('GET', '/api/workforce/exceptions'),
  },

  // ── Users ─────────────────────────────────────────────────────────────────

  {
    name: 'lens_list_users',
    title: 'List Users',
    description: 'List all users in the current org with their role, email, and account status.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Users', ...RO },
    handler: async () => api('GET', '/api/users'),
  },

  {
    name: 'lens_get_user',
    title: 'Get User',
    description: 'Fetch full profile for a specific user by UUID.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'User UUID' },
      },
      required: ['id'],
    },
    annotations: { title: 'Get User', ...RO },
    handler: async ({ id }) => api('GET', `/api/users/${id}`),
  },

  // ── Teams ─────────────────────────────────────────────────────────────────

  {
    name: 'lens_list_teams',
    title: 'List Teams',
    description: 'List all teams (Clusters) in the org with member counts and team leads.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Teams', ...RO },
    handler: async () => api('GET', '/api/teams'),
  },

  // ── Projects ──────────────────────────────────────────────────────────────

  {
    name: 'lens_list_projects',
    title: 'List Projects',
    description: 'List all projects in the org. Call this first to obtain a projectId before creating tasks or schedules.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Projects', ...RO },
    handler: async () => api('GET', '/api/projects'),
  },

  // ── Holiday Calendars (Fair Scheduler) ───────────────────────────────────

  {
    name: 'lens_list_holiday_sets',
    title: 'List Holiday Calendars',
    description: 'List all holiday calendars (HolidaySets) configured for the tenant organization, including calendar code, timezone, default status, holiday count, and assigned user count.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Holiday Calendars', ...RO },
    handler: async () => api('GET', '/api/holiday-sets'),
  },

  {
    name: 'lens_get_holiday_set',
    title: 'Get Holiday Calendar',
    description: 'Fetch complete details for a holiday calendar, including all configured statutory and regional holidays sorted by date. Accepts either calendar UUID or calendar code (e.g. CORP_STD).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID (or code like CORP_STD)' },
      },
      required: ['id'],
    },
    annotations: { title: 'Get Holiday Calendar', ...RO },
    handler: async ({ id }) => {
      const calendarId = required(id, 'id');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(calendarId)) {
        const listRes = await api('GET', '/api/holiday-sets');
        const sets = responseData(listRes) || [];
        const match = Array.isArray(sets) ? sets.find(s => s.code?.toUpperCase() === calendarId.toUpperCase() || s.name?.toLowerCase() === calendarId.toLowerCase()) : null;
        if (match) return api('GET', `/api/holiday-sets/${match.id}`);
      }
      return api('GET', `/api/holiday-sets/${encodeURIComponent(calendarId)}`);
    },
  },

  {
    name: 'lens_create_holiday_set',
    title: 'Create Holiday Calendar',
    description: 'Create a new holiday calendar (HolidaySet) for the organization. Optionally provide initial holidays, timezone (default Asia/Kolkata), unique code, and whether it should be the Hub default.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "Calendar name, e.g. 'Standard Corporate Calendar' or 'London Office'" },
        code: { type: 'string', description: "Optional unique calendar code (e.g. 'CORP_STD', 'UK_LDN'). Auto-derived from name if omitted." },
        description: { type: 'string', description: 'Optional notes or description' },
        timezone: { type: 'string', description: "IANA timezone identifier, default 'Asia/Kolkata'" },
        isDefault: { type: 'boolean', description: 'Set to true to make this calendar the Hub default' },
        holidays: {
          type: 'array',
          description: 'Initial holidays to include',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: "Holiday name, e.g. 'Republic Day'" },
              date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
              isMandatory: { type: 'boolean', description: 'Whether this is a mandatory work-free holiday (default true)' },
            },
            required: ['name', 'date'],
          },
        },
      },
      required: ['name'],
    },
    annotations: { title: 'Create Holiday Calendar', ...MUT },
    handler: async (args) => api('POST', '/api/holiday-sets', args),
  },

  {
    name: 'lens_update_holiday_set',
    title: 'Update Holiday Calendar',
    description: 'Update holiday calendar properties: name, code, description, timezone, or mark as Hub default.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID' },
        name: { type: 'string', description: 'New calendar name' },
        code: { type: 'string', description: 'New unique calendar code' },
        description: { type: 'string', description: 'New description' },
        timezone: { type: 'string', description: 'New timezone' },
        isDefault: { type: 'boolean', description: 'Whether to make this the Hub default' },
      },
      required: ['id'],
    },
    annotations: { title: 'Update Holiday Calendar', ...IDM },
    handler: async ({ id, ...rest }) => api('PUT', `/api/holiday-sets/${encodeURIComponent(required(id, 'id'))}`, rest),
  },

  {
    name: 'lens_delete_holiday_set',
    title: 'Delete Holiday Calendar',
    description: 'Delete a holiday calendar. Rejects if active users are currently assigned to it (reassign them first).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID to delete' },
      },
      required: ['id'],
    },
    annotations: { title: 'Delete Holiday Calendar', ...DEL },
    handler: async ({ id }) => api('DELETE', `/api/holiday-sets/${encodeURIComponent(required(id, 'id'))}`),
  },

  {
    name: 'lens_add_holidays',
    title: 'Add Holidays to Calendar',
    description: 'Add one or more statutory or optional holidays to an existing calendar. Duplicates on the same date are ignored.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidays: {
          type: 'array',
          description: 'List of holidays to add',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: "Holiday name, e.g. 'Diwali'" },
              date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
              isMandatory: { type: 'boolean', description: 'Whether work is suspended (default true)' },
            },
            required: ['name', 'date'],
          },
        },
      },
      required: ['holidaySetId', 'holidays'],
    },
    annotations: { title: 'Add Holidays to Calendar', ...MUT },
    handler: async ({ holidaySetId, holidays }) =>
      api('POST', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays`, { holidays: required(holidays, 'holidays') }),
  },

  {
    name: 'lens_update_holiday',
    title: 'Update Holiday',
    description: 'Update a specific holiday entry (name, date, or mandatory flag) within a calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidayId: { type: 'string', description: 'Holiday item UUID' },
        name: { type: 'string', description: 'Updated holiday name' },
        date: { type: 'string', description: 'Updated date in YYYY-MM-DD format' },
        isMandatory: { type: 'boolean', description: 'Whether work is suspended' },
      },
      required: ['holidaySetId', 'holidayId'],
    },
    annotations: { title: 'Update Holiday', ...IDM },
    handler: async ({ holidaySetId, holidayId, ...rest }) =>
      api('PUT', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays/${encodeURIComponent(required(holidayId, 'holidayId'))}`, rest),
  },

  {
    name: 'lens_delete_holiday',
    title: 'Delete Holiday',
    description: 'Remove a single holiday date from a calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidayId: { type: 'string', description: 'Holiday item UUID' },
      },
      required: ['holidaySetId', 'holidayId'],
    },
    annotations: { title: 'Delete Holiday', ...DEL },
    handler: async ({ holidaySetId, holidayId }) =>
      api('DELETE', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays/${encodeURIComponent(required(holidayId, 'holidayId'))}`),
  },

  {
    name: 'lens_assign_holiday_set',
    title: 'Assign Holiday Calendar to User',
    description: 'Assign or reassign a holiday calendar to one or more user profiles. When assigned, the Fair Scheduler automatically skips this calendar\'s statutory holidays when calculating workdays and recurring mission dates. Pass null as holidaySetId to revert to the organization default.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Target user UUID (or pass userIds for bulk)' },
        userIds: { type: 'array', items: { type: 'string' }, description: 'Optional list of user UUIDs for bulk assignment' },
        holidaySetId: { type: ['string', 'null'], description: 'Holiday calendar UUID to assign, or null to clear and revert to Hub default' },
      },
    },
    annotations: { title: 'Assign Holiday Calendar to User', ...IDM },
    handler: async ({ userId, userIds, holidaySetId = null }) => {
      const targets = Array.isArray(userIds) && userIds.length > 0 ? userIds : [required(userId, 'userId')];
      const results = [];
      for (const uid of targets) {
        const res = await api('PUT', `/api/users/${encodeURIComponent(uid)}`, { holidaySetId });
        results.push({ userId: uid, updated: true, user: responseData(res) });
      }
      return { success: true, count: results.length, assignments: results };
    },
  },

  // ── Skills ────────────────────────────────────────────────────────────────

  {
    name: 'lens_list_skills',
    title: 'List Agent Skills',
    description: 'List all LENS agent skills installed on this server (doer, reviewer, receiver, and any custom domain skills).',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Agent Skills', ...RO },
    handler: async () => {
      const skills = listSkillsFromFs();
      return { skills, count: skills.length };
    },
  },

  {
    name: 'lens_get_skill',
    title: 'Get Skill',
    description: 'Read the full SKILL.md content for a named LENS skill. Use lens_list_skills first to see available skill names.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name (from lens_list_skills)' },
      },
      required: ['name'],
    },
    annotations: { title: 'Get Skill', ...RO },
    handler: async ({ name }) => {
      const skill = readSkillFromFs(name);
      if (!skill) throw new Error(`Skill '${name}' not found. Call lens_list_skills to see available skills.`);
      return skill;
    },
  },

  {
    name: 'lens_upsert_skill',
    title: 'Create or Update Skill',
    description: 'Create or overwrite a LENS skill SKILL.md. Use this to capture reusable domain procedures discovered during agent execution. Content must include YAML frontmatter with name and description.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Skill folder name, snake_case, e.g. monthly_reconciliation',
        },
        content: {
          type: 'string',
          description: 'Full SKILL.md content including frontmatter: ---\\nname: ...\\ndescription: ...\\n---',
        },
      },
      required: ['name', 'content'],
    },
    annotations: { title: 'Create or Update Skill', ...IDM },
    handler: async ({ name, content }) => {
      const skillDir = path.join(SKILLS_DIR, name);
      fs.mkdirSync(skillDir, { recursive: true });
      const filePath = path.join(skillDir, 'SKILL.md');
      fs.writeFileSync(filePath, content, 'utf8');
      return { ok: true, path: path.relative(process.cwd(), filePath) };
    },
  },

];

const DOMAIN_TOOLS = [
  {
    name: 'lens.whoami',
    title: 'Who Am I',
    description: 'Return the currently authenticated LENS user. Domain-style alias for lens_whoami.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Who Am I', ...RO },
    handler: async () => api('GET', '/api/users/me'),
  },

  // ── Capability / platform discovery ───────────────────────────────────────
  {
    name: 'lens.capability.list',
    title: 'List MCP Capabilities',
    description: 'List the LENS MCP bridge tools currently exposed, including legacy aliases and domain-style tools.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List MCP Capabilities', ...RO },
    handler: async () => ({
      tools: ALL_TOOLS.map(t => ({
        name: t.name,
        title: t.title,
        description: t.description,
        readOnly: Boolean(t.annotations?.readOnlyHint),
        destructive: Boolean(t.annotations?.destructiveHint),
      })),
      count: ALL_TOOLS.length,
    }),
  },
  {
    name: 'lens.capability.discover',
    title: 'Discover MCP Domain Availability',
    description: 'Report which LENS MCP architecture domains are backed by the current REST API and which are planned.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Discover MCP Domain Availability', ...RO },
    handler: async () => ({
      available: [
        'skill',
        'task',
        'occurrence',
        'daily',
        'workflow.sequence',
        'workflow.execution.complete',
        'session',
        'log.agent_events',
        'log.turns',
        'memory.list/write/delete',
        'coord.wakeups',
        'coord.delegations',
        'workspace.roots/list',
        'user',
        'tenant.get',
        'persona',
        'registry.list',
        'holiday_set',
      ],
      planned: [
        unavailable('dlt.proof_bundle', 'No direct proof-bundle REST endpoint is exposed yet.', 'Add a protected controller backed by AgenticLedgerService and ForensicReportService.'),
        unavailable('coord.signal', 'Signal inbox/broadcast persistence is not present in the current schema/routes.', 'Add signal models and org-scoped coordination routes.'),
        unavailable('kuzu.write/query', 'Kuzu memory provider exists, but no governed graph MCP REST surface is exposed.', 'Add read-only Cypher and governed write endpoints.'),
        unavailable('veramo.issue/verify', 'VeramoService exists, but DID/VC endpoints are not routed yet.', 'Add protected Veramo controller actions.'),
        unavailable('mcp.registry.rest', 'Internal MCP registry exists as capability handlers, not protected REST routes.', 'Expose add/list/call MCP registry operations through an org-scoped controller.'),
      ],
    }),
  },

  // ── Workspace explorer ─────────────────────────────────────────────────────
  {
    name: 'lens.workspace.roots',
    title: 'List Workspace Roots',
    description: 'List workspace roots visible to the authenticated caller. LENS enforces tenant scope and role-specific visibility.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Workspace Roots', ...RO },
    handler: async () => api('GET', '/api/workspace/roots'),
  },
  {
    name: 'lens.workspace.list',
    title: 'List Workspace Directory',
    description: 'List entries under a visible workspace root. Use lens.workspace.roots first to choose rootId. Path is logical and relative to the selected root.',
    inputSchema: {
      type: 'object',
      properties: {
        rootId: {
          type: 'string',
          description: 'Workspace root id from lens.workspace.roots, such as workspace, imports, exports, tenant, system-shared, or system-workspace.',
        },
        path: {
          type: 'string',
          description: 'Logical path inside the selected root. Defaults to /. Parent traversal is rejected by LENS.',
        },
      },
    },
    annotations: { title: 'List Workspace Directory', ...RO },
    handler: async (args = {}) => api('POST', '/api/workspace/list', args),
  },

  // ── Skills / external extensibility ────────────────────────────────────────
  {
    name: 'lens.skill.list',
    title: 'List Skills',
    description: 'List all org-visible LENS skills from the server SkillService.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Skills', ...RO },
    handler: async () => api('GET', '/api/skills'),
  },
  {
    name: 'lens.skill.get',
    title: 'Get Skill',
    description: 'Read a full SKILL.md by name.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    annotations: { title: 'Get Skill', ...RO },
    handler: async ({ name }) => api('GET', `/api/skills/${encodeURIComponent(required(name, 'name'))}`),
  },
  {
    name: 'lens.skill.create',
    title: 'Create Skill',
    description: 'Create an org-scoped skill. Content must include valid SKILL.md frontmatter with name and description.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, content: { type: 'string' } },
      required: ['name', 'content'],
    },
    annotations: { title: 'Create Skill', ...MUT },
    handler: async (args) => api('POST', '/api/skills', args),
  },
  {
    name: 'lens.skill.update',
    title: 'Update Skill',
    description: 'Update an existing org-scoped skill body/frontmatter.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, content: { type: 'string' } },
      required: ['name', 'content'],
    },
    annotations: { title: 'Update Skill', ...IDM },
    handler: async ({ name, content }) => api('PUT', `/api/skills/${encodeURIComponent(required(name, 'name'))}`, { content }),
  },
  {
    name: 'lens.skill.delete',
    title: 'Delete Skill',
    description: 'Delete a skill through SkillService.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    annotations: { title: 'Delete Skill', ...DEL },
    handler: async ({ name }) => api('DELETE', `/api/skills/${encodeURIComponent(required(name, 'name'))}`),
  },

  // ── Task / occurrence / daily operations ──────────────────────────────────
  {
    name: 'lens.task.list',
    title: 'List Tasks',
    description: 'List tasks with optional filters: status, type, assignedTo, start, end.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        type: { type: 'string' },
        assignedTo: { type: 'string' },
        start: { type: 'string' },
        end: { type: 'string' },
      },
    },
    annotations: { title: 'List Tasks', ...RO },
    handler: async (args = {}) => api('GET', `/api/tasks${objectQuery(args, ['status', 'type', 'assignedTo', 'start', 'end'])}`),
  },
  {
    name: 'lens.task.get',
    title: 'Get Task',
    description: 'Fetch full task detail by id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Get Task', ...RO },
    handler: async ({ id }) => api('GET', `/api/tasks/${encodeURIComponent(required(id, 'id'))}`),
  },
  {
    name: 'lens.task.create',
    title: 'Create Task',
    description: 'Create a task. Server validation and org-scope are enforced by LENS.',
    inputSchema: TOOLS.find(t => t.name === 'lens_create_task').inputSchema,
    annotations: { title: 'Create Task', ...MUT },
    handler: async (args) => api('POST', '/api/tasks', args),
  },
  {
    name: 'lens.task.update',
    title: 'Update Task',
    description: 'Update editable task metadata including title, description, narration, priority, dueDate, scheduledDate, standardTime, or type.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        narration: { type: 'string' },
        priority: { type: 'string' },
        dueDate: { type: 'string' },
        scheduledDate: { type: 'string' },
        standardTime: { type: 'number' },
        type: { type: 'string' },
      },
      required: ['id'],
    },
    annotations: { title: 'Update Task', ...IDM },
    handler: async ({ id, ...body }) => api('PATCH', `/api/tasks/${encodeURIComponent(required(id, 'id'))}`, body),
  },
  {
    name: 'lens.task.assign',
    title: 'Assign Task',
    description: 'Reassign a task to a different doer.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, assignedTo: { type: 'string' }, reason: { type: 'string' } },
      required: ['id', 'assignedTo'],
    },
    annotations: { title: 'Assign Task', ...MUT },
    handler: async ({ id, ...body }) => api('POST', `/api/tasks/${encodeURIComponent(required(id, 'id'))}/reassign`, body),
  },
  {
    name: 'lens.task.status',
    title: 'Transition Task Status',
    description: 'Transition task status with server-side validation.',
    inputSchema: TOOLS.find(t => t.name === 'lens_update_task_status').inputSchema,
    annotations: { title: 'Transition Task Status', ...MUT },
    handler: async ({ id, ...body }) => api('PATCH', `/api/tasks/${encodeURIComponent(required(id, 'id'))}/status`, body),
  },
  {
    name: 'lens.task.delete',
    title: 'Delete Task',
    description: 'Redact/soft-delete a task through the governed task endpoint.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Delete Task', ...DEL },
    handler: async ({ id }) => api('DELETE', `/api/tasks/${encodeURIComponent(required(id, 'id'))}`),
  },
  {
    name: 'lens.batch.create_tasks',
    title: 'Batch Create Tasks',
    description: 'Create multiple tasks in one governed call.',
    inputSchema: {
      type: 'object',
      properties: { tasks: { type: 'array', items: { type: 'object' } } },
      required: ['tasks'],
    },
    annotations: { title: 'Batch Create Tasks', ...MUT },
    handler: async (args) => api('POST', '/api/tasks/batch', args),
  },
  {
    name: 'lens.batch.update_status',
    title: 'Batch Update Task Status',
    description: 'Bulk transition task statuses.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' } }, status: { type: 'string' }, reason: { type: 'string' } },
      required: ['ids', 'status'],
    },
    annotations: { title: 'Batch Update Task Status', ...MUT },
    handler: async (args) => api('POST', '/api/tasks/batch-status', args),
  },
  {
    name: 'lens.daily.ready',
    title: 'Daily Ready Tasks',
    description: 'Return tasks startable today: PENDING or IN_PROGRESS, scheduled/due today when dates are available.',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, defaults to today UTC' } } },
    annotations: { title: 'Daily Ready Tasks', ...RO },
    handler: async ({ date } = {}) => {
      const day = date || new Date().toISOString().slice(0, 10);
      const tasks = taskListFrom(await api('GET', '/api/tasks'));
      return { date: day, tasks: tasks.filter(t => ['PENDING', 'IN_PROGRESS'].includes(t.status) && (!taskDate(t) || isSameUtcDay(taskDate(t), day))) };
    },
  },
  {
    name: 'lens.daily.overdue',
    title: 'Daily Overdue Tasks',
    description: 'Return tasks whose dueDate is before the requested date and not completed/cancelled.',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, defaults to today UTC' } } },
    annotations: { title: 'Daily Overdue Tasks', ...RO },
    handler: async ({ date } = {}) => {
      const day = date || new Date().toISOString().slice(0, 10);
      const cutoff = new Date(`${day}T00:00:00.000Z`).getTime();
      const tasks = taskListFrom(await api('GET', '/api/tasks'));
      return { date: day, tasks: tasks.filter(t => t.dueDate && new Date(t.dueDate).getTime() < cutoff && !['COMPLETED', 'CANCELLED'].includes(t.status)) };
    },
  },
  {
    name: 'lens.daily.blocked',
    title: 'Daily Blocked Tasks',
    description: 'Return tasks on hold plus tasks with blocked agent sessions visible through the session API.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Daily Blocked Tasks', ...RO },
    handler: async () => {
      const tasks = taskListFrom(await api('GET', '/api/tasks'));
      const sessions = responseData(await api('GET', '/api/agents/sessions?status=BLOCKED&limit=200')) || [];
      const blockedTaskIds = new Set(Array.isArray(sessions) ? sessions.map(s => s.taskId) : []);
      return { tasks: tasks.filter(t => t.status === 'ON_HOLD' || blockedTaskIds.has(t.id)), blockedSessions: sessions };
    },
  },
  {
    name: 'lens.daily.summary',
    title: 'Daily Summary',
    description: 'Aggregate visible tasks by status, type, priority, and assignee for the requested date.',
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, defaults to today UTC' } } },
    annotations: { title: 'Daily Summary', ...RO },
    handler: async ({ date } = {}) => {
      const day = date || new Date().toISOString().slice(0, 10);
      const tasks = taskListFrom(await api('GET', '/api/tasks')).filter(t => !taskDate(t) || isSameUtcDay(taskDate(t), day));
      const by = key => tasks.reduce((acc, task) => {
        const value = task[key] || 'UNSET';
        acc[value] = (acc[value] || 0) + 1;
        return acc;
      }, {});
      return { date: day, total: tasks.length, byStatus: by('status'), byType: by('type'), byPriority: by('priority'), byAssignee: by('assignedTo') };
    },
  },
  {
    name: 'lens.occurrence.list',
    title: 'List Occurrences',
    description: 'List scheduled task occurrences by scheduleId or originTaskId using existing task records.',
    inputSchema: {
      type: 'object',
      properties: { scheduleId: { type: 'string' }, originTaskId: { type: 'string' } },
    },
    annotations: { title: 'List Occurrences', ...RO },
    handler: async ({ scheduleId, originTaskId } = {}) => {
      const tasks = taskListFrom(await api('GET', '/api/tasks'));
      return {
        occurrences: tasks.filter(t =>
          (!scheduleId || t.scheduleId === scheduleId) &&
          (!originTaskId || t.originTaskId === originTaskId)
        ),
      };
    },
  },
  {
    name: 'lens.occurrence.get',
    title: 'Get Occurrence',
    description: 'Fetch one scheduled occurrence/task instance by task id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Get Occurrence', ...RO },
    handler: async ({ id }) => api('GET', `/api/tasks/${encodeURIComponent(required(id, 'id'))}`),
  },

  // ── Workflow / SIPOC ──────────────────────────────────────────────────────
  {
    name: 'lens.workflow.sequence.get',
    title: 'Get Workflow Sequence',
    description: 'Get the workflow sequence configured for a task.',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'] },
    annotations: { title: 'Get Workflow Sequence', ...RO },
    handler: async ({ taskId }) => api('GET', `/api/tasks/${encodeURIComponent(required(taskId, 'taskId'))}/sequence`),
  },
  {
    name: 'lens.workflow.sequence.save',
    title: 'Save Workflow Sequence',
    description: 'Create or replace the workflow sequence for a task. SIPOC blocks are accepted by the server where supported.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, steps: { type: 'array', items: { type: 'object' } } },
      required: ['taskId', 'steps'],
    },
    annotations: { title: 'Save Workflow Sequence', ...IDM },
    handler: async ({ taskId, ...body }) => api('PUT', `/api/tasks/${encodeURIComponent(required(taskId, 'taskId'))}/sequence`, body),
  },
  {
    name: 'lens.workflow.execution.complete',
    title: 'Complete Workflow Step Execution',
    description: 'Complete a workflow step execution with output/evidence/SIPOC payload as accepted by the task service.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, stepExecutionId: { type: 'string' }, outputSummary: { type: 'string' }, evidence: { type: 'object' }, sipoc: { type: 'object' } },
      required: ['taskId', 'stepExecutionId'],
    },
    annotations: { title: 'Complete Workflow Step Execution', ...MUT },
    handler: async ({ taskId, stepExecutionId, ...body }) => api('POST', `/api/tasks/${encodeURIComponent(required(taskId, 'taskId'))}/steps/${encodeURIComponent(required(stepExecutionId, 'stepExecutionId'))}/complete`, body),
  },
  {
    name: 'lens.sipoc.get_session_trace',
    title: 'Get Session SIPOC Trace',
    description: 'Return STEP_SIPOC_LOGGED events for a session id or sessionKey.',
    inputSchema: { type: 'object', properties: { idOrKey: { type: 'string' } } },
    annotations: { title: 'Get Session SIPOC Trace', ...RO },
    handler: async ({ idOrKey } = {}) => {
      const session = idOrKey ? await getSessionByIdOrKey(idOrKey) : await getSelfSession();
      const events = responseData(await api('GET', `/api/agents/sessions/${encodeURIComponent(session.id)}/events`)) || [];
      return { sessionId: session.id, sessionKey: session.sessionKey, events: events.filter(e => e.eventType === 'STEP_SIPOC_LOGGED') };
    },
  },

  // ── Session / logs ────────────────────────────────────────────────────────
  {
    name: 'lens.session.get_self',
    title: 'Get Current Agent Session',
    description: 'Return the current session by LENS_SESSION_KEY/LENS_AGENT_SESSION_KEY.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Get Current Agent Session', ...RO },
    handler: async () => getSelfSession(),
  },
  {
    name: 'lens.session.get',
    title: 'Get Session',
    description: 'Fetch a session by database id or sessionKey.',
    inputSchema: { type: 'object', properties: { idOrKey: { type: 'string' } }, required: ['idOrKey'] },
    annotations: { title: 'Get Session', ...RO },
    handler: async ({ idOrKey }) => getSessionByIdOrKey(idOrKey),
  },
  {
    name: 'lens.session.list',
    title: 'List Sessions',
    description: 'List sessions for the org with optional taskId/status/limit/offset filters.',
    inputSchema: {
      type: 'object',
      properties: { taskId: { type: 'string' }, status: { type: 'string' }, limit: { type: 'number' }, offset: { type: 'number' } },
    },
    annotations: { title: 'List Sessions', ...RO },
    handler: async (args = {}) => api('GET', `/api/agents/sessions${objectQuery(args, ['taskId', 'status', 'limit', 'offset'])}`),
  },
  {
    name: 'lens.session.events',
    title: 'List Session Events',
    description: 'List AgentEvent rows for a session id.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'List Session Events', ...RO },
    handler: async ({ sessionId }) => api('GET', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/events`),
  },
  {
    name: 'lens.session.turns',
    title: 'List Session Turns',
    description: 'List conversation turns for a session id. Admin scope may be required by LENS.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'List Session Turns', ...RO },
    handler: async ({ sessionId }) => api('GET', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/turns`),
  },
  {
    name: 'lens.session.spawn_tree',
    title: 'Get Session Spawn Tree',
    description: 'Build a spawn tree from visible session rows using parentSessionId.',
    inputSchema: { type: 'object', properties: { idOrKey: { type: 'string' } } },
    annotations: { title: 'Get Session Spawn Tree', ...RO },
    handler: async ({ idOrKey } = {}) => {
      const root = idOrKey ? await getSessionByIdOrKey(idOrKey) : await getSelfSession();
      const all = responseData(await api('GET', '/api/agents/sessions?limit=500')) || [];
      const childrenOf = (id) => Array.isArray(all) ? all.filter(s => s.parentSessionId === id) : [];
      const walk = (session) => ({ session, children: childrenOf(session.id).map(walk) });
      return walk(root);
    },
  },
  {
    name: 'lens.session.cancel',
    title: 'Cancel Session',
    description: 'Cancel a running/queued/blocked agent session.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, reason: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'Cancel Session', ...DEL },
    handler: async ({ sessionId, reason }) => api('POST', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/cancel`, { reason }),
  },
  {
    name: 'lens.log.agent_events',
    title: 'List Agent Events',
    description: 'List AgentEvent rows for a session, optionally filtered by eventType.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, eventType: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'List Agent Events', ...RO },
    handler: async ({ sessionId, eventType }) => {
      const events = responseData(await api('GET', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/events`)) || [];
      return eventType ? events.filter(e => e.eventType === eventType) : events;
    },
  },
  {
    name: 'lens.log.turns',
    title: 'List Session Turns',
    description: 'List conversation turns for a session.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'List Session Turns', ...RO },
    handler: async ({ sessionId }) => api('GET', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/turns`),
  },
  {
    name: 'lens.log.policy_violations',
    title: 'List Policy Violations',
    description: 'Filter session events to POLICY_VIOLATION/runtime governance events.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
    annotations: { title: 'List Policy Violations', ...RO },
    handler: async ({ sessionId }) => {
      const events = responseData(await api('GET', `/api/agents/sessions/${encodeURIComponent(required(sessionId, 'sessionId'))}/events`)) || [];
      return events.filter(e => String(e.eventType).includes('POLICY') || String(e.eventType).includes('VIOLATION'));
    },
  },

  // ── Memory ────────────────────────────────────────────────────────────────
  {
    name: 'lens.memory.list',
    title: 'List Memories',
    description: 'List recent agent memory entries by role/type/limit.',
    inputSchema: { type: 'object', properties: { agentRole: { type: 'string' }, type: { type: 'string' }, limit: { type: 'number' } } },
    annotations: { title: 'List Memories', ...RO },
    handler: async (args = {}) => api('GET', `/api/agent-memory${objectQuery(args, ['agentRole', 'type', 'limit'])}`),
  },
  {
    name: 'lens.memory.write',
    title: 'Write Memory',
    description: 'Write a persistent memory entry. Admin scope is required by LENS.',
    inputSchema: {
      type: 'object',
      properties: { agentRole: { type: 'string' }, type: { type: 'string' }, content: { type: 'string' }, confidence: { type: 'number' } },
      required: ['type', 'content'],
    },
    annotations: { title: 'Write Memory', ...MUT },
    handler: async (args) => api('POST', '/api/agent-memory', args),
  },
  {
    name: 'lens.memory.delete',
    title: 'Delete Memory',
    description: 'Delete a persistent memory entry. Admin scope is required by LENS.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Delete Memory', ...DEL },
    handler: async ({ id }) => api('DELETE', `/api/agent-memory/${encodeURIComponent(required(id, 'id'))}`),
  },

  // ── Coordination / wakeups / delegation ───────────────────────────────────
  {
    name: 'lens.coord.list_wakeups',
    title: 'List Wakeups',
    description: 'List wakeups by taskId or personaId.',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, personaId: { type: 'string' } } },
    annotations: { title: 'List Wakeups', ...RO },
    handler: async ({ taskId, personaId } = {}) => {
      if (taskId) return api('GET', `/api/agent-wakeups/tasks/${encodeURIComponent(taskId)}`);
      if (personaId) return api('GET', `/api/agent-wakeups/personas/${encodeURIComponent(personaId)}`);
      throw new Error('taskId or personaId is required');
    },
  },
  {
    name: 'lens.coord.list_delegations',
    title: 'List Task Delegations',
    description: 'List active TaskExecutionDelegation rows for a task.',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'] },
    annotations: { title: 'List Task Delegations', ...RO },
    handler: async ({ taskId }) => api('GET', `/api/tasks/${encodeURIComponent(required(taskId, 'taskId'))}/agent-delegations`),
  },
  {
    name: 'lens.coord.get_delegation',
    title: 'Get Delegation State',
    description: 'Get one delegation state for a task.',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, delegationId: { type: 'string' } }, required: ['taskId', 'delegationId'] },
    annotations: { title: 'Get Delegation State', ...RO },
    handler: async ({ taskId, delegationId }) => api('GET', `/api/tasks/${encodeURIComponent(required(taskId, 'taskId'))}/agent-delegations/${encodeURIComponent(required(delegationId, 'delegationId'))}/state`),
  },
  {
    name: 'lens.coord.list_active_sessions',
    title: 'List Active Sessions',
    description: 'List running or queued org sessions visible through the session endpoint.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Active Sessions', ...RO },
    handler: async () => {
      const sessions = responseData(await api('GET', '/api/agents/sessions?limit=500')) || [];
      return Array.isArray(sessions) ? sessions.filter(s => ['QUEUED', 'RUNNING', 'BLOCKED'].includes(s.status) || s.isActive) : sessions;
    },
  },

  // ── Users / tenant / personas / registries ────────────────────────────────
  {
    name: 'lens.user.list',
    title: 'List Users',
    description: 'List all users in the current tenant.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Users', ...RO },
    handler: async () => api('GET', '/api/users'),
  },
  {
    name: 'lens.user.get',
    title: 'Get User',
    description: 'Fetch a user profile by id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Get User', ...RO },
    handler: async ({ id }) => api('GET', `/api/users/${encodeURIComponent(required(id, 'id'))}`),
  },
  {
    name: 'lens.user.find_by_role',
    title: 'Find Users By Role',
    description: 'List users matching a LENS role.',
    inputSchema: { type: 'object', properties: { role: { type: 'string' } }, required: ['role'] },
    annotations: { title: 'Find Users By Role', ...RO },
    handler: async ({ role }) => {
      const users = responseData(await api('GET', '/api/users')) || [];
      return Array.isArray(users) ? users.filter(u => u.role === role) : users;
    },
  },
  {
    name: 'lens.user.find_available',
    title: 'Find Available Users',
    description: 'Find active users by optional role. Uses current user records; overload scoring is planned.',
    inputSchema: { type: 'object', properties: { role: { type: 'string' } } },
    annotations: { title: 'Find Available Users', ...RO },
    handler: async ({ role } = {}) => {
      const users = responseData(await api('GET', '/api/users')) || [];
      return Array.isArray(users) ? users.filter(u => u.isActive !== false && (!role || u.role === role)) : users;
    },
  },
  {
    name: 'lens.tenant.get',
    title: 'Get Tenant',
    description: 'Return the active tenant context and public organization list visible to the caller.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Get Tenant', ...RO },
    handler: async () => {
      const me = responseData(await api('GET', '/api/users/me'));
      return { user: me, tenant: { orgId: me?.orgId || me?.organizationId || null, tenantOverride: TENANT_ID || null } };
    },
  },
  {
    name: 'lens.tenant.list_projects',
    title: 'List Tenant Projects',
    description: 'List all projects in the current tenant.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Tenant Projects', ...RO },
    handler: async () => api('GET', '/api/projects'),
  },
  {
    name: 'lens.persona.list',
    title: 'List Personas',
    description: 'List agent personas in the current tenant.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Personas', ...RO },
    handler: async () => api('GET', '/api/agents/personas'),
  },
  {
    name: 'lens.persona.get',
    title: 'Get Persona',
    description: 'Get one persona by id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Get Persona', ...RO },
    handler: async ({ id }) => api('GET', `/api/agents/personas/${encodeURIComponent(required(id, 'id'))}`),
  },
  {
    name: 'lens.persona.check_budget',
    title: 'Check Persona Budget',
    description: 'Check persona budget state.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { title: 'Check Persona Budget', ...RO },
    handler: async ({ id }) => api('GET', `/api/agents/personas/${encodeURIComponent(required(id, 'id'))}/budget`),
  },

  // ── Holiday Calendars / Fair Scheduler Governance ─────────────────────────
  {
    name: 'lens.holiday_set.list',
    title: 'List Holiday Calendars',
    description: 'List all holiday calendars in the current tenant with total holiday and user counts.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Holiday Calendars', ...RO },
    handler: async () => api('GET', '/api/holiday-sets'),
  },
  {
    name: 'lens.holiday_set.get',
    title: 'Get Holiday Calendar',
    description: 'Fetch holiday calendar details and full holiday schedule by calendar UUID or unique code.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID (or code)' },
      },
      required: ['id'],
    },
    annotations: { title: 'Get Holiday Calendar', ...RO },
    handler: async ({ id }) => {
      const calendarId = required(id, 'id');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(calendarId)) {
        const listRes = await api('GET', '/api/holiday-sets');
        const sets = responseData(listRes) || [];
        const match = Array.isArray(sets) ? sets.find(s => s.code?.toUpperCase() === calendarId.toUpperCase() || s.name?.toLowerCase() === calendarId.toLowerCase()) : null;
        if (match) return api('GET', `/api/holiday-sets/${match.id}`);
      }
      return api('GET', `/api/holiday-sets/${encodeURIComponent(calendarId)}`);
    },
  },
  {
    name: 'lens.holiday_set.create',
    title: 'Create Holiday Calendar',
    description: 'Create a new holiday calendar (HolidaySet) with optional holidays, timezone, and Hub default status.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Calendar name (e.g. Standard Corporate Calendar)' },
        code: { type: 'string', description: 'Optional unique code (e.g. CORP_STD, UK_LDN)' },
        description: { type: 'string', description: 'Optional description' },
        timezone: { type: 'string', description: 'IANA timezone identifier (default Asia/Kolkata)' },
        isDefault: { type: 'boolean', description: 'Whether this calendar is the tenant default' },
        holidays: {
          type: 'array',
          description: 'Initial holidays to include',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Holiday name' },
              date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
              isMandatory: { type: 'boolean', description: 'Whether work is suspended (default true)' },
            },
            required: ['name', 'date'],
          },
        },
      },
      required: ['name'],
    },
    annotations: { title: 'Create Holiday Calendar', ...MUT },
    handler: async (args) => api('POST', '/api/holiday-sets', args),
  },
  {
    name: 'lens.holiday_set.update',
    title: 'Update Holiday Calendar',
    description: 'Update holiday calendar properties: name, code, description, timezone, or mark as Hub default.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID' },
        name: { type: 'string', description: 'New calendar name' },
        code: { type: 'string', description: 'New unique calendar code' },
        description: { type: 'string', description: 'New description' },
        timezone: { type: 'string', description: 'New timezone' },
        isDefault: { type: 'boolean', description: 'Whether to make this the Hub default' },
      },
      required: ['id'],
    },
    annotations: { title: 'Update Holiday Calendar', ...IDM },
    handler: async ({ id, ...rest }) => api('PUT', `/api/holiday-sets/${encodeURIComponent(required(id, 'id'))}`, rest),
  },
  {
    name: 'lens.holiday_set.delete',
    title: 'Delete Holiday Calendar',
    description: 'Delete a holiday calendar. Rejects if active users are currently assigned to it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Holiday calendar UUID to delete' },
      },
      required: ['id'],
    },
    annotations: { title: 'Delete Holiday Calendar', ...DEL },
    handler: async ({ id }) => api('DELETE', `/api/holiday-sets/${encodeURIComponent(required(id, 'id'))}`),
  },
  {
    name: 'lens.holiday.add',
    title: 'Add Holidays to Calendar',
    description: 'Add one or more statutory or optional holidays to a calendar. Duplicates on the same date are ignored.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidays: {
          type: 'array',
          description: 'List of holidays to add',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Holiday name' },
              date: { type: 'string', description: 'Date in YYYY-MM-DD format' },
              isMandatory: { type: 'boolean', description: 'Whether work is suspended (default true)' },
            },
            required: ['name', 'date'],
          },
        },
      },
      required: ['holidaySetId', 'holidays'],
    },
    annotations: { title: 'Add Holidays to Calendar', ...MUT },
    handler: async ({ holidaySetId, holidays }) =>
      api('POST', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays`, { holidays: required(holidays, 'holidays') }),
  },
  {
    name: 'lens.holiday.update',
    title: 'Update Holiday',
    description: 'Update a specific holiday entry (name, date, or mandatory flag) within a calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidayId: { type: 'string', description: 'Holiday item UUID' },
        name: { type: 'string', description: 'Updated holiday name' },
        date: { type: 'string', description: 'Updated date in YYYY-MM-DD format' },
        isMandatory: { type: 'boolean', description: 'Whether work is suspended' },
      },
      required: ['holidaySetId', 'holidayId'],
    },
    annotations: { title: 'Update Holiday', ...IDM },
    handler: async ({ holidaySetId, holidayId, ...rest }) =>
      api('PUT', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays/${encodeURIComponent(required(holidayId, 'holidayId'))}`, rest),
  },
  {
    name: 'lens.holiday.delete',
    title: 'Delete Holiday',
    description: 'Remove a single holiday date from a calendar.',
    inputSchema: {
      type: 'object',
      properties: {
        holidaySetId: { type: 'string', description: 'Holiday calendar UUID' },
        holidayId: { type: 'string', description: 'Holiday item UUID' },
      },
      required: ['holidaySetId', 'holidayId'],
    },
    annotations: { title: 'Delete Holiday', ...DEL },
    handler: async ({ holidaySetId, holidayId }) =>
      api('DELETE', `/api/holiday-sets/${encodeURIComponent(required(holidaySetId, 'holidaySetId'))}/holidays/${encodeURIComponent(required(holidayId, 'holidayId'))}`),
  },
  {
    name: 'lens.holiday_set.assign_user',
    title: 'Assign Holiday Calendar to User',
    description: 'Assign or reassign a holiday calendar to one or more user profiles. Pass null as holidaySetId to clear and revert to Hub default.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Target user UUID (or pass userIds for bulk)' },
        userIds: { type: 'array', items: { type: 'string' }, description: 'Optional list of user UUIDs for bulk assignment' },
        holidaySetId: { type: ['string', 'null'], description: 'Holiday calendar UUID to assign, or null to clear and revert to Hub default' },
      },
    },
    annotations: { title: 'Assign Holiday Calendar to User', ...IDM },
    handler: async ({ userId, userIds, holidaySetId = null }) => {
      const targets = Array.isArray(userIds) && userIds.length > 0 ? userIds : [required(userId, 'userId')];
      const results = [];
      for (const uid of targets) {
        const res = await api('PUT', `/api/users/${encodeURIComponent(uid)}`, { holidaySetId });
        results.push({ userId: uid, updated: true, user: responseData(res) });
      }
      return { success: true, count: results.length, assignments: results };
    },
  },
  {
    name: 'lens.registry.list',
    title: 'List Registries',
    description: 'List the registries currently exposed by the MCP bridge.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List Registries', ...RO },
    handler: async () => ({
      registries: [
        { name: 'skills', tools: ['lens.skill.list', 'lens.skill.get', 'lens.skill.create', 'lens.skill.update', 'lens.skill.delete'] },
        { name: 'personas', tools: ['lens.persona.list', 'lens.persona.get', 'lens.persona.check_budget'] },
        { name: 'projects', tools: ['lens.tenant.list_projects'] },
        { name: 'users', tools: ['lens.user.list', 'lens.user.get', 'lens.user.find_by_role', 'lens.user.find_available'] },
        { name: 'workspace', tools: ['lens.workspace.roots', 'lens.workspace.list'] },
        { name: 'tasks', tools: ['lens.task.list', 'lens.task.get', 'lens.task.create', 'lens.task.update', 'lens.task.delete'] },
        { name: 'schedules', tools: ['lens_create_schedule', 'lens_list_schedules', 'lens_rollback_schedule'] },
        { name: 'holiday_calendars', tools: ['lens.holiday_set.list', 'lens.holiday_set.get', 'lens.holiday_set.create', 'lens.holiday_set.update', 'lens.holiday_set.delete', 'lens.holiday.add', 'lens.holiday.update', 'lens.holiday.delete', 'lens.holiday_set.assign_user'] },
        { name: 'mcp_servers', status: 'planned_rest_surface', tools: ['add_mcp_server', 'list_mcp_tools', 'call_mcp_tool are internal agent capabilities today'] },
      ],
    }),
  },
];

const ALL_TOOLS = [...TOOLS, ...DOMAIN_TOOLS];

// Build lookup map
const toolMap = new Map();
for (const tool of ALL_TOOLS) {
  toolMap.set(tool.name, tool);
}

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 / MCP protocol (version 2025-11-25)
// ---------------------------------------------------------------------------

const PROTOCOL_VERSION = '2025-11-25';

const SERVER_INFO = {
  name: 'lens',
  title: 'LENS Productivity Platform',
  version: '1.0.0',
  description: 'MCP server for the LENS Human Productivity Platform. Exposes org-scoped task, session, workflow, SIPOC, memory, workspace, coordination, registry, persona, user, tenant, and skill tools.',
};

const CAPABILITIES = {
  tools: {},
};

const INSTRUCTIONS =
  'You are connected to LENS — a multi-tenant enterprise productivity platform. ' +
  'Start with lens.whoami and lens.capability.discover to confirm identity and live domain coverage. ' +
  'Every tool response includes a trace handle with traceId, sessionKey, dltTxId when known, and timestamp. ' +
  'Before creating tasks or schedules, call lens.tenant.list_projects to obtain a valid projectId. ' +
  'Destructive tools require explicit user confirmation before use. ' +
  'Set LENS_SESSION_KEY when using self-scoped agent session tools.';

function makeResponse(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function makeError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

async function handleMessage(msg) {
  const { id, method, params } = msg;

  if (id === undefined) return null; // notifications — no response per spec

  switch (method) {
    case 'initialize':
      return makeResponse(id, {
        protocolVersion: PROTOCOL_VERSION,
        serverInfo: SERVER_INFO,
        capabilities: CAPABILITIES,
        instructions: INSTRUCTIONS,
      });

    case 'tools/list':
      return makeResponse(id, {
        tools: ALL_TOOLS.map(t => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: t.annotations,
        })),
      });

    case 'tools/call': {
      const toolName = params?.name;
      const args = params?.arguments || {};
      const tool = toolMap.get(toolName);

      if (!tool) {
        // Unknown tool → Tool Execution Error (SEP-1303: visible to the model)
        return makeResponse(id, {
          content: [{ type: 'text', text: JSON.stringify(traceEnvelope({
            error: `Unknown tool: ${toolName}. Call tools/list to see available tools.`,
          }), null, 2) }],
          isError: true,
        });
      }

      try {
        const result = await tool.handler(args);
        return makeResponse(id, {
          content: [{ type: 'text', text: JSON.stringify(traceEnvelope(result), null, 2) }],
        });
      } catch (err) {
        // All execution + validation errors returned as Tool Execution Errors (SEP-1303)
        return makeResponse(id, {
          content: [{ type: 'text', text: JSON.stringify(traceEnvelope({
            error: err?.message || String(err),
          }), null, 2) }],
          isError: true,
        });
      }
    }

    case 'ping':
      return makeResponse(id, {});

    default:
      return makeError(id, -32601, `Method not found: ${method}`);
  }
}

// ---------------------------------------------------------------------------
// Stdio transport
// ---------------------------------------------------------------------------

function send(msg) {
  if (!msg) return;
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function main() {
  if (process.stdout._handle && process.stdout._handle.setBlocking) {
    process.stdout._handle.setBlocking(true);
  }

  const readline = require('node:readline');
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  const pending = new Set();

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const p = (async () => {
      try {
        const msg = JSON.parse(trimmed);
        const response = await handleMessage(msg);
        send(response);
      } catch (err) {
        send(makeError(null, -32700, `Parse error: ${err?.message || 'invalid JSON'}`));
      }
    })();
    pending.add(p);
    p.finally(() => pending.delete(p));
  });

  rl.on('close', async () => {
    await Promise.all(Array.from(pending));
    process.exit(0);
  });

  process.stdin.resume();
}

main();
