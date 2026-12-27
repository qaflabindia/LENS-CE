import {
    createDecipheriv,
    createPublicKey,
    diffieHellman,
    generateKeyPairSync,
    hkdfSync,
} from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
    deviceGovernancePolicyFromSettings,
    encryptForX25519PublicKey,
} from './device-trust.service.js';

describe('device trust governance', () => {
    it('defaults mobile transfers to paired and download-disabled', () => {
        expect(deviceGovernancePolicyFromSettings(null)).toEqual({
            requirePairingForMobile: true,
            allowDownloadsOnPairedDevices: false,
        });
    });

    it('reads explicit Hub device governance', () => {
        expect(deviceGovernancePolicyFromSettings({
            deviceGovernance: {
                requirePairingForMobile: true,
                allowDownloadsOnPairedDevices: true,
            },
        })).toEqual({
            requirePairingForMobile: true,
            allowDownloadsOnPairedDevices: true,
        });
    });

    it('encrypts a transfer only the paired device key can decrypt', () => {
        const recipient = generateKeyPairSync('x25519');
        const recipientJwk = recipient.publicKey.export({ format: 'jwk' });
        const payload = Buffer.from('governed workspace file');
        const envelope = encryptForX25519PublicKey(
            Buffer.from(recipientJwk.x!, 'base64url').toString('base64'),
            payload,
        );

        const ephemeralPublicKey = createPublicKey({
            key: {
                kty: 'OKP',
                crv: 'X25519',
                x: Buffer.from(envelope.ephemeralPublicKey, 'base64').toString('base64url'),
            },
            format: 'jwk',
        });
        const nonce = Buffer.from(envelope.nonce, 'base64');
        const sharedSecret = diffieHellman({
            privateKey: recipient.privateKey,
            publicKey: ephemeralPublicKey,
        });
        const key = Buffer.from(hkdfSync(
            'sha256',
            sharedSecret,
            nonce,
            Buffer.from('lens-file-transfer-v1'),
            32,
        ));
        const decipher = createDecipheriv('aes-256-gcm', key, nonce);
        decipher.setAuthTag(Buffer.from(envelope.authenticationTag, 'base64'));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
            decipher.final(),
        ]);

        expect(decrypted).toEqual(payload);
    });
});
