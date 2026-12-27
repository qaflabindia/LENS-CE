import type { Request, Response } from 'express';
import prisma from '../lib/prisma.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';
import { retryGrcAnchorJob } from './grc-anchor.queue.js';
import { grcSubjectKey, type GrcSubjectEntity } from './constants.js';
import type { GrcAnchorTargetModel } from './grc-anchor.jobs.js';
import { GrcControlTestService, GrcTesterConflictError } from './grc-control-test.service.js';
import { GrcCoverageService } from './grc-coverage.service.js';
import { GrcEngagementService } from './grc-engagement.service.js';
import { GrcEvidenceService } from './grc-evidence.service.js';
import { evidenceObjectKey, GrcEvidenceStorageService, hashBuffer } from './grc-evidence-storage.js';
import { controlAssurance } from './grc-freshness.js';
import { GrcFindingService, GrcVerifierConflictError } from './grc-finding.service.js';
import type { GrcFreshness } from './grc-freshness.js';
import { GrcMappingService } from './grc-mapping.service.js';
import { GrcReportPdfService } from './grc-report-pdf.service.js';
import { GrcReportService } from './grc-report.service.js';
import { GrcRiskService } from './grc-risk.service.js';
import { MAX_SCALE, MIN_SCALE } from './grc-risk-scoring.js';
import {
    GrcPackConflictError,
    GrcPackImportService,
    GrcPackValidationError,
} from './grc-pack-import.service.js';

interface LensUser {
    id:    string;
    orgId: string;
    role:  string;
}

const mappingService = new GrcMappingService();
const evidenceService = new GrcEvidenceService();
const findingService = new GrcFindingService();
const riskService = new GrcRiskService();
const engagementService = new GrcEngagementService();
const controlTestService = new GrcControlTestService();

export const listBuiltinPacks = async (_req: Request, res: Response): Promise<void> => {
    res.json(await GrcPackImportService.listBuiltinPacks());
};

export const importFramework = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { builtinKey, pack, materializeControls, reviewAssigneeId } = req.body as {
        builtinKey?:          string;
        pack?:                unknown;
        materializeControls?: boolean;
        reviewAssigneeId?:    string;
    };

    let input: unknown = pack;
    if (builtinKey) {
        input = await GrcPackImportService.loadBuiltinPack(builtinKey);
        if (!input) {
            res.status(404).json({ error: `Unknown builtin pack "${builtinKey}"` });
            return;
        }
    }
    if (input === undefined) {
        res.status(400).json({ error: 'Provide either a pack object or a builtinKey' });
        return;
    }

    try {
        const summary = await GrcPackImportService.importPack(user.orgId, input, {
            createdById:         user.id,
            materializeControls: materializeControls === true,
            reviewAssigneeId,
        });
        res.status(201).json(summary);
    } catch (err) {
        if (err instanceof GrcPackValidationError) {
            res.status(400).json({ error: 'Invalid framework pack', details: err.errors });
            return;
        }
        if (err instanceof GrcPackConflictError) {
            res.status(409).json({ error: err.message });
            return;
        }
        throw err;
    }
};

export const listFrameworks = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const frameworks = await prisma.grcFrameworkVersion.findMany({
        where:   { orgId: user.orgId },
        orderBy: { createdAt: 'asc' },
        include: { _count: { select: { requirements: true } } },
    });
    res.json(frameworks);
};

export const getCoverage = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const coverage = await GrcCoverageService.getCoverage(user.orgId, req.params.id);
    if (!coverage) {
        res.status(404).json({ error: 'Framework not found' });
        return;
    }
    res.json(coverage);
};

export const listMappings = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const status = req.query.status as 'PROPOSED' | 'CONFIRMED' | 'REJECTED' | undefined;
    if (status && !['PROPOSED', 'CONFIRMED', 'REJECTED'].includes(status)) {
        res.status(400).json({ error: 'status must be PROPOSED, CONFIRMED, or REJECTED' });
        return;
    }
    res.json(await mappingService.list(user.orgId, req.params.id, status));
};

export const confirmMapping = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const mapping = await mappingService.confirm(user.orgId, req.params.id, user.id);
    if (!mapping) {
        res.status(404).json({ error: 'Mapping not found' });
        return;
    }
    res.json(mapping);
};

