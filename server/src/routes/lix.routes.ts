import { Router } from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { avatarUpload } from '../middleware/upload.middleware.js';
import {
    acceptConnection,
    addCertification,
    addEducation,
    addLanguage,
    addOnlineProfile,
    addProject,
    attachEmployment,
    attestSkill,
    cancelInternalPost,
    createInternalPost,
    deleteCertification,
    deleteEducation,
    deleteLanguage,
    deleteMyAvatar,
    deleteOnlineProfile,
    deleteProject,
    detachEmployment,
    disconnect,
    getCorporateProfile,
    getEmploymentHistoryByDid,
    getLixProfile,
    getLixProfileAvatar,
    getMyEmploymentHistory,
    getMyLixProfile,
    getMySkills,
    getOrgAlumni,
    getOrgTeam,
    getSkillsByDid,
    getTalentGaps,
    getTalentGraph,
    getTaskDerivedSkills,
    getVaultCredential,
    importVaultCredential,
    listAlumniMembers,
    listConnections,
    listInternalPosts,
    listLixDirectory,
    listMyAlumni,
    listVault,
    matchInternalPost,
    optInAlumni,
    optOutAlumni,
    presentVaultCredentials,
    publishMyLixProfile,
    requestConnection,
    searchTalentGraph,
    unpublishMyLixProfile,
    updateCorporateProfile,
    updateInternalPost,
    updateMyLixProfile,
    uploadMyAvatar,
    verifyVaultCredential,
    addSelfEmployment,
    deleteSelfEmployment,
    addSelfSkill,
    deleteSelfSkill,
    issueExchangeSsoToken,
} from '../controllers/lix-profile.controller.js';
import {
    addLixPersonaIncident,
    addLixPersonaPerformanceSnapshot,
    addLixPersonaTrustSnapshot,
    getLixPersona,
    listLixPersonas,
    publishLixPersona,
    unpublishLixPersona,
    updateLixPersona,
    upsertLixPersonaCapability,
} from '../controllers/lix-persona.controller.js';

const router = Router();

router.use(protect);

router.post('/auth/sso-token', issueExchangeSsoToken);

router.get('/profile', getMyLixProfile);
router.put('/profile', updateMyLixProfile);
router.post('/profile/publish', publishMyLixProfile);
router.post('/profile/unpublish', unpublishMyLixProfile);
router.post('/profile/avatar', avatarUpload, uploadMyAvatar);
router.delete('/profile/avatar', deleteMyAvatar);
router.get('/profile/:did/avatar', getLixProfileAvatar);
router.get('/profile/:did', getLixProfile);
router.get('/directory', listLixDirectory);

router.get('/personas', listLixPersonas);
router.get('/personas/:personaId', getLixPersona);
router.put('/personas/:personaId/passport', updateLixPersona);
router.post('/personas/:personaId/publish', publishLixPersona);
router.post('/personas/:personaId/unpublish', unpublishLixPersona);
router.post('/personas/:personaId/capabilities', upsertLixPersonaCapability);
router.post('/personas/:personaId/trust-snapshots', addLixPersonaTrustSnapshot);
router.post('/personas/:personaId/performance-snapshots', addLixPersonaPerformanceSnapshot);
router.post('/personas/:personaId/incidents', addLixPersonaIncident);

router.get('/vault', listVault);
router.post('/vault/verify', verifyVaultCredential);
router.post('/vault/present', presentVaultCredentials);
router.post('/vault/import', importVaultCredential);
router.get('/vault/:credentialId', getVaultCredential);

router.post('/employment', addSelfEmployment);
router.delete('/employment/:id', deleteSelfEmployment);
router.post('/employment/attach', attachEmployment);
router.post('/employment/detach', detachEmployment);
router.get('/employment/history', getMyEmploymentHistory);
router.get('/employment/history/:did', getEmploymentHistoryByDid);

router.post('/skills', addSelfSkill);
router.delete('/skills/:id', deleteSelfSkill);
router.post('/skills/attest', attestSkill);
router.get('/skills/mine', getMySkills);
router.get('/skills/task-derived', getTaskDerivedSkills);
router.get('/skills/:did', getSkillsByDid);

router.get('/org/:orgId/profile', getCorporateProfile);
router.put('/org/:orgId/profile', updateCorporateProfile);
router.get('/org/:orgId/team', getOrgTeam);
router.get('/org/:orgId/alumni', getOrgAlumni);
router.post('/org/:orgId/posts', createInternalPost);
router.get('/org/:orgId/posts', listInternalPosts);
router.put('/org/:orgId/posts/:postId', updateInternalPost);
router.delete('/org/:orgId/posts/:postId', cancelInternalPost);
router.get('/org/:orgId/posts/:postId/matches', matchInternalPost);

router.get('/alumni', listMyAlumni);
router.post('/alumni/:orgDid/opt-out', optOutAlumni);
router.post('/alumni/:orgDid/opt-in', optInAlumni);
router.get('/alumni/:orgDid/members', listAlumniMembers);

router.get('/connections', listConnections);
router.post('/connections/:did/request', requestConnection);
router.post('/connections/:did/accept', acceptConnection);
router.delete('/connections/:did', disconnect);

router.get('/talent-graph', getTalentGraph);
router.get('/talent-graph/search', searchTalentGraph);
router.get('/talent-graph/gaps', getTalentGaps);

// ── Extended profile section endpoints ───────────────────────────────────────
router.post('/education', addEducation);
router.delete('/education/:id', deleteEducation);

router.post('/certifications', addCertification);
router.delete('/certifications/:id', deleteCertification);

router.post('/projects', addProject);
router.delete('/projects/:id', deleteProject);

router.post('/languages', addLanguage);
router.delete('/languages/:id', deleteLanguage);

router.post('/online-profiles', addOnlineProfile);
router.delete('/online-profiles/:id', deleteOnlineProfile);

export default router;
