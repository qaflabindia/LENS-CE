import type { Router } from 'express';
import communityRoutes from './community-license.routes.js';
import { hasPrivateLicensing, loadPrivateRoutes } from './private-module.js';

const licenseRoutes: Router = hasPrivateLicensing
    ? (await loadPrivateRoutes()).default as Router
    : communityRoutes;

export default licenseRoutes;
