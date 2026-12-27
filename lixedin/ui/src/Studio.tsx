import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type PioSection, type ProfessionalClaim } from './api';
import { useRemote } from './useRemote';

const fields: Record<string, string[]> = {
  EXPERIENCE: ['title', 'company', 'location', 'startDate', 'endDate', 'description'],
  EDUCATION: ['school', 'degree', 'fieldOfStudy', 'startDate', 'endDate', 'description'],
  SKILLS: ['name'],
  IT_SKILLS: ['name', 'version', 'proficiency'],
  SERVICES: ['name', 'category', 'description'],
  PROJECTS: ['name', 'projectUrl', 'description'],
  CERTIFICATIONS: ['name', 'issuingOrg', 'credentialUrl'],
  PUBLICATIONS: ['title', 'publisher', 'url', 'description'],
  PRESENTATIONS: ['title', 'presentedAt', 'url', 'description'],
  PATENTS: ['title', 'patentNumber', 'status', 'description'],
  VOLUNTEERING: ['role', 'organization', 'cause', 'description'],
  HONORS: ['title', 'issuedBy', 'description'],
  LANGUAGES: ['language', 'proficiency'],
  WORK_SAMPLES: ['title', 'url', 'description'],
  ONLINE_PROFILES: ['platform', 'url'],
};
const label = (s: string) =>
  s
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
type Item = Record<string, unknown>;
function Sections() {
  const r = useRemote<PioSection[]>('/api/me/sections');
  const [kind, setKind] = useState('EXPERIENCE');
  const [editing, setEditing] = useState<number | null>(null);
  const section = r.data?.find((s) => s.sectionType === kind);
  const items: Item[] = Array.isArray(section?.data.items) ? section.data.items : [];
  const save = async (next: Item[]) => {
    await api.post('/api/me/sections', {
      sectionType: kind,
      visibility: section?.visibility ?? 'PUBLIC',
      data: { ...section?.data, items: next },
    });
    setEditing(null);
  };
  return (
    <details className="section-card entry">
      <summary>Profile sections</summary>
      <p>
        Import experience, education and skills from <Link to="/privacy">your LinkedIn archive</Link> or edit
        each section here.
      </p>
      <select
        aria-label="Section"
        value={kind}
        onChange={(e) => {
          setKind(e.target.value);
          setEditing(null);
        }}
      >
        {Object.keys(fields).map((k) => (
          <option key={k} value={k}>
            {label(k)}
          </option>
        ))}
      </select>
      <small>Visibility · {label(section?.visibility ?? 'PUBLIC')}</small>
      {r.error && <p role="alert">{r.error}</p>}
      {r.data && (
        <form
          key={kind + ':' + editing}
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const item = {
              ...(editing === null ? {} : items[editing]),
              ...Object.fromEntries(new FormData(form)),
            };
            void r.run(async () => {
              await save(
                editing === null ? [...items, item] : items.map((old, i) => (i === editing ? item : old)),
              );
              form.reset();
            });
          }}
        >
          {fields[kind].map((key, i) => {
            const props = {
              name: key,
              required: i === 0,
              defaultValue: editing === null ? '' : String(items[editing]?.[key] ?? ''),
            };
            return (
              <label key={key}>
                {label(key)}
                {key === 'description' ? (
                  <textarea {...props} />
                ) : (
                  <input
                    {...props}
                    type={/url$/i.test(key) ? 'url' : 'text'}
                    pattern={/url$/i.test(key) ? 'https?://.+' : undefined}
                  />
                )}
              </label>
            );
          })}
          <button disabled={r.busy}>{editing === null ? 'Add entry' : 'Save entry'}</button>
          {editing !== null && (
            <button type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          )}
        </form>
      )}
      {items.map((item, i) => (
        <div className="actions" key={i}>
          <strong>
            {String(item[fields[kind][0]] ?? item.skillName ?? item.title ?? 'Entry ' + (i + 1))}
          </strong>
          <button disabled={r.busy} onClick={() => setEditing(i)}>
            Edit
          </button>
          <button
            disabled={r.busy}
            onClick={() => {
              if (confirm('Remove this entry from your profile?'))
                void r.run(() => save(items.filter((_, index) => index !== i)));
            }}
          >
            Remove
          </button>
        </div>
      ))}
    </details>
  );
}

