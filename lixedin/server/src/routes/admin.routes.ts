import { Router } from 'express';
import { protectAdmin } from '../middleware/auth.middleware.js';
import * as ctrl from '../controllers/admin.controller.js';

const router = Router();

// Bootstrap — no auth required (guarded by ADMIN_SEED_KEY env var)
router.post('/seed',       ctrl.seedAdmin);
router.post('/auth/login', ctrl.adminLogin);

// All routes below require admin JWT
router.use(protectAdmin as never);

router.get('/stats',                              ctrl.getStats);

router.get('/publications',                       ctrl.listPublications);
router.post('/publications/:id/approve',          ctrl.approvePublication);
router.post('/publications/:id/reject',           ctrl.rejectPublication);

router.get('/profiles',                           ctrl.listProfiles);
router.post('/profiles/:profileId/suspend',       ctrl.suspendProfile);
router.post('/profiles/:profileId/reinstate',     ctrl.reinstateProfile);

router.post('/trusted-publishers',                ctrl.registerPublisher);
router.delete('/trusted-publishers/:id',           ctrl.revokePublisher);
router.post('/trusted-publishers/generate-keys',  ctrl.generateKeyPair);

export default router;
