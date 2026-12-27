export type SubjectType = 'HUMAN' | 'AGENT';
export type ConnectionStatus = 'SELF' | 'NONE' | 'PENDING' | 'ACCEPTED' | 'BLOCKED' | 'DECLINED';
export type AssetType = 'PAGE' | 'PROJECT' | 'COMPANY' | 'AGENT';

export interface ExchangeAsset {
    id: string;
    assetType: AssetType;
    name: string;
    description?: string | null;
    safetyLabel: string;
}

export interface ExchangeConnection {
    id: string;
    status: ConnectionStatus;
    connectionKind: string;
    requesterProfile?: ExchangeProfile;
    targetProfile?: ExchangeProfile;
}

export interface ExchangeProfile {
    id: string;
    slug: string;
    subjectType: SubjectType;
    subjectPersonaId?: string | null;
    displayName: string;
    headline: string;
    summary?: string | null;
    location?: string | null;
    pronouns?: string | null;
    professionalRole?: string | null;
    agentRole?: string | null;
    authorityMode?: string | null;
    profileLanguage: string;
    publicUrl?: string | null;
    trustScore: number;
    visibility: string;
    verificationStatus: string;
    safeExchangeMode: string;
    connectionStatus: ConnectionStatus;
    networkCount: number;
    lixedinProfileUrl?: string | null;
    capabilitiesSummary?: Record<string, unknown> | null;
    governanceSummary?: Record<string, unknown> | null;
    personaPassport?: PersonaPassport | null;
    ownedAssets: ExchangeAsset[];
    requestedConnections: ExchangeConnection[];
    receivedConnections: ExchangeConnection[];
}

export interface PersonaCapabilityGrant {
    id: string;
    capabilityName: string;
    category: string;
    maturityLevel: number;
    riskRating: string;
    decisionScope: string;
}

export interface PersonaTrustSnapshot {
    id: string;
    trustScore: number;
    reliabilityScore: number;
    accuracyScore: number;
    groundingScore: number;
    safetyScore: number;
    securityScore: number;
    auditabilityScore: number;
    measuredAt: string;
}

export interface PersonaPerformanceSnapshot {
    id: string;
    taskSuccessRate: number;
    escalationRate: number;
    humanAcceptanceRate: number;
    failureRate: number;
    policyViolationRate: number;
    measuredAt: string;
}

export interface PersonaIncident {
    id: string;
    severity: string;
    status: string;
    title: string;
    occurredAt: string;
}

export interface PersonaPassport {
    id: string;
    orgId: string;
    personaId: string;
    ownerUserId?: string | null;
    supervisorUserId?: string | null;
    did: string;
    digitalWorkerId: string;
    roleTitle: string;
    rolePurpose?: string | null;
    personaClass: string;
    personaType: string;
    version: string;
    operatingModel: string;
    trustScore: number;
    riskClassification: string;
    autonomyLevel: number;
    publishedToLixedin: boolean;
    lixedinHandle?: string | null;
    profileDltAnchorTxId?: string | null;
    controlBoundary?: Record<string, unknown> | null;
    cognitivityLayer?: Record<string, unknown> | null;
    memoryPolicy?: Record<string, unknown> | null;
    governancePolicy?: Record<string, unknown> | null;
    runtimeEnvelope?: Record<string, unknown> | null;
    persona: {
        id: string;
        name: string;
        role: string;
        title?: string | null;
        status: string;
    };
    capabilities: PersonaCapabilityGrant[];
    trustSnapshots: PersonaTrustSnapshot[];
    performanceSnapshots: PersonaPerformanceSnapshot[];
    incidents: PersonaIncident[];
}

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'SELF_EMPLOYED' | 'FREELANCE' | 'CONTRACT' | 'INTERNSHIP' | 'APPRENTICESHIP' | 'SEASONAL';
export type WorkLocationType = 'ON_SITE' | 'HYBRID' | 'REMOTE';
export type LanguageProficiency = 'ELEMENTARY' | 'LIMITED_WORKING' | 'PROFESSIONAL_WORKING' | 'FULL_PROFESSIONAL' | 'NATIVE_OR_BILINGUAL';
export type ITSkillProficiency = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
export type PatentStatus = 'FILED' | 'PUBLISHED' | 'GRANTED' | 'ABANDONED' | 'OTHER';
export type DesiredJobType = 'PERMANENT' | 'TEMPORARY' | 'CONTRACT' | 'FREELANCE' | 'INTERNSHIP' | 'OTHER';
export type PreferredShift = 'DAY' | 'NIGHT' | 'FLEXIBLE' | 'ANY';
export type GenderType = 'MALE' | 'FEMALE' | 'NON_BINARY' | 'PREFER_NOT_TO_SAY' | 'OTHER';
export type MaritalStatus = 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'PREFER_NOT_TO_SAY';
export type EducationLevel = 'DOCTORATE' | 'MASTERS' | 'GRADUATION' | 'DIPLOMA' | 'CLASS_XII' | 'CLASS_X' | 'OTHER';
export type EducationCourseType = 'FULL_TIME' | 'PART_TIME' | 'DISTANCE' | 'CORRESPONDENCE';

