import { Router } from 'express';
import { createSchedule, getSchedules, importSchedules, rollbackSchedule, updateSchedule } from '../controllers/scheduler.controller.js';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { createScheduleSchema } from '../schemas/scheduler.schema.js';
import { uploadSingleExcel } from '../middleware/upload.middleware.js';

const router = Router();

router.use(protect);

// Only Clients, Reviewers, and Admins can manage schedules
router.post('/', restrictTo('CLIENT', 'REVIEWER', 'ADMIN'), validate(createScheduleSchema), createSchedule);
router.post('/import', restrictTo('CLIENT', 'REVIEWER', 'ADMIN'), uploadSingleExcel, importSchedules);
router.get('/', getSchedules);
router.patch('/:id', restrictTo('CLIENT', 'REVIEWER', 'ADMIN'), updateSchedule);
router.delete('/:id', restrictTo('CLIENT', 'REVIEWER', 'ADMIN'), rollbackSchedule);

export default router;
