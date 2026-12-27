import { Router } from 'express';
import { listSkills, getSkill, createSkill, updateSkill, deleteSkill } from '../controllers/skills.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);

router.get('/', listSkills);
router.get('/:name', getSkill);
router.post('/', createSkill);
router.put('/:name', updateSkill);
router.delete('/:name', deleteSkill);

export default router;