export const rejectMapping = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const mapping = await mappingService.reject(user.orgId, req.params.id, user.id);
    if (!mapping) {
        res.status(404).json({ error: 'Mapping not found' });
        return;
    }
    res.json(mapping);
};

export const listControls = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const controls = await prisma.grcControl.findMany({
        where:   { orgId: user.orgId },
        orderBy: { name: 'asc' },
        include: {
            mappings: {
                where:  { status: 'CONFIRMED' },
                select: { strength: true, requirement: { select: { ref: true, frameworkVersionId: true } } },
            },
            tests: {
                where:   { testType: 'OPERATING' },
                orderBy: { createdAt: 'desc' },
                take:    1,
                select:  { result: true, periodEnd: true },
            },
        },
    });
    const now = new Date();
    res.json(controls.map(({ tests, ...control }) => ({
        ...control,
        assurance: controlAssurance({ latestOperatingTest: tests[0] ?? null, now }),
    })));
};

export const listControlTests = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    res.json(await controlTestService.list(user.orgId, req.params.id));
};

export const recordControlTest = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { testType, result, periodStart, periodEnd, rationale, samplingNote } = req.body as {
        testType?:    string;
        result?:      string;
        periodStart?: string;
        periodEnd?:   string;
        rationale?:   string;
        samplingNote?: string;
    };
    if (testType !== 'DESIGN' && testType !== 'OPERATING') {
        res.status(400).json({ error: 'testType must be DESIGN or OPERATING' });
        return;
    }
    if (result !== 'EFFECTIVE' && result !== 'INEFFECTIVE') {
        res.status(400).json({ error: 'result must be EFFECTIVE or INEFFECTIVE' });
        return;
    }
    if (!periodStart || !periodEnd || !rationale?.trim()) {
        res.status(400).json({ error: 'periodStart, periodEnd, and rationale are required' });
        return;
    }
    try {
        const test = await controlTestService.record({
            orgId:       user.orgId,
            controlId:   req.params.id,
            testType,
            result,
            periodStart: new Date(periodStart),
            periodEnd:   new Date(periodEnd),
            testerId:    user.id,
            rationale:   rationale.trim(),
            samplingNote,
        });
        if (!test) {
            res.status(404).json({ error: 'Control not found' });
            return;
        }
        res.status(201).json(test);
    } catch (err) {
        if (err instanceof GrcTesterConflictError) {
            res.status(400).json({ error: err.message });
            return;
        }
        if (err instanceof RangeError) {
            res.status(400).json({ error: err.message });
            return;
        }
        throw err;
    }
};

export const createControl = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { name, description, domain, ownerId, templateKey, reviewIntervalDays, auditIntervalDays } = req.body as {
        name?:        string;
        description?: string;
        domain?:      string;
        ownerId?:     string;
        templateKey?: string;
        reviewIntervalDays?: number;
        /** Independent-audit cadence — the internal-audit assurance universe (P4), distinct from owner self-attestation. */
        auditIntervalDays?: number;
    };
    if (!name?.trim() || !description?.trim() || !domain?.trim()) {
        res.status(400).json({ error: 'name, description, and domain are required' });
        return;
    }
    if (reviewIntervalDays !== undefined && (!Number.isInteger(reviewIntervalDays) || reviewIntervalDays < 1)) {
        res.status(400).json({ error: 'reviewIntervalDays must be a positive integer' });
        return;
    }
    if (auditIntervalDays !== undefined && (!Number.isInteger(auditIntervalDays) || auditIntervalDays < 1)) {
        res.status(400).json({ error: 'auditIntervalDays must be a positive integer' });
        return;
    }
    const control = await prisma.grcControl.create({
        data: {
            orgId:              user.orgId,
            name:               name.trim(),
            description:        description.trim(),
            domain:             domain.trim(),
            ownerId:            ownerId ?? null,
            templateKey:        templateKey ?? null,
            reviewIntervalDays: reviewIntervalDays ?? null,
            auditIntervalDays:  auditIntervalDays ?? null,
        },
    });
    res.status(201).json(control);
};

