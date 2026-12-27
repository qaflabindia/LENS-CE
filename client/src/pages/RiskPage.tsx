import React, { useEffect, useState } from 'react';
import {
    Activity,
    AlertTriangle,
    Anchor,
    ClipboardCheck,
    FolderCheck,
    Landmark,
    LayoutDashboard,
    ShieldAlert,
    ShieldCheck,
    Timer,
} from 'lucide-react';
import api from '../lib/api';
import Layout from '../components/layout/Layout';
import Skeleton from '../components/ui/Skeleton';
import RiskFrameworks from './risk/RiskFrameworks';
import RiskControls from './risk/RiskControls';
import RiskEvidence from './risk/RiskEvidence';
import RiskFindings from './risk/RiskFindings';
import RiskRegister from './risk/RiskRegister';
import RiskEngagements from './risk/RiskEngagements';

interface FrameworkCoverage {
    id: string;
    name: string;
    frameworkKey: string;
    versionLabel: string;
    total?: number;
    covered?: number;
    coveredIndependentlyTested?: number;
    partiallyCovered?: number;
    gaps?: number;
}

interface PostureReport {
    generatedAt: string;
    frameworks: FrameworkCoverage[];
    controls: {
        total: number;
        byStatus: Record<string, number>;
        byAssurance: Record<string, number>;
    };
    risks: {
        open: number;
        byBand: Record<string, number>;
        aboveAppetite: Array<{ id: string; title: string; category: string; residualScore: number; status: string; treatment: string | null }>;
        acceptancesInForce: Array<{ id: string; title: string; residualScore: number; acceptedUntil: string | null; expiringWithin90d: boolean }>;
    };
    findings: {
        open: number;
        bySeverity: Record<string, number>;
        overdueRemediations: number;
    };
    evidence: {
        total: number;
        byState: Record<string, number>;
    };
}

type RiskTab = 'dashboard' | 'frameworks' | 'controls' | 'evidence' | 'findings' | 'register' | 'engagements';

const TABS: Array<{ id: RiskTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'frameworks', label: 'Frameworks', icon: ShieldCheck },
    { id: 'controls', label: 'Controls', icon: ClipboardCheck },
    { id: 'evidence', label: 'Evidence', icon: FolderCheck },
    { id: 'findings', label: 'Findings', icon: AlertTriangle },
    { id: 'register', label: 'Risk Register', icon: ShieldAlert },
    { id: 'engagements', label: 'Engagement Room', icon: Landmark },
];

const MicroLabel = ({ children }: { children: React.ReactNode }) => (
    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">{children}</div>
);

const StatTile = ({ label, value, sub, tone = 'text-text-primary' }: {
    label: string; value: React.ReactNode; sub?: string; tone?: string;
}) => (
    <div className="glass-card p-6">
        <div className={`font-outfit text-3xl font-black ${tone}`}>{value}</div>
        <div className="mt-1 text-sm text-text-secondary">{label}</div>
        {sub && <div className="mt-0.5 text-xs text-text-muted">{sub}</div>}
    </div>
);

const SegmentBar = ({ covered, partial, gaps }: { covered: number; partial: number; gaps: number }) => {
    const total = Math.max(1, covered + partial + gaps);
    return (
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface">
            <div className="h-full bg-success" style={{ width: `${(covered / total) * 100}%` }} />
            <div className="h-full bg-warning" style={{ width: `${(partial / total) * 100}%` }} />
        </div>
    );
};

const AttentionRow = ({ icon: Icon, tone, text }: { icon: typeof Activity; tone: string; text: string }) => (
    <div className="flex items-center gap-3 px-6 py-3.5 border-b border-white/5 last:border-0">
        <Icon size={16} className={tone} />
        <span className="flex-1 text-sm text-text-secondary">{text}</span>
    </div>
);

