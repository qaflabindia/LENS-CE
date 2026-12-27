import { Router } from 'express';
import * as projectsController from '../controllers/projects.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/', protect, projectsController.getProjects);

export default router;