export const listEvidence = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const state = req.query.state as GrcFreshness | undefined;
    if (state && !['FRESH', 'EXPIRING', 'EXPIRED'].includes(state)) {
        res.status(400).json({ error: 'state must be FRESH, EXPIRING, or EXPIRED' });
        return;
    }
    res.json(await evidenceService.list(user.orgId, state));
};

export const attachEvidence = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { controlId, name, uri, objectKey, artifactHash, refreshIntervalDays, ownerId, collectedAt } = req.body as {
        controlId?:           string;
        name?:                string;
        uri?:                 string;
        /** Object-store key from the upload flow (createUploadTarget → upload → attach). Takes precedence over `uri`. */
        objectKey?:           string;
        artifactHash?:        string;
        refreshIntervalDays?: number;
        ownerId?:             string;
        collectedAt?:         string;
    };
    if (!controlId || !name?.trim() || !Number.isInteger(refreshIntervalDays) || refreshIntervalDays! < 1) {
        res.status(400).json({ error: 'controlId, name, and a positive integer refreshIntervalDays are required' });
        return;
    }
    if (objectKey) {
        if (!artifactHash || evidenceObjectKey(user.orgId, artifactHash) !== objectKey) {
            res.status(400).json({ error: 'objectKey does not match this organization and artifactHash' });
            return;
        }
        const exists = await GrcEvidenceStorageService.objectExists(objectKey);
        if (!exists) {
            res.status(400).json({ error: 'No uploaded object exists at objectKey — upload the artifact before attaching it' });
            return;
        }
    }
    const evidence = await evidenceService.attach({
        orgId:               user.orgId,
        controlId,
        name:                name.trim(),
        source:              objectKey ? 'MANUAL' : (uri ? 'LINK' : 'MANUAL'),
        uri:                 objectKey ?? uri,
        artifactHash,
        refreshIntervalDays: refreshIntervalDays!,
        collectedAt:         collectedAt ? new Date(collectedAt) : undefined,
        ownerId:             ownerId ?? user.id,
        actorId:             user.id,
        actor:               'HUMAN_PROXY',
    });
    if (!evidence) {
        res.status(404).json({ error: 'Control not found' });
        return;
    }
    res.status(201).json(evidence);
};

export const createEvidenceUploadTarget = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { sha256, contentType } = req.body as { sha256?: string; contentType?: string };
    if (GrcEvidenceStorageService.isCloudBacked() && (!sha256 || !/^[a-f0-9]{64}$/.test(sha256))) {
        res.status(400).json({ error: 'sha256 (lowercase 64-char hex) is required to mint a cloud upload target' });
        return;
    }
    res.json(await GrcEvidenceStorageService.createUploadTarget(user.orgId, sha256, contentType));
};

export const uploadLocalEvidenceObject = async (req: Request, res: Response): Promise<void> => {
    if (GrcEvidenceStorageService.isCloudBacked()) {
        res.status(400).json({ error: 'This Hub is cloud-backed — upload directly to the signed URL from createUploadTarget' });
        return;
    }
    const user = req.user as LensUser;
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: 'Request body must be the raw artifact bytes' });
        return;
    }
    const sha256 = hashBuffer(body);
    const objectKey = evidenceObjectKey(user.orgId, sha256);
    await GrcEvidenceStorageService.writeLocalObject(objectKey, body);
    res.status(201).json({ objectKey, sha256 });
};

export const downloadEvidence = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const evidence = await prisma.grcEvidence.findFirst({
        where:  { id: req.params.id, orgId: user.orgId },
        select: { uri: true, source: true },
    });
    if (!evidence?.uri || evidence.source === 'LINK') {
        res.status(404).json({ error: 'No stored artifact for this evidence item' });
        return;
    }
    if (GrcEvidenceStorageService.isCloudBacked()) {
        const target = await GrcEvidenceStorageService.createDownloadTarget(evidence.uri);
        res.json(target);
        return;
    }
    const buffer = await GrcEvidenceStorageService.readLocalObjectBuffer(evidence.uri).catch(() => null);
    if (!buffer) {
        res.status(404).json({ error: 'Stored artifact is missing' });
        return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(buffer);
};

