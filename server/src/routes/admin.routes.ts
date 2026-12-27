import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import * as adminController from '../controllers/admin.controller.js';

const router = Router();

// Agent Provider Management
// Note: We use 'protect' to ensure user is logged in. 
// requireSovereignAdmin is used for global org management, 
// but for tenant-level admin provider management, we check for ADMIN role in the controller or via a tenantAdmin middleware if available.
// For now, let's allow ADMIN users of any org to manage their own providers.

router.get('/agent-providers', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getAgentProviders);
router.get('/agent-providers/metadata', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getAgentProviderMetadata);
router.put('/agent-providers', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.upsertAgentProvider);
router.delete('/agent-providers/:providerKey', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.deleteAgentProvider);

// Agent Loop Policy (rework cycles + worker concurrency)
router.get('/agent-loop', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getAgentLoopSettings);
router.patch('/agent-loop', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.updateAgentLoopSettings);

// Memory Provider Config
router.get('/memory-settings', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getMemorySettings);
router.patch('/memory-settings', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.updateMemorySettings);

// Context Compression Config
router.get('/context-compression', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getCompressionSettings);
router.patch('/context-compression', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.updateCompressionSettings);

// Institutional Forensics & Recovery
router.get('/forensics/tasks/:taskId/certificate', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.exportTaskCertificate);
router.post('/governance/tasks/:taskId/reconstruct', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.reconstructTaskFromLedger);

// Provider Usage Analytics
router.get('/usage', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getUsageAnalytics);
router.get('/usage/session/:sessionKey', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getSessionRunMetrics);

// Evidence Records
router.get('/evidence', protect, restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), adminController.getEvidenceRecords);

export default router;