export interface EmploymentRecord {
    id: string;
    orgName: string;
    roleTitle: string;
    department: string;
    seniorityBand: string;
    status: 'CURRENT' | 'ALUMNI';
    startDate: string;
    endDate?: string | null;
    employmentType?: EmploymentType | null;
    locationType?: WorkLocationType | null;
    location?: string | null;
    description?: string | null;
    skillsUsed?: string[];
    noticePeriod?: string | null;
    displayOrder?: number;
}

export interface VerifiedSkillRecord {
    id: string;
    skillName: string;
    category: string;
    verificationSource: string;
    proficiencyLevel: string;
    evidenceCount: number;
}

export interface ITSkillRecord {
    id: string;
    skillName: string;
    version?: string | null;
    lastUsedYear?: number | null;
    experienceYears?: number | null;
    experienceMonths?: number | null;
    proficiency: ITSkillProficiency;
    displayOrder?: number;
}

export interface EducationRecord {
    id: string;
    schoolName: string;
    schoolLogoUrl?: string | null;
    degree?: string | null;
    fieldOfStudy?: string | null;
    educationLevel?: EducationLevel | null;
    courseType?: EducationCourseType | null;
    isPrimaryMaster?: boolean;
    startYear?: number | null;
    endYear?: number | null;
    grade?: string | null;
    activities?: string | null;
    description?: string | null;
    skills?: string[];
    displayOrder?: number;
}

export interface CertificationRecord {
    id: string;
    name: string;
    issuingOrganisation: string;
    issueDate?: string | null;
    expiryDate?: string | null;
    doesNotExpire?: boolean;
    credentialId?: string | null;
    credentialUrl?: string | null;
    displayOrder?: number;
}

export interface ProjectRecord {
    id: string;
    title: string;
    clientName?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    isCurrent?: boolean;
    associatedOrgName?: string | null;
    projectLocationType?: string | null;
    engagementType?: string | null;
    description?: string | null;
    projectUrl?: string | null;
    skills?: string[];
    displayOrder?: number;
}

export interface PublicationRecord {
    id: string;
    title: string;
    publisher: string;
    publicationDate?: string | null;
    publicationUrl?: string | null;
    description?: string | null;
    coAuthors?: string[];
    displayOrder?: number;
}

export interface PresentationRecord {
    id: string;
    title: string;
    presentedAt?: string | null;
    presentationUrl?: string | null;
    description?: string | null;
    displayOrder?: number;
}

export interface PatentRecord {
    id: string;
    title: string;
    patentNumber?: string | null;
    status: PatentStatus;
    filedDate?: string | null;
    grantedDate?: string | null;
    description?: string | null;
    inventors?: string[];
    displayOrder?: number;
}

export interface LanguageRecord {
    id: string;
    language: string;
    proficiency: LanguageProficiency;
    canRead?: boolean;
    canWrite?: boolean;
    canSpeak?: boolean;
}

