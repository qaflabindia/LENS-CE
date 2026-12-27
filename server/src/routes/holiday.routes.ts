import { Router } from 'express';
import {
    getHolidaySets,
    getHolidaySetById,
    createHolidaySet,
    updateHolidaySet,
    deleteHolidaySet,
    addHolidays,
    updateHoliday,
    deleteHoliday,
} from '../controllers/holiday.controller.js';
import { protect, restrictTo } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);

router.get('/', getHolidaySets);
router.get('/:id', getHolidaySetById);
router.post('/', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), createHolidaySet);
router.put('/:id', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), updateHolidaySet);
router.delete('/:id', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), deleteHolidaySet);
router.post('/:id/holidays', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), addHolidays);
router.put('/:id/holidays/:holidayId', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), updateHoliday);
router.delete('/:id/holidays/:holidayId', restrictTo('ADMIN', 'SOVEREIGN_ADMIN'), deleteHoliday);

export default router;

