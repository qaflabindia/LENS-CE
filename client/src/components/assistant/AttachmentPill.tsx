import { X } from 'lucide-react';
import type { AttachedFile } from './assistant-types';

export function AttachmentPill({ file, onRemove }: { file: AttachedFile; onRemove(): void }) {
    const kb = (file.size / 1024).toFixed(1);
    return (
        <div className="flex items-center gap-1.5 rounded-lg bg-white/[0.05] border border-white/[0.07] px-2.5 py-1.5 text-[11px] text-slate-300 max-w-[180px]">
            <span className="text-slate-500">📄</span>
            <span className="truncate flex-1">{file.name}</span>
            <span className="text-slate-600 shrink-0">{kb}k</span>
            <button onClick={onRemove} className="text-slate-600 hover:text-slate-300 ml-0.5 shrink-0">
                <X className="h-3 w-3" />
            </button>
        </div>
    );
}
