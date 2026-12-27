import { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, Loader2, LockKeyhole, ShieldCheck, Smartphone, X } from 'lucide-react';
import api from '../../lib/api';
import { cn } from '../../lib/utils';

interface DeviceGovernancePolicy {
    requirePairingForMobile: boolean;
    allowDownloadsOnPairedDevices: boolean;
}

interface TrustedDevice {
    id: string;
    displayName: string;
    platform: string;
    status: string;
    pairedAt: string;
    lastSeenAt?: string | null;
    pairedUser: {
        id: string;
        email: string;
        firstName?: string | null;
        lastName?: string | null;
    };
}

const defaultPolicy: DeviceGovernancePolicy = {
    requirePairingForMobile: true,
    allowDownloadsOnPairedDevices: false,
};

export function DeviceGovernancePanel() {
    const [policy, setPolicy] = useState(defaultPolicy);
    const [devices, setDevices] = useState<TrustedDevice[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            const [policyResponse, devicesResponse] = await Promise.all([
                api.get('/device-trust/policy'),
                api.get('/device-trust/devices'),
            ]);
            setPolicy(policyResponse.data.data);
            setDevices(devicesResponse.data.data);
        } catch {
            setError('Could not load device governance.');
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const savePolicy = async () => {
        setIsSaving(true);
        setError(null);
        try {
            const response = await api.patch('/device-trust/policy', policy);
            setPolicy(response.data.data);
        } catch {
            setError('Could not save device governance.');
        } finally {
            setIsSaving(false);
        }
    };

    const revoke = async (deviceId: string) => {
        setError(null);
        try {
            await api.patch(`/device-trust/devices/${deviceId}/revoke`);
            await load();
        } catch {
            setError('Could not revoke this device.');
        }
    };

    return (
        <section className="space-y-6">
            <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                    <ShieldCheck className="h-8 w-8 text-primary" />
                </div>
                <div>
                    <h2 className="text-4xl font-extrabold uppercase tracking-tighter">
                        Device <span className="text-luxury-gradient">Governance.</span>
                    </h2>
                    <p className="font-medium text-text-secondary">
                        Govern paired App Store devices and control encrypted Workspace delivery.
                    </p>
                </div>
            </div>

            <div className="glass-card max-w-4xl space-y-8 p-8">
                {isLoading ? (
                    <div className="flex justify-center py-8">
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    </div>
                ) : (
                    <>
                        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/10 p-5">
                            <LockKeyhole className="h-5 w-5 text-primary" />
                            <div>
                                <p className="font-bold text-text-primary">QR Pairing Enforced</p>
                                <p className="mt-1 text-sm text-text-secondary">
                                    Users self-pair from Profile; scanning a new device revokes the previous one automatically.
                                    Admin controls remain available for emergency revocation and download governance.
                                </p>
                            </div>
                        </div>
                        <PolicyToggle
                            title="Allow Downloads on Paired Devices"
                            description="When disabled, even authorized devices may browse but cannot receive files."
                            enabled={policy.allowDownloadsOnPairedDevices}
                            onToggle={() => setPolicy((current) => ({
                                ...current,
                                allowDownloadsOnPairedDevices: !current.allowDownloadsOnPairedDevices,
                            }))}
                        />
                        <button
                            type="button"
                            onClick={() => void savePolicy()}
                            disabled={isSaving}
                            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-black uppercase tracking-widest text-background disabled:opacity-50"
                        >
                            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                            Save Device Policy
                        </button>
                    </>
                )}

                <div className="border-t border-primary/30 pt-8">
                    <div className="mb-4 flex items-center gap-2">
                        <Smartphone className="h-5 w-5 text-primary" />
                        <h3 className="text-lg font-bold text-text-primary">Authorized Devices</h3>
                    </div>
                    {devices.length === 0 ? (
                        <p className="rounded-xl border border-primary/30 bg-primary/10 p-5 text-sm text-text-secondary">
                            No devices have been paired.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {devices.map((device) => (
                                <div
                                    key={device.id}
                                    className="flex items-center justify-between gap-4 rounded-xl border border-primary/30 bg-primary/10 p-4"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-bold text-text-primary">{device.displayName}</p>
                                        <p className="mt-1 truncate text-xs font-semibold text-text-secondary">
                                            Paired by {pairedUserName(device.pairedUser)} · {device.pairedUser.email}
                                        </p>
                                        <p className="mt-1 text-xs text-text-muted">
                                            {device.platform.toUpperCase()} · paired {new Date(device.pairedAt).toLocaleDateString()}
                                            {device.lastSeenAt ? ` · seen ${new Date(device.lastSeenAt).toLocaleString()}` : ''}
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className={cn(
                                            'rounded-xl px-3 py-1 text-xs font-black uppercase tracking-wider',
                                            device.status === 'AUTHORIZED'
                                                ? 'bg-primary/10 text-primary'
                                                : 'bg-destructive/10 text-destructive',
                                        )}>
                                            {device.status}
                                        </span>
                                        {device.status === 'AUTHORIZED' && (
                                            <button
                                                type="button"
                                                onClick={() => void revoke(device.id)}
                                                className="flex h-9 w-9 items-center justify-center rounded-xl border border-destructive/30 text-destructive"
                                                aria-label={`Revoke ${device.displayName}`}
                                            >
                                                <X className="h-4 w-4" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {error && (
                    <p className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-semibold text-destructive">
                        {error}
                    </p>
                )}
            </div>
        </section>
    );
}

function pairedUserName(user: TrustedDevice['pairedUser']) {
    return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;
}

function PolicyToggle({
    title,
    description,
    enabled,
    onToggle,
}: {
    title: string;
    description: string;
    enabled: boolean;
    onToggle: () => void;
}) {
    return (
        <div className="flex items-center justify-between gap-5 rounded-xl border border-primary/30 bg-primary/10 p-5">
            <div className="flex gap-3">
                <div className="mt-0.5 text-primary">
                    {enabled ? <LockKeyhole className="h-5 w-5" /> : <KeyRound className="h-5 w-5" />}
                </div>
                <div>
                    <p className="font-bold text-text-primary">{title}</p>
                    <p className="mt-1 text-sm text-text-secondary">{description}</p>
                </div>
            </div>
            <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={onToggle}
                className={cn(
                    'relative h-7 w-12 flex-shrink-0 rounded-xl border transition-colors',
                    enabled ? 'border-primary/30 bg-primary' : 'border-primary/30 bg-primary/10',
                )}
            >
                <span
                    className={cn(
                        'absolute top-1 h-5 w-5 rounded-xl bg-white transition-transform',
                        enabled ? 'translate-x-5' : 'translate-x-1',
                    )}
                />
            </button>
        </div>
    );
}
