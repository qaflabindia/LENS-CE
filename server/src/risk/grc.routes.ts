import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import * as grcController from './grc.controller.js';
import { isRiskModuleEnabled } from './risk-flag.js';

// Local-mode evidence uploads carry raw artifact bytes, not JSON — the global
// express.json() parser only intercepts application/json bodies, so a client
// uploading with Content-Type: application/octet-stream reaches this
// route-scoped parser instead, which captures it into req.body as a Buffer.
const rawArtifactBody = express.raw({ type: 'application/octet-stream', limit: '100mb' });

const requireRiskModule = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user as { orgId?: string } | undefined;
    if (!user?.orgId || !(await isRiskModuleEnabled(user.orgId))) {
        res.status(403).json({ error: 'Risk module is not enabled for this organization' });
        return;
    }
    next();
};

// External seats (CLIENT — the auditor-guest binding) get only the /auditor/*
// surface, which is engagement-scoped by evaluateAuditorAccess. Internal GRC
// reads and mutations are for workforce roles.
const blockExternalRoles = (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user as { role?: string } | undefined;
    if (user?.role === 'CLIENT') {
        res.status(403).json({ error: 'External accounts are scoped to their engagement workspace' });
        return;
    }
    next();
};

const router = Router();

router.use(protect, requireRiskModule);

// Auditor-guest surface — engagement-bound, expiry-checked in the service.
router.get('/auditor/engagements', grcController.auditorListEngagements);
router.get('/auditor/engagements/:id', grcController.auditorGetEngagement);
router.get('/auditor/requests/:id/evidence', grcController.auditorGetRequestEvidence);
router.get('/auditor/evidence/:id/receipts', grcController.auditorGetEvidenceReceipts);
router.get('/auditor/evidence/:id/download', grcController.auditorDownloadEvidence);
router.post('/auditor/requests/:id/:action', grcController.auditorRespondToRequest);
router.get('/auditor/requests/:id/messages', grcController.auditorListRequestMessages);
router.post('/auditor/requests/:id/messages', grcController.auditorPostRequestMessage);

router.use(blockExternalRoles);

// G6: internal reads match the nav — Risk is an Admin/Reviewer surface. Doers
// interact through dispatched Missions: evidence attach, request submit, and
// verifier close stay open to workforce roles (guards live in the services).
const internalRead = restrictTo('ADMIN', 'REVIEWER', 'SOVEREIGN_ADMIN');
const adminOnly = restrictTo('ADMIN', 'SOVEREIGN_ADMIN');

router.get('/packs', internalRead, grcController.listBuiltinPacks);
router.post('/frameworks/import', adminOnly, grcController.importFramework);
router.get('/frameworks', internalRead, grcController.listFrameworks);
router.get('/frameworks/:id/coverage', internalRead, grcController.getCoverage);
router.get('/frameworks/:id/mappings', internalRead, grcController.listMappings);
router.post('/mappings/:id/confirm', adminOnly, grcController.confirmMapping);
router.post('/mappings/:id/reject', adminOnly, grcController.rejectMapping);
router.get('/controls', internalRead, grcController.listControls);
router.post('/controls', adminOnly, grcController.createControl);
router.get('/controls/:id/tests', internalRead, grcController.listControlTests);
router.post('/controls/:id/tests', restrictTo('ADMIN', 'REVIEWER', 'SOVEREIGN_ADMIN'), grcController.recordControlTest);
// Evidence read stays workforce-open (not internalRead): a Doer fulfilling a
// PBC request or an evidence-refresh Mission must be able to pick from the
// repository, same reasoning as attach below.
router.get('/evidence', grcController.listEvidence);
router.post('/evidence', grcController.attachEvidence);
router.get('/evidence/:id/download', grcController.downloadEvidence);
router.post('/evidence/upload-url', grcController.createEvidenceUploadTarget);
router.put('/evidence/upload', rawArtifactBody, grcController.uploadLocalEvidenceObject);
router.get('/findings', internalRead, grcController.listFindings);
router.get('/findings/:id', internalRead, grcController.getFinding);
router.post('/findings', adminOnly, grcController.createFinding);
router.post('/findings/:id/remediation', adminOnly, grcController.dispatchRemediation);
router.post('/findings/:id/close', grcController.closeFinding);
router.get('/risks', internalRead, grcController.listRisks);
router.get('/risks/:id', internalRead, grcController.getRisk);
router.post('/risks', adminOnly, grcController.createRisk);
router.post('/risks/:id/assess', adminOnly, grcController.assessRisk);
router.post('/risks/:id/accept', adminOnly, grcController.acceptRisk);
router.post('/risks/:id/treatment', adminOnly, grcController.setRiskTreatment);
router.post('/risks/:id/close', adminOnly, grcController.closeRisk);
router.get('/engagements', internalRead, grcController.listEngagements);
router.get('/engagements/:id', internalRead, grcController.getEngagement);
router.post('/engagements', adminOnly, grcController.createEngagement);
router.post('/engagements/:id/requests', adminOnly, grcController.createAuditRequest);
router.post('/requests/:id/submit', grcController.submitAuditRequest);
router.get('/requests/:id/messages', grcController.listRequestMessages);
router.post('/requests/:id/messages', grcController.postRequestMessage);
router.get('/report', internalRead, grcController.getPostureReport);
router.get('/report/pdf', internalRead, grcController.getPostureReportPdf);
router.get('/report/assurance-map', internalRead, grcController.getAssuranceMap);
router.post('/anchor/:model/:id/retry', adminOnly, grcController.retryFailedAnchor);
router.get('/ledger/:entity/:id', internalRead, grcController.getReceiptChain);

export default router;
