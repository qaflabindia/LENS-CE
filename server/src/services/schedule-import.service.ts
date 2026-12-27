import * as XLSX from 'xlsx';
import prisma from '../lib/prisma.js';
import { SchedulerService } from './scheduler.service.js';
import { AppError } from '../lib/app-error.js';

const VALID_TYPES    = ['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME'] as const;
const VALID_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const DUE_TIME_RE    = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_ROWS       = 500;

type TaskType = typeof VALID_TYPES[number];
type Priority = typeof VALID_PRIORITIES[number];

export interface ScheduleImportRowResult {
    row: number;
    title: string;
    status: 'created' | 'failed';
    taskCount?: number;
    warning?: string;
    error?: string;
}

export interface ScheduleImportSummary {
    created: number;
    failed: number;
    totalTasksProvisioned: number;
    results: ScheduleImportRowResult[];
}

function str(val: unknown): string {
    return String(val ?? '').replace(/\s+/g, ' ').trim();
}

function isBlankRow(r: Record<string, unknown>): boolean {
    return Object.values(r).every((v) => str(v) === '');
}

function readWorkbook(buffer: Buffer): XLSX.WorkBook {
    try {
        return XLSX.read(buffer, { type: 'buffer', cellDates: true });
    } catch {
        throw new AppError('Could not parse the uploaded file. Make sure it is a valid .xlsx or .xls workbook.', 422);
    }
}

function getFirstSheet(workbook: XLSX.WorkBook): XLSX.WorkSheet {
    if (!workbook.SheetNames.length) {
        throw new AppError('The workbook contains no sheets.', 422);
    }
    return workbook.Sheets[workbook.SheetNames[0]];
}

// Parses a date cell safely — returns ISO string or an error message (never throws)
function parseDateCell(raw: unknown, fieldName: string): { iso: string } | { error: string } {
    if (!raw && raw !== 0) {
        return { error: `${fieldName} is missing` };
    }
    try {
        const d = raw instanceof Date ? raw : new Date(str(raw));
        if (isNaN(d.getTime())) {
            return { error: `${fieldName} "${str(raw)}" is not a recognisable date — use YYYY-MM-DD` };
        }
        d.setUTCHours(0, 0, 0, 0);
        return { iso: d.toISOString() };
    } catch {
        return { error: `${fieldName} "${str(raw)}" could not be parsed as a date` };
    }
}

function toPositiveInt(val: unknown, fieldName: string): { value: number } | { error: string } {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 1) {
        return { error: `${fieldName} must be a whole number >= 1 (got "${val}")` };
    }
    const int = Math.trunc(n);
    if (int !== n) {
        return { error: `${fieldName} must be a whole number, not a decimal (got ${n})` };
    }
    return { value: int };
}

