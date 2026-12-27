import * as grpc from '@grpc/grpc-js';
import { connect, signers, type Contract } from '@hyperledger/fabric-gateway';
import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

type JsonObject = Record<string, unknown>;

interface FabricEndpoint {
    address: string;
    secure: boolean;
}

export interface FabricGatewayConnection {
    contract: Contract;
    close(): void;
}

function asObject(value: unknown, label: string): JsonObject {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new TypeError(`${label} must be an object`);
    }
    return value as JsonObject;
}

function asString(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`${label} must be a non-empty string`);
    }
    return value;
}

function readJsonObject(filePath: string, label: string): JsonObject {
    return asObject(JSON.parse(readFileSync(filePath, 'utf8')) as unknown, label);
}

export function parseFabricEndpoint(value: string): FabricEndpoint {
    const withProtocol = value.includes('://') ? value : `grpcs://${value}`;
    const endpoint = new URL(withProtocol);
    if (endpoint.protocol !== 'grpc:' && endpoint.protocol !== 'grpcs:') {
        throw new RangeError('Fabric peer URL must use grpc:// or grpcs://');
    }
    if (!endpoint.hostname) throw new RangeError('Fabric peer URL must include a hostname');
    return {
        address: endpoint.port ? `${endpoint.hostname}:${endpoint.port}` : endpoint.hostname,
        secure: endpoint.protocol === 'grpcs:',
    };
}

function tlsRootCertificate(peer: JsonObject): Buffer | undefined {
    if (process.env.FABRIC_TLS_CERT_PATH) return readFileSync(path.resolve(process.env.FABRIC_TLS_CERT_PATH));
    if (!peer.tlsCACerts) return undefined;
    const tlsCACerts = asObject(peer.tlsCACerts, 'peer.tlsCACerts');
    if (typeof tlsCACerts.pem === 'string') return Buffer.from(tlsCACerts.pem);
    if (Array.isArray(tlsCACerts.pem) && tlsCACerts.pem.every((entry) => typeof entry === 'string')) {
        return Buffer.from(tlsCACerts.pem.join('\n'));
    }
    throw new TypeError('peer.tlsCACerts.pem must be a string or string array');
}

function hostnameOverride(peer: JsonObject): string | undefined {
    if (process.env.FABRIC_GATEWAY_HOST_ALIAS) return process.env.FABRIC_GATEWAY_HOST_ALIAS;
    if (!peer.grpcOptions) return undefined;
    const options = asObject(peer.grpcOptions, 'peer.grpcOptions');
    const value = options['ssl-target-name-override'] ?? options.hostnameOverride;
    return typeof value === 'string' && value.trim() ? value : undefined;
}

export function connectFabricGateway(): FabricGatewayConnection {
    const profilePath = process.env.FABRIC_CONNECTION_PROFILE;
    if (!profilePath) throw new Error('FABRIC_CONNECTION_PROFILE is required when ledger mock mode is disabled.');

    const profile = readJsonObject(path.resolve(profilePath), 'Fabric connection profile');
    const peers = asObject(profile.peers, 'connection profile peers');
    const peerName = process.env.FABRIC_PEER_NAME || Object.keys(peers)[0];
    if (!peerName) throw new Error('Fabric connection profile contains no peers');
    const peer = asObject(peers[peerName], `connection profile peer ${peerName}`);
    const peerUrl = process.env.FABRIC_GATEWAY_ENDPOINT
        || process.env.FABRIC_PEER_URL
        || asString(peer.url, `connection profile peer ${peerName}.url`);
    const endpoint = parseFabricEndpoint(peerUrl);
    const rootCertificate = tlsRootCertificate(peer);
    const hostAlias = hostnameOverride(peer);
    const channelCredentials = endpoint.secure
        ? grpc.credentials.createSsl(rootCertificate)
        : grpc.credentials.createInsecure();
    const walletPath = path.resolve(process.env.FABRIC_WALLET_PATH || './wallet');
    const identityLabel = process.env.FABRIC_USER || 'appUser';
    const storedIdentity = readJsonObject(path.join(walletPath, `${identityLabel}.id`), `Fabric identity ${identityLabel}`);
    if (storedIdentity.type !== 'X.509') throw new TypeError(`Fabric identity ${identityLabel} must be X.509`);
    const identityCredentials = asObject(storedIdentity.credentials, `Fabric identity ${identityLabel}.credentials`);
    const certificate = asString(identityCredentials.certificate, `Fabric identity ${identityLabel} certificate`);
    const privateKeyPem = asString(identityCredentials.privateKey, `Fabric identity ${identityLabel} private key`);
    const mspId = asString(storedIdentity.mspId, `Fabric identity ${identityLabel} MSP id`);

    const client = new grpc.Client(endpoint.address, channelCredentials, hostAlias ? {
        'grpc.ssl_target_name_override': hostAlias,
        'grpc.default_authority': hostAlias,
    } : undefined);
    const gateway = connect({
        client,
        identity: { mspId, credentials: Buffer.from(certificate) },
        signer: signers.newPrivateKeySigner(createPrivateKey(privateKeyPem)),
    });
    const network = gateway.getNetwork(process.env.FABRIC_CHANNEL || 'mychannel');
    const contract = network.getContract(process.env.FABRIC_CHAINCODE || 'agentic-ledger');

    return {
        contract,
        close() {
            gateway.close();
            client.close();
        },
    };
}