type Resource = { id: string; handle: string; displayName: string; isPublished: boolean };
function Resources() {
  const r = useRemote<Resource[]>('/api/me/resources');
  return (
    <details className="section-card entry">
      <summary>Companies, projects & other pages</summary>
      {r.error && <p role="alert">{r.error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const input = Object.fromEntries(new FormData(form));
          void r.run(async () => {
            await api.post('/api/me/resources', { ...input, isPublished: false });
            form.reset();
          });
        }}
      >
        <select name="type" aria-label="Page type">
          {[
            'COMPANY',
            'BRAND',
            'PROJECT',
            'PRODUCT',
            'SERVICE',
            'PROGRAM',
            'SHOWCASE',
            'NEWSLETTER',
            'EVENT',
            'JOB',
          ].map((k) => (
            <option value={k} key={k}>
              {label(k)}
            </option>
          ))}
        </select>
        <input name="displayName" placeholder="Page name" required minLength={2} maxLength={120} />
        <input
          name="proposedHandle"
          placeholder="Handle"
          required
          minLength={3}
          maxLength={32}
          pattern="[a-z0-9\-]+"
        />
        <textarea name="description" placeholder="Description" maxLength={2600} />
        <button disabled={r.busy}>Create private page</button>
      </form>
      {r.data?.map((x) => (
        <div className="actions" key={x.id}>
          {x.isPublished ? <Link to={'/' + x.handle}>{x.displayName}</Link> : x.displayName}
          <button
            disabled={r.busy}
            onClick={() => r.run(() => api.put('/api/me/resources/' + x.id, { isPublished: !x.isPublished }))}
          >
            {x.isPublished ? 'Make private' : 'Make public'}
          </button>
        </div>
      ))}
    </details>
  );
}

function Claims() {
  const r = useRemote<ProfessionalClaim[]>('/api/me/claims');
  return (
    <details className="section-card entry">
      <summary>Professional claims</summary>
      {r.error && <p role="alert">{r.error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const input = Object.fromEntries(new FormData(form));
          void r.run(async () => {
            await api.post('/api/me/claims', {
              ...input,
              value: {},
              status: 'ASSERTED',
              audience: 'PRIVATE',
            });
            form.reset();
          });
        }}
      >
        <select name="type" aria-label="Claim type">
          {[
            'EXPERIENCE',
            'QUALIFICATION',
            'CERTIFICATION',
            'ACHIEVEMENT',
            'SKILL',
            'PROJECT_CONTRIBUTION',
            'PRODUCT_CONTRIBUTION',
            'SERVICE_OFFERING',
            'PUBLICATION',
            'VOLUNTEERING',
            'LANGUAGE',
            'INTEREST',
          ].map((k) => (
            <option key={k} value={k}>
              {label(k)}
            </option>
          ))}
        </select>
        <input required name="title" placeholder="Claim title" maxLength={180} />
        <textarea name="summary" placeholder="Supporting details" maxLength={2600} />
        <button disabled={r.busy}>Save private claim</button>
      </form>
      {r.data?.map((c) => (
        <div className="actions" key={c.id}>
          <strong>{c.title}</strong>
          <small>
            {c.status} · {c.disclosurePolicy?.audience}
          </small>
          {c.sourceType === 'SELF' && !c.legacyKey && (
            <>
              <button
                disabled={r.busy}
                onClick={() =>
                  r.run(() =>
                    api.put('/api/me/claims/' + c.id, {
                      audience: c.disclosurePolicy?.audience === 'PUBLIC' ? 'PRIVATE' : 'PUBLIC',
                    }),
                  )
                }
              >
                {c.disclosurePolicy?.audience === 'PUBLIC' ? 'Make private' : 'Make public'}
              </button>
              <button
                disabled={r.busy}
                onClick={() => {
                  if (confirm('Delete this claim?')) void r.run(() => api.delete('/api/me/claims/' + c.id));
                }}
              >
                Delete
              </button>
            </>
          )}
        </div>
      ))}
    </details>
  );
}

export function Studio() {
  const [period, setPeriod] = useState('30d');
  const stats = useRemote<
    { windowStart: string; profileViews: number; uniqueViewers: number; searchAppearances: number }[]
  >('/api/me/analytics?window=' + period);
  return (
    <>
      <div className="section-card entry">
        <h3>LinkedIn data</h3>
        <p>
          Review your archive before adding entries to your public profile. Import connections separately for
          your private audience report.
        </p>
        <div className="actions">
          <Link to="/privacy">Review archive</Link>
          <Link to="/me/audience?tab=import">Import audience</Link>
        </div>
      </div>
      <Sections />
      <Resources />
      <Claims />
      <details className="section-card entry">
        <summary>Profile analytics</summary>
        <select aria-label="Analytics window" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {[7, 30, 90].map((n) => (
            <option key={n} value={n + 'd'}>
              {n} days
            </option>
          ))}
        </select>
        {stats.error ||
          (stats.data?.length === 0
            ? 'No snapshots in this period.'
            : stats.data?.map((s) => (
                <p key={s.windowStart}>
                  {new Date(s.windowStart).toLocaleDateString()} · {s.profileViews} views · {s.uniqueViewers}{' '}
                  unique viewers · {s.searchAppearances} search appearances
                </p>
              )))}
      </details>
    </>
  );
}