export class ScheduleImportService {
    static async importSchedulesFromBuffer(
        orgId: string,
        createdById: string,
        buffer: Buffer,
    ): Promise<ScheduleImportSummary> {
        const workbook = readWorkbook(buffer);
        const sheet = getFirstSheet(workbook);
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

        const dataRows = rawRows.filter((r) => !isBlankRow(r));

        if (dataRows.length === 0) {
            throw new AppError('The sheet has no data rows. Add at least one schedule row below the header.', 422);
        }
        if (dataRows.length > MAX_ROWS) {
            throw new AppError(`Batch limit is ${MAX_ROWS} rows. This file has ${dataRows.length} data rows — split it into smaller files.`, 422);
        }

        // Pre-load all projects and active users for the org once
        const [projects, users] = await Promise.all([
            prisma.project.findMany({ where: { orgId, isActive: true }, select: { id: true, name: true } }),
            prisma.user.findMany({ where: { orgId, isActive: true }, select: { id: true, email: true } }),
        ]);

        const projectMap = new Map(projects.map((p) => [p.name.toLowerCase(), p.id]));
        const userMap    = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));

        const results: ScheduleImportRowResult[] = [];
        let totalTasksProvisioned = 0;

        for (let i = 0; i < dataRows.length; i++) {
            const r = dataRows[i];
            const rowNum = i + 2;

            const title       = str(r['title']       ?? r['Title']);
            const projectName = str(r['projectName'] ?? r['Project Name'] ?? r['Project']);
            const type        = str(r['type']        ?? r['Type']).toUpperCase();
            const priority    = str(r['priority']    ?? r['Priority']).toUpperCase();
            const frequency   = str(r['frequency']   ?? r['Frequency']);
            const dueTime     = str(r['dueTime']     ?? r['Due Time']) || undefined;
            const assigneeEmail = str(r['assigneeEmail'] ?? r['Assignee Email'] ?? r['Assignee']) || undefined;
            const description = str(r['description'] ?? r['Description']) || undefined;
            const narration   = str(r['narration']   ?? r['Narration'])   || undefined;

            // --- Parse dates per-row (never throws — returns error string on bad input) ---
            const startResult = parseDateCell(r['startDate'] ?? r['Start Date'] ?? r['start_date'], 'startDate');
            const endResult   = parseDateCell(r['endDate']   ?? r['End Date']   ?? r['end_date'],   'endDate');

            // --- Parse integers per-row ---
            const qtyResult  = toPositiveInt(r['standardQty']  ?? r['Standard Qty']  ?? r['Qty'],  'standardQty');
            const timeResult = toPositiveInt(r['standardTime'] ?? r['Standard Time'] ?? r['Time'], 'standardTime');

            // --- Collect all field-level errors before continuing ---
            const errors: string[] = [];

            if (!title || title.length < 3) errors.push('title is required and must be at least 3 characters');
            if (!projectName)               errors.push('projectName is required');
            if (!VALID_TYPES.includes(type as TaskType))
                errors.push(`Invalid type "${type}" — must be one of: ${VALID_TYPES.join(', ')}`);
            if (!VALID_PRIORITIES.includes(priority as Priority))
                errors.push(`Invalid priority "${priority}" — must be one of: ${VALID_PRIORITIES.join(', ')}`);
            if (!frequency)
                errors.push('frequency is required (e.g. m+1, w2, q+1, y+1)');
            if ('error' in startResult) errors.push(startResult.error);
            if ('error' in endResult)   errors.push(endResult.error);
            if ('error' in qtyResult)   errors.push(qtyResult.error);
            if ('error' in timeResult)  errors.push(timeResult.error);
            if (dueTime && !DUE_TIME_RE.test(dueTime))
                errors.push(`dueTime "${dueTime}" must be in HH:mm format (e.g. 17:30)`);

            if (errors.length > 0) {
                results.push({ row: rowNum, title: title || '(missing)', status: 'failed', error: errors.join(' | ') });
                continue;
            }

            // Safe to unwrap after error checks
            const startIso = (startResult as { iso: string }).iso;
            const endIso   = (endResult   as { iso: string }).iso;

            if (endIso <= startIso) {
                results.push({ row: rowNum, title, status: 'failed', error: `endDate must be after startDate (got start=${startIso.slice(0,10)}, end=${endIso.slice(0,10)})` });
                continue;
            }

            // --- Resolve project (must exist) ---
            const projectId = projectMap.get(projectName.toLowerCase());
            if (!projectId) {
                results.push({ row: rowNum, title, status: 'failed', error: `Project "${projectName}" not found in this organisation` });
                continue;
            }

            // --- Resolve optional assignee (silently skip if not found, surface as warning) ---
            let assignedTo: string | undefined;
            let warning: string | undefined;
            if (assigneeEmail) {
                assignedTo = userMap.get(assigneeEmail.toLowerCase());
                if (!assignedTo) {
                    warning = `Assignee "${assigneeEmail}" not found — schedule created without assignee`;
                }
            }

            try {
                const { taskCount } = await SchedulerService.createSchedule({
                    orgId,
                    createdById,
                    projectId,
                    title,
                    description,
                    narration,
                    type:         type as TaskType,
                    priority:     priority as Priority,
                    standardQty:  (qtyResult  as { value: number }).value,
                    standardTime: (timeResult as { value: number }).value,
                    frequency,
                    startDate:    startIso,
                    endDate:      endIso,
                    assignedTo,
                    dueTime:      dueTime ?? null,
                });

                totalTasksProvisioned += taskCount;
                results.push({ row: rowNum, title, status: 'created', taskCount, warning });
            } catch (err: any) {
                results.push({ row: rowNum, title, status: 'failed', error: err.message ?? 'Unknown error' });
            }
        }

        return {
            created:               results.filter((r) => r.status === 'created').length,
            failed:                results.filter((r) => r.status === 'failed').length,
            totalTasksProvisioned,
            results,
        };
    }
}
