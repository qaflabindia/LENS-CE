import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import { uploadSingleExcel } from '../middleware/upload.middleware.js';

const router = Router();

// Protect all routes
router.use(protect);

// Current user profile
router.get('/me', userController.getMe);
router.post('/me/heartbeat', userController.heartbeat);

router.get('/', userController.getAllUsers);
router.get('/:id', userController.getUser);

// Restrict these routes to ADMIN only
router.use(restrictTo('ADMIN'));
router.post('/', userController.createUser);
router.post('/batch', userController.batchCreateUsers);
router.post('/import', uploadSingleExcel, userController.importUsers);
router.patch('/:id', userController.updateUser);
router.delete('/:id', userController.deleteUser);

export default router;