export const listFindings = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const status = req.query.status as 'OPEN' | 'REMEDIATION' | 'VERIFICATION' | 'CLOSED' | undefined;
    if (status && !['OPEN', 'REMEDIATION', 'VERIFICATION', 'CLOSED'].includes(status)) {
        res.status(400).json({ error: 'status must be OPEN, REMEDIATION, VERIFICATION, or CLOSED' });
        return;
    }
    res.json(await findingService.list(user.orgId, status));
};

export const getFinding = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const finding = await findingService.get(user.orgId, req.params.id);
    if (!finding) {
        res.status(404).json({ error: 'Finding not found' });
        return;
    }
    res.json(finding);
};

export const createFinding = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { title, severity, source, verifierId, controlId, description, rootCause } = req.body as {
        title?:      string;
        severity?:   string;
        source?:     string;
        verifierId?: string;
        controlId?:  string;
        description?: string;
        rootCause?:  string;
    };
    if (!title?.trim() || !source?.trim() || !verifierId) {
        res.status(400).json({ error: 'title, source, and verifierId are required' });
        return;
    }
    if (severity !== 'LOW' && severity !== 'MEDIUM' && severity !== 'HIGH') {
        res.status(400).json({ error: 'severity must be LOW, MEDIUM, or HIGH' });
        return;
    }
    const finding = await findingService.create({
        orgId:       user.orgId,
        title:       title.trim(),
        severity,
        source:      source.trim(),
        verifierId,
        controlId,
        description,
        rootCause,
    });
    if (!finding) {
        res.status(404).json({ error: 'Control not found' });
        return;
    }
    res.status(201).json(finding);
};

export const dispatchRemediation = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { title, assigneeId, description, dueDate } = req.body as {
        title?:      string;
        assigneeId?: string;
        description?: string;
        dueDate?:    string;
    };
    if (!title?.trim() || !assigneeId) {
        res.status(400).json({ error: 'title and assigneeId are required' });
        return;
    }
    try {
        const task = await findingService.dispatchRemediation({
            orgId:       user.orgId,
            findingId:   req.params.id,
            title:       title.trim(),
            assigneeId,
            createdById: user.id,
            description,
            dueDate:     dueDate ? new Date(dueDate) : undefined,
        });
        if (!task) {
            res.status(404).json({ error: 'Finding not found or already closed' });
            return;
        }
        res.status(201).json(task);
    } catch (err) {
        if (err instanceof GrcVerifierConflictError) {
            res.status(400).json({ error: err.message });
            return;
        }
        throw err;
    }
};

export const closeFinding = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await findingService.close(user.orgId, req.params.id, user.id);
    if (!result.ok) {
        res.status(409).json({ error: result.reason });
        return;
    }
    res.json(result.finding);
};

export const listRisks = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const status = req.query.status as 'IDENTIFIED' | 'ASSESSED' | 'UNDER_TREATMENT' | 'ACCEPTED' | 'CLOSED' | undefined;
    if (status && !['IDENTIFIED', 'ASSESSED', 'UNDER_TREATMENT', 'ACCEPTED', 'CLOSED'].includes(status)) {
        res.status(400).json({ error: 'status must be IDENTIFIED, ASSESSED, UNDER_TREATMENT, ACCEPTED, or CLOSED' });
        return;
    }
    res.json(await riskService.list(user.orgId, status));
};

export const getRisk = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const risk = await riskService.get(user.orgId, req.params.id);
    if (!risk) {
        res.status(404).json({ error: 'Risk not found' });
        return;
    }
    res.json(risk);
};

export const createRisk = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { title, description, category, ownerId, controlIds, reviewIntervalDays } = req.body as {
        title?:              string;
        description?:        string;
        category?:           string;
        ownerId?:            string;
        controlIds?:         string[];
        reviewIntervalDays?: number;
    };
    if (!title?.trim() || !description?.trim() || !category?.trim() || !ownerId) {
        res.status(400).json({ error: 'title, description, category, and ownerId are required' });
        return;
    }
    if (reviewIntervalDays !== undefined && (!Number.isInteger(reviewIntervalDays) || reviewIntervalDays < 1)) {
        res.status(400).json({ error: 'reviewIntervalDays must be a positive integer' });
        return;
    }
    const risk = await riskService.create({
        orgId:       user.orgId,
        title:       title.trim(),
        description: description.trim(),
        category:    category.trim(),
        ownerId,
        controlIds,
        reviewIntervalDays,
    });
    if (!risk) {
        res.status(404).json({ error: 'One or more linked controls do not exist in this organization' });
        return;
    }
    res.status(201).json(risk);
};

