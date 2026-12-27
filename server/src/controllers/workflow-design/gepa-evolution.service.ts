import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkillOptEngineService } from '../../agents/self-evolution/skillopt-engine.service.js';

export const EVOLUTION_MODULE_PATH = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../evolution',
);

export function isGEPAAvailable(): boolean {
    const gepaPyInit = path.join(EVOLUTION_MODULE_PATH, '__init__.py');
    return existsSync(gepaPyInit);
}

export function runGEPA(skillName: string): Promise<{ improved: boolean; summary: string; elapsed: number }> {
    return new Promise((resolve, reject) => {
        const startTime = Date.now();
        const child = spawn('python3', [
            '-m', 'evolution.skills.evolve_skill',
            '--skill', skillName,
            '--eval-source', 'synthetic',
            '--iterations', '5',
        ], {
            cwd: path.dirname(EVOLUTION_MODULE_PATH),
            env: { ...process.env, PYTHONPATH: path.dirname(EVOLUTION_MODULE_PATH) },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';
        child.stdout?.on('data', (d: Buffer) => { stdout += d.toString(); });
        child.stderr?.on('data', (d: Buffer) => { stderr += d.toString(); });

        const timeout = setTimeout(() => {
            child.kill();
            reject(new Error('GEPA evolution timed out after 5 minutes'));
        }, 5 * 60_000);

        child.on('close', (code: number | null) => {
            clearTimeout(timeout);
            const elapsed = Math.round((Date.now() - startTime) / 1000);
            if (code === 0) {
                const improvedMatch = stdout.match(/Evolution improved skill by ([+\d.]+)/);
                const noImproveMatch = stdout.includes('did not improve');
                resolve({
                    improved: !!improvedMatch,
                    elapsed,
                    summary: improvedMatch
                        ? `GEPA completed in ${elapsed}s — improvement: ${improvedMatch[1]}\n\nReview the diff in \`evolution/output/${skillName}/\` and apply via \`skill_manage\`.`
                        : noImproveMatch
                            ? `GEPA completed in ${elapsed}s — no improvement found. Try more iterations or a different eval source.`
                            : `GEPA completed in ${elapsed}s.\n\`\`\`\n${stdout.slice(-800)}\n\`\`\``,
                });
            } else {
                reject(new Error(`GEPA process exited with code ${code}:\n${stderr.slice(-500)}`));
            }
        });
    });
}

export async function runSkillOptReflection(orgId: string, name: string) {
    const engine = new SkillOptEngineService();
    const trajectories = await engine.rollout(orgId);
    const skillTrajectories = trajectories.filter((t) =>
        t.turns.some((turn) =>
            turn.toolCalls?.some((tc) => tc.name.includes(name)),
        ),
    );
    const source = skillTrajectories.length > 0 ? skillTrajectories : trajectories;
    const proposals = await engine.reflect(orgId, source);
    const forSkill = proposals.filter((p) =>
        p.skillName.toLowerCase().includes(name) || name.includes(p.skillName.toLowerCase()),
    );

    const summary = forSkill.length > 0
        ? forSkill.map((p) =>
            `**${p.skillName}** (confidence: ${(p.confidence * 100).toFixed(0)}%)\n${p.change}\n\n_Rationale:_ ${p.rationale}`,
          ).join('\n\n---\n\n')
        : `No proposals generated for \`${name}\` from ${source.length} trajectories. ` +
          `Mount the \`evolution/\` module for full GEPA optimization.`;

    return {
        mode: 'llm-reflect' as const,
        skillName: name,
        proposalCount: forSkill.length,
        proposals: forSkill,
        summary: `**LLM Reflect mode** (GEPA module not mounted)\n\n${summary}`,
    };
}
