import { useState } from 'react';
import { Check, Copy, Loader2, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import api from '../lib/api';

interface PairingCode {
    pairingUri: string;
    expiresAt: string;
}

export function ProfileDevicePairing() {
    const [pairing, setPairing] = useState<PairingCode | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const generate = async () => {
        setIsGenerating(true);
        setError(null);
        try {
            const response = await api.post('/device-trust/pairing-codes');
            setPairing(response.data.data);
            setCopied(false);
        } catch (requestError) {
            const responseMessage = (requestError as {
                response?: { data?: { message?: unknown } };
            }).response?.data?.message;
            setError(typeof responseMessage === 'string'
                ? responseMessage
                : 'Could not create a pairing code. Please try again.');
        } finally {
            setIsGenerating(false);
        }
    };

    const copy = async () => {
        if (!pairing) return;
        try {
            await navigator.clipboard.writeText(pairing.pairingUri);
            setCopied(true);
        } catch {
            setError('Could not copy the setup code.');
        }
    };

    return (
        <section className="glass-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-5 border-b border-primary/30 p-6">
                <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                        <Smartphone className="h-6 w-6 text-primary" />
                    </div>
                    <div>
                        <h2 className="text-xl font-extrabold text-text-primary">Pair a Mobile Device</h2>
                        <p className="mt-1 text-sm text-text-secondary">
                            Generate a one-time QR code for your LENS iOS app.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void generate()}
                    disabled={isGenerating}
                    className="flex h-11 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-sm font-bold text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                >
                    {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
                    {pairing ? 'Generate New QR' : 'Generate QR'}
                </button>
            </div>

            <div className="p-6">
                {pairing ? (
                    <div className="grid gap-6 rounded-xl border border-primary/30 bg-primary/10 p-6 md:grid-cols-[auto_1fr]">
                        <div className="w-fit rounded-xl bg-white p-4 text-black">
                            <QRCodeSVG value={pairing.pairingUri} size={180} level="Q" />
                        </div>
                        <div className="min-w-0 space-y-4">
                            <div>
                                <p className="text-xs font-black uppercase tracking-widest text-primary">App setup code</p>
                                <p className="mt-2 break-all font-mono text-xs text-text-secondary">{pairing.pairingUri}</p>
                            </div>
                            <p className="text-xs text-text-muted">
                                Single-use · expires {new Date(pairing.expiresAt).toLocaleString()}
                            </p>
                            <button
                                type="button"
                                onClick={() => void copy()}
                                className="flex h-10 items-center gap-2 rounded-xl border border-primary/30 px-4 text-xs font-bold text-primary transition-colors hover:bg-primary/10"
                            >
                                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                                {copied ? 'Copied' : 'Copy setup code'}
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/10 p-5">
                        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                        <p className="text-sm text-text-secondary">
                            Open LENS on the device, scan the generated QR during setup, and complete pairing within ten minutes.
                            Pairing a new device automatically revokes your previous device. Admins retain emergency revocation
                            and Workspace download governance.
                        </p>
                    </div>
                )}

                {error && (
                    <p className="mt-4 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-semibold text-destructive">
                        {error}
                    </p>
                )}
            </div>
        </section>
    );
}
