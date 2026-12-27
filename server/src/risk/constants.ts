export const GRC_LEDGER_EVENTS = {
    RISK_ASSESSED:         'RISK_ASSESSED',
    RISK_ACCEPTED:         'RISK_ACCEPTED',
    RISK_TREATMENT_CLOSED: 'RISK_TREATMENT_CLOSED',
    FINDING_CLOSED:        'FINDING_CLOSED',
    EVIDENCE_ATTACHED:     'EVIDENCE_ATTACHED',
    MAPPING_CONFIRMED:     'MAPPING_CONFIRMED',
    CONTROL_TESTED:        'CONTROL_TESTED',
} as const;

export type GrcLedgerEvent = typeof GRC_LEDGER_EVENTS[keyof typeof GRC_LEDGER_EVENTS];

// Governance-terminal transitions must land on the ledger; everything else is
// best-effort (docs/risk-module-lens-adaptation.md §5d).
export const ANCHOR_REQUIRED_EVENTS: ReadonlySet<GrcLedgerEvent> = new Set([
    GRC_LEDGER_EVENTS.RISK_ACCEPTED,
    GRC_LEDGER_EVENTS.FINDING_CLOSED,
]);

export const GRC_ANCHOR_QUEUE = 'grc-anchor';

export type GrcSubjectEntity = 'risk' | 'finding' | 'evidence' | 'control' | 'mapping';

// Receipt key convention: rides the chaincode's taskId slot so the existing
// QueryByTask doubles as "fetch this entity's receipt chain" — no chaincode change.
export const grcSubjectKey = (entity: GrcSubjectEntity, id: string): string =>
    `grc:${entity}:${id}`;
