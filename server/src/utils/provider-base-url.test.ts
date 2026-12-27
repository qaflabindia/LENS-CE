import { describe, it, expect } from 'vitest';
import { assertSafeProviderBaseUrl } from './provider-base-url.js';

describe('assertSafeProviderBaseUrl', () => {
    it('allows empty/undefined values (falls back to provider default)', () => {
        expect(() => assertSafeProviderBaseUrl('openai', undefined)).not.toThrow();
        expect(() => assertSafeProviderBaseUrl('openai', '')).not.toThrow();
    });

    it('allows public https URLs for cloud providers', () => {
        expect(() => assertSafeProviderBaseUrl('openai', 'https://api.openai.com/v1')).not.toThrow();
        expect(() => assertSafeProviderBaseUrl('openrouter', 'https://my-proxy.example.com/v1')).not.toThrow();
    });

    it('rejects private/loopback hosts for cloud providers', () => {
        expect(() => assertSafeProviderBaseUrl('openai', 'http://localhost:8080')).toThrow();
        expect(() => assertSafeProviderBaseUrl('openai', 'https://127.0.0.1/v1')).toThrow();
        expect(() => assertSafeProviderBaseUrl('anthropic', 'https://10.0.0.5/v1')).toThrow();
        expect(() => assertSafeProviderBaseUrl('anthropic', 'https://192.168.1.5/v1')).toThrow();
    });

    it('rejects non-https for cloud providers', () => {
        expect(() => assertSafeProviderBaseUrl('openai', 'http://api.openai.com/v1')).toThrow();
    });

    it('allows localhost for the ollama provider', () => {
        expect(() => assertSafeProviderBaseUrl('ollama', 'http://localhost:11434/v1')).not.toThrow();
        expect(() => assertSafeProviderBaseUrl('ollama', 'http://192.168.1.50:11434/v1')).not.toThrow();
    });

    it('blocks cloud metadata endpoints unconditionally, even for ollama', () => {
        expect(() => assertSafeProviderBaseUrl('ollama', 'http://169.254.169.254/latest/meta-data/')).toThrow();
        expect(() => assertSafeProviderBaseUrl('openai', 'http://169.254.169.254/latest/meta-data/')).toThrow();
    });

    it('rejects non-http(s) schemes', () => {
        expect(() => assertSafeProviderBaseUrl('openai', 'file:///etc/passwd')).toThrow();
        expect(() => assertSafeProviderBaseUrl('openai', 'javascript:alert(1)')).toThrow();
    });

    it('rejects malformed URLs', () => {
        expect(() => assertSafeProviderBaseUrl('openai', 'not a url')).toThrow();
    });
});
