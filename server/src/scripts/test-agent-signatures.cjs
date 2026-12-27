const { AgentSignatureService } = require('../services/agent-signature.service.ts');
const { VeramoService } = require('../services/veramo.service.ts');

async function main() {
    console.log('🛡️ Testing Institutional Agent Signatures (VCC)...');

    try {
        // 1. Create a mock agent DID
        console.log('👤 Provisioning Agent Identity...');
        const identifier = await VeramoService.createDid();
        const agentDid = identifier.did;
        console.log(`✅ Agent DID: ${agentDid}`);

        // 2. Sign a high-value action
        const action = 'SUBMIT_PAYROLL';
        const payload = {
            batchId: 'PAY-2026-05',
            totalAmount: 1250000,
            currency: 'USD',
            approvedBy: 'SYSTEM_BOT'
        };

        console.log(`✍️ Signing Action: ${action}...`);
        const credential = await AgentSignatureService.signAction(agentDid, action, payload);
        
        console.log('\n--- 🎫 VERIFIABLE ACTION CREDENTIAL ---');
        console.log(JSON.stringify(credential, null, 2));
        console.log('--- END OF CREDENTIAL ---\n');

        // 3. Verify the signature
        console.log('🔍 Verifying Integrity...');
        const isValid = await AgentSignatureService.verifyAction(credential);
        
        if (isValid) {
            console.log('✅ Signature VALID. Action is non-repudiable.');
        } else {
            console.log('❌ Signature INVALID! Trust compromised.');
        }

    } catch (err) {
        console.error('❌ Signature Test Failed:', err);
    }
}

main();
