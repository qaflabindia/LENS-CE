import { Loader2, ScanSearch, ShieldAlert } from 'lucide-react';
import type { ArchiveKind, Health } from './privacyApi';
import type { Filters } from './PrivacyFilters';

const NAME: Partial<Record<ArchiveKind, string>> = { POST: 'Posts', COMMENT: 'Comments', ARTICLE: 'Articles', MEDIA: 'Media', REPOST: 'Reposts', REACTION: 'Reactions', VOTE: 'Poll votes' };
type Band = 'high' | 'medium' | 'low';

interface Props {
  health: Health | null;
  busy: boolean;
  onQuickCheck: () => void;
  onShow: (kind: ArchiveKind, filter: Partial<Filters>) => void;
}

export default function PrivacyHealth({ health, busy, onQuickCheck, onShow }: Props) {
  if (!health || health.assessable === 0) return null;
  const unchecked = health.assessable - health.assessed;
  const where = (pick: (c: NonNullable<Health['byKind'][ArchiveKind]>) => number) =>
    (Object.entries(health.byKind) as [ArchiveKind, NonNullable<Health['byKind'][ArchiveKind]>][])
      .map(([kind, c]) => ({ kind, n: pick(c) }))
      .filter(w => w.n > 0)
      .sort((a, b) => b.n - a.n);
  const tiles: { key: string; label: string; value: number; tone?: Band; where: ReturnType<typeof where>; filter: Partial<Filters> }[] = [
    { key: 'high', label: 'high harm', value: health.high, tone: 'high', where: where(c => c.high), filter: { harm: 'HIGH' } },
    { key: 'medium', label: 'medium harm', value: health.medium, tone: 'medium', where: where(c => c.medium), filter: { harm: 'MEDIUM' } },
    { key: 'low', label: 'low harm', value: health.low, tone: 'low', where: where(c => c.low), filter: { harm: 'LOW' } },
    { key: 'outside', label: 'outside professional', value: health.outsideProfessional, where: where(c => c.outside), filter: { sphere: 'OUTSIDE_PROFESSIONAL' } },
    { key: 'notrel', label: 'not relevant', value: health.notRelevant, where: where(c => c.notRelevant), filter: { relevance: 'NOT_RELEVANT' } },
    { key: 'unchecked', label: 'not checked yet', value: unchecked, where: where(c => c.unchecked), filter: { harm: 'UNASSESSED' } },
  ];
  return (
    <section className="panel-card">
      <h4><ShieldAlert size={14} /> Profile health</h4>
      <p className="pv-muted">
        Employers and recruiters read your LinkedIn history as a background record. Every post, comment, article and caption gets a
        harm score from 0 to 100: the risk to you if someone reads it. Scores are advice, and nothing is deleted unless you choose it.
        Click any number to see those items.
      </p>
      <div className="pv-stats">
        {tiles.map(t => (
          <button key={t.key} className={`pv-stat${t.tone ? ` pv-tone-${t.tone}` : ''}`} disabled={t.where.length === 0}
            onClick={() => onShow(t.where[0].kind, t.filter)}
            title={t.where.length ? 'Show them' : undefined}>
            <strong>{t.value}</strong><span>{t.label}</span>
            {t.where.length > 0 && <span className="pv-muted">{t.where.map(x => `${NAME[x.kind] ?? x.kind} ${x.n}`).join(' · ')}</span>}
          </button>
        ))}
      </div>
      <div className="pv-row-actions">
        <button className="btn-secondary" disabled={busy} onClick={onQuickCheck}>
          {busy ? <Loader2 size={14} className="spin" /> : <ScanSearch size={14} />} Run the quick check
        </button>
        <span className="pv-muted">
          The quick check runs on this server and never sends your text anywhere. It is crude: for better judgement, select items below and choose
          {health.ai ? ` “Review with AI” (${health.ai.provider}, ${health.checkedByAi} reviewed so far).` : ' “Review with AI” once this server has an AI provider set up.'}
        </span>
      </div>
    </section>
  );
}
