import React from 'react';

export function renderMentionText(text: string): React.ReactNode {
    const parts = text.split(/(@[A-Za-zÀ-ɏ]+(?:\s+[A-Za-zÀ-ɏ]+)?)/g);
    if (parts.length === 1) return text;
    return (
        <>
            {parts.map((part, i) =>
                /^@[A-Za-zÀ-ɏ]+/.test(part) ? (
                    <span
                        key={i}
                        className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-white/20 font-semibold text-[12.5px] mx-0.5 align-baseline"
                    >
                        {part}
                    </span>
                ) : (
                    <React.Fragment key={i}>{part}</React.Fragment>
                )
            )}
        </>
    );
}

export function renderContent(text: string): React.ReactNode[] {
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part, i) => {
        if (part.startsWith('```') && part.endsWith('```')) {
            const inner = part.slice(3, -3);
            const nlIdx = inner.indexOf('\n');
            const lang = nlIdx > -1 ? inner.slice(0, nlIdx).trim() : '';
            const code = nlIdx > -1 ? inner.slice(nlIdx + 1) : inner;
            return (
                <pre
                    key={i}
                    className="bg-[#0b0c10] rounded-xl px-4 py-3 my-3 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap border border-white/[0.08] shadow-inner text-slate-200"
                >
                    {lang && (
                        <div className="text-[9px] uppercase tracking-[0.16em] text-primary mb-2 font-bold font-sans">
                            {lang}
                        </div>
                    )}
                    <code className="text-slate-200">{code}</code>
                </pre>
            );
        }
        return <div key={i} className="space-y-1.5">{parseMarkdownBlocks(part)}</div>;
    });
}

export function parseMarkdownBlocks(text: string): React.ReactNode[] {
    const lines = text.split('\n');
    const blocks: React.ReactNode[] = [];
    let currentTableRows: string[][] = [];
    let key = 0;

    const flushTable = () => {
        if (currentTableRows.length === 0) return;

        let headers: string[] = [];
        let rows: string[][] = [];

        if (currentTableRows.length > 1 && currentTableRows[1].every((cell) => cell.trim().match(/^:?-+:?$/))) {
            headers = currentTableRows[0];
            rows = currentTableRows.slice(2);
        } else {
            rows = currentTableRows;
        }

        blocks.push(
            <div key={`table-${key++}`} className="my-3 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0c0e14]/50 shadow-sm">
                <table className="min-w-full divide-y divide-white/[0.06]">
                    {headers.length > 0 && (
                        <thead className="bg-white/[0.03]">
                            <tr>
                                {headers.map((h, hi) => (
                                    <th key={hi} className="px-3.5 py-2 text-left text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
                                        {renderInline(h.trim())}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                    )}
                    <tbody className="divide-y divide-white/[0.04]">
                        {rows.map((row, ri) => (
                            <tr key={ri} className="hover:bg-white/[0.02] transition-colors even:bg-white/[0.01]">
                                {row.map((cell, ci) => {
                                    const trimmed = cell.trim();
                                    let cellContent: React.ReactNode = renderInline(trimmed);
                                    if (trimmed === '✅') {
                                        cellContent = <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-medium text-[11px]">✅ Success</span>;
                                    } else if (trimmed === '❌') {
                                        cellContent = <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 font-medium text-[11px]">❌ Failed</span>;
                                    }
                                    return (
                                        <td key={ci} className="px-3.5 py-2 text-[12px] text-slate-300 leading-relaxed font-sans">
                                            {cellContent}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
        currentTableRows = [];
    };

    for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        const trimmedLine = line.trim();

        // 1. Table row
        if (trimmedLine.startsWith('|') && trimmedLine.endsWith('|')) {
            const cells = line.split('|').slice(1, -1);
            currentTableRows.push(cells);
            continue;
        } else {
            flushTable();
        }

        // 2. Divider
        if (trimmedLine === '---' || trimmedLine === '***') {
            blocks.push(<hr key={key++} className="border-t border-white/[0.08] my-4" />);
            continue;
        }

        // 3. Header
        const headerMatch = trimmedLine.match(/^(#{1,4})\s+(.+)$/);
        if (headerMatch) {
            const level = headerMatch[1].length;
            const content = headerMatch[2];
            if (level === 1) {
                blocks.push(<h1 key={key++} className="text-[17px] font-bold text-white mt-7 mb-3 tracking-tight">{renderInline(content)}</h1>);
            } else if (level === 2) {
                blocks.push(<h2 key={key++} className="text-[15px] font-semibold text-slate-100 mt-6 mb-2.5">{renderInline(content)}</h2>);
            } else {
                blocks.push(<h3 key={key++} className="text-[13px] font-semibold text-slate-300 mt-5 mb-2">{renderInline(content)}</h3>);
            }
            continue;
        }

        // 4. List Bullet
        const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
        if (listMatch) {
            const indent = listMatch[1].length;
            const content = listMatch[3];
            blocks.push(
                <div key={key++} style={{ paddingLeft: `${Math.max(12, indent * 8)}px` }} className="flex items-start gap-2.5 my-2 text-[13.5px] text-slate-200 leading-[1.75]">
                    <span className="text-primary/60 text-[8px] select-none mt-[7px] shrink-0">●</span>
                    <span className="flex-1 font-sans">{renderInline(content)}</span>
                </div>
            );
            continue;
        }

        // 5. Normal Line
        if (trimmedLine) {
            blocks.push(<div key={key++} className="my-1.5 text-[13.5px] text-slate-200 leading-[1.75] font-sans">{renderInline(line)}</div>);
        } else {
            blocks.push(<div key={key++} className="h-4" />);
        }
    }

    flushTable();
    return blocks;
}

export function renderInline(text: string): React.ReactNode[] {
    const parts: React.ReactNode[] = [];
    const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
    let last = 0;
    let key = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
        if (match.index > last) {
            parts.push(<span key={key++}>{text.slice(last, match.index)}</span>);
        }
        const token = match[0];
        if (token.startsWith('`')) {
            parts.push(
                <code key={key++} className="bg-white/[0.08] px-1 py-0.5 rounded text-[11px] font-mono text-emerald-300">
                    {token.slice(1, -1)}
                </code>
            );
        } else if (token.startsWith('**')) {
            parts.push(
                <strong key={key++} className="font-semibold text-white">
                    {token.slice(2, -2)}
                </strong>
            );
        } else if (token.startsWith('*')) {
            parts.push(
                <em key={key++} className="italic text-slate-400">
                    {token.slice(1, -1)}
                </em>
            );
        } else if (token.startsWith('[')) {
            const linkText = match[2];
            const linkUrl = match[3];
            parts.push(
                <a
                    key={key++}
                    href={linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline hover:text-primary-hover font-medium underline decoration-primary/30 underline-offset-2"
                >
                    {linkText}
                </a>
            );
        }
        last = match.index + token.length;
    }
    if (last < text.length) parts.push(<span key={key++}>{text.slice(last)}</span>);
    return parts;
}