function RiskDashboard({ report }: { report: PostureReport }) {
    const frameworks = report.frameworks.filter((f) => (f.total ?? 0) > 0);
    const weakest = frameworks.length > 0
        ? [...frameworks].sort((a, b) => (a.covered! / a.total!) - (b.covered! / b.total!))[0]
        : null;

    const failing = report.controls.byStatus.FAILING ?? 0;
    const operating = report.controls.byStatus.OPERATING ?? 0;
    const staleEvidence = (report.evidence.byState.EXPIRING ?? 0) + (report.evidence.byState.EXPIRED ?? 0);
    const expiredEvidence = report.evidence.byState.EXPIRED ?? 0;
    const tested = report.controls.byAssurance.INDEPENDENTLY_TESTED ?? 0;
    const staleTests = report.controls.byAssurance.TEST_STALE ?? 0;
    const expiringAcceptances = report.risks.acceptancesInForce.filter((a) => a.expiringWithin90d);

    const attention: Array<{ icon: typeof Activity; tone: string; text: string }> = [
        ...(failing > 0 ? [{ icon: ShieldAlert, tone: 'text-danger', text: `${failing} control${failing > 1 ? 's' : ''} failing — open findings or ineffective tests` }] : []),
        ...(expiredEvidence > 0 ? [{ icon: Timer, tone: 'text-danger', text: `${expiredEvidence} evidence artifact${expiredEvidence > 1 ? 's' : ''} expired — controls degrade until refreshed` }] : []),
        ...(report.findings.overdueRemediations > 0 ? [{ icon: AlertTriangle, tone: 'text-warning', text: `${report.findings.overdueRemediations} remediation Mission${report.findings.overdueRemediations > 1 ? 's' : ''} past the severity SLA` }] : []),
        ...report.risks.aboveAppetite.map((r) => ({
            icon: ShieldAlert, tone: 'text-danger',
            text: `Risk above appetite — ${r.title} (residual ${r.residualScore}, ${r.category})`,
        })),
        ...expiringAcceptances.map((a) => ({
            icon: Timer, tone: 'text-warning',
            text: `Acceptance expiring soon — ${a.title} (re-review due ${a.acceptedUntil ? new Date(a.acceptedUntil).toDateString() : 'now'})`,
        })),
        ...(staleTests > 0 ? [{ icon: Anchor, tone: 'text-warning', text: `${staleTests} control${staleTests > 1 ? 's' : ''} with a stale effectiveness test — retest to keep independent assurance` }] : []),
    ];

    if (frameworks.length === 0 && report.controls.total === 0) {
        return (
            <div className="glass-card p-10 text-center">
                <ShieldCheck className="mx-auto mb-4 h-10 w-10 text-primary" />
                <h2 className="font-outfit text-xl font-black">No posture yet</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">
                    Deploy a framework pack to generate the requirement tree, confirm suggested
                    mappings, and see the Hub's live gap assessment here.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="glass-card p-8 bg-primary/5 border-primary/20">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <MicroLabel>Weakest framework</MicroLabel>
                        {weakest ? (
                            <>
                                <div className="mt-1 font-outfit text-3xl font-black">{weakest.name}</div>
                                <div className="mt-1 text-sm text-text-secondary">
                                    {weakest.covered} of {weakest.total} requirements covered
                                    · {weakest.coveredIndependentlyTested} independently tested
                                    · {weakest.gaps} gap{(weakest.gaps ?? 0) === 1 ? '' : 's'}
                                </div>
                            </>
                        ) : (
                            <div className="mt-1 text-sm text-text-secondary">No framework deployed yet.</div>
                        )}
                    </div>
                    <div className="text-right text-xs text-text-muted">
                        Posture generated {new Date(report.generatedAt).toLocaleString()}
                    </div>
                </div>
                <div className="mt-6 space-y-4">
                    {frameworks.map((f) => (
                        <div key={f.id}>
                            <div className="mb-1.5 flex items-center justify-between text-sm">
                                <span className="font-semibold">{f.name}</span>
                                <span className="font-mono text-xs text-text-muted">
                                    {f.covered}/{f.total} covered · {f.partiallyCovered} partial · {f.gaps} gaps
                                </span>
                            </div>
                            <SegmentBar covered={f.covered ?? 0} partial={f.partiallyCovered ?? 0} gaps={f.gaps ?? 0} />
                        </div>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                <StatTile
                    label="Controls operating"
                    value={<>{operating}<span className="text-lg text-text-muted">/{report.controls.total}</span></>}
                    sub={`${tested} independently tested`}
                />
                <StatTile
                    label="Evidence needing refresh"
                    value={staleEvidence}
                    sub={`${expiredEvidence} expired`}
                    tone={staleEvidence > 0 ? 'text-warning' : 'text-text-primary'}
                />
                <StatTile
                    label="Open findings"
                    value={report.findings.open}
                    sub={`${report.findings.bySeverity.HIGH ?? 0} high severity`}
                    tone={report.findings.open > 0 ? 'text-danger' : 'text-text-primary'}
                />
                <StatTile
                    label="Risks above appetite"
                    value={report.risks.aboveAppetite.length}
                    sub={`${report.risks.open} open risks on the register`}
                    tone={report.risks.aboveAppetite.length > 0 ? 'text-danger' : 'text-text-primary'}
                />
            </div>

            <div>
                <MicroLabel>Needs attention</MicroLabel>
                <div className="glass-card mt-2 p-0">
                    {attention.length === 0 ? (
                        <div className="px-6 py-5 text-sm text-text-secondary">
                            Nothing demands attention — posture is clean and inside appetite.
                        </div>
                    ) : (
                        attention.map((a, i) => <AttentionRow key={i} {...a} />)
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="glass-card p-6">
                    <MicroLabel>Register by residual band</MicroLabel>
                    <div className="mt-3 flex gap-6">
                        {(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((band) => (
                            <div key={band}>
                                <div className={`font-outfit text-2xl font-black ${band === 'CRITICAL' || band === 'HIGH' ? 'text-danger' : band === 'MEDIUM' ? 'text-warning' : 'text-success'}`}>
                                    {report.risks.byBand[band] ?? 0}
                                </div>
                                <div className="text-[10px] font-black uppercase tracking-widest text-text-muted">{band}</div>
                            </div>
                        ))}
                    </div>
                </div>
                <div className="glass-card p-6">
                    <MicroLabel>Control assurance</MicroLabel>
                    <div className="mt-3 space-y-1.5 text-sm text-text-secondary">
                        <div><span className="font-semibold text-primary">{tested}</span> independently tested</div>
                        <div><span className="font-semibold text-warning">{staleTests}</span> with a stale test</div>
                        <div><span className="font-semibold">{report.controls.byAssurance.SELF_ATTESTED ?? 0}</span> self-attested</div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function RiskPage() {
    const [tab, setTab] = useState<RiskTab>('dashboard');
    const [report, setReport] = useState<PostureReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [deepLinkedControlId, setDeepLinkedControlId] = useState<string | null>(null);

    const openControl = (controlId: string) => {
        setDeepLinkedControlId(controlId);
        setTab('controls');
    };

    useEffect(() => {
        let live = true;
        api.get<PostureReport>('/grc/report')
            .then((res) => { if (live) setReport(res.data); })
            .catch((err) => {
                if (live) setError(err?.response?.status === 403
                    ? 'The Risk module is not enabled for this Hub.'
                    : 'Could not load the posture report.');
            });
        return () => { live = false; };
    }, []);

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 xl:px-10 py-6 xl:py-10 space-y-6 pb-24">
                    <div className="flex items-end justify-between gap-4">
                        <div>
                            <MicroLabel>Governance · Risk · Compliance</MicroLabel>
                            <h1 className="mt-1 font-outfit text-3xl font-black">Risk</h1>
                        </div>
                        <button
                            onClick={async () => {
                                const res = await api.get('/grc/report/pdf', { responseType: 'blob' });
                                const url = URL.createObjectURL(res.data as Blob);
                                const a = document.createElement('a');
                                a.href = url; a.download = `posture-pack-${new Date().toISOString().slice(0, 10)}.pdf`;
                                a.click();
                                URL.revokeObjectURL(url);
                            }}
                            className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-text-secondary hover:bg-white/5"
                        >
                            Download posture pack (PDF)
                        </button>
                    </div>

                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {TABS.map((t) => (
                            <button
                                key={t.id}
                                onClick={() => setTab(t.id)}
                                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                                    tab === t.id
                                        ? 'border-primary/30 bg-primary/10 text-primary'
                                        : 'border-white/10 text-text-secondary hover:bg-white/5'
                                }`}
                            >
                                <t.icon size={15} /> {t.label}
                            </button>
                        ))}
                    </div>

                    {tab === 'dashboard' && (
                        error ? (
                            <div className="glass-card p-8 text-sm text-text-secondary">{error}</div>
                        ) : report ? (
                            <RiskDashboard report={report} />
                        ) : (
                            <div className="space-y-6">
                                <Skeleton className="h-56" />
                                <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                                    {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
                                </div>
                                <Skeleton className="h-40" />
                            </div>
                        )
                    )}
                    {tab === 'frameworks' && <RiskFrameworks />}
                    {tab === 'controls' && (
                        <RiskControls
                            initialControlId={deepLinkedControlId}
                            onConsumedInitial={() => setDeepLinkedControlId(null)}
                        />
                    )}
                    {tab === 'evidence' && <RiskEvidence onOpenControl={openControl} />}
                    {tab === 'findings' && <RiskFindings />}
                    {tab === 'register' && <RiskRegister />}
                    {tab === 'engagements' && <RiskEngagements />}
                </div>
            </div>
        </Layout>
    );
}
