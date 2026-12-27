import { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';

export interface HubCredential {
    email: string;
    password: string;
}

interface HubCredentialsPanelProps {
    hubName: string;
    credentials: HubCredential[];
    onDismiss: () => void;
}

export default function HubCredentialsPanel({ hubName, credentials, onDismiss }: HubCredentialsPanelProps) {
    const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(credentials.map(({ email, password }) => `${email}\t${password}`).join('\n'));
            setCopyState('copied');
        } catch {
            setCopyState('failed');
        }
    };

    return (
        <div className="glass-card p-8 bg-primary/5 border-primary/30 space-y-6" role="status">
            <div className="flex items-start gap-4">
                <KeyRound className="w-5 h-5 text-primary mt-1" />
                <div>
                    <h2 className="font-bold text-slate-200">Logins for {hubName}</h2>
                    <p className="text-sm text-slate-400">Save these passwords now. They will not be shown again.</p>
                </div>
            </div>
            <dl className="space-y-3">
                {credentials.map(({ email, password }) => (
                    <div key={email} className="flex flex-wrap justify-between gap-2 text-sm">
                        <dt className="text-slate-400">{email}</dt>
                        <dd className="font-mono text-slate-200 select-all">{password}</dd>
                    </div>
                ))}
            </dl>
            <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={handleCopy} className="btn-luxury rounded-xl px-6 h-11 text-xs font-black flex items-center gap-2">
                    {copyState === 'copied' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copyState === 'copied' ? 'Copied' : 'Copy all'}
                </button>
                <button type="button" onClick={onDismiss} className="rounded-xl px-6 h-11 border border-primary/30 text-xs font-black text-primary">
                    I have saved them
                </button>
                {copyState === 'failed' && <p className="text-sm text-rose-400">Copy failed. Select the passwords and copy them by hand.</p>}
            </div>
        </div>
    );
}
