import { Router } from 'express';
import {
    createPolicy,
    deactivatePolicy,
    getPolicyDocument,
    listPolicies,
    listPolicyCatalog,
    updatePolicy,
    updatePolicyDocument,
} from '../controllers/policy-hub.controller.js';
import { protect, restrictTo } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);
router.use(restrictTo('ADMIN', 'SOVEREIGN_ADMIN'));
router.get('/catalog', listPolicyCatalog);
router.get('/catalog/:id', getPolicyDocument);
router.put('/catalog/:id', restrictTo('SOVEREIGN_ADMIN'), updatePolicyDocument);
router.get('/', listPolicies);
router.post('/', createPolicy);
router.put('/:id', updatePolicy);
router.delete('/:id', restrictTo('SOVEREIGN_ADMIN'), deactivatePolicy);

export default router;
