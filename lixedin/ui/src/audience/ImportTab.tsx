import { useEffect, useState, useRef } from 'react';
import { Loader2, Upload } from 'lucide-react';
import {
  api,
  getAudienceSettings,
  importLinkedInResponses,
  saveAudienceSettings,
  type LinkedInResponseInput,
} from '../api';

const EXAMPLE = `[
  {
    "externalId": "urn:li:reaction:1",
    "kind": "REACTION",
    "reactionType": "LOVE",
    "postRef": "urn:li:share:100",
    "postText": "Post text…",
    "postedAt": "2026-12-01T09:00:00Z",
    "occurredAt": "2026-12-01T10:00:00Z",
    "actorName": "Jane Doe",
    "actorHeadline": "VP Marketing at Globex",
    "actorIndustry": "Marketing",
    "actorCountry": "United States",
    "actorFollowers": 8200,
    "actorConnections": 900
  }
]`;

export default function ImportTab({ onImported }: { onImported: () => void }) {
  const previous = useRef('');
  const [raw, setRaw] = useState('');
  const [handle, setHandle] = useState('');
  const [followers, setFollowers] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getAudienceSettings()
      .then((s) => {
        setHandle(s?.linkedinHandle ?? '');
        setFollowers(s?.linkedinFollowers != null ? String(s.linkedinFollowers) : '');
      })
      .catch(() => undefined);
  }, []);

  const run = async (task: () => Promise<string | { text: string; changed: boolean }>) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await task();
      setMessage({ ok: true, text: typeof result === 'string' ? result : result.text });
      if (typeof result === 'string') previous.current = '';
      if (typeof result === 'string' || result.changed) onImported();
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } }; message?: string };
      setMessage({ ok: false, text: e.response?.data?.error ?? e.message ?? 'Request failed.' });
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };

  const saveSettings = () =>
    run(async () => {
      await saveAudienceSettings({
        linkedinHandle: handle.trim() || null,
        linkedinFollowers: followers.trim() ? Number(followers) : null,
      });
      return 'LinkedIn settings saved.';
    });

  const runImport = () =>
    run(async () => {
      const parsed = JSON.parse(raw) as LinkedInResponseInput[] | { responses: LinkedInResponseInput[] };
      const responses = Array.isArray(parsed) ? parsed : parsed.responses;
      return `Imported ${await importLinkedInResponses(responses)} LinkedIn responses.`;
    });

  return (
    <>
      <div className="aud-card">
        <h3 className="aud-eyebrow">LinkedIn data export</h3>
        <p className="aud-note">
          Add connections, incoming invitations, company follows and follow counts. New profile and activity
          records go to your private archive. Existing classifications stay intact. Private messages are
          excluded.
        </p>
        <label className="aud-field">
          Select ZIP to import
          <input
            type="file"
            accept=".zip"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file)
                void run(async () => {
                  if (!file.size || file.size > 50 * 1024 * 1024)
                    throw new Error('Select a non-empty ZIP up to 50 MB.');
                  const fingerprint = crypto.subtle
                    ? Array.from(
                        new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
                      ).join(',')
                    : '';
                  if (fingerprint && previous.current === fingerprint)
                    return {
                      text: 'This exact ZIP was already processed in this tab. Upload skipped.',
                      changed: false,
                    };
                  setProgress(0);
                  const response = await api.post<{
                    data: {
                      networkChanged: boolean;
                      duplicates: number;
                      inserted: number;
                      updated: number;
                      unchanged: number;
                      added: Record<string, number>;
                      skipped: number;
                    };
                  }>('/api/me/linkedin/audience', file, {
                    headers: { 'Content-Type': 'application/zip' },
                    onUploadProgress: ({ loaded }) =>
                      setProgress(Math.min(100, Math.floor((100 * loaded) / file.size))),
                  });
                  previous.current = fingerprint;
                  const { inserted, updated, unchanged, added, skipped } = response.data.data;
                  const changed = !!(
                    inserted ||
                    updated ||
                    response.data.data.networkChanged ||
                    Object.values(added).some(Boolean)
                  );
                  return {
                    changed,
                    text:
                      (changed ? '' : 'Already up to date. ') +
                      [
                        response.data.data.duplicates + ' duplicates ignored',
                        inserted + ' new events',
                        updated + ' updated',
                        unchanged + ' unchanged',
                        skipped + ' skipped',
                        Object.values(added).reduce((a, b) => a + b, 0) + ' new archive items',
                      ].join(' · '),
                  };
                });
            }}
          />
        </label>
        {busy && (
          <p role="status">
            {progress === null
              ? 'Processing…'
              : progress < 100
                ? 'Uploading ' + progress + '%'
                : 'Checking for changes…'}
          </p>
        )}
        {message && (
          <div role="status" className={message.ok ? 'aud-ok' : 'auth-error'}>
            {message.text}
          </div>
        )}
      </div>
      <div className="aud-card">
        <h3 className="aud-eyebrow">Your LinkedIn details</h3>
        <label className="aud-field">
          LinkedIn handle
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="your-handle" />
        </label>
        <label className="aud-field">
          LinkedIn followers
          <input
            inputMode="numeric"
            value={followers}
            onChange={(e) => setFollowers(e.target.value.replace(/\D/g, ''))}
            placeholder="1800"
          />
        </label>
        <button className="btn-hero-primary" disabled={busy} onClick={saveSettings}>
          Save
        </button>
      </div>
      <div className="aud-card">
        <h3 className="aud-eyebrow">Import LinkedIn responses</h3>
        <p className="aud-note">
          Paste a JSON array of reactions, comments and shares. Re-importing the same externalId updates the
          record instead of duplicating it.
        </p>
        <textarea
          className="aud-textarea"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={EXAMPLE}
          spellCheck={false}
        />
        <button className="btn-hero-primary" disabled={busy || !raw.trim()} onClick={runImport}>
          {busy ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} Import
        </button>
      </div>
    </>
  );
}
