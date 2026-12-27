import { NetworkDesk } from './audience/NetworkDesk';
import LinkedInAnalytics from './audience/LinkedInAnalytics';
import { lazy, Suspense, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { useAuth } from './AuthContext';
import type { AudienceReport } from './api';
import { Overview } from './audience/Overview';
import { BenchmarksTab, BrandFitTab, PlaybookTab } from './audience/tabs';
import { initialFilters, usePanel, type Benchmarks } from './audience/useAudience';
const ImportTab = lazy(() => import('./audience/ImportTab'));
const People = lazy(() => import('./audience/People').then((m) => ({ default: m.People })));
import './audience/audience.css';

const TABS = ['Audience', 'People', 'Brand fit', 'Playbook', 'Benchmarks', 'Import'] as const;
type Tab = (typeof TABS)[number];

export default function AudiencePage() {
  const { session } = useAuth();
  if (!session) return <Navigate to="/sign-in?next=%2Fme%2Faudience" replace />;
  return <Workspace key={session.profile.id} />;
}

function Workspace() {
  const [filters, setFilters] = useState(initialFilters);
  const [tab, setTab] = useState<Tab>(
    new URLSearchParams(location.search).get('tab') === 'import' ? 'Import' : 'Audience',
  );
  const [importOpened, setImportOpened] = useState(tab === 'Import');
  const [peopleOpened, setPeopleOpened] = useState(false);
  const summary = usePanel<AudienceReport>('/api/me/audience', tab !== 'Import' && tab !== 'Benchmarks');
  const peers = usePanel<Benchmarks>('/api/me/audience/benchmarks', tab === 'Benchmarks');
  const report = summary.data;
  const panel = tab === 'Benchmarks' ? peers : summary;
  const refresh = () => {
    summary.refresh();
    peers.refresh();
  };
  const select = (t: Tab) => {
    if (t === 'People') setPeopleOpened(true);
    if (t === 'Import') setImportOpened(true);
    setTab(t);
  };
  const openPeople = (employer: string, cohort = '', connectionsOnly = false) => {
    setFilters({ ...initialFilters, employer, cohort, connectionsOnly });
    select('People');
    window.scrollTo(0, 0);
  };
  return (
    <div className="page aud-page market-page">
      <Link to="/me" className="aud-back">
        <ArrowLeft size={14} /> Back to my profile
      </Link>
      <div className="desk-head">
        <h1 className="aud-title">Know your audience</h1>
        <div className="aud-controls">
          <span>Private report {report && <>· {report.peopleCount.toLocaleString()} people</>}</span>
          {tab !== 'Import' && (
            <button className="aud-tab" onClick={refresh} disabled={panel.busy}>
              <RefreshCw size={13} className={panel.busy ? 'spin' : ''} /> Refresh report
            </button>
          )}
        </div>
      </div>
      <div className="aud-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={`aud-tab${tab === t ? ' active' : ''}`}
            onClick={() => select(t)}
          >
            {t}
            {t === 'People' && report ? ` ${report.peopleCount.toLocaleString()}` : ''}
          </button>
        ))}
      </div>

      {tab !== 'Import' && panel.error && (
        <p role="alert" className="auth-error">
          Could not refresh this view. {panel.data ? 'Showing the previous results. ' : ''}
          <button className="aud-tab" onClick={panel.refresh}>
            Try again
          </button>
        </p>
      )}
      {tab !== 'Import' && panel.busy && (
        <p role="status" className="aud-note">
          {panel.data ? 'Refreshing…' : 'Loading ' + tab.toLowerCase() + '…'}
        </p>
      )}
      {report && (
        <div hidden={tab !== 'Audience'}>
          <NetworkDesk r={report} showPeople={(name, month) => openPeople(name, month, !!name)} />
        </div>
      )}
      <div hidden={tab !== 'Audience' && tab !== 'Import'}>
        <LinkedInAnalytics />
      </div>
      {importOpened && (
        <div hidden={tab !== 'Import'}>
          <Suspense fallback={<p role="status">Loading import…</p>}>
            <ImportTab onImported={refresh} />
          </Suspense>
        </div>
      )}
      <section className="aud-panel">
        {report && (
          <div hidden={tab !== 'Audience'}>
            <Overview key={report.revision} r={report} showPeople={openPeople} />
          </div>
        )}
        {report && tab === 'Brand fit' && <BrandFitTab r={report} />}
        {report && peopleOpened && (
          <div hidden={tab !== 'People'}>
            <Suspense fallback={<p role="status">Loading directory…</p>}>
              <People
                key={report.revision}
                r={report}
                filters={filters}
                setFilters={setFilters}
                active={tab === 'People' && !summary.busy}
              />
            </Suspense>
          </div>
        )}
        {report && tab === 'Playbook' && <PlaybookTab r={report} />}
        {peers.data && tab === 'Benchmarks' && <BenchmarksTab b={peers.data} />}
      </section>
    </div>
  );
}
