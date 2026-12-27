import { createHash } from 'node:crypto';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';

export async function careerItems(profileId: string) {
  const [rows, credentials] = await Promise.all([
    prisma.linkedInArchiveItem.findMany({
      where: {
        profileId,
        status: 'ACTIVE',
        kind: { in: ['PROFILE', 'POSITION', 'EDUCATION', 'SKILL', 'PROJECT', 'PUBLICATION'] },
      },
      select: { id: true, kind: true, data: true, text: true },
      orderBy: { id: 'asc' },
    }),
    prisma.profileSection.findUnique({
      where: { profileId_sectionType: { profileId, sectionType: 'CERTIFICATIONS' } },
      select: { data: true },
    }),
  ]);
  const data = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    fields: r.data,
    description: r.text?.slice(0, 2200),
  }));
  const parsed = z.object({ items: z.array(z.unknown()) }).safeParse(credentials?.data);
  const certificates = parsed.success
    ? parsed.data.items.flatMap((value) => {
        const item = z
          .object({
            name: z.string().trim().min(1),
            issuingOrg: z.string().optional().catch(''),
            credentialUrl: z.string().optional().catch(''),
            issueDate: z.string().optional().catch(''),
          })
          .safeParse(value);
        return item.success
          ? [
              {
                id:
                  'cert-' +
                  createHash('sha256')
                    .update(
                      JSON.stringify([profileId, item.data.name, item.data.issuingOrg, item.data.issueDate]),
                    )
                    .digest('hex')
                    .slice(0, 24),
                kind: 'CERTIFICATION',
                fields: {
                  title: item.data.name,
                  url: item.data.credentialUrl || '',
                  company: item.data.issuingOrg || '',
                  startDate: item.data.issueDate || '',
                },
              },
            ]
          : [];
      })
    : [];
  return [...data, ...certificates];
}
