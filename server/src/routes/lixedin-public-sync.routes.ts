import { Router } from 'express';
import { receiveCareerRelevance, receivePublicExchangeProfileSync } from '../controllers/lixedin-public-sync.controller.js';

const router = Router();

router.post('/profile-edit', receivePublicExchangeProfileSync);
router.post('/career-relevance', receiveCareerRelevance);

export default router;
