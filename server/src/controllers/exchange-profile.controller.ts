import type { Request, Response } from 'express';
import {
    ExchangeConnectionStatus,
    ExchangeOwnedAssetType,
    ExchangeProfileVisibility,
    ExchangeSubjectType,
    ExchangeTrustScope,
} from '@prisma/client';
import { exchangeProfileService } from '../services/exchange-profile.service.js';

interface LensUser {
    id: string;
    orgId: string;
    role: string;
}

export async function listExchangeProfiles(req: Request, res: Response): Promise<void> {
    try {
        const subjectType = parseSubjectType(req.query.type);
        const profiles = await exchangeProfileService.listProfiles(req.user as LensUser, subjectType);
        res.json({ data: profiles });
    } catch (err) {
        sendError(res, err, 'Failed to list Exchange profiles');
    }
}

export async function getMyExchangeProfile(req: Request, res: Response): Promise<void> {
    try {
        const profile = await exchangeProfileService.getMyProfile(req.user as LensUser);
        res.json({ data: profile });
    } catch (err) {
        sendError(res, err, 'Failed to get your Exchange profile');
    }
}

export async function getExchangeProfile(req: Request, res: Response): Promise<void> {
    try {
        const profile = await exchangeProfileService.getProfile(req.user as LensUser, req.params.idOrSlug);
        res.json({ data: profile });
    } catch (err) {
        sendError(res, err, 'Failed to get Exchange profile');
    }
}

export async function updateExchangeProfile(req: Request, res: Response): Promise<void> {
    try {
        const input = req.body as {
            headline?: string;
            summary?: string | null;
            location?: string | null;
            avatarUrl?: string | null;
            coverUrl?: string | null;
            profileLanguage?: string;
            publicUrl?: string | null;
            pronouns?: string | null;
            professionalRole?: string | null;
            visibility?: ExchangeProfileVisibility;
        };
        const profile = await exchangeProfileService.updateProfile(req.user as LensUser, req.params.id, input);
        res.json({ data: profile });
    } catch (err) {
        sendError(res, err, 'Failed to update Exchange profile');
    }
}

export async function addExchangeOwnedAsset(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            assetType?: ExchangeOwnedAssetType;
            assetId?: string | null;
            name?: string;
            description?: string | null;
            visibility?: ExchangeProfileVisibility;
            safetyLabel?: string;
            metadata?: Record<string, unknown> | null;
        };
        if (!body.assetType || !Object.values(ExchangeOwnedAssetType).includes(body.assetType)) {
            res.status(400).json({ message: 'assetType is required.' });
            return;
        }
        if (!body.name?.trim()) {
            res.status(400).json({ message: 'name is required.' });
            return;
        }
        const asset = await exchangeProfileService.addOwnedAsset(req.user as LensUser, req.params.id, {
            assetType: body.assetType,
            assetId: body.assetId,
            name: body.name,
            description: body.description,
            visibility: body.visibility,
            safetyLabel: body.safetyLabel,
            metadata: body.metadata,
        });
        res.status(201).json({ data: asset });
    } catch (err) {
        sendError(res, err, 'Failed to add Exchange asset');
    }
}

export async function requestExchangeConnection(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            requesterProfileId?: string | null;
            targetProfileId?: string;
            trustScope?: ExchangeTrustScope;
        };
        if (!body.targetProfileId) {
            res.status(400).json({ message: 'targetProfileId is required.' });
            return;
        }
        const connection = await exchangeProfileService.requestConnection(req.user as LensUser, {
            requesterProfileId: body.requesterProfileId,
            targetProfileId: body.targetProfileId,
            trustScope: body.trustScope,
        });
        res.status(201).json({ data: connection });
    } catch (err) {
        sendError(res, err, 'Failed to request Exchange connection');
    }
}

export async function respondToExchangeConnection(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { status?: ExchangeConnectionStatus };
        if (
            body.status !== ExchangeConnectionStatus.ACCEPTED &&
            body.status !== ExchangeConnectionStatus.DECLINED &&
            body.status !== ExchangeConnectionStatus.BLOCKED
        ) {
            res.status(400).json({ message: 'status must be ACCEPTED, DECLINED, or BLOCKED.' });
            return;
        }
        const connection = await exchangeProfileService.respondToConnection(
            req.user as LensUser,
            req.params.id,
            body.status,
        );
        res.json({ data: connection });
    } catch (err) {
        sendError(res, err, 'Failed to respond to Exchange connection');
    }
}

function parseSubjectType(value: unknown): ExchangeSubjectType | undefined {
    if (value === ExchangeSubjectType.HUMAN || value === 'human') return ExchangeSubjectType.HUMAN;
    if (value === ExchangeSubjectType.AGENT || value === 'agent') return ExchangeSubjectType.AGENT;
    return undefined;
}

function sendError(res: Response, err: unknown, fallback: string): void {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes('not found') ? 404 : 422;
    res.status(status).json({ error: fallback, message });
}
