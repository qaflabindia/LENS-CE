import { describe, expect, it } from 'vitest';
import { createCompatDatabaseClass } from './sqlite-compat.js';

const nodeSqlite = await import('node:sqlite').catch(() => null);

describe.skipIf(!nodeSqlite)('better-sqlite3 adapter over node:sqlite', () => {
    const open = () => {
        const Database = createCompatDatabaseClass(nodeSqlite!.DatabaseSync);
        return new Database(':memory:');
    };

    it('runs DDL and inserts, and reports changes and the row id', () => {
        const db = open();
        expect(db.prepare('CREATE TABLE key (id INTEGER PRIMARY KEY, alias TEXT)').run()).toMatchObject({ changes: 0 });
        const insert = db.prepare('INSERT INTO key (alias) VALUES (?)').run('lens-issuer');
        expect(insert.changes).toBe(1);
        expect(Number(insert.lastInsertRowid)).toBe(1);
        db.close();
    });

    it('marks statements that return rows as readers', () => {
        const db = open();
        db.exec('CREATE TABLE key (id INTEGER PRIMARY KEY, alias TEXT)');
        expect(db.prepare('SELECT * FROM key').reader).toBe(true);
        expect(db.prepare('INSERT INTO key (alias) VALUES (?)').reader).toBe(false);
        expect(db.prepare('PRAGMA foreign_keys = ON').reader).toBe(false);
        db.close();
    });

    it('returns plain row objects', () => {
        const db = open();
        db.exec('CREATE TABLE key (id INTEGER PRIMARY KEY, alias TEXT)');
        db.prepare('INSERT INTO key (alias) VALUES (?)').run('a');
        const [row] = db.prepare('SELECT id, alias FROM key').all();
        expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
        expect(row).toEqual({ id: 1, alias: 'a' });
        db.close();
    });

    it('answers pragma calls with an array of rows', () => {
        const db = open();
        expect(db.pragma('foreign_keys = ON')).toEqual([]);
        expect(db.pragma('foreign_keys')).toEqual([{ foreign_keys: 1 }]);
        db.exec('CREATE TABLE key (id INTEGER PRIMARY KEY, alias TEXT)');
        expect(db.pragma('table_info("key")').map((column) => column.name)).toEqual(['id', 'alias']);
        db.close();
    });
});
