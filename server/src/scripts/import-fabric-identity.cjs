const fs = require('fs');
const path = require('path');

async function main() {
    console.log('💼 Importing Fabric Identity into LENS Wallet...');

    const walletPath = process.env.FABRIC_WALLET_PATH || path.join(__dirname, '../../wallet');

    const mspPath = process.env.FABRIC_MSP_PATH ||
        path.resolve(__dirname, '../../../../agentic-ledger/fabric-samples/test-network/organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp');
    const identityLabel = process.env.FABRIC_USER || 'appUser';
    
    const certPath = path.join(mspPath, 'signcerts', 'cert.pem');
    const keyDir = path.join(mspPath, 'keystore');
    const keyPath = path.join(keyDir, fs.readdirSync(keyDir)[0]);

    const certificate = fs.readFileSync(certPath).toString();
    const privateKey = fs.readFileSync(keyPath).toString();

    const identity = {
        credentials: {
            certificate,
            privateKey,
        },
        mspId: process.env.FABRIC_MSP_ID || 'Org1MSP',
        type: 'X.509',
    };

    fs.mkdirSync(walletPath, { recursive: true });
    fs.writeFileSync(
        path.join(walletPath, `${identityLabel}.id`),
        JSON.stringify(identity),
        { mode: 0o600 },
    );
    console.log(`✅ Successfully imported "${identityLabel}" identity into wallet.`);
}

main().catch(err => {
    console.error('❌ Failed to import identity:', err);
});
