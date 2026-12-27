import type { Request, Response } from 'express';
import { AlumniStatus, InternalPostType, SkillVerificationSource } from '@prisma/client';
import { lixProfileService } from '../services/lix-profile.service.js';
import { signSsoToken } from '../lib/jwt.js';
import { isJsonRecord, type JsonRecord } from '../services/intelligence-exchange.types.js';

interface LensUser {
    id: string;
    orgId: string;
    role: string;
}

export async function issueExchangeSsoToken(req: Request, res: Response): Promise<void> {
    try {
        const user = req.user as LensUser;
        const profile = await lixProfileService.getMyLensProfile(user);
        if (!profile.publishedToExchange || !profile.exchangeHandle) {
            res.status(400).json({ error: { message: 'Profile is not published to LixedIn Exchange' } });
            return;
        }
        const token = signSsoToken({ exchangeHandle: profile.exchangeHandle, userId: user.id });
        res.json({ data: { token, exchangeHandle: profile.exchangeHandle } });
    } catch (err) {
        sendError(res, err, 'Failed to issue SSO token');
    }
}

export async function getMyLixProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getMyLensProfile(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get LENS Profile');
    }
}

export async function updateMyLixProfile(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            displayName?: string;
            headline?: string;
            location?: string | null;
            about?: string | null;
            visibilitySettings?: JsonRecord;
        };
        res.json({ data: await lixProfileService.updateMyLensProfile(req.user as LensUser, body) });
    } catch (err) {
        sendError(res, err, 'Failed to update LENS Profile');
    }
}

export async function publishMyLixProfile(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { exchangeHandle?: string | null };
        res.json({ data: await lixProfileService.publishMyLensProfile(req.user as LensUser, body) });
    } catch (err) {
        sendError(res, err, 'Failed to publish LENS Profile to Lixedin');
    }
}

export async function unpublishMyLixProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.unpublishMyLensProfile(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to unpublish LENS Profile from Lixedin');
    }
}

export async function getLixProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getLensProfile(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to get LENS Profile');
    }
}

export async function uploadMyAvatar(req: Request, res: Response): Promise<void> {
    try {
        if (!req.file) {
            res.status(400).json({ message: 'A photo file is required.' });
            return;
        }
        const data = await lixProfileService.uploadMyAvatar(req.user as LensUser, req.file);
        res.json({ data });
    } catch (err) {
        sendError(res, err, 'Failed to upload profile photo');
    }
}

export async function deleteMyAvatar(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteMyAvatar(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to remove profile photo');
    }
}

export async function getLixProfileAvatar(req: Request, res: Response): Promise<void> {
    try {
        const avatar = await lixProfileService.getAvatar(req.user as LensUser, req.params.did);
        res.set('Content-Type', avatar.mimeType);
        res.set('Cache-Control', 'private, max-age=300');
        res.send(avatar.data);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const status = message.includes('not found') ? 404 : 422;
        res.status(status).json({ error: 'Failed to load profile photo', message });
    }
}

export async function listLixDirectory(req: Request, res: Response): Promise<void> {
    try {
        const query = typeof req.query.q === 'string' ? req.query.q : undefined;
        res.json({ data: await lixProfileService.listDirectory(req.user as LensUser, query) });
    } catch (err) {
        sendError(res, err, 'Failed to list People Directory');
    }
}

export async function listVault(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.listVault(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to list Identity Vault');
    }
}

export async function getVaultCredential(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getVaultCredential(req.user as LensUser, req.params.credentialId) });
    } catch (err) {
        sendError(res, err, 'Failed to get vault credential');
    }
}

export async function verifyVaultCredential(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { credentialId?: string };
        if (!body.credentialId) {
            res.status(400).json({ message: 'credentialId is required.' });
            return;
        }
        res.json({ data: await lixProfileService.verifyVaultCredential(req.user as LensUser, body.credentialId) });
    } catch (err) {
        sendError(res, err, 'Failed to verify credential');
    }
}

export async function presentVaultCredentials(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { credentialIds?: string[]; challenge?: string };
        if (!Array.isArray(body.credentialIds)) {
            res.status(400).json({ message: 'credentialIds must be an array.' });
            return;
        }
        res.json({ data: await lixProfileService.createPresentation(req.user as LensUser, body.credentialIds, body.challenge) });
    } catch (err) {
        sendError(res, err, 'Failed to create DID Presentation');
    }
}

