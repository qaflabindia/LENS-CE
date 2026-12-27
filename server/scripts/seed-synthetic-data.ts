/**
 * Synthetic 9-month data fill for LENS Default Org (25 Oct 2025 - 25 Jul 2026).
 * Run: tsx scripts/seed-synthetic-data.ts
 *
 * Produces:
 *   3 clusters · 10 staff · 5 agent personas
 *   3 000 tasks  (450 AUTONOMOUS · 2550 DEFAULT / SUPERVISED)
 *     — client-facing task titles (SLA/ADHOC/PROJECT) anchor to one of 12 named client entities
 *     — ALL 450 AUTONOMOUS tasks are COMPLETED within their autonomous window
 *     — autonomousWindowOffsetHours / autonomousIntervalHours / autonomousMaxRetries set on every autonomous task
 *   99%+ SLA · ~1% error rate (90% self-reported) · 4.55★ avg CSAT
 *   Full chain per task: Sequence → Steps → Run → StepExec → AgentSession
 *                        → AgentEvent / AgentTurn / AgentRunMetrics
 *     — COMPLETED tasks: full run, all steps executed
 *     — PENDING_REVIEW / ON_HOLD: partial run, steps executed up to the parked
 *       step (ACTIVE), remainder PENDING — so every task's steps render
 *     — ~18% of autonomous tasks carry a prior FAILED dispatch cycle (RETRY),
 *       giving multi-run autonomous "cycle" trails
 *   WorkflowConversation for EVERY task  ·  TaskFeedback  ·  TimeLog
 *   AuditLog per lifecycle event  ·  DLT AuditAnchor (weekly batches)
 *   PIO · ExchangeProfile · Lixedin outbox  ·  Persona governance profiles
 *
 * IMPORTANT: autonomous tasks are never left IN_PROGRESS — this prevents the
 * watchdog from re-dispatching them and flooding the API.
 */

import dotenv from 'dotenv';
dotenv.config();

import {
    AgentPersonaStatus,
    AgentRole,
    AgentSessionStatus,
    AgentEventType,
    ErrorType,
    ExchangeProfileVisibility,
    ExchangeSafeMode,
    ExchangeSubjectType,
    ExchangeVerificationStatus,
    ExecutionCandidateKind,
    Priority,
    PrismaClient,
    TaskQueueState,
    TaskRunStatus,
    TaskRunTrigger,
    TaskRunStepExecutionStatus,
    TaskSequenceStatus,
    TaskSequenceStepMode,
    TaskStepActorType,
    TaskStatus,
    TaskType,
    UserRole,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ensureLixedinSeedReadiness } from '../src/services/lixedin-seed-bootstrap.service.js';
import { AuditAnchoringService } from '../src/services/audit-anchoring.service.js';

const prisma = new PrismaClient();

// ── helpers ────────────────────────────────────────────────────────────────────
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const pick   = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
const pickN  = <T>(arr: readonly T[], n: number): T[] => [...arr].sort(() => Math.random() - 0.5).slice(0, n);
const randInt   = (lo: number, hi: number) => Math.floor(Math.random() * (hi - lo + 1)) + lo;
const randFloat = (lo: number, hi: number) => +(Math.random() * (hi - lo) + lo).toFixed(3);
const addDays    = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const addHours   = (d: Date, n: number) => new Date(d.getTime() + n * 3_600_000);
const addMinutes = (d: Date, n: number) => new Date(d.getTime() + n * 60_000);
const slugify    = (v: string) =>
    v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72) || 'profile';
const randDate = (start: Date, end: Date) =>
    new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));

// 1-year data range ending today (10 Nov 2026) for full historical operations & fair scheduling.
const NOW         = process.env.SYNTHETIC_SEED_NOW ? new Date(process.env.SYNTHETIC_SEED_NOW) : new Date('2026-11-10T23:59:59Z');
const RANGE_START = process.env.SYNTHETIC_SEED_START ? new Date(process.env.SYNTHETIC_SEED_START) : addDays(NOW, -365);
const RANGE_END   = process.env.SYNTHETIC_SEED_END ? new Date(process.env.SYNTHETIC_SEED_END) : NOW;

// ── static data ────────────────────────────────────────────────────────────────

const STAFF_SPECS = [
    { firstName: 'Priya',   lastName: 'Sharma', role: UserRole.DOER,     email: 'priya.sharma@lens.com' },
    { firstName: 'Karthik', lastName: 'Reddy',  role: UserRole.DOER,     email: 'karthik.reddy@lens.com' },
    { firstName: 'Meera',   lastName: 'Nair',   role: UserRole.REVIEWER,  email: 'meera.nair@lens.com' },
    { firstName: 'Arjun',   lastName: 'Patel',  role: UserRole.DOER,     email: 'arjun.patel@lens.com' },
    { firstName: 'Divya',   lastName: 'Iyer',   role: UserRole.REVIEWER,  email: 'divya.iyer@lens.com' },
    { firstName: 'Rohan',   lastName: 'Kumar',  role: UserRole.DOER,     email: 'rohan.kumar@lens.com' },
    { firstName: 'Sneha',   lastName: 'Singh',  role: UserRole.DOER,     email: 'sneha.singh@lens.com' },
    { firstName: 'Vijay',   lastName: 'Menon',  role: UserRole.ADMIN,    email: 'vijay.menon@lens.com' },
    { firstName: 'Ananya',  lastName: 'Pillai', role: UserRole.REVIEWER,  email: 'ananya.pillai@lens.com' },
    { firstName: 'Suresh',  lastName: 'Rao',    role: UserRole.CLIENT,   email: 'suresh.rao@lens.com' },
] as const;

const TEAM_SPECS = [
    { name: 'Accounts Processing Team',   description: 'AP, AR, bank reconciliation, and routine transactional accounting' },
    { name: 'Compliance & Tax Team',       description: 'GST, TDS, statutory filings, and regulatory reporting' },
    { name: 'MIS & Reporting Team',        description: 'Management information systems, dashboards, and investor reporting' },
] as const;

const PERSONA_SPECS = [
    { name: 'Aria',  role: AgentRole.DOER,     title: 'Financial Data Analyst',    biz: 'Accounts Payable and Receivable' },
    { name: 'Nexus', role: AgentRole.DOER,     title: 'Reconciliation Specialist', biz: 'Bank and Ledger Reconciliation' },
    { name: 'Veda',  role: AgentRole.REVIEWER, title: 'Compliance Reviewer',       biz: 'Tax and Statutory Compliance' },
    { name: 'Atlas', role: AgentRole.DOER,     title: 'Reporting Engine',          biz: 'MIS and Management Reports' },
    { name: 'Sage',  role: AgentRole.REVIEWER, title: 'Quality Gate',              biz: 'Output Quality and Evidence Review' },
] as const;

const TASK_TITLES: Record<TaskType, string[]> = {
    SLA: [
        'Monthly P&L Reconciliation', 'GST Return Filing', 'TDS Computation',
        'Bank Statement Review', 'Payroll Processing', 'Accounts Payable Run',
        'Invoice Matching', 'Budget Variance Analysis', 'Statutory Compliance Checklist',
        'Vendor Ledger Reconciliation', 'Fixed Asset Register Update', 'Advance Tax Computation',
        'Trial Balance Preparation', 'Intercompany Reconciliation', 'Cash Flow Forecast',
        'Credit Note Processing', 'Revenue Recognition Review', 'Expense Report Audit',
        'Outstanding AR Follow-up', 'Provision Entry Posting',
    ],
    ADHOC: [
        'Client Data Export Request', 'Emergency Audit Support', 'Board Pack Preparation',
        'Investor Query Response', 'Regulatory Data Request', 'Process Documentation Update',
        'Spot Check – Vendor Invoices', 'One-Time Report Generation', 'Data Correction Request',
        'Urgent Compliance Filing', 'Ad-hoc MIS Report', 'Client Onboarding Support',
        'System Data Migration Assist', 'Exception Handling – Payment Batch', 'Corrective Entry Posting',
        'Year-End Adjustment Entry', 'Statutory Audit Response Package', 'Funds Transfer Reconciliation',
    ],
    PROJECT: [
        'ERP Migration Data Validation', 'Audit Readiness Assessment', 'Process Reengineering – AP',
        'Chart of Accounts Restructure', 'New Entity Setup', 'Internal Control Review',
        'Year-End Closing Checklist', 'IFRS Transition Support', 'Taxation Policy Update',
        'Financial Model Build FY27', 'Subsidiary Integration – Books Merge', 'IND AS Compliance Review',
    ],
    CALL:     ['Client Status Call', 'Vendor Discussion', 'Internal Sync', 'Escalation Call', 'Kickoff Call', 'Audit Committee Pre-call'],
    MEETING:  ['Monthly Operations Review', 'Team Standup', 'Quarterly Business Review', 'Process Workshop', 'Stakeholder Alignment Meeting'],
    TRAINING: ['GST Update Training', 'ERP Navigation Session', 'Compliance Refresher', 'IND AS Workshop', 'Data Quality Masterclass'],
    DOWNTIME: ['System Maintenance Window', 'Planned Downtime – Quarter Close', 'Network Outage Impact'],
};

// Named client entities — gives task titles a real-looking anchor instead of
// 45 bare titles repeating hundreds of times across 3 quarters of volume.
const CLIENT_ENTITIES = [
    'Meridian Textiles', 'Kavali Pharma', 'Orion Logistics', 'Bluewave SaaS',
    'Ashford Manufacturing', 'Coastline Retail Group', 'Sundar Real Estate',
    'Vantage Hospitality', 'Northstar Freight', 'Pallavi Agro Exports',
    'Crestline Engineering', 'Harbour Point Foods',
] as const;

// Titles used exclusively for the 450 autonomous tasks
const AUTONOMOUS_TITLES = [
    'Monthly P&L Reconciliation – Auto',
    'Bank Statement Reconciliation – Auto',
    'GST Computation & Return Draft – Auto',
    'TDS Deduction Register – Auto',
    'Payroll Processing – Month Close – Auto',
    'AP Batch Run – Vendor Payment File – Auto',
    'AR Ageing Schedule – Auto-Generate',
    'Fixed Asset Depreciation Run – Auto',
    'Advance Tax Instalment Computation – Auto',
    'Revenue Recognition Sweep – Auto',
    'Provision Accrual Entry – Month End – Auto',
    'Intercompany Elimination Run – Auto',
    'Trial Balance Extraction & Validation – Auto',
    'Cash Flow Statement Compilation – Auto',
    'MIS Dashboard Data Refresh – Auto',
];

// ── workflow step templates ───────────────────────────────────────────────────

