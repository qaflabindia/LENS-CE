type UnknownRecord = Record<string, unknown>;

export interface LixProfileAccess {
    isOwner: boolean;
    isElevated: boolean;
    isConnected: boolean;
}

export interface LixProfileReadContext {
    viewerDid: string;
    activeOrgId: string;
    isSovereign: boolean;
}

const SUMMARY_FIELDS = [
    'id',
    'did',
    'orgId',
    'displayName',
    'headline',
    'resumeHeadline',
    'pronouns',
    'location',
    'locationCity',
    'locationRegion',
    'locationCountry',
    'about',
    'websiteUrl',
    'openToWork',
    'openToHiring',
    'openToServices',
    'followerCount',
    'avatarUpdatedAt',
    'publishedToExchange',
    'exchangeHandle',
    'exchangePublishedAt',
    'profileDltAnchorTxId',
    'lastVerifiedAt',
    'createdAt',
    'updatedAt',
] as const;

const EMPLOYMENT_FIELDS = [
    'id',
    'orgDid',
    'orgName',
    'orgLogoUrl',
    'roleTitle',
    'employmentType',
    'department',
    'seniorityBand',
    'location',
    'locationType',
    'startDate',
    'endDate',
    'status',
    'description',
    'skillsUsed',
    'mediaUrls',
    'contributions',
    'displayOrder',
] as const;

const SKILL_FIELDS = [
    'id',
    'skillName',
    'category',
    'verificationSource',
    'verifierDid',
    'verifiedAt',
    'evidenceCount',
    'proficiencyLevel',
] as const;

const EXTENDED_RECORD_SECTIONS = [
    'education',
    'certifications',
    'projects',
    'publications',
    'presentations',
    'patents',
    'languages',
    'volunteerExperience',
    'honorsAndAwards',
    'services',
    'recommendations',
    'itSkills',
    'onlineProfiles',
    'workSamples',
] as const;

const INTERNAL_RECORD_FIELDS = new Set([
    'pioDid',
    'orgId',
    'credentialVcId',
    'createdAt',
    'updatedAt',
]);

export function projectLixDirectoryProfile(profile: UnknownRecord): UnknownRecord {
    return {
        ...pick(profile, SUMMARY_FIELDS),
        subjectType: 'HUMAN',
        publishedAt: profile.exchangePublishedAt ?? null,
    };
}

export function canReadLixProfile(
    profile: {
        did: string;
        orgId: string;
        publishedToExchange: boolean;
    },
    context: LixProfileReadContext,
): boolean {
    return profile.did === context.viewerDid
        || profile.publishedToExchange
        || (context.isSovereign && profile.orgId === context.activeOrgId);
}

export function projectLixProfile(profile: UnknownRecord, access: LixProfileAccess): UnknownRecord {
    if (access.isOwner) return profile;
    const result: UnknownRecord = projectLixDirectoryProfile(profile);
    if (access.isElevated) {
        result.userId = profile.userId;
    }
    result.employment = canViewSection(profile.visibilitySettings, 'employment', access)
        ? records(profile.employment).map((record) => ({
            ...pick(record, EMPLOYMENT_FIELDS),
            ...(access.isElevated && record.orgId !== undefined ? { orgId: record.orgId } : {}),
        }))
        : [];
    result.skills = canViewSection(profile.visibilitySettings, 'skills', access)
        ? records(profile.skills).map((record) => pick(record, SKILL_FIELDS))
        : [];
    const canViewProfileRecords = canViewSection(profile.visibilitySettings, 'profile', access);
    for (const section of EXTENDED_RECORD_SECTIONS) {
        result[section] = canViewProfileRecords
            ? records(profile[section]).map(publicExtendedRecord)
            : [];
    }
    if (canViewSection(profile.visibilitySettings, 'authoredAssets', access)) {
        result.authoredAssets = profile.authoredAssets;
    }
    if (canViewSection(profile.visibilitySettings, 'reputation', access)) {
        result.reputation = profile.reputation;
    }
    return result;
}

export function canViewSection(
    visibilitySettings: unknown,
    section: string,
    access: LixProfileAccess,
): boolean {
    if (access.isOwner || access.isElevated) return true;
    const settings = record(visibilitySettings);
    const fallback = section === 'employment' ? 'network' : 'exchange';
    const visibility = typeof settings?.[section] === 'string'
        ? settings[section].toLowerCase()
        : fallback;
    return visibility === 'exchange'
        || visibility === 'public'
        || (visibility === 'network' && access.isConnected);
}

function publicExtendedRecord(value: UnknownRecord): UnknownRecord {
    return Object.fromEntries(
        Object.entries(value).filter(([key]) => !INTERNAL_RECORD_FIELDS.has(key)),
    );
}

function pick<T extends readonly string[]>(value: UnknownRecord, fields: T): UnknownRecord {
    return Object.fromEntries(
        fields
            .filter((field) => value[field] !== undefined)
            .map((field) => [field, value[field]]),
    );
}

function records(value: unknown): UnknownRecord[] {
    return Array.isArray(value)
        ? value.map(record).filter((entry): entry is UnknownRecord => entry !== null)
        : [];
}

function record(value: unknown): UnknownRecord | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value as UnknownRecord
        : null;
}
