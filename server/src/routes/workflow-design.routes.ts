import { Router } from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { workflowDesignChat, getConversation, saveConversation, listProviders, agentChat, scoreAgentResponse, uploadToShared, evolveSkill } from '../controllers/workflow-design.controller.js';
import { sharedFileUpload } from '../middleware/upload.middleware.js';

const router = Router();

router.use(protect);

router.get('/providers', listProviders);
router.get('/conversation', getConversation);
router.put('/conversation', saveConversation);
router.post('/chat', workflowDesignChat);
router.post('/agent-chat', agentChat);
router.post('/response-score', scoreAgentResponse);
router.post('/upload', sharedFileUpload, uploadToShared);
router.post('/evolve', evolveSkill);

export default router;
