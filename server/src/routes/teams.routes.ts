import { Router } from 'express';
import { getTeams, getMyTeams, createTeam, getTeamDetails, addMember, removeMember, updateTeam, deleteTeam } from '../controllers/teams.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);

router.get('/', getTeams);
router.get('/mine', getMyTeams);
router.post('/', createTeam);
router.patch('/:id', updateTeam);
router.delete('/:id', deleteTeam);
router.get('/:id', getTeamDetails);
router.post('/members', addMember);
router.delete('/:teamId/members/:userId', removeMember);

export default router;
