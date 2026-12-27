import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, ExternalLink, Loader2, Pencil, Trash2, Undo2, X } from 'lucide-react';
import { editArchiveItem, type ArchiveItem } from './privacyApi';

interface Props {
  item: ArchiveItem;
  text: string;
  noun: string;
  picked: boolean;
  disabled: boolean;
  linkedInConnected: boolean;
  onToggle: () => void;
  onDelete: (id: string) => Promise<void>;
  onMarkDeleted: (id: string) => Promise<void>;
  onUnmark: (id: string) => Promise<void>;
  onEdited: (id: string, text: string) => void;
}

const band = (score: number) => (score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low');

const CLAMP_AT = 320;

/** LinkedIn's export marks each paragraph as "text" "text" and doubles quotes; turn that back into paragraphs for reading. The stored data is not changed. */
export function tidy(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/"{2,}/g, '"')
    .replace(/"[ \t\n]+"/g, '\n\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .split(/\n{2,}/)
    .map(p => p.replace(/\n/g, ' ').replace(/^[\s"]+|[\s"]+$/g, '').trim())
    .filter(Boolean);
}

function Readable({ text, muted }: { text: string; muted: boolean }) {
  const [open, setOpen] = useState(false);
  const paragraphs = tidy(text);
  const long = paragraphs.join(' ').length > CLAMP_AT;
  return (
    <div className={`pv-text ${muted ? 'pv-muted' : ''}`}>
      <div className={long && !open ? 'pv-clamp' : ''}>
        {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
      </div>
      {long && (
        <button className="pv-more" onClick={() => setOpen(o => !o)}>
          {open ? <><ChevronUp size={13} /> Show less</> : <><ChevronDown size={13} /> Read more</>}
        </button>
      )}
    </div>
  );
}

function Badges({ item }: { item: ArchiveItem }) {
  if (item.harmScore === null || item.status === 'ERASED') return null;
  const by = item.assessedBy === 'LLM' ? 'Reviewed by AI' : 'Quick check';
  return (
    <div className="pv-badges">
      <span className={`pv-chip pv-harm-${band(item.harmScore)}`} title={`${by}: ${item.harmReason ?? ''}`}>Harm {item.harmScore}</span>
      {item.sphere && <span className="pv-chip">{item.sphere === 'PROFESSIONAL' ? 'Professional' : 'Outside professional'}</span>}
      {item.relevance && <span className="pv-chip">{item.relevance === 'RELEVANT' ? 'Relevant' : 'Not relevant'}</span>}
      {item.themes.map(t => <span key={t} className="pv-chip pv-chip-theme">{t}</span>)}
      {item.assessedBy === 'LLM' && <span className="pv-chip">AI reviewed</span>}
      {item.harmReason && <span className="pv-why">{item.harmReason}</span>}
    </div>
  );
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : 'undated');

export default function PrivacyRow({ item, text, noun, picked, disabled, linkedInConnected, onToggle, onDelete, onMarkDeleted, onUnmark, onEdited }: Props) {
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm'>('view');
  const [draft, setDraft] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const erased = item.status === 'ERASED';
  const deleted = item.status === 'DELETED';

  const save = async () => {
    setWorking(true);
    setError(null);
    try {
      await editArchiveItem(item.id, draft.trim());
      onEdited(item.id, draft.trim());
      setMode('view');
    } catch (err) {
      const data = (err as { response?: { data?: { error?: string } } }).response?.data;
      setError(`LinkedIn did not accept the change${data?.error ? `: ${data.error}` : ''}`);
    } finally {
      setWorking(false);
    }
  };

  const remove = async () => {
    setWorking(true);
    try { await onDelete(item.id); } finally { setWorking(false); setMode('view'); }
  };

  return (
    <div className={`pv-row ${picked ? 'picked' : ''}`}>
      <input type="checkbox" disabled={erased || disabled} checked={picked} onChange={onToggle} aria-label={`Select ${noun}`} />
      <div className="pv-row-body">
        {mode === 'edit' ? (
          <>
            <textarea className="pv-edit" value={draft} maxLength={3000} rows={5} autoFocus onChange={e => setDraft(e.target.value)} aria-label="New wording" />
            {error && <div className="pv-error">{error}</div>}
            <div className="pv-row-actions">
              <button className="btn-action" disabled={working || !draft.trim() || draft.trim() === item.text} onClick={() => void save()}>
                {working ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Save on LinkedIn
              </button>
              <button className="btn-secondary" disabled={working} onClick={() => setMode('view')}><X size={14} /> Cancel</button>
            </div>
          </>
        ) : (
          <>
            <div className="pv-meta">
              <span>{when(item.occurredAt)}</span>
              {deleted && <span className="pv-pill">Deleted {when(item.erasedAt)} · {item.erasedVia === 'LINKEDIN_API' ? 'by lixedin' : 'by you'}</span>}
              {item.failureReason && <span>{item.failureReason}</span>}
            </div>
            <Readable text={text} muted={erased} />
            <Badges item={item} />
          </>
        )}
        {deleted && (
          <div className="pv-row-actions">
            {item.url && (
              <a className="pv-act" href={item.url} target="_blank" rel="noreferrer noopener" title="Open it on LinkedIn to check it is gone">
                <ExternalLink size={13} /> Check on LinkedIn
              </a>
            )}
            {item.postUrl && (
              <a className="pv-act" href={item.postUrl} target="_blank" rel="noreferrer noopener" title="Open the post this photo belongs to">
                <ExternalLink size={13} /> Check the post
              </a>
            )}
            <button className="pv-act" disabled={disabled || working} onClick={() => { setWorking(true); void onUnmark(item.id).finally(() => setWorking(false)); }} title="It is still on LinkedIn: put it back">
              <Undo2 size={13} /> Unmark
            </button>
          </div>
        )}
        {!erased && !deleted && mode !== 'edit' && (
          <div className="pv-row-actions">
            {mode === 'confirm' ? (
              <>
                <span>{item.canDeleteOnLinkedIn && linkedInConnected ? 'Delete this from LinkedIn?' : 'LinkedIn will not let lixedin delete this. Delete it on LinkedIn yourself, then mark it deleted here.'}</span>
                <button className="btn-action pv-danger" disabled={working} onClick={() => void remove()}>
                  {working ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />} Yes
                </button>
                <button className="btn-secondary" disabled={working} onClick={() => setMode('view')}>Cancel</button>
              </>
            ) : (
              <>
                {item.url && (
                  <a className="pv-act" href={item.url} target="_blank" rel="noreferrer noopener" title="Open it on LinkedIn">
                    <ExternalLink size={13} /> View
                  </a>
                )}
                {item.postUrl && (
                  <a className="pv-act" href={item.postUrl} target="_blank" rel="noreferrer noopener" title="Open the post this photo belongs to">
                    <ExternalLink size={13} /> View post
                  </a>
                )}
                {item.canEdit && linkedInConnected && (
                  <button className="pv-act" disabled={disabled} onClick={() => { setDraft(item.text ?? ''); setError(null); setMode('edit'); }} title="Change the wording on LinkedIn">
                    <Pencil size={13} /> Edit
                  </button>
                )}
                <button className="pv-act" disabled={disabled || working} onClick={() => { setWorking(true); void onMarkDeleted(item.id).finally(() => setWorking(false)); }} title="You deleted it on LinkedIn yourself">
                  <Check size={13} /> Mark deleted
                </button>
                {item.canDeleteOnLinkedIn && linkedInConnected && (
                  <button className="pv-act pv-act-danger" disabled={disabled} onClick={() => setMode('confirm')} title="Delete it from LinkedIn">
                    <Trash2 size={13} /> Delete
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
