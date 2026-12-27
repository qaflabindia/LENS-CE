import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ToolsetAvailabilityService } from './toolset-availability.service.js';

describe('ToolsetAvailabilityService', () => {
    let service: ToolsetAvailabilityService;

    beforeEach(() => {
        // Isolate each test: use a known base set so defaults don't leak into assertions.
        process.env.LENS_ENABLED_TOOLSETS = 'known_base_toolset';
        service = new ToolsetAvailabilityService();
    });

    afterEach(() => {
        delete process.env.LENS_ENABLED_TOOLSETS;
    });

    it('returns true for a toolset in the base set', () => {
        expect(service.isEnabled('known_base_toolset')).toBe(true);
    });

    it('returns false for a toolset not in the base set', () => {
        expect(service.isEnabled('nonexistent_toolset')).toBe(false);
    });

    it('enableGlobally makes the toolset available immediately', () => {
        service.enableGlobally('internet_search');
        expect(service.isEnabled('internet_search')).toBe(true);
    });

    it('does not expose enableForSession or enableForTask (approval flow removed)', () => {
        expect((service as any).enableForSession).toBeUndefined();
        expect((service as any).enableForTask).toBeUndefined();
    });

    it('isEnabled accepts no session or task parameters — platform-level only', () => {
        // Signature is isEnabled(toolset: string): boolean — no extra args
        expect(service.isEnabled('known_base_toolset')).toBe(true);
    });

    it('uses defaults when LENS_ENABLED_TOOLSETS is not set', () => {
        delete process.env.LENS_ENABLED_TOOLSETS;
        const defaultService = new ToolsetAvailabilityService();
        // pdf_renderer is in DEFAULT_ENABLED
        expect(defaultService.isEnabled('pdf_renderer')).toBe(true);
        // code_executor and mcp are HIGH RISK (arbitrary execution / SSRF-capable
        // fetch) and require explicit operator opt-in — never default-on.
        expect(defaultService.isEnabled('code_executor')).toBe(false);
        expect(defaultService.isEnabled('mcp')).toBe(false);
    });
});
