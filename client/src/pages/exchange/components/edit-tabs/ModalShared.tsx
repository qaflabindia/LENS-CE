import React from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';

export const fieldCls = 'h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-sm text-text-primary outline-none transition-all placeholder:text-slate-600 focus:border-primary/40';

export function Field({ label, required, hint, children }: {
    label: string; required?: boolean; hint?: string; children: React.ReactNode;
}) {
    return (
        <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                {label}{required && <span className="ml-1 text-rose-400">*</span>}
            </label>
            {children}
            {hint && <p className="text-[10px] font-semibold text-slate-600">{hint}</p>}
        </div>
    );
}

export function SaveButton({ saving, label = 'Save Changes', onClick }: {
    saving: boolean; label?: string; onClick: () => void;
}) {
    return (
        <button
            onClick={onClick}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-xs font-black text-black transition-all hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {label}
        </button>
    );
}
