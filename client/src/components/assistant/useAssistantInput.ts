import { useCallback, useEffect, useRef, useState } from 'react';
import {
    isAgentResponseMode,
    responseModeStorageKey,
    type AgentResponseMode,
} from '../workflowAssistantResponseMode';

/** Response mode (standard / caveman / MECE), remembered per org for LENS Agent. */
export function useResponseMode(mode: 'workflow' | 'agent', orgId: string) {
    const [responseMode, setResponseMode] = useState<AgentResponseMode>(() => {
        if (mode !== 'agent' || !orgId) return 'standard';
        const stored = localStorage.getItem(responseModeStorageKey(orgId));
        return isAgentResponseMode(stored) ? stored : 'standard';
    });

    useEffect(() => {
        if (mode !== 'agent' || !orgId) {
            if (responseMode === 'mece') setResponseMode('standard');
            return;
        }
        const stored = localStorage.getItem(responseModeStorageKey(orgId));
        setResponseMode(isAgentResponseMode(stored) ? stored : 'standard');
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, orgId]);

    useEffect(() => {
        if (mode === 'agent' && orgId) {
            localStorage.setItem(responseModeStorageKey(orgId), responseMode);
        }
    }, [mode, orgId, responseMode]);

    return [responseMode, setResponseMode] as const;
}

/** The message box: text, auto-height, and the slash-command and @mention triggers. */
export function useAssistantInput(
    isOpen: boolean,
    setMentionQuery: (query: string | null) => void,
    setMentionAnchorPos: (pos: number) => void,
) {
    const [input, setInput] = useState('');
    const [slashQuery, setSlashQuery] = useState<string | null>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    const autoResize = useCallback(() => {
        const el = inputRef.current;
        if (el) {
            el.style.height = 'auto';
            el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
        }
    }, []);
    useEffect(() => { autoResize(); }, [input, autoResize]);

    useEffect(() => {
        if (isOpen) setTimeout(() => inputRef.current?.focus(), 150);
    }, [isOpen]);

    const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        const cursor = e.target.selectionStart ?? val.length;
        setInput(val);
        autoResize();

        setSlashQuery(val.startsWith('/') && !val.includes(' ') ? val : null);

        const beforeCursor = val.slice(0, cursor);
        const atIdx = beforeCursor.lastIndexOf('@');
        if (atIdx !== -1 && !/[\s\n]/.test(beforeCursor.slice(atIdx + 1))) {
            setMentionQuery(beforeCursor.slice(atIdx + 1));
            setMentionAnchorPos(atIdx);
        } else {
            setMentionQuery(null);
        }
    };

    return { input, setInput, slashQuery, setSlashQuery, inputRef, handleInputChange };
}
