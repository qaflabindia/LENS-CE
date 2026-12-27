/** RFC 4180 parser: quoted fields may hold commas, quotes and line breaks. A quote inside an unquoted field is plain text. */
export function parseCsvRows(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

/**
 * LinkedIn sometimes puts a note above the header, so the header is the first
 * row that holds every required column. Returns null when none does.
 */
export function parseCsvRecords(input: string, required: string[]): Record<string, string>[] | null {
  const rows = parseCsvRows(input);
  const need = required.map(name => name.toLowerCase());
  const at = rows.findIndex(r => {
    const names = r.map(cell => cell.trim().toLowerCase());
    return need.every(name => names.includes(name));
  });
  if (at < 0) return null;
  const header = rows[at].map(cell => cell.trim());
  return rows.slice(at + 1).map(cells => {
    const record: Record<string, string> = {};
    header.forEach((name, index) => { record[name] = (cells[index] ?? '').trim(); });
    return record;
  });
}
