import { describe, expect, it } from 'vitest';
import { schemaFingerprint } from './db.js';

const BASE = `
model Task {
  id     String @id
  status String
  @@index([status])
  @@index([id])
}
`;

describe('schemaFingerprint', () => {
    it('ignores alignment, blank lines and index order', () => {
        const reformatted = `
model Task {
    id        String    @id

    status    String
    @@index([id])
    @@index([status])
}
`;
        expect(schemaFingerprint(reformatted)).toEqual(schemaFingerprint(BASE));
    });

    it('sees an added field', () => {
        const withField = BASE.replace('status String', 'status String\n  title String?');
        expect(schemaFingerprint(withField)).not.toEqual(schemaFingerprint(BASE));
    });

    it('sees a changed type', () => {
        expect(schemaFingerprint(BASE.replace('status String', 'status Int'))).not.toEqual(schemaFingerprint(BASE));
    });

    it('sees an identical line moved to another model', () => {
        const one = 'model A {\n  id String @id\n  note String\n}\nmodel B {\n  id String @id\n}\n';
        const two = 'model A {\n  id String @id\n}\nmodel B {\n  id String @id\n  note String\n}\n';
        expect(schemaFingerprint(one)).not.toEqual(schemaFingerprint(two));
    });
});
