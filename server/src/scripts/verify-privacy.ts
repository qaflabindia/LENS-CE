import prisma from '../lib/prisma.js';
import { agenticPersonaProfileService } from '../services/agentic-persona-profile.service.js';
import { exchangeProfileService } from '../services/exchange-profile.service.js';
import { agentPersonaService } from '../services/agent-persona.service.js';

async function main() {
    const sridevi = await prisma.user.findFirst({
        where: { email: 'sridevi@lens.com' }
    });
    if (!sridevi) {
        throw new Error('Sridevi user not found in the DB. Run seeds first.');
    }

    const context = {
        id: sridevi.id,
        orgId: sridevi.orgId,
        role: sridevi.role
    };

    console.log(`Verifying privacy for user: ${sridevi.email} (ID: ${sridevi.id}, Role: ${sridevi.role})`);

    // 1. Check visible agent personas
    const visiblePersonas = await agenticPersonaProfileService.listVisible(context);
    console.log(`Visible agent personas count for Sridevi: ${visiblePersonas.length}`);
    for (const vp of visiblePersonas) {
        console.log(`- Persona ID: ${vp.personaId}, Owner ID: ${vp.ownerUserId}`);
    }

    const invalidPersonas = visiblePersonas.filter(p => p.ownerUserId !== sridevi.id);
    if (invalidPersonas.length > 0) {
        throw new Error(`Privacy breach: Sridevi can see agent personas she does not own! IDs: ${invalidPersonas.map(p => p.personaId).join(', ')}`);
    }
    console.log('✅ Privacy Check 1 passed: Cannot see unowned agent personas.');

    // 2. Check exchange profiles
    const visibleProfiles = await exchangeProfileService.listProfiles(context);
    console.log(`Visible exchange profiles count for Sridevi: ${visibleProfiles.length}`);
    for (const vp of visibleProfiles) {
        console.log(`- Profile Type: ${vp.subjectType}, Slug: ${vp.slug}, User ID: ${vp.subjectUserId}`);
    }

    const invalidProfiles = visibleProfiles.filter(p => {
        if (p.subjectType === 'HUMAN') {
            return p.subjectUserId !== sridevi.id;
        }
        return true; 
    });
    if (invalidProfiles.length > 0) {
        throw new Error(`Privacy breach: Sridevi can see exchange profiles she shouldn't! Slugs: ${invalidProfiles.map(p => p.slug).join(', ')}`);
    }
    console.log('✅ Privacy Check 2 passed: Cannot see other human profiles or unowned agent profiles.');

    // 3. Create a new agent persona as Sridevi
    console.log('Creating a new agent persona as Sridevi...');
    const newAgent = await agentPersonaService.create({
        orgId: sridevi.orgId,
        name: 'Sridevi Test Agent',
        role: 'DOER',
        title: 'Sridevi Personal Assistant',
        creatorUserId: sridevi.id
    });
    console.log(`Created new agent persona: ${newAgent.name} (ID: ${newAgent.id})`);

    // 4. Verify that she can now see the newly created agent persona
    const visiblePersonasPost = await agenticPersonaProfileService.listVisible(context);
    console.log(`Visible agent personas count post-creation: ${visiblePersonasPost.length}`);
    const ownedPersona = visiblePersonasPost.find(p => p.personaId === newAgent.id);
    if (!ownedPersona) {
        throw new Error('Verification failed: Sridevi cannot see the agent persona she just created!');
    }
    console.log(`✅ Privacy Check 3 passed: Can see owned agent persona (${ownedPersona.roleTitle}).`);

    // 5. Clean up
    console.log('Cleaning up test data...');
    await prisma.agentPersona.delete({ where: { id: newAgent.id } });
    console.log('Cleanup complete.');
    console.log('🎉 ALL PRIVACY VERIFICATION TESTS PASSED SUCCESSFULLY!');
}

main()
    .catch(err => {
        console.error('❌ Test failed:', err);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
