import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export type MailTransport = (mail: Mail) => Promise<void>;

interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

const TIMEOUT_MS = 15_000;

function smtpSettings(): SmtpSettings | null {
  const { SMTP_HOST: host, EMAIL_FROM: from } = process.env;
  if (!host || !from) return null;
  const port = Number(process.env.SMTP_PORT ?? 587);
  return {
    host,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    user: process.env.SMTP_USER || undefined,
    pass: process.env.SMTP_PASS || undefined,
    from,
  };
}

export type EmailMode = 'smtp' | 'console' | 'disabled';

/** `console` prints the mail, links included, so it never runs in production. */
export function emailMode(): EmailMode {
  if (smtpSettings()) return 'smtp';
  if (process.env.EMAIL_TRANSPORT === 'console' && process.env.NODE_ENV !== 'production') return 'console';
  return 'disabled';
}

const address = (value: string): string => {
  const bare = value.match(/<([^>\r\n]+)>$/)?.[1] ?? value;
  if (!/^[^\s<>@]+@[^\s<>@]+$/.test(bare)) throw new Error('Invalid mail address');
  return bare;
};

const header = (value: string): string => {
  if (/[\r\n]/.test(value)) throw new Error('Invalid mail header');
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
};

function buildMessage(from: string, mail: Mail): string {
  if (/[\r\n]/.test(from + mail.to)) throw new Error('Invalid mail address');
  const body = (Buffer.from(mail.text).toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
  return [
    `From: ${from}`,
    `To: ${mail.to}`,
    `Subject: ${header(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${os.hostname()}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

/** Reads SMTP replies, which can span several `250-` lines before the final `250 ` line. */
class SmtpLink {
  private buffer = '';
  private waiting: ((reply: { code: number; text: string }) => void) | null = null;
  private failed: Error | null = null;

  constructor(public socket: net.Socket) {
    this.attach(socket);
  }

  private attach(socket: net.Socket): void {
    this.socket = socket;
    socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error('SMTP server timed out')));
    socket.on('data', chunk => { this.buffer += chunk.toString('utf8'); this.flush(); });
    socket.on('error', err => { this.failed = err; this.waiting?.({ code: 0, text: err.message }); });
    socket.on('close', () => { this.failed ??= new Error('SMTP connection closed'); this.waiting?.({ code: 0, text: 'closed' }); });
  }

  upgrade(secureSocket: tls.TLSSocket): void {
    this.buffer = '';
    this.attach(secureSocket);
  }

  private flush(): void {
    const lines = this.buffer.split('\r\n');
    const done = lines.findIndex(l => /^\d{3} /.test(l));
    if (done < 0 || !this.waiting) return;
    const reply = lines.slice(0, done + 1);
    this.buffer = lines.slice(done + 1).join('\r\n');
    const waiting = this.waiting;
    this.waiting = null;
    waiting({ code: Number(reply[done].slice(0, 3)), text: reply.map(l => l.slice(4)).join('\n') });
  }

  reply(): Promise<{ code: number; text: string }> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      this.waiting = r => (r.code === 0 ? reject(this.failed ?? new Error(r.text)) : resolve(r));
      this.flush();
    });
  }

  async send(line: string, expect: number[]): Promise<string> {
    this.socket.write(`${line}\r\n`);
    return this.expect(expect);
  }

  async expect(codes: number[]): Promise<string> {
    const { code, text } = await this.reply();
    if (!codes.includes(code)) throw new Error(`SMTP ${code}: ${text.split('\n')[0]}`);
    return text;
  }
}

async function smtpSend(s: SmtpSettings, mail: Mail): Promise<void> {
  const connect = (): Promise<net.Socket> => new Promise((resolve, reject) => {
    const socket = s.secure
      ? tls.connect({ host: s.host, port: s.port, servername: s.host }, () => resolve(socket))
      : net.connect({ host: s.host, port: s.port }, () => resolve(socket));
    socket.once('error', reject);
  });

  const link = new SmtpLink(await connect());
  try {
    await link.expect([220]);
    const hello = `EHLO ${os.hostname()}`;
    let features = await link.send(hello, [250]);
    if (!s.secure && /STARTTLS/i.test(features)) {
      await link.send('STARTTLS', [220]);
      const secured = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const t = tls.connect({ socket: link.socket, servername: s.host }, () => resolve(t));
        t.once('error', reject);
      });
      link.upgrade(secured);
      features = await link.send(hello, [250]);
    }
    if (s.user && s.pass) {
      if (!(link.socket instanceof tls.TLSSocket)) throw new Error('Refusing to send a password over an unencrypted SMTP connection');
      await link.send(`AUTH PLAIN ${Buffer.from(`\0${s.user}\0${s.pass}`).toString('base64')}`, [235]);
    }
    await link.send(`MAIL FROM:<${address(s.from)}>`, [250]);
    await link.send(`RCPT TO:<${address(mail.to)}>`, [250, 251]);
    await link.send('DATA', [354]);
    await link.send(`${buildMessage(s.from, mail)}\r\n.`, [250]);
    await link.send('QUIT', [221]).catch(() => undefined);
  } finally {
    link.socket.destroy();
  }
}

let override: MailTransport | null = null;

export const mailer = {
  /** Tests swap the transport; production never calls this. */
  useTransport(transport: MailTransport | null): void { override = transport; },

  async send(mail: Mail): Promise<void> {
    if (override) return override(mail);
    const mode = emailMode();
    if (mode === 'smtp') return smtpSend(smtpSettings()!, mail);
    if (mode === 'console') {
      console.info(`[mail] To: ${mail.to}\n[mail] Subject: ${mail.subject}\n${mail.text}`);
      return;
    }
    throw new Error('Email is not configured');
  },
};

export const emailEnabled = (): boolean => override !== null || emailMode() !== 'disabled';
