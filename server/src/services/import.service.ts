import * as XLSX from 'xlsx';
import prisma from '../lib/prisma.js';
import { UserService } from './user.service.js';
import { VerificationService } from './verification.service.js';
import { AppError } from '../lib/app-error.js';

const VALID_ROLES = ['DOER', 'REVIEWER', 'CLIENT', 'ADMIN'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// E.164-ish: optional +, 7–15 digits, spaces/dashes/dots/parens allowed
const PHONE_RE = /^\+?[\d\s\-().]{7,20}$/;
const MAX_ROWS = 500;

export interface ImportRowResult {
    row: number;
    email: string;
    status: 'created' | 'skipped' | 'failed';
    teamName?: string;
    teamCreated?: boolean;
    error?: string;
}

export interface ImportSummary {
    created: number;
    skipped: number;
    failed: number;
    teamsCreated: number;
    results: ImportRowResult[];
}

function str(val: unknown): string {
    // Collapse unicode whitespace and trim
    return String(val ?? '').replace(/\s+/g, ' ').trim();
}

function isBlankRow(r: Record<string, unknown>): boolean {
    return Object.values(r).every((v) => str(v) === '');
}

function readWorkbook(buffer: Buffer): XLSX.WorkBook {
    try {
        return XLSX.read(buffer, { type: 'buffer' });
    } catch {
        // Buffer parse failed — try as a plain-text CSV
        try {
            return XLSX.read(buffer.toString('utf-8'), { type: 'string' });
        } catch {
            throw new AppError('Could not parse the uploaded file. Make sure it is a valid .xlsx, .xls, or .csv file.', 422);
        }
    }
}

function getFirstSheet(workbook: XLSX.WorkBook): XLSX.WorkSheet {
    if (!workbook.SheetNames.length) {
        throw new AppError('The workbook contains no sheets.', 422);
    }
    return workbook.Sheets[workbook.SheetNames[0]];
}

function generatePassword(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
    return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export class ImportService {
    static async importUsersFromBuffer(
        orgId: string,
        buffer: Buffer,
    ): Promise<ImportSummary> {
        const workbook = readWorkbook(buffer);
        const sheet = getFirstSheet(workbook);
        const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

        // Filter blank trailing rows Excel always appends
        const dataRows = rawRows.filter((r) => !isBlankRow(r));

        if (dataRows.length === 0) {
            throw new AppError('The sheet has no data rows. Add at least one user row below the header.', 422);
        }
        if (dataRows.length > MAX_ROWS) {
            throw new AppError(`Batch limit is ${MAX_ROWS} rows. This file has ${dataRows.length} data rows — split it into smaller files.`, 422);
        }

        // Build team name → id cache for the org
        const teamCache = new Map<string, string>();
        const newTeamNames = new Set<string>();

        const existingTeams = await prisma.team.findMany({
            where: { orgId },
            select: { id: true, name: true },
        });
        for (const t of existingTeams) {
            teamCache.set(t.name.toLowerCase(), t.id);
        }

        // Create any new teams upfront (deduplicated)
        const uniqueNewTeams = [
            ...new Set(
                dataRows
                    .map((r) => str(r['teamName'] ?? r['Team Name'] ?? r['Team']) || null)
                    .filter((n): n is string => !!n && !teamCache.has(n.toLowerCase())),
            ),
        ];
        for (const name of uniqueNewTeams) {
            const team = await prisma.team.create({ data: { name, orgId } });
            teamCache.set(name.toLowerCase(), team.id);
            newTeamNames.add(name.toLowerCase());
        }

        const results: ImportRowResult[] = [];

        for (let i = 0; i < dataRows.length; i++) {
            const r = dataRows[i];
            const rowNum = i + 2; // 1-based + header row

            const firstName = str(r['firstName'] ?? r['First Name']);
            const lastName  = str(r['lastName']  ?? r['Last Name']);
            const email     = str(r['email']     ?? r['Email']).toLowerCase();
            const role      = str(r['role']      ?? r['Role']).toUpperCase();
            const teamName  = str(r['teamName']  ?? r['Team Name'] ?? r['Team']) || undefined;

            const isReviewerRaw = str(r['isReviewer'] ?? r['Is Reviewer']).toLowerCase();
            const isReviewer = isReviewerRaw === 'true' || isReviewerRaw === 'yes' || isReviewerRaw === '1';
            const password = str(r['password'] ?? r['Password']) || undefined;
            const phone = str(r['phone'] ?? r['Phone'] ?? r['Mobile'] ?? r['Mobile Number'] ?? r['Phone Number'] ?? r['mobileNumber'] ?? r['phoneNumber'] ?? r['Contact Number'] ?? r['contactNumber'] ?? r['Contact']) || undefined;

            // --- Field validation ---
            if (!firstName || !lastName || !email || !role) {
                results.push({ row: rowNum, email: email || '(missing)', status: 'failed', error: 'Missing required field(s): firstName, lastName, email, role' });
                continue;
            }
            if (!EMAIL_RE.test(email)) {
                results.push({ row: rowNum, email, status: 'failed', error: `"${email}" is not a valid email address` });
                continue;
            }
            if (!VALID_ROLES.includes(role)) {
                results.push({ row: rowNum, email, status: 'failed', error: `Invalid role "${role}" — must be one of: ${VALID_ROLES.join(', ')}` });
                continue;
            }
            if (firstName.length > 100 || lastName.length > 100) {
                results.push({ row: rowNum, email, status: 'failed', error: 'firstName and lastName must each be 100 characters or fewer' });
                continue;
            }
            if (phone && !PHONE_RE.test(phone)) {
                results.push({ row: rowNum, email, status: 'failed', error: `Phone "${phone}" is not a valid number — use international format e.g. +91 98765 43210` });
                continue;
            }

            const teamId = teamName ? teamCache.get(teamName.toLowerCase()) : undefined;
            const teamMappings = teamId ? [{ teamId, isReviewer }] : undefined;

            try {
                const createdUser = await UserService.createUser(orgId, {
                    email,
                    password: password ?? generatePassword(),
                    firstName,
                    lastName,
                    role: role as any,
                    phone,
                    teamMappings,
                });

                // Fire-and-forget: email failure must not fail the import row
                VerificationService.initiateEmailVerification((createdUser as any).id, email).catch(() => {});

                results.push({
                    row: rowNum,
                    email,
                    status: 'created',
                    teamName,
                    teamCreated: teamName ? newTeamNames.has(teamName.toLowerCase()) : false,
                });
            } catch (err: any) {
                if (err.code === 'P2002' || /already exists/i.test(err.message ?? '')) {
                    results.push({ row: rowNum, email, status: 'skipped', error: 'Email already registered' });
                } else {
                    results.push({ row: rowNum, email, status: 'failed', error: err.message ?? 'Unknown error' });
                }
            }
        }

        return {
            created:      results.filter((r) => r.status === 'created').length,
            skipped:      results.filter((r) => r.status === 'skipped').length,
            failed:       results.filter((r) => r.status === 'failed').length,
            teamsCreated: uniqueNewTeams.length,
            results,
        };
    }
}
