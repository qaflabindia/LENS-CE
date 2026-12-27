import { Router } from 'express';
import { protect } from '../middleware/auth.middleware.js';
import {
    createProgram,
    createSkillDefinition,
    executeSkillDefinition,
    getProgram,
    getSkillDefinition,
    listPrograms,
    listSkillDefinitions,
    previewProgram,
    publishProgram,
    publishSkillDefinition,
    testProgram,
    testSkillDefinition,
    updateProgram,
    updateSkillDefinition,
} from '../controllers/intelligence-exchange.controller.js';
import {
    addExchangeOwnedAsset,
    getExchangeProfile,
    getMyExchangeProfile,
    listExchangeProfiles,
    requestExchangeConnection,
    respondToExchangeConnection,
    updateExchangeProfile,
} from '../controllers/exchange-profile.controller.js';

const router = Router();

router.use(protect);

router.get('/profiles', listExchangeProfiles);
router.get('/profiles/me', getMyExchangeProfile);
router.get('/profiles/:idOrSlug', getExchangeProfile);
router.put('/profiles/:id', updateExchangeProfile);
router.post('/profiles/:id/assets', addExchangeOwnedAsset);
router.post('/connections', requestExchangeConnection);
router.post('/connections/:id/respond', respondToExchangeConnection);

router.get('/programs', listPrograms);
router.post('/programs', createProgram);
router.get('/programs/:id', getProgram);
router.put('/programs/:id', updateProgram);
router.post('/programs/:id/preview', previewProgram);
router.post('/programs/:id/test', testProgram);
router.post('/programs/:id/publish', publishProgram);

router.get('/skills', listSkillDefinitions);
router.post('/skills', createSkillDefinition);
router.get('/skills/:id', getSkillDefinition);
router.put('/skills/:id', updateSkillDefinition);
router.post('/skills/:id/execute', executeSkillDefinition);
router.post('/skills/:id/test', testSkillDefinition);
router.post('/skills/:id/publish', publishSkillDefinition);

export default router;