export async function importVaultCredential(req: Request, res: Response): Promise<void> {
    try {
        if (!isJsonRecord(req.body)) {
            res.status(400).json({ message: 'A credential payload is required.' });
            return;
        }
        res.status(201).json({ data: await lixProfileService.importCredential(req.user as LensUser, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to import credential');
    }
}

export async function attachEmployment(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            userId?: string;
            roleTitle?: string;
            department?: string;
            seniorityBand?: string;
            startDate?: string;
            permissions?: string[];
            managerDid?: string | null;
        };
        if (!body.userId || !body.roleTitle || !body.department || !body.seniorityBand) {
            res.status(400).json({ message: 'userId, roleTitle, department, and seniorityBand are required.' });
            return;
        }
        res.status(201).json({
            data: await lixProfileService.attachEmployment(req.user as LensUser, {
                userId: body.userId,
                roleTitle: body.roleTitle,
                department: body.department,
                seniorityBand: body.seniorityBand,
                startDate: body.startDate,
                permissions: body.permissions,
                managerDid: body.managerDid,
            }),
        });
    } catch (err) {
        sendError(res, err, 'Failed to attach employment');
    }
}

export async function detachEmployment(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            userId?: string;
            did?: string;
            endDate?: string;
            departureType?: string;
            performanceAttestation?: string | null;
        };
        if (!body.userId && !body.did) {
            res.status(400).json({ message: 'userId or did is required.' });
            return;
        }
        res.json({ data: await lixProfileService.detachEmployment(req.user as LensUser, body) });
    } catch (err) {
        sendError(res, err, 'Failed to detach employment');
    }
}

export async function getMyEmploymentHistory(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getEmploymentHistory(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get employment history');
    }
}

export async function getEmploymentHistoryByDid(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getEmploymentHistory(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to get employment history');
    }
}

export async function attestSkill(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            subjectDid?: string;
            skillName?: string;
            category?: string;
            verificationSource?: SkillVerificationSource;
            proficiencyLevel?: string;
            evidenceCount?: number;
        };
        const subjectDid = body.subjectDid?.trim();
        const skillName = body.skillName?.trim();
        const category = body.category?.trim();
        const verificationSource = parseSkillSource(body.verificationSource);
        if (!subjectDid || !skillName || !category) {
            res.status(400).json({ message: 'subjectDid, skillName, and category are required.' });
            return;
        }
        if (body.verificationSource !== undefined && !verificationSource) {
            res.status(400).json({ message: 'verificationSource is invalid.' });
            return;
        }
        if (body.evidenceCount !== undefined && (!Number.isInteger(body.evidenceCount) || body.evidenceCount < 1)) {
            res.status(400).json({ message: 'evidenceCount must be a positive integer.' });
            return;
        }
        res.status(201).json({
            data: await lixProfileService.attestSkill(req.user as LensUser, {
                subjectDid,
                skillName,
                category,
                verificationSource,
                proficiencyLevel: body.proficiencyLevel?.trim() || undefined,
                evidenceCount: body.evidenceCount,
            }),
        });
    } catch (err) {
        sendError(res, err, 'Failed to attest skill');
    }
}

export async function getMySkills(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getSkills(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get skills');
    }
}

export async function getSkillsByDid(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getSkills(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to get skills');
    }
}

export async function addSelfEmployment(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            orgName?: string;
            roleTitle?: string;
            department?: string;
            seniorityBand?: string;
            startDate?: string;
            endDate?: string | null;
            status?: 'CURRENT' | 'ALUMNI';
        };
        if (!body.orgName || !body.roleTitle || !body.startDate) {
            res.status(400).json({ message: 'orgName, roleTitle, and startDate are required.' });
            return;
        }
        res.status(201).json({
            data: await lixProfileService.addSelfEmployment(req.user as LensUser, {
                orgName: body.orgName,
                roleTitle: body.roleTitle,
                department: body.department,
                seniorityBand: body.seniorityBand,
                startDate: body.startDate,
                endDate: body.endDate,
                status: body.status,
            }),
        });
    } catch (err) {
        sendError(res, err, 'Failed to add employment record');
    }
}

export async function deleteSelfEmployment(req: Request, res: Response): Promise<void> {
    try {
        await lixProfileService.deleteSelfEmployment(req.user as LensUser, req.params.id);
        res.json({ data: { deleted: true } });
    } catch (err) {
        sendError(res, err, 'Failed to delete employment record');
    }
}

