import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import {
    addPersonaToCluster,
    checkPersonaBudget,
    createPersona,
    deletePersona,
    getPersona,
    listPersonas,
    pausePersona,
    removePersonaFromCluster,
    resumePersona,
    updatePersona,
} from '../controllers/agent-persona.controller.js';

const router = Router();

// All routes require authentication. Destructive mutations are ADMIN-only.
router.use(protect);

router.get('/',                            listPersonas);
router.get('/:id',                         getPersona);
router.get('/:id/budget',                  checkPersonaBudget);
router.post('/',          restrictTo('ADMIN'), createPersona);
router.put('/:id',        restrictTo('ADMIN'), updatePersona);
router.delete('/:id',     restrictTo('ADMIN'), deletePersona);
router.post('/:id/pause', restrictTo('ADMIN'), pausePersona);
router.post('/:id/resume',restrictTo('ADMIN'), resumePersona);
router.post('/:id/clusters',                  restrictTo('ADMIN'), addPersonaToCluster);
router.delete('/:id/clusters/:teamId',        restrictTo('ADMIN'), removePersonaFromCluster);

export default router;
