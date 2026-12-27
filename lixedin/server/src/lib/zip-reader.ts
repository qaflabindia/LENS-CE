import zlib from 'node:zlib';
import { AppError } from '../middleware/errorHandler.js';

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  read(): Buffer;
}

/**
 * Reads only the entries `wanted` accepts, straight from memory. Nothing is
 * extracted to disk, so a hostile archive cannot write outside anywhere.
 */
export function readZip(buffer: Buffer, wanted: (name: string) => boolean): ZipEntry[] {
  let eocd = -1;
  const floor = Math.max(0, buffer.length - 0xffff - 22);
  for (let i = buffer.length - 22; i >= floor; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new AppError(400, 'This is not a ZIP file');

  const total = buffer.readUInt16LE(eocd + 10);
  let pos = buffer.readUInt32LE(eocd + 16);
  if (total === 0xffff || pos === 0xffffffff) throw new AppError(400, 'ZIP64 archives are not supported');

  const entries: ZipEntry[] = [];
  for (let n = 0; n < total; n++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== CENTRAL_SIG) throw new AppError(400, 'The ZIP file is damaged');
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const size = buffer.readUInt32LE(pos + 24);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString('utf8', pos + 46, pos + 46 + nameLength);
    pos += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/') || !wanted(name)) continue;
    entries.push({
      name,
      read: () => {
        if (size > MAX_ENTRY_BYTES) throw new AppError(400, `${name} is too large to import`);
        if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIG) {
          throw new AppError(400, 'The ZIP file is damaged');
        }
        const start = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
        const data = buffer.subarray(start, start + compressedSize);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
        throw new AppError(400, `${name} uses an unsupported compression method`);
      },
    });
  }
  return entries;
}
