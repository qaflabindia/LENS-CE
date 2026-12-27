export type AuthorityMode = 'SUPERVISED' | 'DEFAULT' | 'AUTONOMOUS';

export function resolveAuthorityMode(taskAgentAuthorityMode: string | null | undefined): AuthorityMode {
    if (taskAgentAuthorityMode === 'SUPERVISED') return 'SUPERVISED';
    if (taskAgentAuthorityMode === 'AUTONOMOUS') return 'AUTONOMOUS';
    return 'DEFAULT';
}