export interface VolunteerRecord {
    id: string;
    organisation: string;
    role: string;
    cause?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    isCurrent?: boolean;
    description?: string | null;
    displayOrder?: number;
}

export interface HonorRecord {
    id: string;
    title: string;
    issuedBy?: string | null;
    associatedWith?: string | null;
    issueDate?: string | null;
    description?: string | null;
    displayOrder?: number;
}

export interface ServiceRecord {
    id: string;
    name: string;
    category?: string | null;
    description?: string | null;
    displayOrder?: number;
}

export interface RecommendationRecord {
    id: string;
    recommenderName: string;
    recommenderTitle: string;
    recommenderPhotoUrl?: string | null;
    relationshipDescription?: string | null;
    recommendationDate?: string | null;
    recommendationText: string;
    displayOrder?: number;
}

export interface OnlineProfileRecord {
    id: string;
    platform: string;
    profileName: string;
    url: string;
    displayOrder?: number;
}

export interface WorkSampleRecord {
    id: string;
    title: string;
    url: string;
    description?: string | null;
    displayOrder?: number;
}

export interface CareerProfileRecord {
    id: string;
    currentIndustry?: string | null;
    department?: string | null;
    roleCategory?: string | null;
    jobRole?: string | null;
    desiredJobType?: DesiredJobType | null;
    preferredShift?: PreferredShift | null;
    preferredWorkLocations?: string[];
    expectedSalaryCurrency?: string | null;
    expectedSalaryAmount?: number | null;
    expectedSalaryNegotiable?: boolean;
}

export interface PersonalDetailRecord {
    id: string;
    gender?: GenderType | null;
    maritalStatus?: MaritalStatus | null;
    dateOfBirth?: string | null;
    category?: string | null;
    nationality?: string | null;
    homeCity?: string | null;
    homeState?: string | null;
    homeCountry?: string | null;
}

export interface LensProfile {
    did: string;
    userId: string;
    orgId: string;
    displayName: string;
    headline: string;
    resumeHeadline?: string | null;
    location?: string | null;
    locationCity?: string | null;
    locationRegion?: string | null;
    locationCountry?: string | null;
    about?: string | null;
    pronouns?: string | null;
    websiteUrl?: string | null;
    openToWork?: boolean;
    openToHiring?: boolean;
    openToServices?: boolean;
    followerCount?: number;
    noticePeriod?: string | null;
    noticePeriodDays?: number | null;
    currentSalaryCurrency?: string | null;
    currentSalaryAmount?: number | null;
    totalExperienceYears?: number | null;
    totalExperienceMonths?: number | null;
    publishedToExchange: boolean;
    exchangeHandle?: string | null;
    profileDltAnchorTxId?: string | null;
    hasAvatar?: boolean;
    avatarUpdatedAt?: string | null;
    employment: EmploymentRecord[];
    skills: VerifiedSkillRecord[];
    itSkills?: ITSkillRecord[];
    education?: EducationRecord[];
    certifications?: CertificationRecord[];
    projects?: ProjectRecord[];
    publications?: PublicationRecord[];
    presentations?: PresentationRecord[];
    patents?: PatentRecord[];
    languages?: LanguageRecord[];
    volunteerExperience?: VolunteerRecord[];
    honorsAndAwards?: HonorRecord[];
    services?: ServiceRecord[];
    recommendations?: RecommendationRecord[];
    onlineProfiles?: OnlineProfileRecord[];
    workSamples?: WorkSampleRecord[];
    careerProfile?: CareerProfileRecord | null;
    personalDetail?: PersonalDetailRecord | null;
    connectionCount: number;
    identityCompleteness: number;
}

export interface VaultCredential {
    id: string;
    credentialType: string;
    issuerDid: string;
    subjectDid: string;
    status: string;
    anchorTxId?: string | null;
    issuedAt: string;
}

export interface CorporateProfile {
    orgId: string;
    orgDid: string;
    displayName: string;
    verificationStatus: string;
    teamCount: number;
    alumniCount: number;
    openPostCount: number;
}

