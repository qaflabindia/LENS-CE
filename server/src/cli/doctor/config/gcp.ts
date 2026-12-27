export const GCP_ZONE     = 'asia-south1-a';
export const GCP_INSTANCE = 'lens-vm';

export function requireGcpProject(): string {
    const project = process.env.GCP_PROJECT?.trim();
    if (!project) {
        throw new Error('GCP_PROJECT is not set. Run: export GCP_PROJECT=<your-project-id>');
    }
    return project;
}