export const assessRisk = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { likelihood, impact, rationale } = req.body as {
        likelihood?: number;
        impact?:     number;
        rationale?:  string;
    };
    if (!Number.isInteger(likelihood) || likelihood! < MIN_SCALE || likelihood! > MAX_SCALE
        || !Number.isInteger(impact) || impact! < MIN_SCALE || impact! > MAX_SCALE) {
        res.status(400).json({ error: `likelihood and impact must be integers in [${MIN_SCALE}, ${MAX_SCALE}]` });
        return;
    }
    if (!rationale?.trim()) {
        res.status(400).json({ error: 'rationale is required' });
        return;
    }
    const assessment = await riskService.assess({
        orgId:      user.orgId,
        riskId:     req.params.id,
        likelihood: likelihood!,
        impact:     impact!,
        rationale:  rationale.trim(),
        assessorId: user.id,
    });
    if (!assessment) {
        res.status(404).json({ error: 'Risk not found or closed' });
        return;
    }
    res.status(201).json(assessment);
};

export const acceptRisk = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { waiverJustification, acceptUntilDays } = req.body as {
        waiverJustification?: string;
        acceptUntilDays?:     number;
    };
    if (acceptUntilDays !== undefined && (!Number.isInteger(acceptUntilDays) || acceptUntilDays < 1)) {
        res.status(400).json({ error: 'acceptUntilDays must be a positive integer' });
        return;
    }
    const result = await riskService.accept(user.orgId, req.params.id, user.id, user.role, waiverJustification, acceptUntilDays);
    if (!result.ok) {
        res.status(409).json({ error: result.reason });
        return;
    }
    res.json(result.risk);
};

export const setRiskTreatment = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { treatment } = req.body as { treatment?: string };
    if (treatment !== 'MITIGATE' && treatment !== 'TRANSFER' && treatment !== 'AVOID') {
        res.status(400).json({ error: 'treatment must be MITIGATE, TRANSFER, or AVOID (ACCEPT goes through /accept)' });
        return;
    }
    const risk = await riskService.setTreatment(user.orgId, req.params.id, treatment);
    if (!risk) {
        res.status(409).json({ error: 'Risk not found, closed, or accepted' });
        return;
    }
    res.json(risk);
};

export const closeRisk = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { rationale } = req.body as { rationale?: string };
    if (!rationale?.trim()) {
        res.status(400).json({ error: 'rationale is required to close a risk' });
        return;
    }
    const result = await riskService.close(user.orgId, req.params.id, user.id, rationale.trim());
    if (!result.ok) {
        res.status(409).json({ error: result.reason });
        return;
    }
    res.json(result.risk);
};

export const listEngagements = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    res.json(await engagementService.list(user.orgId));
};

export const getEngagement = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const engagement = await engagementService.get(user.orgId, req.params.id);
    if (!engagement) {
        res.status(404).json({ error: 'Engagement not found' });
        return;
    }
    res.json(engagement);
};

export const createEngagement = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { name, firm, periodStart, periodEnd, auditorUserId, accessExpiresAt } = req.body as {
        name?:            string;
        firm?:            string;
        periodStart?:     string;
        periodEnd?:       string;
        auditorUserId?:   string;
        accessExpiresAt?: string;
    };
    if (!name?.trim() || !firm?.trim() || !periodStart || !periodEnd) {
        res.status(400).json({ error: 'name, firm, periodStart, and periodEnd are required' });
        return;
    }
    if (new Date(periodStart).getTime() >= new Date(periodEnd).getTime()) {
        res.status(400).json({ error: 'periodStart must be before periodEnd' });
        return;
    }
    const engagement = await engagementService.create({
        orgId:           user.orgId,
        name:            name.trim(),
        firm:            firm.trim(),
        periodStart:     new Date(periodStart),
        periodEnd:       new Date(periodEnd),
        auditorUserId,
        accessExpiresAt: accessExpiresAt ? new Date(accessExpiresAt) : undefined,
    });
    if (!engagement) {
        res.status(404).json({ error: 'Auditor user not found in this organization' });
        return;
    }
    res.status(201).json(engagement);
};

