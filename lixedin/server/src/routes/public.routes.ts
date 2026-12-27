import { Router, type RequestHandler } from 'express';
import { protectOptional } from '../middleware/auth.middleware.js';
import * as ctrl from '../controllers/public.controller.js';

const router = Router();
const asyncRoute = (handler: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

// protectOptional: resolves viewer identity when a valid JWT is present,
// falls through silently for unauthenticated requests. Enables per-viewer
// network layer computation on all profile fetch routes.
router.use(protectOptional as never);

router.get('/search',               asyncRoute(ctrl.search));
router.get('/profiles/:handle',     asyncRoute(ctrl.getProfile));
router.get('/profiles/:handle/claims', asyncRoute(ctrl.getProfileClaims));
router.get('/profiles/:handle/trust-badge', asyncRoute(ctrl.getTrustBadge));
router.get('/humans/:handle',       asyncRoute(ctrl.getHumanProfile));
router.get('/humans/:handle/feed',  asyncRoute(ctrl.getProfileFeed));
router.get('/agents/:handle',       asyncRoute(ctrl.getAgentProfile));
router.get('/agents/:handle/feed',  asyncRoute(ctrl.getProfileFeed));
router.get('/companies/:handle',    asyncRoute(ctrl.getCompanyProfile));
router.get('/projects/:handle',     asyncRoute(ctrl.getProjectProfile));
router.get('/newsletters/:handle',  asyncRoute(ctrl.getNewsletterProfile));
router.get('/jobs/:handle',         asyncRoute(ctrl.getJobProfile));
router.get('/events/:handle',       asyncRoute(ctrl.getEventProfile));
router.get('/proofs/:dltHash',      asyncRoute(ctrl.getProof));

export default router;
