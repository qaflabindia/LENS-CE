import careerRoutes from './career.routes.js';
import type { AuthenticatedRequest } from "../types/index.js";
import { Router, type RequestHandler, type Response } from 'express';
import { protect } from '../middleware/auth.middleware.js';
import * as ctrl from '../controllers/me.controller.js';

const router = Router();
const route = (handler: (req: AuthenticatedRequest, res: Response) => Promise<void>): RequestHandler =>
  (req, res, next) => { void handler(req as AuthenticatedRequest, res).catch(next); };

router.use(protect as never);
router.use('/career',careerRoutes);

router.get('/',                          route(ctrl.getMe));
router.put('/profile',                   route(ctrl.updateProfile));

router.get('/sections',                  route(ctrl.getSections));
router.post('/sections',                 route(ctrl.upsertSection));
router.put('/sections/:id',              route(ctrl.upsertSection));
router.delete('/sections/:id',           route(ctrl.deleteSection));

router.get('/claims',                    route(ctrl.getClaims));
router.post('/claims',                   route(ctrl.createClaim));
router.put('/claims/:claimId',           route(ctrl.updateClaim));
router.delete('/claims/:claimId',        route(ctrl.deleteClaim));
router.post('/claims/sync-legacy',        route(ctrl.syncLegacyClaims));

router.get('/analytics',                 route(ctrl.getAnalytics));

router.use('/audience', (_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
router.post('/audience/people', route(ctrl.audiencePeople));
router.get('/audience/employers', route(ctrl.audienceEmployers));
router.get('/audience/benchmarks', route(ctrl.audienceBenchmarks));
router.get('/audience',                  route(ctrl.getAudience));
router.post('/audience/linkedin-responses', route(ctrl.importLinkedInResponses));
router.get('/audience/settings',         route(ctrl.getAudienceSettings));
router.put('/audience/settings',         route(ctrl.saveAudienceSettings));

router.get('/notifications',             route(ctrl.getNotifications));
router.put('/notifications/:id/read',    route(ctrl.markNotificationRead));
router.put('/notifications/read-all',    route(ctrl.markAllNotificationsRead));

router.post('/agents',                   route(ctrl.createAgentProfile));

router.get('/resources',                                  route(ctrl.listOwnedResources));
router.post('/resources',                                 route(ctrl.createOwnedResource));
router.put('/resources/:resourceId',                      route(ctrl.updateOwnedResource));
router.post('/resources/:resourceId/sections',            route(ctrl.upsertOwnedResourceSection));
router.put('/resources/:resourceId/sections/:sectionId',  route(ctrl.upsertOwnedResourceSection));
router.delete('/resources/:resourceId/sections/:sectionId', route(ctrl.deleteOwnedResourceSection));
router.post('/resources/:resourceId/recommendations',     route(ctrl.addOwnedResourceRecommendation));

router.get('/relationships',             route(ctrl.getRelationships));
router.get('/relationships/check',       route(ctrl.checkRelationship));
router.post('/relationships/follow',     route(ctrl.follow));
router.post('/relationships/subscribe',  route(ctrl.subscribe));
router.post('/relationships/connect',    route(ctrl.connect));
router.post('/relationships/:id/accept', route(ctrl.acceptConnection));
router.delete('/relationships/:id',      route(ctrl.removeRelationship));
router.post('/relationships/block',      route(ctrl.block));
router.post('/relationships/unblock',    route(ctrl.unblock));

router.post('/content',                  route(ctrl.createContent));
router.put('/content/:id',               route(ctrl.editPost));
router.delete('/content/:id',            route(ctrl.deletePost));

router.get('/messages',                         route(ctrl.listMessageThreads));
router.post('/messages',                        route(ctrl.startMessageThread));
router.get('/messages/:threadId',               route(ctrl.getMessageThread));
router.post('/messages/:threadId',              route(ctrl.sendMessage));
router.put('/messages/:threadId/read',          route(ctrl.markMessageThreadRead));
router.put('/messages/:threadId/mute',          route(ctrl.muteMessageThread));
router.put('/messages/:threadId/unmute',        route(ctrl.unmuteMessageThread));
router.put('/messages/:threadId/archive',       route(ctrl.archiveMessageThread));

export default router;