export const createAuditRequest = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { title, assigneeId, ref, description, dueAt } = req.body as {
        title?:      string;
        assigneeId?: string;
        ref?:        string;
        description?: string;
        dueAt?:      string;
    };
    if (!title?.trim() || !assigneeId) {
        res.status(400).json({ error: 'title and assigneeId are required' });
        return;
    }
    const request = await engagementService.createRequest({
        orgId:        user.orgId,
        engagementId: req.params.id,
        title:        title.trim(),
        assigneeId,
        createdById:  user.id,
        ref,
        description,
        dueAt:        dueAt ? new Date(dueAt) : undefined,
    });
    if (!request) {
        res.status(404).json({ error: 'Engagement not found or closed' });
        return;
    }
    res.status(201).json(request);
};

export const submitAuditRequest = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { evidenceIds } = req.body as { evidenceIds?: string[] };
    const result = await engagementService.submitRequest(
        user.orgId,
        req.params.id,
        user.id,
        Array.isArray(evidenceIds) ? evidenceIds : [],
    );
    if (!result.ok) {
        res.status(409).json({ error: result.reason });
        return;
    }
    res.json({ submitted: true });
};

export const listRequestMessages = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.getMessagesForInternal(req.params.id, user.orgId, user.id, user.role);
    if (!result.ok) {
        res.status(result.status).json({ error: result.reason });
        return;
    }
    res.json(result.messages);
};

export const postRequestMessage = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { body } = req.body as { body?: string };
    const result = await engagementService.addInternalMessage(req.params.id, user.orgId, user.id, user.role, body ?? '');
    if (!result.ok) {
        res.status(result.status).json({ error: result.reason });
        return;
    }
    res.status(201).json(result.message);
};

export const auditorListRequestMessages = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.getMessagesForAuditor(req.params.id, user.id);
    if (!result.ok) {
        res.status(result.status).json({ error: result.reason });
        return;
    }
    res.json(result.messages);
};

export const auditorPostRequestMessage = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const { body } = req.body as { body?: string };
    const result = await engagementService.addAuditorMessage(req.params.id, user.id, body ?? '');
    if (!result.ok) {
        res.status(result.status).json({ error: result.reason });
        return;
    }
    res.status(201).json(result.message);
};

export const auditorListEngagements = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    res.json(await engagementService.auditorListEngagements(user.id));
};

export const auditorGetEngagement = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.auditorGetEngagement(req.params.id, user.id);
    if (!result.ok) {
        res.status(403).json({ error: result.reason });
        return;
    }
    res.json(result.engagement);
};

export const auditorGetRequestEvidence = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.auditorGetRequestEvidence(req.params.id, user.id);
    if (!result.ok) {
        res.status(403).json({ error: result.reason });
        return;
    }
    res.json(result.evidence);
};

export const auditorGetEvidenceReceipts = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.auditorGetEvidenceReceipts(req.params.id, user.id);
    if (!result.ok) {
        res.status(403).json({ error: result.reason });
        return;
    }
    res.json(result.receipts);
};

export const auditorDownloadEvidence = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const result = await engagementService.auditorGetEvidenceObject(req.params.id, user.id);
    if (!result.ok) {
        res.status(403).json({ error: result.reason });
        return;
    }
    if (GrcEvidenceStorageService.isCloudBacked()) {
        res.json(await GrcEvidenceStorageService.createDownloadTarget(result.objectKey));
        return;
    }
    const buffer = await GrcEvidenceStorageService.readLocalObjectBuffer(result.objectKey).catch(() => null);
    if (!buffer) {
        res.status(404).json({ error: 'Stored artifact is missing' });
        return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(buffer);
};

export const getPostureReport = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    res.json(await GrcReportService.posturePack(user.orgId));
};

export const getAssuranceMap = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    res.json(await GrcReportService.assuranceMap(user.orgId));
};

