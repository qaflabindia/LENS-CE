const grpc = require('@grpc/grpc-js');
const { connect, signers } = require('@hyperledger/fabric-gateway');
const { createPrivateKey } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_PROFILE_PATH = path.resolve(
    __dirname,
    '../../../../agentic-ledger/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com/connection-org1.json',
);

function parseEndpoint(value) {
    const endpoint = new URL(value.includes('://') ? value : `grpcs://${value}`);
    if (endpoint.protocol !== 'grpc:' && endpoint.protocol !== 'grpcs:') {
        throw new RangeError('Fabric peer URL must use grpc:// or grpcs://');
    }
    return {
        address: endpoint.port ? `${endpoint.hostname}:${endpoint.port}` : endpoint.hostname,
        secure: endpoint.protocol === 'grpcs:',
    };
}

function connectFabricGateway() {
    const profilePath = process.env.FABRIC_CONNECTION_PROFILE || DEFAULT_PROFILE_PATH;
    const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));
    const peerName = process.env.FABRIC_PEER_NAME || Object.keys(profile.peers)[0];
    const peer = profile.peers[peerName];
    if (!peer) throw new Error(`Fabric connection profile does not contain peer ${peerName}`);

    const endpoint = parseEndpoint(
        process.env.FABRIC_GATEWAY_ENDPOINT || process.env.FABRIC_PEER_URL || peer.url,
    );
    const tlsRootCert = process.env.FABRIC_TLS_CERT_PATH
        ? fs.readFileSync(path.resolve(process.env.FABRIC_TLS_CERT_PATH))
        : Buffer.from(Array.isArray(peer.tlsCACerts?.pem) ? peer.tlsCACerts.pem.join('\n') : peer.tlsCACerts?.pem || '');
    const hostAlias = process.env.FABRIC_GATEWAY_HOST_ALIAS
        || peer.grpcOptions?.['ssl-target-name-override']
        || peer.grpcOptions?.hostnameOverride;
    const credentials = endpoint.secure
        ? grpc.credentials.createSsl(tlsRootCert.length ? tlsRootCert : undefined)
        : grpc.credentials.createInsecure();
    const walletPath = path.resolve(process.env.FABRIC_WALLET_PATH || path.join(__dirname, '../../wallet'));
    const identityLabel = process.env.FABRIC_USER || 'appUser';
    const storedIdentity = JSON.parse(fs.readFileSync(path.join(walletPath, `${identityLabel}.id`), 'utf8'));
    if (storedIdentity.type !== 'X.509') throw new TypeError(`Fabric identity ${identityLabel} must be X.509`);

    const client = new grpc.Client(endpoint.address, credentials, hostAlias ? {
        'grpc.ssl_target_name_override': hostAlias,
        'grpc.default_authority': hostAlias,
    } : undefined);
    const gateway = connect({
        client,
        identity: {
            mspId: storedIdentity.mspId,
            credentials: Buffer.from(storedIdentity.credentials.certificate),
        },
        signer: signers.newPrivateKeySigner(createPrivateKey(storedIdentity.credentials.privateKey)),
    });
    const network = gateway.getNetwork(process.env.FABRIC_CHANNEL || 'mychannel');
    const contract = network.getContract(process.env.FABRIC_CHAINCODE || 'agentic-ledger');

    return {
        network,
        contract,
        close() {
            gateway.close();
            client.close();
        },
    };
}

module.exports = { connectFabricGateway };