export async function addSelfSkill(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            skillName?: string;
            category?: string;
            proficiencyLevel?: string;
        };
        if (!body.skillName) {
            res.status(400).json({ message: 'skillName is required.' });
            return;
        }
        res.status(201).json({
            data: await lixProfileService.addSelfSkill(req.user as LensUser, {
                skillName: body.skillName,
                category: body.category,
                proficiencyLevel: body.proficiencyLevel,
            }),
        });
    } catch (err) {
        sendError(res, err, 'Failed to add skill');
    }
}

export async function deleteSelfSkill(req: Request, res: Response): Promise<void> {
    try {
        await lixProfileService.deleteSelfSkill(req.user as LensUser, req.params.id);
        res.json({ data: { deleted: true } });
    } catch (err) {
        sendError(res, err, 'Failed to delete skill');
    }
}

export async function getTaskDerivedSkills(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getTaskDerivedSkills(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get task-derived skills');
    }
}

export async function getCorporateProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getCorporateProfile(req.user as LensUser, req.params.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to get corporate profile');
    }
}

export async function updateCorporateProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.updateCorporateProfile(req.user as LensUser, req.params.orgId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to update corporate profile');
    }
}

export async function getOrgTeam(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getOrgTeam(req.user as LensUser, req.params.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to get org team');
    }
}

export async function getOrgAlumni(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getOrgAlumni(req.user as LensUser, req.params.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to get org alumni');
    }
}

export async function createInternalPost(req: Request, res: Response): Promise<void> {
    try {
        const input = parseInternalPostInput(req.body);
        if (!input) {
            res.status(400).json({ message: 'type, title, and description are required.' });
            return;
        }
        res.status(201).json({ data: await lixProfileService.createInternalPost(req.user as LensUser, req.params.orgId, input) });
    } catch (err) {
        sendError(res, err, 'Failed to create internal post');
    }
}

export async function listInternalPosts(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.listInternalPosts(req.user as LensUser, req.params.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to list internal posts');
    }
}

export async function updateInternalPost(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.updateInternalPost(req.user as LensUser, req.params.orgId, req.params.postId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to update internal post');
    }
}

export async function cancelInternalPost(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.cancelInternalPost(req.user as LensUser, req.params.orgId, req.params.postId) });
    } catch (err) {
        sendError(res, err, 'Failed to cancel internal post');
    }
}

export async function matchInternalPost(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.matchInternalPost(req.user as LensUser, req.params.orgId, req.params.postId) });
    } catch (err) {
        sendError(res, err, 'Failed to match internal post');
    }
}

export async function listMyAlumni(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.listAlumni(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to list alumni memberships');
    }
}

export async function optOutAlumni(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.setAlumniStatus(req.user as LensUser, req.params.orgDid, AlumniStatus.OPTED_OUT) });
    } catch (err) {
        sendError(res, err, 'Failed to opt out of alumni channel');
    }
}

export async function optInAlumni(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.setAlumniStatus(req.user as LensUser, req.params.orgDid, AlumniStatus.ACTIVE) });
    } catch (err) {
        sendError(res, err, 'Failed to opt into alumni channel');
    }
}

export async function listAlumniMembers(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.listAlumniMembers(req.user as LensUser, req.params.orgDid) });
    } catch (err) {
        sendError(res, err, 'Failed to list alumni members');
    }
}

export async function listConnections(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.listConnections(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to list connections');
    }
}

export async function requestConnection(req: Request, res: Response): Promise<void> {
    try {
        res.status(201).json({ data: await lixProfileService.requestConnection(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to request connection');
    }
}

export async function acceptConnection(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.acceptConnection(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to accept connection');
    }
}

export async function disconnect(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.disconnect(req.user as LensUser, req.params.did) });
    } catch (err) {
        sendError(res, err, 'Failed to disconnect');
    }
}

export async function getTalentGraph(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getTalentGraph(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get talent graph');
    }
}

export async function searchTalentGraph(req: Request, res: Response): Promise<void> {
    try {
        const skill = typeof req.query.skill === 'string' ? req.query.skill : undefined;
        res.json({ data: await lixProfileService.searchTalentGraph(req.user as LensUser, skill) });
    } catch (err) {
        sendError(res, err, 'Failed to search talent graph');
    }
}

export async function getTalentGaps(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.getTalentGaps(req.user as LensUser) });
    } catch (err) {
        sendError(res, err, 'Failed to get talent gaps');
    }
}

function parseSkillSource(value: unknown): SkillVerificationSource | undefined {
    return Object.values(SkillVerificationSource).includes(value as SkillVerificationSource)
        ? value as SkillVerificationSource
        : undefined;
}