export const getPostureReportPdf = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const org = await prisma.organization.findUnique({ where: { id: user.orgId }, select: { name: true } });
    const pdf = await GrcReportPdfService.posturePackPdf(user.orgId, org?.name ?? 'LENS Hub');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="posture-pack-${new Date().toISOString().slice(0, 10)}.pdf"`);
    res.send(pdf);
};

const ANCHOR_RETRY_TARGETS: Record<GrcAnchorTargetModel, (orgId: string, id: string) => Promise<{ anchorState: string } | null>> = {
    finding:        (orgId, id) => prisma.grcFinding.findFirst({ where: { id, orgId }, select: { anchorState: true } }),
    riskAssessment: (orgId, id) => prisma.grcRiskAssessment.findFirst({ where: { id, orgId }, select: { anchorState: true } }),
};

// Manual re-anchor (P2 — "anchor retry action"): an admin-triggered nudge for
// a receipt whose retry budget was exhausted (already surfaced via the
// [GRC_ANCHOR_FAILED] admin alert) — this is the missing other half, an
// actual way to act on that alert instead of just being told about it.
export const retryFailedAnchor = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const model = req.params.model as string;
    if (model !== 'finding' && model !== 'riskAssessment') {
        res.status(400).json({ error: 'model must be "finding" or "riskAssessment"' });
        return;
    }
    const target = { model: model as GrcAnchorTargetModel, id: req.params.id };
    const row = await ANCHOR_RETRY_TARGETS[target.model](user.orgId, target.id);
    if (!row) {
        res.status(404).json({ error: 'Not found' });
        return;
    }
    if (row.anchorState !== 'FAILED') {
        res.status(409).json({ error: `Anchor is not in a FAILED state (current: ${row.anchorState})` });
        return;
    }
    const retried = await retryGrcAnchorJob(target);
    if (!retried) {
        res.status(404).json({ error: 'No failed anchor job found in the queue to retry' });
        return;
    }
    res.json({ retried: true });
};

// The chaincode's QueryByTask has no tenant partitioning of its own — it
// matches purely on the grc:<entity>:<id> key. Ownership must be verified
// here, in the app layer, before any receipt is returned.
const GRC_SUBJECT_OWNERSHIP: Record<GrcSubjectEntity, (orgId: string, id: string) => Promise<boolean>> = {
    risk:      async (orgId, id) => (await prisma.grcRisk.count({ where: { id, orgId } })) > 0,
    finding:   async (orgId, id) => (await prisma.grcFinding.count({ where: { id, orgId } })) > 0,
    evidence:  async (orgId, id) => (await prisma.grcEvidence.count({ where: { id, orgId } })) > 0,
    control:   async (orgId, id) => (await prisma.grcControl.count({ where: { id, orgId } })) > 0,
    mapping:   async (orgId, id) => (await prisma.grcControlRequirementMap.count({ where: { id, orgId } })) > 0,
};

export const getReceiptChain = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const entity = req.params.entity as GrcSubjectEntity;
    if (!['risk', 'finding', 'evidence', 'control', 'mapping'].includes(entity)) {
        res.status(400).json({ error: 'entity must be risk, finding, evidence, control, or mapping' });
        return;
    }
    const owned = await GRC_SUBJECT_OWNERSHIP[entity](user.orgId, req.params.id);
    if (!owned) {
        res.status(404).json({ error: 'Not found' });
        return;
    }
    const receipts = await AgenticLedgerService.getTaskHistory(grcSubjectKey(entity, req.params.id));
    res.json(receipts);
};

export const auditorRespondToRequest = async (req: Request, res: Response): Promise<void> => {
    const user = req.user as LensUser;
    const action = req.params.action as 'accept' | 'request-changes';
    if (action !== 'accept' && action !== 'request-changes') {
        res.status(400).json({ error: 'action must be accept or request-changes' });
        return;
    }
    const { note } = req.body as { note?: string };
    const result = await engagementService.auditorRespond(req.params.id, user.id, action, note);
    if (!result.ok) {
        res.status(409).json({ error: result.reason });
        return;
    }
    res.json({ [action === 'accept' ? 'accepted' : 'changesRequested']: true });
};
