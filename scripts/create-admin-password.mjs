#!/usr/bin/env node
// Creates the Sovereign Admin password that the seed reads from the root .env.
// Usage: node scripts/create-admin-password.mjs [--replace] [path/to/.env]
//        LENS_ADMIN_PASSWORD='your own password' node scripts/create-admin-password.mjs
import { createCipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const envPath = args.find((arg) => !arg.startsWith('--')) ?? fileURLToPath(new URL('../.env', import.meta.url));
const NAMES = ['SOVEREIGN_ADMIN_PASSWORD_KEY', 'SOVEREIGN_ADMIN_PASSWORD_ENCRYPTED'];

const fail = (message) => {
    console.error(message);
    process.exit(1);
};

if (!existsSync(envPath)) fail(`${envPath} does not exist. Copy .env.example to .env first.`);

const lines = readFileSync(envPath, 'utf8').replace(/\n$/, '').split('\n');
const isSet = (name) => lines.some((line) => line.startsWith(`${name}=`) && line.slice(name.length + 1).replace(/["'\s]/g, ''));
if (NAMES.some(isSet) && !replace) {
    fail('An admin password is already set. Add --replace to make a new one.');
}

const chosen = process.env.LENS_ADMIN_PASSWORD;
if (chosen !== undefined && chosen.length < 12) fail('LENS_ADMIN_PASSWORD must have at least 12 characters.');
const password = chosen ?? randomBytes(18).toString('base64url');

const key = randomBytes(32);
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
const envelope = {
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
};
const values = [
    key.toString('base64url'),
    `LENS-SOV-PWD-v1.${Buffer.from(JSON.stringify(envelope)).toString('base64url')}`,
];

const kept = lines.filter((line) => !NAMES.some((name) => line.startsWith(`${name}=`)));
const temporary = `${envPath}.${process.pid}.tmp`;
writeFileSync(temporary, [...kept, ...NAMES.map((name, i) => `${name}=${values[i]}`), ''].join('\n'), { mode: 0o600 });
renameSync(temporary, envPath);

console.log(`Saved the encrypted admin password in ${envPath}`);
console.log('Sign in as: sovereign@lens.com');
console.log(chosen === undefined ? `Password (shown once): ${password}` : 'Password: the one you chose');
