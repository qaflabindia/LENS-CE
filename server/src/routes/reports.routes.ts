import { Router } from 'express';
import { getInsights, getExportData, exportXlsx } from '../controllers/reports.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);

router.get('/insights', getInsights);
router.get('/export', getExportData);
router.get('/export-xlsx', exportXlsx);

export default router;
