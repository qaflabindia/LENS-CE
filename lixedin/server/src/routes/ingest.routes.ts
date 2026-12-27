import { Router, type RequestHandler, type Request, type Response } from 'express';
import { verifyTenantSignature, verifyTenantStatusSignature } from '../middleware/verifyTenantSignature.js';
import { ingestLimiter } from '../middleware/rateLimiter.js';
import * as ctrl from '../controllers/ingest.controller.js';

const router = Router();
const route = (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

router.post('/human-profile', ingestLimiter, verifyTenantSignature, route(ctrl.ingestHumanProfile));
router.post('/agent-profile', ingestLimiter, verifyTenantSignature, route(ctrl.ingestAgentProfile));
router.post('/unpublish',     ingestLimiter, verifyTenantSignature, route(ctrl.unpublishProfile));
router.get('/status/:packageId', ingestLimiter, verifyTenantStatusSignature, route(ctrl.getIngestStatus));

export default router;
