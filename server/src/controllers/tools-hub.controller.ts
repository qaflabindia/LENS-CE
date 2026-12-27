import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma.js';
import { TenantSecretVaultService } from '../services/tenant-secret-vault.service.js';
import { AppError } from '../lib/app-error.js';

const vault = new TenantSecretVaultService();

// ── MCP Servers ───────────────────────────────────────────────────────────────

export const listMcpServers = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const servers = await prisma.mcpServerConfig.findMany({
            where: { orgId },
            orderBy: { createdAt: 'desc' },
        });
        res.json({ status: 'success', data: servers });
    } catch (err) { next(err); }
};

export const upsertMcpServer = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { name, transport, url, command, args, description, allowedEnvVars } = req.body;
        if (!name || !transport) throw new AppError('name and transport are required', 400);

        const server = await prisma.mcpServerConfig.upsert({
            where: { orgId_name: { orgId, name } },
            create: { orgId, name, transport, url: url || null, command: command || null, args: args || null, description: description || null, allowedEnvVars: allowedEnvVars || null },
            update: { transport, url: url || null, command: command || null, args: args || null, description: description || null, allowedEnvVars: allowedEnvVars || null },
        });
        res.json({ status: 'success', data: server });
    } catch (err: any) { next(err instanceof AppError ? err : new AppError(err.message, 400)); }
};

export const deleteMcpServer = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { name } = req.params;
        await prisma.mcpServerConfig.deleteMany({ where: { orgId, name } });
        res.json({ status: 'success' });
    } catch (err) { next(err); }
};

// ── Secret Vault ──────────────────────────────────────────────────────────────

export const listVaultKeys = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const entries = await prisma.tenantSecretVaultEntry.findMany({
            where: { orgId },
            select: { id: true, secretKey: true, createdAt: true, updatedAt: true },
            orderBy: { createdAt: 'desc' },
        });
        res.json({ status: 'success', data: entries });
    } catch (err) { next(err); }
};

export const upsertVaultSecret = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const { secretKey, secretValue } = req.body;
        if (!secretKey || !secretValue) throw new AppError('secretKey and secretValue are required', 400);
        await vault.upsertSecret(orgId, secretKey, secretValue, userId);
        res.json({ status: 'success' });
    } catch (err: any) { next(err instanceof AppError ? err : new AppError(err.message, 400)); }
};

export const deleteVaultSecret = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { key } = req.params;
        await prisma.tenantSecretVaultEntry.deleteMany({ where: { orgId, secretKey: key } });
        res.json({ status: 'success' });
    } catch (err) { next(err); }
};

// ── LLM Providers (read from admin service, surfaced here for Tools Hub) ─────

export const listProviderConfigs = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const providers = await prisma.agentProviderConfig.findMany({
            where: { orgId },
            select: { id: true, providerKey: true, model: true, enabled: true, createdAt: true, updatedAt: true },
            orderBy: { providerKey: 'asc' },
        });
        res.json({ status: 'success', data: providers });
    } catch (err) { next(err); }
};
