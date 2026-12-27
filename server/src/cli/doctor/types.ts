export type Env      = 'dev' | 'prod';
export type Severity = 'ok' | 'warn' | 'critical' | 'unknown';
export type WarnTier = 'advisory' | 'warning' | 'critical' | 'blocked';

// ── Check results ─────────────────────────────────────────────────────────────

export interface CheckResult {
    service:     string;
    severity:    Severity;
    summary:     string;
    details?:    string[];
    suggestion?: string;
}

// ── Log analysis ──────────────────────────────────────────────────────────────

export interface LogEvent {
    ts:       string;
    service:  string;
    level:    'error' | 'warn' | 'info';
    message:  string;
    count:    number;
}

export interface CausalChain {
    anchorTs:         string;
    description:      string;
    events:           { ts: string; service: string; msg: string }[];
}

export interface LogDigest {
    service:        string;
    errorCount:     number;
    warnCount:      number;
    topErrors:      { message: string; count: number; first: string; last: string; ratePerHour: number }[];
    baselineErrors: number;
    anomaly:        boolean;
}

// ── ETA / trend ───────────────────────────────────────────────────────────────

export interface EtaAlert {
    name:        string;
    severity:    Severity;
    etaLabel:    string;
    etaHours:    number | null;
    current:     string;
    capacity:    string;
    trend:       string;
    action:      string;
    stable:      boolean;
}

export interface StateReading {
    ts:              string;
    diskUsedGb:      number;
    redisMb:         number;
    kafkaLagTotal:   number;
    agentEventRows:  number;
    bullmqFailed:    number;
    dltQueueDepth:   number;
    pgConnections:   number;
    kafkaDirMb:      number;
}

export interface State {
    readings:  StateReading[];
    baselines: { apiErrorsPerDay: number; failedSessionsPerDay: number };
}

// ── Fix ───────────────────────────────────────────────────────────────────────

export interface FixItem {
    id:          string;
    description: string;
    impact:      string;
    execute:     () => Promise<FixResult>;
}

export interface FixResult {
    fixed:   number;
    message: string;
    error?:  string;
}

// ── Config ────────────────────────────────────────────────────────────────────

export interface ResourceTarget {
    kind:           'container' | 'vm';
    name:           string;
    field:          'mem' | 'cpus' | 'vm-cpu' | 'vm-ram';
    fromValue:      string;
    toValue:        string;
}

export interface ConfigWarning {
    tier:           WarnTier;
    headline:       string;
    bullets:        string[];
    confirmPhrase?: string;
    blockReason?:   string;
}

// ── Profile (execution context) ───────────────────────────────────────────────

export interface Profile {
    env:           Env;
    apiUrl:        string;
    gcp?:          { project: string; zone: string; instance: string };
    exec:          (cmd: string) => Promise<{ stdout: string; stderr: string }>;
    dockerLogs:    (container: string, since: string) => Promise<string>;
    dockerExec:    (container: string, cmd: string) => Promise<string>;
    dockerStats:   () => Promise<string>;
    dfH:           () => Promise<string>;
}

// ── CLI args ──────────────────────────────────────────────────────────────────

export interface DoctorArgs {
    env:               Env;
    security:          boolean;
    fix:               boolean;
    config:            boolean;
    deep:              boolean;
    json:              boolean;
    logs:              boolean;
    eta:               boolean;
    watch:             boolean;
    since:             string;
    service?:          string;
    errorsOnly:        boolean;
    vmCpu?:            number;
    vmRam?:            number;
    container?:        string;
    mem?:              string;
    cpus?:             number;
    apply:             boolean;
    confirmVmRestart:  boolean;
    runMigrations:     boolean;
    stuckThresholdMin: number;
}