function parseInternalPostInput(value: unknown) {
    if (!isJsonRecord(value)) return null;
    const type = value.type;
    if (!Object.values(InternalPostType).includes(type as InternalPostType)) return null;
    if (typeof value.title !== 'string' || typeof value.description !== 'string') return null;
    return {
        type: type as InternalPostType,
        title: value.title,
        description: value.description,
        requiredSkills: Array.isArray(value.requiredSkills) ? value.requiredSkills.filter((skill): skill is string => typeof skill === 'string') : [],
        preferredCertGrade: typeof value.preferredCertGrade === 'string' ? value.preferredCertGrade : null,
        duration: typeof value.duration === 'string' ? value.duration : null,
        compensation: typeof value.compensation === 'string' ? value.compensation : null,
        audienceScope: typeof value.audienceScope === 'string' ? value.audienceScope : undefined,
        closesAt: typeof value.closesAt === 'string' ? value.closesAt : null,
    };
}

// ── Education ────────────────────────────────────────────────────────────────

export async function addEducation(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            schoolName: string; degree?: string | null; fieldOfStudy?: string | null;
            startYear?: number | null; endYear?: number | null; grade?: string | null;
            description?: string | null; skills?: string[];
        };
        if (!body.schoolName) { res.status(400).json({ error: 'schoolName is required' }); return; }
        res.status(201).json({ data: await lixProfileService.addEducation(req.user as LensUser, body) });
    } catch (err) { sendError(res, err, 'Failed to add education record'); }
}

export async function deleteEducation(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteEducation(req.user as LensUser, req.params.id) });
    } catch (err) { sendError(res, err, 'Failed to delete education record'); }
}

// ── Certifications ────────────────────────────────────────────────────────────

export async function addCertification(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            name: string; issuingOrganisation: string; issueDate?: string | null;
            expiryDate?: string | null; doesNotExpire?: boolean;
            credentialId?: string | null; credentialUrl?: string | null;
        };
        if (!body.name || !body.issuingOrganisation) { res.status(400).json({ error: 'name and issuingOrganisation are required' }); return; }
        res.status(201).json({ data: await lixProfileService.addCertification(req.user as LensUser, body) });
    } catch (err) { sendError(res, err, 'Failed to add certification'); }
}

export async function deleteCertification(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteCertification(req.user as LensUser, req.params.id) });
    } catch (err) { sendError(res, err, 'Failed to delete certification'); }
}

// ── Projects ─────────────────────────────────────────────────────────────────

export async function addProject(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as {
            title: string; description?: string | null; projectUrl?: string | null;
            startDate?: string | null; endDate?: string | null; isCurrent?: boolean;
            skills?: string[];
        };
        if (!body.title) { res.status(400).json({ error: 'title is required' }); return; }
        res.status(201).json({ data: await lixProfileService.addProject(req.user as LensUser, body) });
    } catch (err) { sendError(res, err, 'Failed to add project'); }
}

export async function deleteProject(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteProject(req.user as LensUser, req.params.id) });
    } catch (err) { sendError(res, err, 'Failed to delete project'); }
}

// ── Languages ─────────────────────────────────────────────────────────────────

export async function addLanguage(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { language: string; proficiency?: string };
        if (!body.language) { res.status(400).json({ error: 'language is required' }); return; }
        res.status(201).json({ data: await lixProfileService.addLanguage(req.user as LensUser, { language: body.language, proficiency: body.proficiency ?? 'PROFESSIONAL_WORKING' }) });
    } catch (err) { sendError(res, err, 'Failed to add language'); }
}

export async function deleteLanguage(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteLanguage(req.user as LensUser, req.params.id) });
    } catch (err) { sendError(res, err, 'Failed to delete language'); }
}

export async function addOnlineProfile(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { platform: string; profileName?: string; url: string; displayOrder?: number };
        if (!body.platform?.trim()) { res.status(400).json({ error: 'platform is required' }); return; }
        if (!body.url?.trim()) { res.status(400).json({ error: 'url is required' }); return; }
        res.status(201).json({ data: await lixProfileService.addOnlineProfile(req.user as LensUser, body) });
    } catch (err) { sendError(res, err, 'Failed to save online profile'); }
}

export async function deleteOnlineProfile(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await lixProfileService.deleteOnlineProfile(req.user as LensUser, req.params.id) });
    } catch (err) { sendError(res, err, 'Failed to delete online profile'); }
}

function sendError(res: Response, err: unknown, fallback: string): void {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes('not found') ? 404 : message.includes('required') ? 400 : 422;
    res.status(status).json({ error: fallback, message });
}
