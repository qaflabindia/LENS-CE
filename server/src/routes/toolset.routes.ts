import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import { listToolsets, enableToolset, disableToolset } from '../controllers/toolset.controller.js';

const router = Router();

router.use(protect);
router.use(restrictTo('ADMIN', 'SOVEREIGN_ADMIN'));

// List all toolsets with live enabled/disabled state
router.get('/', listToolsets);

// Enable a toolset — ADMIN or SOVEREIGN_ADMIN
router.post('/:name/enable', enableToolset);

// Disable a toolset — SOVEREIGN_ADMIN only (enforced in controller)
router.post('/:name/disable', disableToolset);

export default router;
