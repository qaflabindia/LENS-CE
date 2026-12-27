import { Router } from 'express';
import {
    createPairingCode,
    getPolicy,
    getStatus,
    listDevices,
    pairDevice,
    revokeDevice,
    updatePolicy,
} from '../controllers/device-trust.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.post('/pair', pairDevice);
router.use(protect);
router.get('/status', getStatus);
router.get('/policy', getPolicy);
router.patch('/policy', updatePolicy);
router.post('/pairing-codes', createPairingCode);
router.get('/devices', listDevices);
router.patch('/devices/:id/revoke', revokeDevice);

export default router;