// 4-step autonomous workflow: 3 agent steps + 1 human review
const AUTONOMOUS_STEP_SPEC = [
    { title: 'Fetch source data from ERP ledger',        actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
    { title: 'Validate, cross-reference and compute',    actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
    { title: 'Generate output pack and exception log',   actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
    { title: 'Reviewer sign-off and archival',           actorType: 'HUMAN' as TaskStepActorType, stepMode: 'REVIEW' as TaskSequenceStepMode },
] as const;

// Mixed human/agent workflows for regular tasks
const HUMAN_STEP_SPECS = [
    [
        { title: 'Gather source documents and prior data', actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Agent: validate and structure data',     actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Review and approve output',              actorType: 'HUMAN' as TaskStepActorType, stepMode: 'REVIEW' as TaskSequenceStepMode },
    ],
    [
        { title: 'Collect raw data',         actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Agent: process and draft', actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Quality check',            actorType: 'HUMAN' as TaskStepActorType, stepMode: 'REVIEW' as TaskSequenceStepMode },
        { title: 'Final approval',           actorType: 'HUMAN' as TaskStepActorType, stepMode: 'APPROVAL' as TaskSequenceStepMode },
    ],
    [
        { title: 'Receive request and allocate resources', actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Execute core work',                      actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Submit for review',                      actorType: 'HUMAN' as TaskStepActorType, stepMode: 'REVIEW' as TaskSequenceStepMode },
    ],
    [
        { title: 'Initiate task and collect inputs',    actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Agent: cross-reference and flag',     actorType: 'AGENT' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Prepare client-ready output',         actorType: 'HUMAN' as TaskStepActorType, stepMode: 'EXECUTE' as TaskSequenceStepMode },
        { title: 'Reviewer validation',                 actorType: 'HUMAN' as TaskStepActorType, stepMode: 'REVIEW' as TaskSequenceStepMode },
        { title: 'Archive and close',                   actorType: 'HUMAN' as TaskStepActorType, stepMode: 'HANDOFF' as TaskSequenceStepMode },
    ],
] as const;

// ── agent turn content pools (domain-specific) ────────────────────────────────

type TurnSpec = { assistant: string; tool: string; input: object; result: string };

const FETCH_TURNS: TurnSpec[] = [
    {
        assistant: 'Accessing ERP ledger extract for the reporting period. Fetching trial balance and supporting sub-ledger detail.',
        tool: 'read_file',
        input: { source: 'erp_ledger', period: 'current_month', format: 'csv' },
        result: '{"rows":2847,"balanced":true,"debitTotal":12847293.40,"creditTotal":12847293.40,"subLedgers":["AP","AR","GL","FA"]}',
    },
    {
        assistant: 'Retrieving bank statement feed from the reconciliation service. Pulling all transactions for the primary current account.',
        tool: 'read_file',
        input: { source: 'bank_feed', account: 'primary_current', dateRange: 'month_to_date' },
        result: '{"transactions":342,"openingBalance":4520100.00,"closingBalance":5143780.00,"credits":89,"debits":253}',
    },
    {
        assistant: 'Fetching vendor master and pending AP invoice register from ERP.',
        tool: 'read_file',
        input: { source: 'ap_register', status: 'pending', vendor_filter: 'all' },
        result: '{"invoices":127,"totalOutstanding":3418200.50,"ageing":{"0-30":2190000,"31-60":820000,"61+":408200.50}}',
    },
    {
        assistant: 'Loading prior-month closing balance sheet and P&L for variance baseline.',
        tool: 'read_file',
        input: { source: 'prior_close', report: ['balance_sheet', 'pnl'], period: 'last_month' },
        result: '{"loaded":true,"periodEnd":"prior_month","totalAssets":48293000,"revenue":9847200,"expenses":7312400}',
    },
    {
        assistant: 'Pulling payroll register from HRMS for current pay period. Fetching attendance and variable pay inputs.',
        tool: 'read_file',
        input: { source: 'hrms_payroll', period: 'current_month', includeVariablePay: true },
        result: '{"employees":47,"fixedPay":3217400,"variablePay":625500,"totalGross":3842900,"deductions":{"pf":460748,"esi":19215,"pt":11250}}',
    },
];

const VALIDATE_TURNS: TurnSpec[] = [
    {
        assistant: 'Running completeness check across 2 847 ledger entries. Cross-referencing against prior-period closing balance and flagging items above 2% variance.',
        tool: 'validate_data',
        input: { dataset: 'trial_balance', referenceSet: 'prior_close', varianceThreshold: 0.02 },
        result: '{"valid":true,"matchRate":0.9978,"variances":6,"flagged":1,"maxVariancePct":0.009,"status":"PASS"}',
    },
    {
        assistant: 'Executing bank-to-book reconciliation. Matching 342 bank transactions against 339 book entries.',
        tool: 'validate_data',
        input: { mode: 'bank_recon', bankEntries: 342, bookEntries: 339, tolerance: 1000 },
        result: '{"matched":338,"unmatched":4,"unmatchedAmount":12400.00,"reconStatus":"CLEAN","outstandingCheques":2}',
    },
    {
        assistant: 'Validating GST computation. Cross-checking IGST, CGST, SGST component totals against invoice register.',
        tool: 'validate_data',
        input: { mode: 'gst_validation', components: ['IGST', 'CGST', 'SGST'], source: 'invoice_register' },
        result: '{"igst":847293.00,"cgst":423646.50,"sgst":423646.50,"totalTax":1694586.00,"matchWithRegister":true,"discrepancy":0}',
    },
    {
        assistant: 'Cross-referencing TDS deduction register against payroll and vendor payment data.',
        tool: 'validate_data',
        input: { mode: 'tds_validation', sources: ['payroll', 'vendor_payments'], section: '194C+194J' },
        result: '{"totalDeductions":287450.00,"challans":3,"mismatches":0,"status":"VALID","nextDueDate":"7th of next month"}',
    },
    {
        assistant: 'Running intercompany elimination check. Matching related-party balances across entities.',
        tool: 'validate_data',
        input: { mode: 'ic_elimination', entities: ['HoldCo', 'SubA', 'SubB'] },
        result: '{"loansIn":14820000,"loansOut":14820000,"eliminationBalance":0,"status":"BALANCED"}',
    },
];

const GENERATE_TURNS: TurnSpec[] = [
    {
        assistant: 'All variances within tolerance. Generating reconciliation pack with exception schedule and supporting GL cross-reference.',
        tool: 'validate_data',
        input: { mode: 'generate_report', type: 'reconciliation_pack', includeExceptions: true },
        result: '{"reportGenerated":true,"pages":4,"exceptions":1,"varianceSummary":"Max 0.9% — within 2% tolerance","packId":"REC-001"}',
    },
    {
        assistant: 'Building MIS dashboard data set. Aggregating KPIs across revenue, cost, and headcount dimensions.',
        tool: 'validate_data',
        input: { mode: 'aggregate', dimensions: ['revenue', 'cost', 'headcount', 'efficiency'] },
        result: '{"revenue":10293400,"costRatio":0.743,"headcount":47,"taskEfficiency":0.991,"onTimeDelivery":0.994}',
    },
    {
        assistant: 'Depreciation run complete for 183 fixed assets. Generating asset schedule with net book values.',
        tool: 'validate_data',
        input: { mode: 'depreciation_run', method: 'SLM', assets: 183 },
        result: '{"assetsProcessed":183,"totalDepreciation":2847293.00,"netBookValue":18293400,"additions":2,"disposals":0}',
    },
    {
        assistant: 'Computing advance tax instalment. Applying 15% / 45% / 75% / 100% milestone thresholds against estimated annual tax.',
        tool: 'validate_data',
        input: { mode: 'advance_tax', estimatedAnnualTax: 8420000, instalmentNo: 2 },
        result: '{"estimatedAnnualTax":8420000,"instalmentDue":3789000,"paid":1263000,"balance":2526000,"dueDateWarning":false}',
    },
];

const COMPLETE_TURNS: TurnSpec[] = [
    {
        assistant: 'Reconciliation complete — 6 variances identified, all within 2% tolerance. Preparing final output pack for reviewer submission.',
        tool: 'complete_task_step',
        input: { stepIndex: 2, outputSummary: 'Reconciliation complete. 6 variances identified, max 0.9%. Exception schedule attached with GL cross-reference.' },
        result: '{"stepCompleted":true,"outputReady":true,"submittedToReviewer":true,"nextStep":"reviewer_signoff"}',
    },
    {
        assistant: 'Bank reconciliation clean. Unmatched items (4 entries, ₹12,400) are timing differences — two outstanding cheques and two deposits-in-transit. Documented.',
        tool: 'complete_task_step',
        input: { stepIndex: 2, outputSummary: 'Bank reconciliation complete. Unmatched: 4 items (₹12,400) — timing differences documented. BRS generated.' },
        result: '{"stepCompleted":true,"reconStatement":"BRS-001","timingItems":4,"amountInTransit":12400}',
    },
    {
        assistant: 'GST computation complete. Total liability ₹16,94,586. GSTN return JSON generated and ready for portal upload.',
        tool: 'complete_task_step',
        input: { stepIndex: 2, outputSummary: 'GST computation complete. Total liability ₹16,94,586. Return JSON for portal upload.' },
        result: '{"stepCompleted":true,"returnPeriod":"current_month","totalLiability":1694586,"portalJsonReady":true}',
    },
    {
        assistant: 'Payroll processing complete — 47 employees, net pay ₹38,42,900. Statutory deductions verified. Bank transfer file generated.',
        tool: 'complete_task_step',
        input: { stepIndex: 2, outputSummary: 'Payroll run complete — 47 employees, Net Pay ₹38,42,900. Statutory deductions verified. Bank file ready for release.' },
        result: '{"stepCompleted":true,"employees":47,"netPay":3842900,"transferFileReady":true,"complianceStatus":"COMPLIANT"}',
    },
    {
        assistant: 'Fixed asset register updated. Depreciation for the period posted to GL. Net block figures reconciled to balance sheet.',
        tool: 'complete_task_step',
        input: { stepIndex: 2, outputSummary: 'Fixed asset register updated and reconciled. Depreciation posted. Net block verified.' },
        result: '{"stepCompleted":true,"assetsUpdated":183,"depreciationPosted":2847293.00,"reconciled":true}',
    },
];

// Agent turns for non-autonomous (regular) agent steps
const REGULAR_AGENT_TURNS: TurnSpec[] = [
    {
        assistant: 'Reviewing task details and building execution plan. Identifying source documents and validation rules.',
        tool: 'get_task_details',
        input: { includeSteps: true, includeAttachments: true },
        result: '{"status":"ok","steps":3,"attachments":2,"assignedTo":"doer","dueIn":"48h"}',
    },
    {
        assistant: 'Fetching source documents for validation.',
        tool: 'read_file',
        input: { source: 'task_attachments' },
        result: '{"lines":142,"preview":"Account entries for period — 142 rows, all headers present.","balanced":true}',
    },
    {
        assistant: 'Analysing data completeness. Cross-checking entry count and totals against prior-period baseline.',
        tool: 'validate_data',
        input: { dataset: 'current_period', referenceSet: 'prior_period', threshold: 0.05 },
        result: '{"valid":true,"issues":[],"recordCount":87,"variancePct":0.012,"status":"PASS"}',
    },
    {
        assistant: 'Recording output summary and completing step. Notifying reviewer for sign-off.',
        tool: 'complete_task_step',
        input: { stepIndex: 1, outputSummary: '87 entries validated. All checks passed. Output pack ready for reviewer.' },
        result: '{"stepCompleted":true,"summary":"87 entries validated.","notifiedReviewer":true}',
    },
];

// ── workflow conversation templates ───────────────────────────────────────────

type ChatMsg = { role: string; content: string };

const AUTONOMOUS_CHATS: ChatMsg[][] = [
    [
        { role: 'user',      content: 'This task recurs monthly. Set it up for autonomous execution. The agent should flag any variance above 2% for my review.' },
        { role: 'assistant', content: 'I\'ve set up a 4-step autonomous workflow:\n\n**Step 1 — Fetch source data** (Agent: Aria) — pulls trial balance and sub-ledger data from the ERP\n**Step 2 — Validate and cross-reference** (Agent: Nexus) — checks completeness and flags variances above 2%\n**Step 3 — Generate output pack** (Agent: Atlas) — compiles reconciliation report and exception schedule\n**Step 4 — Reviewer sign-off** (Human) — reviews flagged items and approves for client delivery\n\nAutonomous window: 48 hours before due date · Retry interval: 6 hours · Max dispatches: 3\n\nThe workflow is published and will activate automatically when the window opens.' },
        { role: 'user',      content: 'Good. Also send me a notification when the task reaches the reviewer step.' },
        { role: 'assistant', content: 'Done. Notification configured — you\'ll receive a dashboard and email alert when Step 4 (Reviewer sign-off) is pending. The next autonomous dispatch is scheduled within the window.' },
    ],
    [
        { role: 'user',      content: 'Set this up for autonomous bank reconciliation. The agent should handle matching and flag unreconciled items.' },
        { role: 'assistant', content: 'Bank reconciliation workflow created:\n\n**Step 1 — Fetch bank feed + book entries** (Agent)\n**Step 2 — Run matching algorithm** (Agent) — matches by amount, date ±2 days, and narration\n**Step 3 — Generate BRS and flag unmatched** (Agent) — items above ₹10,000 elevated to exceptions\n**Step 4 — Reviewer approval** (Human)\n\nWindow opens 24 hours before due date · 4-hour retry interval · max 4 dispatches. Workflow activated.' },
        { role: 'user',      content: 'Flag any transaction above ₹5,00,000 as high-value and require dual reviewer approval.' },
        { role: 'assistant', content: 'High-value threshold set at ₹5,00,000. Dual-reviewer approval is now required for high-value unmatched items — Meera Nair (primary) and Divya Iyer (secondary) must both approve before closure. Workflow updated.' },
    ],
    [
        { role: 'user',      content: 'Configure this payroll task for autonomous processing. The agent should compute gross, deductions, and generate the bank file.' },
        { role: 'assistant', content: 'Payroll automation workflow configured:\n\n**Step 1** — Fetch HRMS payroll register and attendance data (Agent)\n**Step 2** — Compute gross pay, PF, ESI, PT deductions, and net pay (Agent)\n**Step 3** — Generate bank transfer file and CTC reconciliation (Agent)\n**Step 4** — CFO / Reviewer approval before bank file release (Human)\n\nSafety gate: the bank file will NOT be released without Step 4 approval. Window: 48h before due date, 6h retry interval.' },
        { role: 'user',      content: 'Perfect. Make sure the system validates against last month\'s headcount to catch any joiners or leavers.' },
        { role: 'assistant', content: 'Headcount variance check added to Step 2. Any delta above ±2 employees will be flagged in the output summary and promoted to the reviewer\'s exception list before Step 4.' },
    ],
];

const REGULAR_CHATS: ChatMsg[][] = [
    [
        { role: 'user',      content: 'Help me set up the workflow steps for this task.' },
        { role: 'assistant', content: 'Based on the task type, I suggest a 3-step flow:\n\n**Step 1 — Gather source documents** (Human) — collect invoices, ledger extracts, and prior-period data\n**Step 2 — Agent validation** (Agent) — cross-reference entries and flag discrepancies\n**Step 3 — Review and approve** (Human, Reviewer)\n\nShall I create this workflow?' },
        { role: 'user',      content: 'Yes, go ahead.' },
        { role: 'assistant', content: 'Workflow created with 3 steps. You can reassign actors or adjust SLA time targets in the Workflow tab. The sequence is published and ready to run.' },
    ],
    [
        { role: 'user',      content: 'What is the current status of this task?' },
        { role: 'assistant', content: 'The task is in progress. Step 2 of 4 is active — the agent is cross-referencing vendor invoices against the AP register. Step 1 was completed 42 minutes ago by Priya Sharma. Estimated completion for Step 2: ~15 minutes.' },
    ],
    [
        { role: 'user',      content: 'Add an approval step before the final handoff.' },
        { role: 'assistant', content: 'Added a CFO Approval step as Step 4. The existing handoff is now Step 5. The sequence has been updated and republished.' },
    ],
    [
        { role: 'user',      content: 'Who should be assigned as reviewer for this task?' },
        { role: 'assistant', content: 'Based on team allocation and domain, I recommend Meera Nair (Accounts Processing) or Divya Iyer (Compliance & Tax). Both have capacity this week. Meera has reviewed 12 similar tasks with a 100% on-time approval rate. Shall I assign her?' },
    ],
    [
        { role: 'user',      content: 'The client needs this completed by end of day tomorrow.' },
        { role: 'assistant', content: 'Noted. I\'ve updated the due date and elevated the priority to HIGH. Arjun Patel is currently best available — shall I send him an assignment notification? The workflow has 3 steps with an estimated total of 4 hours.' },
    ],
    [
        { role: 'user',      content: 'Can you summarise what was done in this task?' },
        { role: 'assistant', content: 'Here\'s the task summary:\n\n• **Step 1** (Human, 45 min) — Source documents gathered and ledger extracts pulled for the period\n• **Step 2** (Agent, 12 min) — 87 entries validated; 0 discrepancies; output structured for review\n• **Step 3** (Human, 28 min) — Reviewer approved the output pack; client delivery confirmed\n\nTask completed 6 hours ahead of SLA. CSAT response received: 5★.' },
    ],
];

// ── stale reasons ──────────────────────────────────────────────────────────────

const STALE_REASONS = [
    'No activity for 5+ days — flagged by watchdog, awaiting client-side source documents.',
    'Assignee unavailable; task sitting unpicked past the queue-aging threshold.',
    'Blocked on a dependent task that has not yet closed out.',
    'Client has not responded to the outstanding data request.',
    'Reviewer queue backlog — held past the review SLA window.',
] as const;

// ── feedback pool ─────────────────────────────────────────────────────────────

const FEEDBACK_POOL = [
    'Reconciliation figures match the trial balance. Clean output — approved.',
    'GST computation verified against invoice register. All components correct. Submitted to portal.',
    'Minor rounding difference on line 14 (₹2 variance) — acceptable. Approved.',
    'Excellent turnaround. Bank rec complete 6 hours ahead of SLA.',
    'TDS deduction register matches payroll data. Challan amounts verified.',
    'Please attach the supporting GL extract as a PDF before client delivery.',
    'Revenue recognition entries verified. Deferred revenue movement reconciles correctly.',
    'Payroll figures cross-checked against attendance data. 47 employees — all correct.',
    'Outstanding AR follow-up effective — recovery rate 94% on overdue amounts. Well done.',
    'Fixed asset schedule updated correctly. Additions and disposals reflected accurately.',
    'Board pack is client-ready. All KPIs formatted per the standard template.',
    'The intercompany elimination balances to zero. Approved for consolidation.',
    'Budget variance narrative is clear and well-supported. Approved.',
    'Expense report audit complete. 2 policy exceptions flagged and escalated appropriately.',
    'Good documentation. The working files are well-organised for the audit trail.',
    'Cash flow forecast reconciles to P&L and balance sheet movements. Approved.',
    'Advance tax computation verified against last year\'s actuals and current projections. Accurate.',
    'The provision entries are correctly supported by the ageing schedule.',
    'Credit note processing looks correct. Vendor ledger updated and reconciled.',
    'Completed ahead of SLA. Appreciate the effort.',
];

const CITIES_REGIONS = [
    ['Chennai', 'Tamil Nadu'], ['Bengaluru', 'Karnataka'], ['Hyderabad', 'Telangana'],
    ['Mumbai', 'Maharashtra'], ['Pune', 'Maharashtra'], ['Delhi', 'Delhi'],
] as const;

// ── status distribution for regular tasks ────────────────────────────────────

function statusForAge(createdAt: Date): { status: TaskStatus; queueState: TaskQueueState } {
    const ageDays = (NOW.getTime() - createdAt.getTime()) / 86_400_000;
    const r = Math.random();
    // No IN_PROGRESS — watchdog marks tasks with no active session as stale immediately,
    // which inflates the "Stale Tasks" attention counter and makes the Hub look broken.
    if (ageDays > 60) {
        // Old settled work: nearly all done
        if (r < 0.97) return { status: TaskStatus.COMPLETED, queueState: TaskQueueState.COMPLETED };
        if (r < 0.99) return { status: TaskStatus.CANCELLED,  queueState: TaskQueueState.CANCELLED };
        return              { status: TaskStatus.ON_HOLD,     queueState: TaskQueueState.ON_HOLD };
    }
    if (ageDays > 30) {
        // Month-old work: mostly complete, tiny review backlog
        if (r < 0.95) return { status: TaskStatus.COMPLETED,     queueState: TaskQueueState.COMPLETED };
        if (r < 0.98) return { status: TaskStatus.CANCELLED,      queueState: TaskQueueState.CANCELLED };
        if (r < 0.99) return { status: TaskStatus.PENDING_REVIEW, queueState: TaskQueueState.IN_REVIEW };
        return              { status: TaskStatus.ON_HOLD,         queueState: TaskQueueState.ON_HOLD };
    }
    // Recent (≤ 30 days): healthy mix — most done, small active review queue
    if (r < 0.78) return { status: TaskStatus.COMPLETED,     queueState: TaskQueueState.COMPLETED };
    if (r < 0.90) return { status: TaskStatus.PENDING_REVIEW, queueState: TaskQueueState.IN_REVIEW };
    if (r < 0.96) return { status: TaskStatus.ON_HOLD,        queueState: TaskQueueState.ON_HOLD };
    return              { status: TaskStatus.PENDING,         queueState: TaskQueueState.ASSIGNEE_QUEUE };
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main() {
    const hashPw = (p: string) => bcrypt.hash(p, 10);

    // ── 0. resolve org / project ─────────────────────────────────────────────
    const org = await prisma.organization.findUniqueOrThrow({ where: { domain: 'lens.com' } });
    const orgId = org.id;
    const project = await prisma.project.findFirstOrThrow({ where: { orgId } });
    const projectId = project.id;

    const existingUsers = await prisma.user.findMany({ where: { orgId } });
    console.log(`Org: ${org.name} (${orgId})`);
    console.log(`Project: ${project.name} (${projectId})`);
    console.log(`Existing users: ${existingUsers.length}`);

    // ── 0b. purge prior synthetic data (idempotent re-run safety) ────────────
    console.log('\n── Purging prior synthetic task data ──');
    // Never purge tasks (or their audit trail) that other seed data sets — e.g.
    // the risk-module demo's mapping-review/remediation/PBC dispatches — depend
    // on. taskId on GrcDispatch/GrcAuditRequest is a loose reference (no
    // DB-enforced FK, same shape as AuditLog.entityId below), so a blanket
    // "every task in the org" purge here would silently orphan those rows
    // instead of failing loudly. Protect explicitly.
    const protectedTaskIds = new Set<string>([
        ...(await prisma.grcDispatch.findMany({ select: { taskId: true } })).map(d => d.taskId),
        ...(await prisma.grcAuditRequest.findMany({ where: { taskId: { not: null } }, select: { taskId: true } })).map(r => r.taskId as string),
    ]);
    const existingTaskIds = (await prisma.task.findMany({ where: { orgId }, select: { id: true } }).then(r => r.map(t => t.id)))
        .filter(id => !protectedTaskIds.has(id));
    if (existingTaskIds.length > 0) {
        const sessions = await prisma.agentSession.findMany({ where: { taskId: { in: existingTaskIds } }, select: { id: true, sessionKey: true } });
        const sessionKeys = sessions.map(s => s.sessionKey);
        const sessionDbIds = sessions.map(s => s.id);
        await prisma.agentRunMetrics.deleteMany({ where: { sessionKey: { in: sessionKeys } } });
        await prisma.agentTurn.deleteMany({ where: { sessionKey: { in: sessionKeys } } });
        await prisma.agentEvent.deleteMany({ where: { agentSessionId: { in: sessionDbIds } } });
        await prisma.agentSession.deleteMany({ where: { id: { in: sessionDbIds } } });
        const runIds = await prisma.taskRun.findMany({ where: { taskId: { in: existingTaskIds } }, select: { id: true } }).then(r => r.map(x => x.id));
        await prisma.taskRunStepExecution.deleteMany({ where: { runId: { in: runIds } } });
        await prisma.taskRun.deleteMany({ where: { id: { in: runIds } } });
        await prisma.workflowConversation.deleteMany({ where: { taskId: { in: existingTaskIds } } });
        await prisma.taskFeedback.deleteMany({ where: { taskId: { in: existingTaskIds } } });
        await prisma.timeLog.deleteMany({ where: { taskId: { in: existingTaskIds } } });
        await prisma.taskExecutionDelegation.deleteMany({ where: { taskId: { in: existingTaskIds } } });
        const seqIds = await prisma.taskSequence.findMany({ where: { tasks: { some: { id: { in: existingTaskIds } } } }, select: { id: true } }).then(r => r.map(x => x.id));
        await prisma.taskSequenceStep.deleteMany({ where: { sequenceId: { in: seqIds } } });
        await prisma.taskSequence.deleteMany({ where: { id: { in: seqIds } } });
        await prisma.task.deleteMany({ where: { id: { in: existingTaskIds } } });
        console.log(`  ✓ Removed ${existingTaskIds.length} tasks and all dependent records`);
    } else {
        console.log('  (no prior tasks found)');
    }
    // AuditLog rows carry no task FK (entityId is a loose reference) and are never
    // produced by the base seed, so all Task-entity audit logs authored by this
    // org's users are synthetic. Purge them by author (not task id) so rows that
    // orphaned under older runs — e.g. a prior AUTO_COUNT — are also cleared, not
    // just those matching the current task ids.
    const orgUserIds = existingUsers.map(u => u.id);
    await prisma.auditLog.deleteMany({
        where: { entityType: 'Task', userId: { in: orgUserIds }, entityId: { notIn: [...protectedTaskIds] } },
    });
    // Purge synthetic audit anchors so DLT chain restarts clean
    await prisma.auditAnchor.deleteMany({ where: { orgId } });

    // ── 0c. seed HolidaySet & Statutory Holidays (1-year calendar) ───────────
    console.log('\n── Seeding Holiday Set & Statutory Holidays ──');
    let holidaySet = await prisma.holidaySet.findFirst({
        where: { orgId, isDefault: true },
    });
    if (!holidaySet) {
        holidaySet = await prisma.holidaySet.create({
            data: {
                orgId,
                name: 'Standard Corporate Calendar',
                code: 'CORP_STD',
                description: 'Corporate operations calendar with statutory public holidays for Fair Scheduler',
                timezone: 'Asia/Kolkata',
                isDefault: true,
            },
        });
    }

    const HOLIDAY_DATES = [
        // 2025 (historical)
        { name: 'Diwali / Deepavali', date: new Date('2025-11-12T00:00:00Z'), isMandatory: true },
        { name: 'Guru Nanak Jayanti', date: new Date('2025-11-15T00:00:00Z'), isMandatory: true },
        { name: 'Christmas Day', date: new Date('2025-12-25T00:00:00Z'), isMandatory: true },
        // 2026 (operational year)
        { name: "New Year's Day", date: new Date('2026-01-01T00:00:00Z'), isMandatory: true },
        { name: 'Republic Day', date: new Date('2026-01-26T00:00:00Z'), isMandatory: true },
        { name: 'Maha Shivratri', date: new Date('2026-02-15T00:00:00Z'), isMandatory: true },
        { name: 'Holi', date: new Date('2026-03-25T00:00:00Z'), isMandatory: true },
        { name: 'Good Friday', date: new Date('2026-04-10T00:00:00Z'), isMandatory: true },
        { name: 'Ambedkar Jayanti', date: new Date('2026-04-14T00:00:00Z'), isMandatory: true },
        { name: 'May Day / Labour Day', date: new Date('2026-05-01T00:00:00Z'), isMandatory: true },
        { name: 'Bakrid / Eid al-Adha', date: new Date('2026-06-17T00:00:00Z'), isMandatory: true },
        { name: 'Independence Day', date: new Date('2026-08-15T00:00:00Z'), isMandatory: true },
        { name: 'Ganesh Chaturthi', date: new Date('2026-09-14T00:00:00Z'), isMandatory: true },
        { name: 'Gandhi Jayanti', date: new Date('2026-10-02T00:00:00Z'), isMandatory: true },
        { name: 'Dussehra / Vijayadashami', date: new Date('2026-10-20T00:00:00Z'), isMandatory: true },
        { name: 'Diwali / Deepavali', date: new Date('2026-11-08T00:00:00Z'), isMandatory: true },
        { name: 'Christmas Day', date: new Date('2026-12-25T00:00:00Z'), isMandatory: true },
        // 2027 (forward buffer)
        { name: "New Year's Day", date: new Date('2027-01-01T00:00:00Z'), isMandatory: true },
        { name: 'Republic Day', date: new Date('2027-01-26T00:00:00Z'), isMandatory: true },
    ];

    for (const h of HOLIDAY_DATES) {
        await prisma.holiday.upsert({
            where: {
                holidaySetId_date: {
                    holidaySetId: holidaySet.id,
                    date: h.date,
                },
            },
            create: {
                holidaySetId: holidaySet.id,
                name: h.name,
                date: h.date,
                isMandatory: h.isMandatory,
            },
            update: {
                name: h.name,
                isMandatory: h.isMandatory,
            },
        });
    }
    console.log(`  ✓ Seeded default HolidaySet "${holidaySet.name}" with ${HOLIDAY_DATES.length} statutory holidays`);

    await prisma.user.updateMany({
        where: { orgId, holidaySetId: null },
        data: { holidaySetId: holidaySet.id },
    });

    // ── 1. create 10 staff users ─────────────────────────────────────────────
    console.log('\n── Creating staff users ──');
    const staffUsers: typeof existingUsers = [];
    for (const spec of STAFF_SPECS) {
        const existing = await prisma.user.findUnique({ where: { email: spec.email } });
        if (existing) {
            if (!existing.holidaySetId) {
                await prisma.user.update({ where: { id: existing.id }, data: { holidaySetId: holidaySet.id } });
            }
            staffUsers.push(existing);
            continue;
        }
        const u = await prisma.user.create({
            data: {
                email: spec.email,
                passwordHash: await hashPw('Staff@123'),
                firstName: spec.firstName,
                lastName: spec.lastName,
                role: spec.role,
                orgId,
                holidaySetId: holidaySet.id,
                emailVerified: true,
                did: `did:lens:user:synth-${spec.email.replace('@lens.com', '')}`,
            },
        });
        staffUsers.push(u);
        console.log(`  + ${spec.firstName} ${spec.lastName} (${spec.role})`);
    }

    // ── 2. PIO + ExchangeProfile + Lixedin outbox ───────────────────────────
    console.log('\n── Seeding PIO / Exchange profiles ──');
    for (const u of staffUsers) {
        const did = u.did ?? `did:lens:user:${u.id}`;
        const fullName = `${u.firstName} ${u.lastName}`;
        const slug = `${slugify(fullName)}-${u.id.slice(0, 6)}`;
        const [city, region] = pick(CITIES_REGIONS);
        const nonce = sha256(`synth-pio:${did}:${u.id}`);
        const dltHash = sha256(JSON.stringify({ did, nonce, displayName: fullName }));

        if (!u.did) await prisma.user.update({ where: { id: u.id }, data: { did } });

        await prisma.personalIdentityVault.upsert({
            where: { userId: u.id },
            create: { did, orgId, userId: u.id },
            update: {},
        });

        await prisma.professionalIdentityObject.upsert({
            where: { userId: u.id },
            create: {
                did, orgId, userId: u.id,
                displayName: fullName,
                headline: `${u.role === 'DOER' ? 'Execution specialist' : u.role === 'REVIEWER' ? 'Quality reviewer' : u.role === 'ADMIN' ? 'Operations administrator' : 'Client stakeholder'} at ${org.name}`,
                location: `${city}, ${region}`,
                locationCity: city, locationRegion: region, locationCountry: 'India',
                about: `${fullName} is a ${u.role.toLowerCase()} professional at ${org.name}, handling daily operations within the LENS platform.`,
                openToWork: u.role === 'DOER' || u.role === 'REVIEWER',
                openToHiring: u.role === 'ADMIN',
                openToServices: true,
                publishedToExchange: true,
                exchangeHandle: slug,
                exchangePublishedAt: randDate(RANGE_START, addDays(RANGE_START, 30)),
                visibilitySettings: { profile: 'exchange', employment: 'network', skills: 'exchange', authoredAssets: 'exchange', reputation: 'exchange', vault: 'private', alumni: 'network' },
                taskHistory: { seeded: true, completedTasks: randInt(5, 120), reviewedTasks: randInt(0, 60) },
                reputation: { trustScore: randFloat(0.78, 0.95), source: 'synthetic' },
                authoredAssets: { capabilities: ['Task execution', 'SLA delivery', 'Operational documentation'] },
                profileNonce: nonce,
                profileDltHash: dltHash,
                profileDltAnchorTxId: `synth:profile:${dltHash.slice(0, 16)}`,
                lastVerifiedAt: NOW,
            },
            update: {},
        });

        await prisma.exchangeProfile.upsert({
            where: { orgId_subjectUserId: { orgId, subjectUserId: u.id } },
            create: {
                orgId, subjectType: ExchangeSubjectType.HUMAN, subjectUserId: u.id,
                slug, displayName: fullName,
                headline: `${u.role} at ${org.name}`,
                location: `${city}, ${region}`,
                professionalRole: u.role,
                trustScore: randFloat(0.78, 0.95),
                visibility: ExchangeProfileVisibility.EXCHANGE,
                verificationStatus: ExchangeVerificationStatus.VERIFIED,
                safeExchangeMode: ExchangeSafeMode.GOVERNED,
            },
            update: {},
        });

        await prisma.lixedinPublicationOutbox.upsert({
            where: { id: `synth-outbox-${u.id}` },
            create: { id: `synth-outbox-${u.id}`, pioDid: did, eventType: 'HUMAN_PROFILE_PUBLISH', status: 'PENDING', scheduledAt: NOW },
            update: {},
        });
    }

    const allHumanUsers = [...existingUsers.filter(u => u.role !== 'SOVEREIGN_ADMIN'), ...staffUsers]
        .filter((u, i, arr) => arr.findIndex(x => x.id === u.id) === i);
    const allDoers     = allHumanUsers.filter(u => u.role === 'DOER');
    const allReviewers = allHumanUsers.filter(u => u.role === 'REVIEWER');
    const allAdmins    = allHumanUsers.filter(u => u.role === 'ADMIN');
    const adminUser    = allAdmins[0] ?? existingUsers[0];

    // ── 3. create 3 teams ────────────────────────────────────────────────────
    console.log('\n── Creating teams ──');
    const teams: { id: string; name: string }[] = [];
    for (const spec of TEAM_SPECS) {
        const t = await prisma.team.upsert({
            where: { id: sha256(`synth-team:${orgId}:${spec.name}`).slice(0, 36) },
            create: { id: sha256(`synth-team:${orgId}:${spec.name}`).slice(0, 36), orgId, projectId, name: spec.name, description: spec.description },
            update: {},
        });
        teams.push({ id: t.id, name: t.name });
        console.log(`  + Team: ${t.name}`);
    }

    const chunks = [allDoers.slice(0, 3), allDoers.slice(3, 6), allDoers.slice(6)];
    for (let i = 0; i < teams.length; i++) {
        const members = [...(chunks[i] ?? []), ...(i === 0 ? allReviewers.slice(0, 1) : i === 1 ? allReviewers.slice(1, 2) : allReviewers.slice(2))];
        for (const m of members) {
            const activeMember = await prisma.teamMember.findFirst({
                where: { teamId: teams[i].id, userId: m.id, leftAt: null },
                select: { id: true },
            });
            await (activeMember
                ? prisma.teamMember.update({
                    where: { id: activeMember.id },
                    data: { allocationPct: 100, isReviewer: m.role === 'REVIEWER' },
                })
                : prisma.teamMember.create({
                    data: { teamId: teams[i].id, userId: m.id, allocationPct: 100, isReviewer: m.role === 'REVIEWER' },
                })
            );
        }
    }

    // ── 4. create 5 agent personas ───────────────────────────────────────────
    console.log('\n── Creating agent personas ──');
    const synthPersonas: { id: string; role: AgentRole }[] = [];

    for (const spec of PERSONA_SPECS) {
        const personaId = sha256(`synth-persona:${orgId}:${spec.name}`).slice(0, 36);
        const p = await prisma.agentPersona.upsert({
            where: { id: personaId },
            create: {
                id: personaId, orgId, name: spec.name, role: spec.role, title: spec.title,
                status: AgentPersonaStatus.ACTIVE,
                capabilities: { businessFunction: spec.biz, tools: ['validate_data', 'read_file', 'complete_task_step'] },
            },
            update: {},
        });
        synthPersonas.push({ id: p.id, role: p.role });

        const did = `did:lens:persona:synth-${spec.name.toLowerCase()}`;
        const nonce = sha256(`synth-persona-profile:${did}`);
        const profileId = sha256(`synth-pp:${orgId}:${spec.name}`).slice(0, 36);
        await prisma.agenticPersonaProfile.upsert({
            where: { personaId: p.id },
            create: {
                id: profileId, orgId, personaId: p.id, did,
                digitalWorkerId: `DW-${spec.name.toUpperCase()}-001`,
                roleTitle: spec.title, rolePurpose: `${spec.title} for ${org.name}`,
                businessFunction: spec.biz, operatingModel: 'human_supervised',
                ownerUserId: adminUser.id, supervisorUserId: adminUser.id,
                identityLayer: { did, name: spec.name, role: spec.role },
                ownershipLayer: { ownerUserId: adminUser.id },
                cognitivityLayer: { modelFamily: 'claude', autonomyLevel: 2 },
                controlBoundary: { maxTokensPerSession: 100000, requiresHumanApproval: true },
                memoryPolicy: { episodic: true, semantic: true, procedural: false },
                governancePolicy: { riskClass: 'MEDIUM', auditTrail: true },
                runtimeEnvelope: { provider: 'anthropic', sandboxed: false },
                trustScore: randFloat(0.75, 0.92),
                riskClassification: 'MEDIUM',
                autonomyLevel: 2,
                publishedToLixedin: true,
                lixedinHandle: `${spec.name.toLowerCase()}-lens-agent`,
                lixedinPublishedAt: addDays(RANGE_START, randInt(0, 15)),
                profileNonce: nonce,
                profileDltHash: sha256(`${did}:${nonce}`),
                profileDltAnchorTxId: `synth:persona:${sha256(`${did}:${nonce}`).slice(0, 16)}`,
                lastAnchoredAt: addDays(RANGE_START, randInt(0, 15)),
            },
            update: {},
        });

        for (let m = 0; m < 12; m++) {
            const measuredAt = addDays(RANGE_START, m * 30 + randInt(1, 5));
            await prisma.agenticTrustSnapshot.create({
                data: {
                    orgId, personaProfileId: profileId,
                    trustScore: randFloat(0.83, 0.97), reliabilityScore: randFloat(0.87, 0.99),
                    accuracyScore: randFloat(0.88, 0.99), groundingScore: randFloat(0.82, 0.96),
                    safetyScore: randFloat(0.92, 0.99), securityScore: randFloat(0.90, 0.99),
                    explainabilityScore: randFloat(0.78, 0.94), auditabilityScore: randFloat(0.88, 0.99),
                    complianceScore: randFloat(0.93, 0.99), recoveryScore: randFloat(0.85, 0.97),
                    humanSatisfactionScore: randFloat(0.82, 0.97),
                    evidence: { source: 'synthetic', period: `M${m + 1}` },
                    measuredAt,
                },
            });
            await prisma.agenticPerformanceSnapshot.create({
                data: {
                    orgId, personaProfileId: profileId,
                    taskSuccessRate: randFloat(0.94, 0.99), escalationRate: randFloat(0.01, 0.04),
                    reworkRate: randFloat(0.005, 0.03), humanAcceptanceRate: randFloat(0.93, 0.99),
                    averageExecutionMs: randInt(4000, 18000), costPerTask: randFloat(0.002, 0.015),
                    failureRate: randFloat(0.005, 0.02), policyViolationRate: randFloat(0.00, 0.01),
                    hallucinationRate: randFloat(0.00, 0.01),
                    valueDelivered: `${randInt(60, 120)} tasks completed in period`,
                    evidence: { source: 'synthetic', period: `M${m + 1}` },
                    measuredAt,
                },
            });
        }
        console.log(`  + Persona: ${spec.name} (${spec.role})`);
    }

    const agentUserIds = await prisma.user.findMany({ where: { orgId, email: { contains: 'agent-' } } });
    const agentDoerUser = agentUserIds.find(u => u.email.includes('agent-doer'));

    // ── helper: create a complete agent session + events + turns + metrics ────
    async function createAgentSession(opts: {
        taskId: string;
        runId: string | null;
        stepExecId: string | null;
        sessionKey: string;
        startedAt: Date;
        durationMinutes: number;
        turnPool: TurnSpec[];
        turnCount: number;
        personaId: string;
        // Defaults to a COMPLETED session; failed autonomous dispatches and in-flight
        // (ACTIVE) steps pass RUNNING/FAILED so the agent log reads truthfully.
        sessionStatus?: AgentSessionStatus;
    }) {
        const existing = await prisma.agentSession.findUnique({ where: { sessionKey: opts.sessionKey } });
        if (existing) return existing;

        const status = opts.sessionStatus ?? AgentSessionStatus.COMPLETED;
        const outcome = status === AgentSessionStatus.FAILED ? 'failed'
            : status === AgentSessionStatus.RUNNING ? 'running'
            : 'completed';
        // A session still running has no end time yet.
        const endedAt = status === AgentSessionStatus.RUNNING ? null : addMinutes(opts.startedAt, opts.durationMinutes);
        const inTok  = randInt(800, 5000);
        const outTok = randInt(300, 1800);

        const sess = await prisma.agentSession.create({
            data: {
                taskId: opts.taskId,
                taskRunId: opts.runId ?? undefined,
                stepExecutionId: opts.stepExecId ?? undefined,
                personaId: opts.personaId,
                agentUserId: agentDoerUser?.id ?? null,
                sessionKey: opts.sessionKey,
                agentRole: AgentRole.DOER,
                status,
                modelId: 'claude-sonnet-4-6',
                inputTokens: inTok,
                outputTokens: outTok,
                startedAt: opts.startedAt,
                endedAt,
                lastHeartbeatAt: addMinutes(opts.startedAt, Math.floor(opts.durationMinutes / 2)),
                summary: { outcome, stepsExecuted: 1, toolCalls: opts.turnCount },
                promptContextHash: sha256(`synth:${opts.sessionKey}`),
                spawnDepth: 0,
            },
        });

        // Event lifecycle truncated to match the session outcome: a FAILED dispatch
        // stops at the error; a RUNNING one has not submitted or finished yet.
        const eventTypes: AgentEventType[] = status === AgentSessionStatus.FAILED
            ? [AgentEventType.TASK_CLAIMED, AgentEventType.TOOL_CALLED, AgentEventType.ERROR]
            : status === AgentSessionStatus.RUNNING
                ? [AgentEventType.TASK_CLAIMED, AgentEventType.TOOL_CALLED, AgentEventType.TOOL_RESULT]
                : [
                    AgentEventType.TASK_CLAIMED,
                    AgentEventType.TOOL_CALLED,
                    AgentEventType.TOOL_RESULT,
                    AgentEventType.TASK_SUBMITTED,
                    AgentEventType.DONE,
                ];
        for (let ei = 0; ei < eventTypes.length; ei++) {
            await prisma.agentEvent.create({
                data: {
                    agentSessionId: sess.id,
                    eventType: eventTypes[ei],
                    payload: { step: ei + 1, sessionKey: opts.sessionKey },
                    timestamp: addMinutes(opts.startedAt, ei * Math.floor(opts.durationMinutes / eventTypes.length)),
                },
            });
        }

        // turns
        const turns = opts.turnPool.slice(0, opts.turnCount);
        for (let ti = 0; ti < turns.length; ti++) {
            const t = turns[ti];
            await prisma.agentTurn.create({
                data: {
                    sessionKey: opts.sessionKey,
                    turnIndex: ti,
                    assistantText: t.assistant,
                    toolCalls:   [{ name: t.tool, input: t.input }],
                    toolResults: [{ name: t.tool, output: t.result }],
                    inputTokens:  randInt(150, 900),
                    outputTokens: randInt(80, 400),
                    createdAt: addMinutes(opts.startedAt, ti * Math.floor(opts.durationMinutes / turns.length) + 1),
                },
            });
        }

        // metrics
        await prisma.agentRunMetrics.create({
            data: {
                orgId,
                personaId: opts.personaId,
                sessionKey: opts.sessionKey,
                provider: 'anthropic',
                model: 'claude-sonnet-4-6',
                promptTokens: inTok,
                completionTokens: outTok,
                totalTokens: inTok + outTok,
                latencyMs: opts.durationMinutes * 60_000 + randInt(-5000, 5000),
                estimatedCost: randFloat(0.001, 0.02),
                timestamp: opts.startedAt,
            },
        });

        return sess;
    }

    // ── 5. create 450 AUTONOMOUS tasks (all COMPLETED within window) ──────────
    console.log('\n── Creating 450 AUTONOMOUS tasks ──');
    const autoTaskMeta: { id: string; status: TaskStatus; type: TaskType; createdAt: Date; assignedTo: string | null; reviewerId: string | null; teamId: string | null; dispatchCount: number }[] = [];
    const AUTO_COUNT = 450;
    let autoSessionCount = 0;

    for (let i = 0; i < AUTO_COUNT; i++) {
        const doer     = pick(allDoers);
        const reviewer = pick(allReviewers);
        const team     = pick(teams);
        const priority = pick([Priority.MEDIUM, Priority.MEDIUM, Priority.HIGH, Priority.HIGH, Priority.CRITICAL]);

        // Autonomous tasks are historical: created 5–60 days ago, well before window
        const createdAt = randDate(RANGE_START, addDays(RANGE_END, -10));
        const dueDays   = randInt(5, 14);
        const dueDate   = addDays(createdAt, dueDays);

        // Autonomous config — all three fields set
        const windowOffsetHours = pick([24, 36, 48, 48, 72]);
        const intervalHours     = pick([4, 6, 6, 8, 12]);
        const maxRetries        = pick([2, 3, 3, 4, 5]);

        const windowOpenTime = addHours(dueDate, -windowOffsetHours);

        // Task completes within the window (30–80% of window)
        const windowDurationMs = dueDate.getTime() - windowOpenTime.getTime();
        const completedAt = new Date(windowOpenTime.getTime() + randFloat(0.30, 0.80) * windowDurationMs);

        const titleBase = AUTONOMOUS_TITLES[i % AUTONOMOUS_TITLES.length];
        const title = `${titleBase} – ${createdAt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}`;

        const hasRating = Math.random() < 0.78;
        const ratingRoll = Math.random();
        const clientRating = hasRating ? (ratingRoll < 0.68 ? 5 : ratingRoll < 0.92 ? 4 : 3) : null;
        // Autonomous error count tuned so the org-wide blended error rate lands at 1.5%:
        // SLA(1%)+ADHOC(3%)+PROJECT(3%) contribute ~44 errors; 1 more here hits 45/3000 = 1.50%.
        const isError = i < 1;

        const pickedUpAt = addHours(createdAt, randInt(1, 4));
        // Ideal start (windowStartAt): inputs ready a short queue-wait before the
        // autonomous run picks it up. Autonomous = low queue aging (1–8h).
        const windowStartAt = addHours(pickedUpAt, -randInt(1, 8));

        const task = await prisma.task.create({
            data: {
                orgId, projectId,
                teamId: team.id,
                assignedTo: doer.id,
                reviewerId: reviewer.id,
                createdById: adminUser.id,
                title,
                type: TaskType.SLA,
                status: TaskStatus.COMPLETED,
                queueState: TaskQueueState.COMPLETED,
                priority,
                standardQty: 1,
                standardTime: randInt(60, 240),
                dueDate,
                scheduledDate: createdAt,
                createdAt,
                updatedAt: completedAt,
                completedAt,
                pickedUpAt,
                windowStartAt,
                pickedUpById: doer.id,
                actualQty: 1,
                actualHours: randFloat(45, 200),  // minutes — agent finishes 75-95% of standardTime
                errorType: isError ? ErrorType.SELF_CORRECTION : null,
                errorQty: isError ? 1 : null,
                clientRating,
                clientRatedAt: hasRating ? addHours(completedAt, randInt(2, 24)) : null,
                agentAuthorityMode: 'AUTONOMOUS',
                autonomousWindowOffsetHours: windowOffsetHours,
                autonomousIntervalHours: intervalHours,
                autonomousMaxRetries: maxRetries,
            },
        });

        // Autonomous dispatch cycles: ~18% of runs had an earlier dispatch that
        // failed (e.g. source extract not ready) and was retried within the window,
        // per autonomousMaxRetries. dispatchCount drives both the extra FAILED run
        // below and the dispatch audit trail in section 12.
        const dispatchCount = Math.random() < 0.18 ? 2 : 1;
        autoTaskMeta.push({ id: task.id, status: TaskStatus.COMPLETED, type: TaskType.SLA, createdAt, assignedTo: doer.id, reviewerId: reviewer.id, teamId: team.id, dispatchCount });

        // Create sequence (4 steps: 3 AGENT + 1 HUMAN REVIEW)
        const seq = await prisma.taskSequence.create({
            data: {
                orgId, taskId: task.id,
                title: `Autonomous Workflow – ${task.id.slice(0, 8)}`,
                status: TaskSequenceStatus.ACTIVE,
                createdAt,
                updatedAt: addHours(createdAt, 1),
            },
        });

        await prisma.task.update({ where: { id: task.id }, data: { sequenceId: seq.id } });

        const stepIds: string[] = [];
        for (let si = 0; si < AUTONOMOUS_STEP_SPEC.length; si++) {
            const s = AUTONOMOUS_STEP_SPEC[si];
            const ss = await prisma.taskSequenceStep.create({
                data: {
                    sequenceId: seq.id,
                    orderIndex: si,
                    title: s.title,
                    actorType: s.actorType,
                    actorRole: s.actorType === 'AGENT' ? AgentRole.DOER : null,
                    candidateKind: s.actorType === 'AGENT' ? ExecutionCandidateKind.AI_AGENT : null,
                    stepMode: s.stepMode,
                    status: 'PENDING',
                    createdAt,
                    updatedAt: addHours(createdAt, 1),
                },
            });
            stepIds.push(ss.id);
        }

        const persona = pick(synthPersonas.filter(p => p.role === AgentRole.DOER));

        // Prior FAILED dispatch cycle (when dispatchCount > 1): the scheduled run
        // fired at window-open, failed on the fetch step, and was retried one
        // intervalHours later. Gives the demo a realistic autonomous retry trail.
        let scheduledRunStart = addMinutes(windowOpenTime, randInt(15, 90));
        if (dispatchCount > 1) {
            const failEnd = addMinutes(scheduledRunStart, randInt(3, 12));
            const failRun = await prisma.taskRun.create({
                data: {
                    orgId, taskId: task.id, sequenceId: seq.id,
                    runKey: `synth-auto-run:${task.id}:c0`,
                    status: TaskRunStatus.FAILED,
                    triggeredBy: TaskRunTrigger.SCHEDULED,
                    startedAt: scheduledRunStart,
                    completedAt: failEnd,
                    createdAt: scheduledRunStart,
                    updatedAt: failEnd,
                },
            });
            const failSe = await prisma.taskRunStepExecution.create({
                data: {
                    runId: failRun.id,
                    sequenceStepId: stepIds[0],
                    status: TaskRunStepExecutionStatus.FAILED,
                    selectedMode: 'AGENT',
                    selectedCandidateKind: ExecutionCandidateKind.AI_AGENT,
                    startedAt: scheduledRunStart,
                    completedAt: failEnd,
                    outputSummary: 'Dispatch failed — source ledger extract not yet posted; retry scheduled.',
                    createdAt: scheduledRunStart,
                    updatedAt: failEnd,
                },
            });
            await createAgentSession({
                taskId: task.id, runId: failRun.id, stepExecId: failSe.id,
                sessionKey: `synth-auto-sess:${task.id}:c0:step0`,
                startedAt: scheduledRunStart, durationMinutes: Math.max(1, randInt(3, 12) - 1),
                turnPool: FETCH_TURNS, turnCount: 2,
                personaId: persona.id,
                sessionStatus: AgentSessionStatus.FAILED,
            });
            autoSessionCount++;
            // Successful retry picks up one interval later.
            scheduledRunStart = addHours(failEnd, intervalHours);
            if (scheduledRunStart > dueDate) scheduledRunStart = addMinutes(failEnd, 30);
        }

        // Successful run — a RETRY dispatch when a prior cycle failed, else the
        // first SCHEDULED dispatch.
        const runStartedAt = scheduledRunStart;
        const run = await prisma.taskRun.create({
            data: {
                orgId, taskId: task.id, sequenceId: seq.id,
                runKey: `synth-auto-run:${task.id}`,
                status: TaskRunStatus.COMPLETED,
                triggeredBy: dispatchCount > 1 ? TaskRunTrigger.RETRY : TaskRunTrigger.SCHEDULED,
                startedAt: runStartedAt,
                completedAt,
                createdAt: runStartedAt,
                updatedAt: completedAt,
            },
        });

        // 3 agent step executions — timed within the window, spaced by intervalHours
        let stepCursor = runStartedAt;

        for (let si = 0; si < AUTONOMOUS_STEP_SPEC.length; si++) {
            const s = AUTONOMOUS_STEP_SPEC[si];
            const stepStartedAt = stepCursor;
            const stepDuration  = si < 3 ? randInt(8, 25) : randInt(5, 15); // AGENT steps: 8-25 min; REVIEW: 5-15 min
            const stepCompletedAt = addMinutes(stepStartedAt, stepDuration);

            const se = await prisma.taskRunStepExecution.create({
                data: {
                    runId: run.id,
                    sequenceStepId: stepIds[si],
                    status: TaskRunStepExecutionStatus.COMPLETED,
                    selectedMode: s.actorType === 'AGENT' ? 'AGENT' : 'HUMAN',
                    selectedCandidateKind: s.actorType === 'AGENT' ? ExecutionCandidateKind.AI_AGENT : null,
                    selectedUserId: s.actorType !== 'AGENT' ? reviewer.id : null,
                    startedAt: stepStartedAt,
                    completedAt: stepCompletedAt,
                    outputSummary: `${s.title} completed successfully.`,
                    sipoc: {
                        supplier: { type: si === 0 ? 'erp_system' : 'previous_step', label: si === 0 ? 'ERP Ledger' : `Step ${si}` },
                        inputs: si === 0 ? ['ERP ledger extract', 'Prior period closing data'] : si === 1 ? ['Trial balance data', 'Reference dataset'] : si === 2 ? ['Validated data', 'Exception flags'] : ['Output pack', 'Exception schedule'],
                        outputs: si === 0 ? ['Raw ledger data', 'Sub-ledger extracts'] : si === 1 ? ['Validated dataset', 'Variance report'] : si === 2 ? ['Reconciliation pack', 'Exception log'] : ['Signed-off output', 'Archived records'],
                        customer: { type: si === AUTONOMOUS_STEP_SPEC.length - 1 ? 'client' : 'next_step', label: si === AUTONOMOUS_STEP_SPEC.length - 1 ? 'Client' : `Step ${si + 2}` },
                    },
                    createdAt: stepStartedAt,
                    updatedAt: stepCompletedAt,
                },
            });

            if (s.actorType === 'AGENT') {
                // Each autonomous agent step = one agent session (simulates a dispatch within the window)
                const sessionKey = `synth-auto-sess:${task.id}:step${si}`;
                const turnPool = si === 0 ? FETCH_TURNS : si === 1 ? VALIDATE_TURNS : GENERATE_TURNS;
                const completePool = [...turnPool.slice(0, 2), pick(COMPLETE_TURNS)];
                await createAgentSession({
                    taskId: task.id, runId: run.id, stepExecId: se.id,
                    sessionKey, startedAt: stepStartedAt, durationMinutes: stepDuration - 1,
                    turnPool: completePool, turnCount: 3,
                    personaId: persona.id,
                });
                autoSessionCount++;
                // next step starts after intervalHours (simulating autonomous retry spacing)
                stepCursor = addHours(stepCompletedAt, intervalHours);
                if (stepCursor > dueDate) stepCursor = addMinutes(stepCompletedAt, 30);
            } else {
                // REVIEW step: starts shortly after last agent step
                stepCursor = addHours(stepCompletedAt, 1);
            }
        }

        // Workflow conversation (autonomous setup chat)
        const chatMsgs = pick(AUTONOMOUS_CHATS).map((m, i) => ({
            ...m, id: `msg-auto-${task.id}-${i}`,
            timestamp: addMinutes(createdAt, i * 5).toISOString(),
        }));
        try {
            await prisma.workflowConversation.create({
                data: {
                    userId: doer.id, orgId, taskId: task.id,
                    messages: chatMsgs,
                    createdAt,
                    updatedAt: addMinutes(createdAt, chatMsgs.length * 5),
                },
            });
        } catch { /* skip duplicate */ }

        if (i % 25 === 24) process.stdout.write(`\r  ${i + 1}/${AUTO_COUNT} autonomous tasks`);
    }
    console.log(`\n  ✓ ${AUTO_COUNT} autonomous tasks · ${autoSessionCount} agent sessions`);

    // ── 6. create 2550 DEFAULT / SUPERVISED tasks ─────────────────────────────
    console.log('\n── Creating 2550 regular tasks ──');
    const REG_COUNT = 2550;
    const typeDistrib: [TaskType, number][] = [
        [TaskType.SLA,     1050],
        [TaskType.ADHOC,    840],
        [TaskType.PROJECT,  270],
        [TaskType.CALL,     120],
        [TaskType.MEETING,  120],
        [TaskType.TRAINING,  75],
        [TaskType.DOWNTIME,  75],
    ];
    const typePool: TaskType[] = typeDistrib.flatMap(([t, n]) => Array(n).fill(t));
    typePool.sort(() => Math.random() - 0.5);

    // Type-specific error/staleness rates: SLA is contractual repeat work (strict —
    // 1% error, 2% stale, and a 2% due-date miss applied below); ADHOC/PROJECT are
    // less repeatable one-off work (3% error, 2% stale); CALL/MEETING/TRAINING/DOWNTIME
    // are internal ops with no billable error/staleness concept, so left untouched.
    const indicesOfType = (t: TaskType) =>
        typePool.reduce<number[]>((acc, tt, i) => { if (tt === t) acc.push(i); return acc; }, []);
    const slaIdx = indicesOfType(TaskType.SLA);
    const adhocIdx = indicesOfType(TaskType.ADHOC);
    const projectIdx = indicesOfType(TaskType.PROJECT);

    const errorIndices = new Set([
        ...pickN(slaIdx,     Math.round(slaIdx.length * 0.01)),
        ...pickN(adhocIdx,   Math.round(adhocIdx.length * 0.03)),
        ...pickN(projectIdx, Math.round(projectIdx.length * 0.03)),
    ]);
    const staleIndices = new Set([
        ...pickN(slaIdx,     Math.round(slaIdx.length * 0.02)),
        ...pickN(adhocIdx,   Math.round(adhocIdx.length * 0.02)),
        ...pickN(projectIdx, Math.round(projectIdx.length * 0.02)),
    ]);

    const taskMeta: { id: string; status: TaskStatus; type: TaskType; createdAt: Date; assignedTo: string | null; reviewerId: string | null; teamId: string | null }[] = [];
    const taskIds: string[] = [];

    const BATCH = 50;
    for (let b = 0; b < REG_COUNT / BATCH; b++) {
        const rows = [];
        for (let i = 0; i < BATCH; i++) {
            const idx = b * BATCH + i;
            const type = typePool[idx];
            const createdAt = randDate(RANGE_START, RANGE_END);
            let { status, queueState } = statusForAge(createdAt);
            // Stale is a lifecycle flag (staleAt/staleById/staleReason), only coherent on
            // work that hasn't resolved yet. statusForAge() draws status independently, and
            // only ~2.5% of tasks land non-terminal — so filtering stale-candidates against
            // that draw (instead of driving it) made the 2% target nearly never land. Force
            // ON_HOLD for tasks selected as stale so the rate is actually honored.
            const isStale = staleIndices.has(idx);
            if (isStale) {
                status = TaskStatus.ON_HOLD;
                queueState = TaskQueueState.ON_HOLD;
            }
            const isError = errorIndices.has(idx) && status === TaskStatus.COMPLETED;
            const doer    = pick(allDoers);
            const reviewer = pick(allReviewers);
            const team    = pick(teams);
            const priority = pick([Priority.LOW, Priority.MEDIUM, Priority.MEDIUM, Priority.HIGH, Priority.CRITICAL]);

            const dueDays = randInt(2, 14);
            const dueDate = addDays(createdAt, dueDays);

            let completedAt: Date | null = null;
            if (status === TaskStatus.COMPLETED) {
                // SLA is the contractual-cadence type — held to a strict 2% due-date miss
                // (98% on time). Other types keep the original ~99.2% baseline (not specified).
                const missRate = type === TaskType.SLA ? 0.02 : 0.008;
                const onTime = Math.random() >= missRate;
                const fraction = onTime ? randFloat(0.30, 0.87) : randFloat(1.01, 1.10);
                completedAt = addDays(createdAt, dueDays * fraction);
            }

            const staleAt = isStale ? addDays(createdAt, randInt(5, 20)) : null;
            const staleReason = isStale ? pick(STALE_REASONS) : null;

            const titleList = TASK_TITLES[type];
            const monthTag = createdAt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
            // Client-facing work types get a named entity anchor; internal ops types
            // (CALL/MEETING/TRAINING/DOWNTIME) stay generic — no client attached to those.
            const isClientFacing = type === TaskType.SLA || type === TaskType.ADHOC || type === TaskType.PROJECT;
            const title = isClientFacing
                ? `${pick(titleList)} – ${pick(CLIENT_ENTITIES)} – ${monthTag}`
                : `${pick(titleList)} – ${monthTag}`;

            const hasRating = completedAt && Math.random() < 0.73;
            const ratingRoll = Math.random();
            const clientRating = hasRating ? (ratingRoll < 0.65 ? 5 : ratingRoll < 0.90 ? 4 : 3) : null;

            const pickedUpAt = status !== TaskStatus.PENDING ? addHours(createdAt, randInt(1, 8)) : null;
            // Ideal start (windowStartAt): for manual/supervised work, inputs are ready a
            // longer queue-wait before pickup (4–48h) → higher queue aging than autonomous.
            const windowStartAt = pickedUpAt ? addHours(pickedUpAt, -randInt(4, 48)) : createdAt;

            rows.push({
                row: {
                    orgId, projectId,
                    teamId: team.id,
                    assignedTo: doer.id,
                    reviewerId: reviewer.id,
                    createdById: adminUser.id,
                    title,
                    type,
                    status,
                    queueState,
                    priority,
                    standardQty: randInt(1, 10),
                    standardTime: randInt(30, 480),
                    dueDate,
                    scheduledDate: createdAt,
                    createdAt,
                    updatedAt: completedAt ?? addHours(createdAt, randInt(1, 72)),
                    completedAt,
                    actualQty: completedAt ? randInt(1, 10) : null,
                    actualHours: completedAt ? randFloat(20, 420) : null,  // minutes — matches standardTime unit (30-480 min)
                    errorType: isError ? (Math.random() < 0.90 ? ErrorType.SELF_CORRECTION : ErrorType.CLIENT_REPORTED) : null,
                    errorQty: isError ? 1 : null,
                    clientRating,
                    clientRatedAt: hasRating && completedAt ? addHours(completedAt, randInt(2, 48)) : null,
                    pickedUpAt,
                    windowStartAt,
                    pickedUpById: status !== TaskStatus.PENDING ? doer.id : null,
                    staleAt,
                    staleById: isStale ? adminUser.id : null,
                    staleReason,
                    // Regular tasks are never AUTONOMOUS — autonomous mode is reserved for the 450 dedicated tasks
                    agentAuthorityMode: pick(['DEFAULT', 'DEFAULT', 'DEFAULT', 'SUPERVISED']),
                },
                idx, type, status, createdAt,
                doerId: doer.id, reviewerId: reviewer.id, teamId: team.id,
            });
        }

        const created = await Promise.all(rows.map(({ row }) => prisma.task.create({ data: row })));
        for (let i = 0; i < created.length; i++) {
            const t = created[i];
            const { type, status, createdAt, doerId, reviewerId, teamId } = rows[i];
            taskIds.push(t.id);
            taskMeta.push({ id: t.id, status, type, createdAt, assignedTo: doerId, reviewerId, teamId });
        }

        process.stdout.write(`\r  ${taskIds.length}/${REG_COUNT} tasks`);
    }
    console.log(`\n  ✓ ${taskIds.length} regular tasks`);

    // ── 7. sequences + steps for ALL regular tasks ────────────────────────────
    console.log('\n── Creating sequences + steps for regular tasks ──');
    const sequenceMap = new Map<string, { seqId: string; stepIds: string[]; stepSpecs: (typeof HUMAN_STEP_SPECS)[number] }>();

    for (const tm of taskMeta) {
        const steps = pick(HUMAN_STEP_SPECS);
        const seqStatus = tm.status === TaskStatus.COMPLETED ? TaskSequenceStatus.ACTIVE : TaskSequenceStatus.PUBLISHED;

        const seq = await prisma.taskSequence.create({
            data: {
                orgId, taskId: tm.id,
                title: `Workflow – ${tm.id.slice(0, 8)}`,
                status: seqStatus,
                createdAt: tm.createdAt,
                updatedAt: addHours(tm.createdAt, 1),
            },
        });

        await prisma.task.update({ where: { id: tm.id }, data: { sequenceId: seq.id } });

        const seqStepIds: string[] = [];
        for (let si = 0; si < steps.length; si++) {
            const s = steps[si];
            const ss = await prisma.taskSequenceStep.create({
                data: {
                    sequenceId: seq.id,
                    orderIndex: si,
                    title: s.title,
                    actorType: s.actorType,
                    actorRole: s.actorType === 'AGENT' ? AgentRole.DOER : null,
                    candidateKind: s.actorType === 'AGENT' ? ExecutionCandidateKind.AI_AGENT : null,
                    stepMode: s.stepMode,
                    status: 'PENDING',
                    createdAt: tm.createdAt,
                    updatedAt: addHours(tm.createdAt, 1),
                },
            });
            seqStepIds.push(ss.id);
        }

        sequenceMap.set(tm.id, { seqId: seq.id, stepIds: seqStepIds, stepSpecs: steps });
    }
    console.log(`  ✓ ${sequenceMap.size} sequences with steps`);

    // ── 8. task runs + step execs + agent sessions for COMPLETED regular tasks ─
    console.log('\n── Creating task runs + step executions + agent sessions ──');
    const completedTasks = taskMeta.filter(t => t.status === TaskStatus.COMPLETED);
    let runCount = 0;
    let stepExecCount = 0;
    let sessionCount = 0;

    for (const tm of completedTasks) {
        const meta = sequenceMap.get(tm.id);
        if (!meta) continue;

        const runStartedAt = addHours(tm.createdAt, randFloat(0.5, 2));
        const run = await prisma.taskRun.create({
            data: {
                orgId, taskId: tm.id, sequenceId: meta.seqId,
                runKey: `synth-run:${tm.id}`,
                status: TaskRunStatus.COMPLETED,
                triggeredBy: TaskRunTrigger.MANUAL,
                startedAt: runStartedAt,
                completedAt: addHours(runStartedAt, randInt(2, 20)),
                createdAt: runStartedAt,
                updatedAt: addHours(runStartedAt, randInt(2, 20)),
            },
        });
        runCount++;

        const persona = pick(synthPersonas.filter(p => p.role === AgentRole.DOER));

        for (let si = 0; si < meta.stepIds.length; si++) {
            const stepSpec = meta.stepSpecs[si];
            const stepId   = meta.stepIds[si];
            const startedAt = addHours(runStartedAt, si * randFloat(0.5, 1.5));
            const durationMin = randInt(10, 45);
            const stepCompletedAt = addMinutes(startedAt, durationMin);

            const se = await prisma.taskRunStepExecution.create({
                data: {
                    runId: run.id,
                    sequenceStepId: stepId,
                    status: TaskRunStepExecutionStatus.COMPLETED,
                    selectedMode: stepSpec.actorType === 'AGENT' ? 'AGENT' : 'HUMAN',
                    selectedUserId: stepSpec.actorType !== 'AGENT' ? (tm.assignedTo ?? null) : null,
                    selectedCandidateKind: stepSpec.actorType === 'AGENT' ? ExecutionCandidateKind.AI_AGENT : null,
                    startedAt, completedAt: stepCompletedAt,
                    outputSummary: `${stepSpec.title} completed successfully.`,
                    sipoc: {
                        supplier: { type: si === 0 ? 'assignee' : 'previous_step', label: si === 0 ? 'Assignee' : `Step ${si}` },
                        inputs: ['Source document', 'Prior period data'],
                        outputs: ['Validated output', 'Completion note'],
                        customer: { type: si === meta.stepIds.length - 1 ? 'reviewer' : 'next_step', label: si === meta.stepIds.length - 1 ? 'Reviewer' : `Step ${si + 2}` },
                    },
                    createdAt: startedAt, updatedAt: stepCompletedAt,
                },
            });
            stepExecCount++;

            if (stepSpec.actorType === 'AGENT') {
                const sessionKey = `synth-sess:${tm.id}:step${si}`;
                await createAgentSession({
                    taskId: tm.id, runId: run.id, stepExecId: se.id,
                    sessionKey, startedAt, durationMinutes: durationMin - 2,
                    turnPool: REGULAR_AGENT_TURNS, turnCount: randInt(2, 4),
                    personaId: persona.id,
                });
                sessionCount++;
            }
        }
    }

    // ── 8b. partial runs for PENDING_REVIEW and ON_HOLD tasks ─────────────────
    // These statuses were previously left with a sequence + steps but no run at
    // all, so their steps never rendered as executed. A PENDING_REVIEW task has
    // every execution step done and is parked on its final REVIEW/APPROVAL step
    // (ACTIVE); an ON_HOLD task paused partway (a random prefix COMPLETED, the
    // current step ACTIVE, the rest PENDING). Completed agent steps get a full
    // agent session — the LENS agent logs for in-flight, supervised work.
    // (statusForAge never emits IN_PROGRESS by design — the watchdog would flag
    // it stale — so there is no IN_PROGRESS branch here.)
    const partialTasks = taskMeta.filter(t =>
        t.status === TaskStatus.PENDING_REVIEW || t.status === TaskStatus.ON_HOLD,
    );
    for (const tm of partialTasks) {
        const meta = sequenceMap.get(tm.id);
        if (!meta || meta.stepIds.length === 0) continue;
        const stepCount = meta.stepIds.length;

        // doneCount = steps fully completed before the task parked.
        const doneCount = tm.status === TaskStatus.PENDING_REVIEW
            ? stepCount - 1                      // parked on the final review/approval step
            : randInt(1, Math.max(1, stepCount - 1)); // ON_HOLD: paused mid-flight

        const runStartedAt = addHours(tm.createdAt, randFloat(0.5, 4));
        const run = await prisma.taskRun.create({
            data: {
                orgId, taskId: tm.id, sequenceId: meta.seqId,
                runKey: `synth-run-partial:${tm.id}`,
                status: TaskRunStatus.RUNNING,
                triggeredBy: TaskRunTrigger.MANUAL,
                startedAt: runStartedAt,
                createdAt: runStartedAt,
                updatedAt: addHours(runStartedAt, randInt(1, 12)),
            },
        });
        runCount++;

        const persona = pick(synthPersonas.filter(p => p.role === AgentRole.DOER));
        for (let si = 0; si < stepCount; si++) {
            const stepSpec = meta.stepSpecs[si];
            const stepId   = meta.stepIds[si];
            const stepDone  = si < doneCount;
            const isCurrent = si === doneCount;
            const startedAt = addHours(runStartedAt, si * randFloat(0.5, 1.5));
            const durationMin = randInt(10, 45);
            const status = stepDone
                ? TaskRunStepExecutionStatus.COMPLETED
                : isCurrent
                    ? TaskRunStepExecutionStatus.ACTIVE
                    : TaskRunStepExecutionStatus.PENDING;
            const completedAt = stepDone ? addMinutes(startedAt, durationMin) : null;

            const se = await prisma.taskRunStepExecution.create({
                data: {
                    runId: run.id,
                    sequenceStepId: stepId,
                    status,
                    selectedMode: stepSpec.actorType === 'AGENT' ? 'AGENT' : 'HUMAN',
                    selectedUserId: stepSpec.actorType !== 'AGENT' ? (tm.assignedTo ?? null) : null,
                    selectedCandidateKind: stepSpec.actorType === 'AGENT' ? ExecutionCandidateKind.AI_AGENT : null,
                    startedAt: stepDone || isCurrent ? startedAt : null,
                    completedAt,
                    outputSummary: stepDone ? `${stepSpec.title} completed successfully.` : null,
                    sipoc: {
                        supplier: { type: si === 0 ? 'assignee' : 'previous_step', label: si === 0 ? 'Assignee' : `Step ${si}` },
                        inputs: ['Source document', 'Prior period data'],
                        outputs: ['Validated output', 'Completion note'],
                        customer: { type: si === stepCount - 1 ? 'reviewer' : 'next_step', label: si === stepCount - 1 ? 'Reviewer' : `Step ${si + 2}` },
                    },
                    createdAt: startedAt, updatedAt: completedAt ?? startedAt,
                },
            });
            stepExecCount++;

            // Agent session only for agent steps that actually completed — keeps
            // the session's COMPLETED status consistent with the step outcome.
            if (stepSpec.actorType === 'AGENT' && stepDone) {
                await createAgentSession({
                    taskId: tm.id, runId: run.id, stepExecId: se.id,
                    sessionKey: `synth-sess-partial:${tm.id}:step${si}`,
                    startedAt, durationMinutes: durationMin - 2,
                    turnPool: REGULAR_AGENT_TURNS, turnCount: randInt(2, 4),
                    personaId: persona.id,
                });
                sessionCount++;
            }
        }
    }

    console.log(`  ✓ ${runCount} runs · ${stepExecCount} step executions · ${sessionCount} agent sessions`);

    // ── 9. time logs ─────────────────────────────────────────────────────────
    console.log('\n── Creating time logs ──');
    let timeLogCount = 0;
    const allCompletedMeta = [...autoTaskMeta, ...completedTasks];
    for (const tm of allCompletedMeta) {
        const entries = randInt(1, 3);
        for (let e = 0; e < entries; e++) {
            const notes = e === 0
                ? pick(['Initial execution — data gathered and validated', 'Source documents collected and reviewed', 'ERP extract fetched and cross-referenced'])
                : pick(['Continued work — validation complete', 'Output prepared and submitted for review', 'Final checks and delivery']);
            await prisma.timeLog.create({
                data: {
                    taskId: tm.id,
                    userId: tm.assignedTo ?? pick(allDoers).id,
                    logDate: addDays(tm.createdAt, e),
                    hoursLogged: randFloat(0.5, 4),
                    notes,
                },
            });
            timeLogCount++;
        }
    }
    console.log(`  ✓ ${timeLogCount} time logs`);

    // ── 10. task feedback ─────────────────────────────────────────────────────
    console.log('\n── Creating feedback entries ──');
    let feedbackCount = 0;
    const allTaskMeta = [...autoTaskMeta, ...taskMeta];
    const feedbackCandidates = allTaskMeta.filter(t =>
        [TaskStatus.COMPLETED, TaskStatus.PENDING_REVIEW, TaskStatus.ON_HOLD].includes(t.status)
    );
    for (const tm of feedbackCandidates) {
        if (Math.random() > 0.55) continue; // ~55% have feedback
        const authorId = Math.random() > 0.5 ? (tm.reviewerId ?? pick(allReviewers).id) : (tm.assignedTo ?? pick(allDoers).id);
        await prisma.taskFeedback.create({
            data: {
                taskId: tm.id, orgId, authorId,
                message: pick(FEEDBACK_POOL),
                createdAt: addHours(tm.createdAt, randInt(4, 48)),
                updatedAt: addHours(tm.createdAt, randInt(4, 48)),
            },
        });
        feedbackCount++;
    }
    console.log(`  ✓ ${feedbackCount} feedback entries`);

    // ── 11. workflow conversations for ALL tasks ───────────────────────────────
    console.log('\n── Creating workflow conversations ──');
    let chatCount = 0;
    for (const tm of allTaskMeta) {
        const userId = tm.assignedTo ?? pick(allDoers).id;
        const isAuto = autoTaskMeta.some(a => a.id === tm.id);
        const chatTemplate = isAuto ? pick(AUTONOMOUS_CHATS) : pick(REGULAR_CHATS);
        const msgs = chatTemplate.map((m, i) => ({
            ...m, id: `msg-${tm.id}-${i}`,
            timestamp: addMinutes(tm.createdAt, i * 4).toISOString(),
        }));
        try {
            await prisma.workflowConversation.create({
                data: {
                    userId, orgId, taskId: tm.id,
                    messages: msgs,
                    createdAt: tm.createdAt,
                    updatedAt: addMinutes(tm.createdAt, msgs.length * 4),
                },
            });
            chatCount++;
        } catch { /* skip duplicate userId+taskId */ }
    }
    console.log(`  ✓ ${chatCount} workflow conversations`);

    // ── 12. audit logs ────────────────────────────────────────────────────────
    console.log('\n── Creating audit logs ──');
    const auditBatch: Parameters<typeof prisma.auditLog.create>[0]['data'][] = [];
    for (const tm of allTaskMeta) {
        const userId = tm.assignedTo ?? adminUser.id;
        const isAuto = autoTaskMeta.some(a => a.id === tm.id);

        auditBatch.push({
            userId, action: 'TASK_CREATED', entityType: 'Task', entityId: tm.id,
            newValue: { status: tm.status, type: tm.type } as any,
            timestamp: tm.createdAt,
        });

        if (isAuto) {
            // Autonomous tasks: log when the window opened + each dispatch cycle.
            const autoMeta = autoTaskMeta.find(a => a.id === tm.id);
            const autoTask = await prisma.task.findUnique({ where: { id: tm.id }, select: { autonomousWindowOffsetHours: true, autonomousIntervalHours: true, dueDate: true } });
            if (autoTask?.dueDate && autoTask.autonomousWindowOffsetHours) {
                const windowOpen = addHours(autoTask.dueDate, -autoTask.autonomousWindowOffsetHours);
                const interval = autoTask.autonomousIntervalHours ?? 6;
                const dispatches = autoMeta?.dispatchCount ?? 1;
                auditBatch.push({
                    userId, action: 'AUTONOMOUS_WINDOW_OPENED', entityType: 'Task', entityId: tm.id,
                    newValue: { windowOpenedAt: windowOpen.toISOString(), agentAuthorityMode: 'AUTONOMOUS' } as any,
                    timestamp: windowOpen,
                });
                // One dispatch entry per cycle; earlier cycles are FAILED retries.
                for (let dn = 1; dn <= dispatches; dn++) {
                    const failed = dn < dispatches;
                    const at = addHours(windowOpen, 0.5 + (dn - 1) * interval);
                    auditBatch.push({
                        userId,
                        action: failed ? 'AUTONOMOUS_DISPATCH_FAILED' : 'AUTONOMOUS_AGENT_DISPATCHED',
                        entityType: 'Task', entityId: tm.id,
                        newValue: { dispatchNo: dn, agentPersona: 'Aria', outcome: failed ? 'failed' : 'completed' } as any,
                        timestamp: at,
                    });
                }
            }
        }

        if (tm.status === TaskStatus.COMPLETED) {
            auditBatch.push({
                userId, action: 'TASK_COMPLETED', entityType: 'Task', entityId: tm.id,
                oldValue: { status: 'IN_PROGRESS' } as any,
                newValue: { status: 'COMPLETED' } as any,
                timestamp: addHours(tm.createdAt, randInt(2, 48)),
            });
        }
    }
    await prisma.auditLog.createMany({ data: auditBatch as any[], skipDuplicates: true });
    console.log(`  ✓ ${auditBatch.length} audit log entries`);

    // ── 13. DLT audit anchors (weekly batches) ────────────────────────────────
    // Real anchors, not fabricated placeholders: each call runs the actual
    // AuditAnchoringService against logs timestamped at or before that week's
    // cutoff, so merkleLeaf/anchoredAt/startId/endId all trace back to real
    // AuditLog rows and re-verify correctly (AuditAnchoringService.verifyLog).
    console.log('\n── Creating DLT audit anchors ──');
    let anchorCount = 0;
    const anchorDates: Date[] = [];
    let d = addDays(RANGE_START, 7);
    while (d <= NOW) {
        anchorDates.push(new Date(d));
        d = addDays(d, 7);
    }

    for (const anchorAt of anchorDates) {
        const anchor = await AuditAnchoringService.anchorDailyLogs(orgId, anchorAt);
        if (anchor) anchorCount++;
    }
    console.log(`  ✓ ${anchorCount} DLT audit anchors`);

    // ── 14. lixedin outbox status ─────────────────────────────────────────────
    await ensureLixedinSeedReadiness({ publisherName: org.name, drainOutbox: true });
    const pendingOutbox = await prisma.lixedinPublicationOutbox.count({ where: { status: 'PENDING' } });

    // ── summary ───────────────────────────────────────────────────────────────
    const totalTasks = AUTO_COUNT + REG_COUNT;
    const totalCompleted = autoTaskMeta.length + completedTasks.length;
    console.log('\n✅ Synthetic data complete');
    console.log('─────────────────────────────────────────────────────────');
    console.log(`Staff users:                 ${staffUsers.length}`);
    console.log(`Teams (clusters):            ${teams.length}`);
    console.log(`Agent personas:              ${synthPersonas.length}`);
    console.log(`Tasks total:                 ${totalTasks}`);
    console.log(`  Autonomous (all completed): ${AUTO_COUNT}`);
    console.log(`  Regular:                   ${REG_COUNT}`);
    console.log(`  Completed overall:         ${totalCompleted}`);
    console.log(`  SLA:                       ${autoTaskMeta.length + taskMeta.filter(t => t.type === 'SLA').length}`);
    console.log(`Task runs:                   ${runCount}`);
    console.log(`Step executions:             ${stepExecCount}`);
    console.log(`Agent sessions:              ${autoSessionCount + sessionCount}`);
    console.log(`Time logs:                   ${timeLogCount}`);
    console.log(`Feedback entries:            ${feedbackCount}`);
    console.log(`Workflow conversations:      ${chatCount}`);
    console.log(`Audit log entries:           ${auditBatch.length}`);
    console.log(`DLT anchors:                 ${anchorCount}`);
    console.log(`Lixedin outbox (pending):    ${pendingOutbox}`);
}

// Explicit exit on both paths — see seed-risk-demo.ts for why: importing the
// real service layer here pulls in handles that never fully drain on their own.
main()
    .then(async () => { await prisma.$disconnect(); process.exit(0); })
    .catch(async (e) => { console.error(e); await prisma.$disconnect().catch(() => {}); process.exit(1); });
