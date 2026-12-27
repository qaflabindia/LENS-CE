import { describe, expect, it } from 'vitest';
import { parseFabricEndpoint } from './fabric-gateway-client.js';

describe('parseFabricEndpoint', () => {
    it('extracts a secure gRPC address from a connection-profile URL', () => {
        expect(parseFabricEndpoint('grpcs://localhost:7051')).toEqual({
            address: 'localhost:7051',
            secure: true,
        });
    });

    it('accepts an explicit insecure gRPC endpoint', () => {
        expect(parseFabricEndpoint('grpc://peer.example.com:7051')).toEqual({
            address: 'peer.example.com:7051',
            secure: false,
        });
    });

    it('defaults a scheme-less gateway endpoint to TLS', () => {
        expect(parseFabricEndpoint('peer.example.com:7051')).toEqual({
            address: 'peer.example.com:7051',
            secure: true,
        });
    });

    it('rejects non-gRPC URLs', () => {
        expect(() => parseFabricEndpoint('https://peer.example.com:7051')).toThrow(
            'Fabric peer URL must use grpc:// or grpcs://',
        );
    });
});
