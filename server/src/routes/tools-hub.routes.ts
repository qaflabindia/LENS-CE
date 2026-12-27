import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import {
    listMcpServers, upsertMcpServer, deleteMcpServer,
    listVaultKeys, upsertVaultSecret, deleteVaultSecret,
    listProviderConfigs,
} from '../controllers/tools-hub.controller.js';

const router = Router();
router.use(protect);
router.use(restrictTo('ADMIN', 'SOVEREIGN_ADMIN'));

// MCP Servers
router.get('/mcp-servers', listMcpServers);
router.put('/mcp-servers', upsertMcpServer);
router.delete('/mcp-servers/:name', deleteMcpServer);

// Secret Vault
router.get('/vault', listVaultKeys);
router.put('/vault', upsertVaultSecret);
router.delete('/vault/:key', deleteVaultSecret);

// LLM Providers (read-only here; mutations stay in /admin/agent-providers)
router.get('/providers', listProviderConfigs);

export default router;
