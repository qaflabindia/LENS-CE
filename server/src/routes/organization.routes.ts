import { Router } from 'express';
import * as organizationController from '../controllers/organization.controller.js';
import { protect } from '../middleware/auth.middleware.js';
import { requireSovereignAdmin } from '../middleware/sovereignAdmin.middleware.js';

const router = Router();

// Public routes (no auth required)
router.get('/public', organizationController.getPublicOrganizations);
// New-Hub creation is OTP-gated via POST /api/auth/signup/* — see auth.routes.ts.

// Sovereign Admin only — create orgs
router.post('/', protect, requireSovereignAdmin, organizationController.createOrganization);
// Sovereign Admin or Tenant Admin (own org only) — update org metadata
router.patch('/:id', protect, organizationController.updateOrganization);

// Registration policy — Admin or Sovereign Admin
router.get('/:id/registration-policy', protect, organizationController.getRegistrationPolicy);
router.patch('/:id/registration-policy', protect, organizationController.updateRegistrationPolicy);

// Risk module toggle — Admin or Sovereign Admin
router.get('/:id/risk-policy', protect, organizationController.getRiskPolicy);
router.patch('/:id/risk-policy', protect, organizationController.updateRiskPolicy);

// Agent tool policy rules (deny or ask, can only tighten) — Admin or Sovereign Admin
router.get('/:id/agent-tool-policies', protect, organizationController.getAgentToolPolicies);
router.put('/:id/agent-tool-policies', protect, organizationController.updateAgentToolPolicies);

// Authenticated users — Sovereign Admin sees all orgs, Tenant Admin sees own org only
router.get('/', protect, organizationController.getAllOrganizations);

export default router;
