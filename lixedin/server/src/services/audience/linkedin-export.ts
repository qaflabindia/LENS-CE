export interface ExportFiles {
  connections: string;
  invitations: string;
}

export interface ConvertedResponse {
  externalId: string;
  kind: 'CONNECT';
  occurredAt: string;
  actorName: string;
  actorHeadline?: string;
  actorCompany?: string;
}

export interface ConversionSummary {
  responses: ConvertedResponse[];
  connections: number;
  incomingInvites: number;
  skipped: number;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c !== '')) rows.push(row);
  return rows;
}

function table(text: string, firstColumn: string): Array<Record<string, string>> {
  const rows = parseCsv(text);
  const head = rows.findIndex(r => r[0] === firstColumn);
  if (head < 0) return [];
  const names = rows[head];
  return rows.slice(head + 1).map(r => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? '').trim()])));
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

function parseExportDate(value: string): Date | null {
  const day = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(value);
  if (day) return new Date(Date.UTC(Number(day[3]), MONTHS[day[2].toLowerCase()], Number(day[1])));
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),? (\d{1,2}):(\d{2}) ?(AM|PM)$/i.exec(value);
  if (us) {
    const year = Number(us[3]) < 100 ? 2000 + Number(us[3]) : Number(us[3]);
    const hour = (Number(us[4]) % 12) + (us[6].toUpperCase() === 'PM' ? 12 : 0);
    return new Date(Date.UTC(year, Number(us[1]) - 1, Number(us[2]), hour, Number(us[5])));
  }
  const iso = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?: UTC)?$/.exec(value);
  if (iso) return new Date(`${iso[1]}T${iso[2]}Z`);
  return null;
}

const slug = (url: string) => url.replace(/\/+$/, '').split('/').pop()?.toLowerCase() ?? url.toLowerCase();

export function convertLinkedInExport(files: ExportFiles): ConversionSummary {

  const byUrl = new Map<string, { name: string; headline?: string; company?: string }>();
  const responses: ConvertedResponse[] = [];
  let skipped = 0;

  const connections = table(files.connections, 'First Name');
  for (const c of connections) {
    const name = `${c['First Name']} ${c['Last Name']}`.trim();
    const at = parseExportDate(c['Connected On']);
    if (!name || !c['URL']) { skipped++; continue; }
    const headline = [c['Position'], c['Company']].filter(Boolean).join(' at ') || undefined;
    const actor = { name, headline, company: c['Company'] || undefined };
    byUrl.set(slug(c['URL']), actor);
    if (!at) { skipped++; continue; }
    responses.push({ externalId: `export:connection:${slug(c['URL'])}`, kind: 'CONNECT', occurredAt: at.toISOString(), actorName: name, actorHeadline: headline, actorCompany: actor.company });
  }

  const invites = table(files.invitations, 'From').filter(i => i['Direction'] === 'INCOMING');
  for (const i of invites) {
    const key = slug(i['inviterProfileUrl']);
    const known = byUrl.get(key);
    const at = parseExportDate(i['Sent At']);
    if (!at || !i['From']) { skipped++; continue; }
    responses.push({
      externalId: `export:invite:${key}:${at.getTime()}`,
      kind: 'CONNECT',
      occurredAt: at.toISOString(),
      actorName: known?.name ?? i['From'],
      actorHeadline: known?.headline,
      actorCompany: known?.company,
    });
  }

  return { responses, connections: connections.length, incomingInvites: invites.length, skipped };
}
