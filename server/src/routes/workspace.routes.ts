import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import {
    createWorkspaceFolder,
    deleteWorkspaceEntry,
    downloadEncryptedWorkspaceFile,
    downloadWorkspaceFile,
    listWorkspaceDirectory,
    listWorkspaceRoots,
    moveWorkspaceEntry,
    renameWorkspaceEntry,
    uploadWorkspaceFile,
} from '../controllers/workspace.controller.js';
import { workspaceFileUpload } from '../middleware/upload.middleware.js';

const router = Router();

router.use(protect);
router.use(restrictTo('DOER', 'REVIEWER', 'CLIENT', 'ADMIN', 'SOVEREIGN_ADMIN'));

router.get('/roots', listWorkspaceRoots);
router.get('/download', downloadWorkspaceFile);
router.get('/download/encrypted', downloadEncryptedWorkspaceFile);
router.post('/list', listWorkspaceDirectory);
router.post('/upload', workspaceFileUpload, uploadWorkspaceFile);
router.post('/delete', deleteWorkspaceEntry);
router.post('/folder', createWorkspaceFolder);
router.post('/move', moveWorkspaceEntry);
router.post('/rename', renameWorkspaceEntry);

export default router;
