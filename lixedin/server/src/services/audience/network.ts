import {invalidateDirectory} from './directory.js';
import { readZip } from '../../lib/zip-reader.js';
import { parseCsvRecords } from '../../lib/csv.js';
import { convertLinkedInExport } from './linkedin-export.js';
import { Prisma } from '@prisma/client';
import { linkedInResponseSchema } from './audience.service.js';
import { linkedInArchiveService } from '../linkedin-archive.service.js';
import prisma from '../../lib/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';
import { z } from 'zod';

export function networkData(zip: Buffer) {
  const entries = readZip(
    zip,
    (name) =>
      !name.includes('__MACOSX') &&
      /(^|\/)(Connections|Invitations|Company Follows|Member_Follows)\.csv$/i.test(name),
  );
  const csv = (file: string) =>
    entries
      .find((e) => e.name.split('/').pop()?.toLowerCase() === file)
      ?.read()
      .toString('utf8') ?? '';
  const connections = csv('connections.csv'),
    invitations = csv('invitations.csv');
  const converted = convertLinkedInExport({ connections, invitations });
  const companies = parseCsvRecords(csv('company follows.csv'), ['Organization']);
  const follows = parseCsvRecords(csv('member_follows.csv'), ['Status']);
  const sent = parseCsvRecords(invitations, ['Direction']);
  const contacts = parseCsvRecords(connections, ['Connected On', 'URL']);
  const organizations = new Map<string, string>();
  for (const row of companies ?? []) {
    const name = row.Organization?.trim();
    if (name) organizations.set(name.toLowerCase(), name);
  }
  return {
    ...converted,
    network: {
      companies: companies ? [...organizations.values()] : null,
      activeFollows: follows?.filter((r) => r.Status === 'Active').length ?? null,
      outgoing: sent?.filter((r) => r.Direction === 'OUTGOING').length ?? null,
      unidentified: contacts?.filter((r) => !r.URL && r['Connected On']).length ?? null,
    },
  };
}
export async function importNetwork(profileId: string, zip: Buffer, fileName: string) {
  const { responses, skipped, network } = networkData(zip);
  const unique = new Map(responses.map((row) => [row.externalId, row]));
  const rows = z
    .array(linkedInResponseSchema)
    .min(1)
    .max(30000)
    .safeParse([...unique.values()]);
  if (!rows.success) throw new AppError(400, 'Check the connections and invitations in your LinkedIn ZIP.');
  const archive = await linkedInArchiveService.importArchive(profileId, fileName, zip, true);
  const result = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.linkedInResponse.findMany({
        where: { profileId, externalId: { startsWith: 'export:' } },
        select: {
          externalId: true,
          actorName: true,
          actorCompany: true,
          actorHeadline: true,
          occurredAt: true,
        },
      });
      const prior = new Map(existing.map((r) => [r.externalId, r]));
      const data = rows.data.map((row) => ({
        profileId,
        externalId: row.externalId,
        actorName: row.actorName,
        actorCompany: row.actorCompany ?? null,
        actorHeadline: row.actorHeadline ?? null,
        occurredAt: new Date(row.occurredAt),
        kind: 'CONNECT' as const,
      }));
      const fresh = data.filter((row) => !prior.has(row.externalId));
      const changed = data.filter((row) => {
        const old = prior.get(row.externalId);
        return (
          old &&
          (old.actorName !== row.actorName ||
            old.actorCompany !== row.actorCompany ||
            old.actorHeadline !== row.actorHeadline ||
            old.occurredAt.getTime() !== row.occurredAt.getTime())
        );
      });
      let inserted = 0;
      for (let i = 0; i < fresh.length; i += 500) {
        inserted += (
          await tx.linkedInResponse.createMany({ data: fresh.slice(i, i + 500), skipDuplicates: true })
        ).count;
      }
      for (let i = 0; i < changed.length; i += 500) {
        const values = changed
          .slice(i, i + 500)
          .map(
            (r) =>
              Prisma.sql`(${r.externalId},${r.actorName},${r.actorCompany}::text,${r.actorHeadline}::text,${r.occurredAt}::timestamp)`,
          );
        await tx.$executeRaw`UPDATE "linkedin_responses" AS dest SET "actorName"=v.name,"actorCompany"=v.company,
        "actorHeadline"=v.headline,"occurredAt"=v.at
        FROM (VALUES ${Prisma.join(values)}) AS v(id,name,company,headline,at)
        WHERE dest."profileId"=${profileId} AND dest."externalId"=v.id`;
      }
      const old = (await tx.audienceSetting.findUnique({ where: { profileId }, select: { network: true } }))
        ?.network;
      const previous = old && typeof old === 'object' && !Array.isArray(old) ? old : {};
      const patch = Object.fromEntries(Object.entries(network).filter(([, value]) => value !== null));
      const networkChanged = Object.entries(patch).some(
        ([key, value]) => JSON.stringify(previous[key]) !== JSON.stringify(value),
      );
      if (networkChanged) {
        const merged = { ...previous, ...patch };
        await tx.audienceSetting.upsert({
          where: { profileId },
          create: { profileId, network: merged },
          update: { network: merged },
        });
      }
      return {
        inserted,
        updated: changed.length,
        unchanged: data.length - inserted - changed.length,
        networkChanged,
      };
    },
    { timeout: 60000 },
  );
  if(result.inserted || result.updated) invalidateDirectory(profileId);
  return {
    ...result,
    processed: unique.size,
    duplicates: responses.length - unique.size,
    skipped,
    companies: network.companies?.length,
    added: archive.added,
    alreadyKnown: archive.alreadyKnown,
    skippedErased: archive.skippedErased,
  };
}
