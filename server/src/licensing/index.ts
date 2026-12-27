import { communityLicenseService, type LicenseGate } from './community-license.service.js';
import { hasPrivateLicensing, loadPrivateService } from './private-module.js';

export const licenseService: LicenseGate = hasPrivateLicensing
    ? (await loadPrivateService()).licenseService as LicenseGate
    : communityLicenseService;
