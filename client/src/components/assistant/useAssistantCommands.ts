import { useCallback } from 'react';
import type React from 'react';
import { toggleAgentResponseMode, type AgentResponseMode } from '../workflowAssistantResponseMode';
import type { ChatMessage } from './assistant-types';
import { patchMessage } from './assistant-message-views';
import { requestSkillEvolution, tenantHeaders } from './assistant-requests';

interface CommandDeps {
    mode: 'workflow' | 'agent';
    inputRef: React.RefObject<HTMLTextAreaElement | null>;
    setInput: React.Dispatch<React.SetStateAction<string>>;
    setSlashQuery: (query: string | null) => void;
    setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
    setStreamError: (message: string | null) => void;
    setHeaderTitle: (title: string | undefined) => void;
    setResponseMode: React.Dispatch<React.SetStateAction<AgentResponseMode>>;
    beginStream: () => void;
    endStream: () => void;
}

/** Slash commands: picked from the menu, or typed in full (/caveman, /mece, /evolve <skill>). */
export function useAssistantCommands({
    mode,
    inputRef,
    setInput,
    setSlashQuery,
    setMessages,
    setStreamError,
    setHeaderTitle,
    setResponseMode,
    beginStream,
    endStream,
}: CommandDeps) {
    const handleSlashSelect = useCallback((id: string, onOpenModelPicker: () => void) => {
        setSlashQuery(null);
        if (id === 'clear') {
            setInput('');
            setMessages([]);
            setStreamError(null);
            setHeaderTitle(undefined);
        } else if (id === 'model') {
            setInput('');
            onOpenModelPicker();
        } else if (id === 'evolve') {
            setInput('/evolve ');
            setTimeout(() => inputRef.current?.focus(), 50);
        } else if (id === 'caveman') {
            setInput('');
            setResponseMode((current) => toggleAgentResponseMode(current, 'caveman'));
        } else if (id === 'mece') {
            setInput('');
            if (mode !== 'agent') {
                setStreamError('MECE mode is available in LENS Agent.');
                return;
            }
            setResponseMode((current) => toggleAgentResponseMode(current, 'mece'));
        }
    }, [mode, inputRef, setInput, setMessages, setStreamError, setHeaderTitle, setResponseMode, setSlashQuery]);

    const runEvolve = async (text: string, skillName: string) => {
        const now = Date.now();
        const assistantId = `a-${now}`;
        setMessages((prev) => [
            ...prev,
            { id: `u-${now}`, role: 'user', content: text, timestamp: now },
            { id: assistantId, role: 'assistant', content: '', streaming: true, timestamp: now + 1 },
        ]);
        beginStream();
        try {
            const { content, proposals } = await requestSkillEvolution(skillName, tenantHeaders());
            setMessages(patchMessage(assistantId, { content, streaming: false, proposals, skillName }));
        } catch (err) {
            setMessages(patchMessage(assistantId, {
                content: `Evolution error: ${err instanceof Error ? err.message : 'Unknown'}`,
                streaming: false,
            }));
        } finally {
            endStream();
        }
    };

    /** Runs a typed command. Returns false when the text is an ordinary message. */
    const runTextCommand = async (text: string, steering: boolean): Promise<boolean> => {
        if (text === '/caveman' || text === '/caveman off') {
            setResponseMode(text === '/caveman' ? 'caveman' : 'standard');
            return true;
        }
        if (text === '/mece' || text === '/mece off') {
            if (mode !== 'agent') {
                setStreamError('MECE mode is available in LENS Agent.');
                return true;
            }
            setResponseMode(text === '/mece' ? 'mece' : 'standard');
            return true;
        }
        if (!text.startsWith('/evolve ')) return false;
        if (steering) {
            setInput(text);
            setStreamError('Run /evolve once the agent has finished.');
            return true;
        }
        const skillName = text.slice('/evolve '.length).trim();
        if (!skillName) {
            setStreamError('Usage: /evolve <skill-name>  e.g. /evolve daily-sales-mis');
            return true;
        }
        await runEvolve(text, skillName);
        return true;
    };

    return { handleSlashSelect, runTextCommand };
}
