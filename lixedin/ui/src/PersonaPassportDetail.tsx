import type { LixedinProfile } from './api';
import { BadgeCheck, Bot, CheckCircle2, FileText, Layers, ShieldCheck, Sparkles, Star } from 'lucide-react';
export default function PersonaPassportDetail({ profile }: { profile: LixedinProfile }) {
  const sections = profile.sections;

  // Extract sections
  const boundarySec = sections.find((s) => s.sectionType === 'AUTONOMY_BOUNDARY');
  const capsSec = sections.find((s) => s.sectionType === 'CAPABILITIES');
  const trustSec = sections.find((s) => s.sectionType === 'TRUST_METRICS');
  const governanceSec = sections.find((s) => s.sectionType === 'GOVERNANCE_SUMMARY');

  // Parse section payloads
  const boundary = boundarySec?.data || {};
  const controlBoundary = (boundary.controlBoundary || boundary || {}) as Record<string, unknown>;
  const capabilities = Array.isArray(capsSec?.data?.items) ? capsSec.data.items : [];
  const trustScores = trustSec?.data || {};
  const governance = governanceSec?.data || {};
  const incidents = Array.isArray(governance.incidents) ? governance.incidents : [];

  const agentClass = String(governance.operatingModel ?? boundary.autonomyLevel ?? 'Not supplied');
  const agentType = String(governance.riskClassification ?? 'Not supplied');
  const agentVersion = String(profile.version?.packageId?.slice(0, 8) ?? 'Not supplied');

  return (
    <div className="space-y-4">
      {/* Passport Header Banner */}
      <div className="passport-banner">
        <Bot size={24} className="text-cyan-400" />
        <div>
          <h4>Persona passport</h4>
          <p>Capabilities and controls reported by the publisher.</p>
        </div>
      </div>

      {/* Workforce Identity */}
      <div className="section-card">
        <h3>
          <Layers size={18} /> Workforce Identity
        </h3>
        <p className="text-sm leading-relaxed text-slate-300" style={{ margin: '0 0 16px' }}>
          {profile.header.summary ?? 'Not supplied'}
        </p>
        <div className="spec-row-grid">
          <SpecRow label="Class" value={agentClass} />
          <SpecRow label="Risk" value={agentType} />
          <SpecRow label="Package" value={agentVersion} />
          <SpecRow
            label="Trust Score"
            value={
              profile.header.trustScore == null
                ? 'Not supplied'
                : Math.round(profile.header.trustScore * 100) + '%'
            }
          />
        </div>
      </div>

      {/* Control Boundary */}
      <div className="section-card">
        <h3>
          <ShieldCheck size={18} /> Control Boundary
        </h3>
        <div className="spec-row-grid" style={{ marginBottom: '16px' }}>
          <SpecRow label="Data Access" value={String(controlBoundary.dataAccessLevel ?? 'Not supplied')} />
          <SpecRow
            label="System Access"
            value={String(controlBoundary.systemAccessLevel ?? 'Not supplied')}
          />
          <SpecRow
            label="Tool Rights"
            value={String(controlBoundary.toolExecutionRights ?? 'Not supplied')}
          />
          <SpecRow
            label="Financial Rights"
            value={String(controlBoundary.financialAuthority ?? 'Not supplied')}
          />
        </div>
      </div>

      {/* Capability Grants */}
      <div className="section-card">
        <h3>
          <BadgeCheck size={18} /> Capabilities
        </h3>
        <div className="skills-grid">
          {capabilities.map(
            (cap: { capabilityName?: string; name?: string; maturityLevel?: number }, idx: number) => (
              <div key={idx} className="skill-chip">
                <Sparkles size={12} />
                <span>
                  {cap.capabilityName || cap.name}{' '}
                  {cap.maturityLevel != null && '(L' + cap.maturityLevel + ')'}
                </span>
              </div>
            ),
          )}
          {capabilities.length === 0 && (
            <div className="text-slate-500 text-xs">No capabilities supplied.</div>
          )}
        </div>
      </div>

      {/* Trust & Performance Metrics */}
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="section-card">
          <h3>
            <Star size={18} /> Trust Snapshot
          </h3>
          <div className="score-list">
            <ScoreRow label="Reliability" score={trustScores.reliabilityScore} />
            <ScoreRow label="Accuracy" score={trustScores.accuracyScore} />
            <ScoreRow label="Grounding" score={trustScores.groundingScore} />
            <ScoreRow label="Security" score={trustScores.securityScore} />
          </div>
        </div>

        <div className="section-card">
          <h3>
            <CheckCircle2 size={18} /> Performance
          </h3>
          <div className="score-list">
            <ScoreRow label="Task Success" score={trustScores.taskSuccessRate} />
            <ScoreRow label="Escalation" score={trustScores.escalationRate} />
            <ScoreRow label="Policy Defects" score={trustScores.policyViolationRate} />
            <ScoreRow label="Human Acceptance" score={trustScores.humanAcceptanceRate} />
          </div>
        </div>
      </div>

      {/* Governance incident logs */}
      <div className="section-card">
        <h3>
          <FileText size={18} /> Governance Incident Trail
        </h3>
        <div className="spec-row-grid" style={{ marginBottom: '16px' }}>
          <SpecRow label="Audit Coverage" value={String(governance.auditCoverage ?? 'Not supplied')} />
          <SpecRow label="Review Cadence" value={String(governance.reviewCadence ?? 'Not supplied')} />
          <SpecRow label="Kill Switch" value={String(governance.killSwitch ?? 'Not supplied')} />
        </div>

        {incidents.length > 0 ? (
          <div className="space-y-2">
            {incidents.map((incident: { title: string; severity: string; status: string }, idx: number) => (
              <div key={idx} className="incident-item">
                <div className="incident-title">{incident.title}</div>
                <div className="incident-meta">
                  <span className="incident-severity">{incident.severity}</span>
                  <span>{incident.status}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-slate-500 text-xs">No incidents reported.</div>
        )}
      </div>
    </div>
  );
}

// Specs UI helper
function SpecRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="spec-row">
      <span className="spec-label">{label}</span>
      <span className="spec-value">{value}</span>
    </div>
  );
}

// Progress score bar UI helper
function ScoreRow({ label, score }: { label: string; score: unknown }) {
  if (typeof score !== 'number') return <SpecRow label={label} value="Not supplied" />;
  const percentage = Math.round(score <= 1 ? score * 100 : score);
  return (
    <div className="score-row">
      <div className="score-header">
        <span>{label}</span>
        <span>{percentage}%</span>
      </div>
      <div className="progress-track">
        <div className="progress-bar" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}
