import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Paperclip, Sparkles, X, Zap } from 'lucide-react';
import type { SkillProposal, ChatMessage, TaskContext } from './assistant/assistant-types';
import { isGrouped, shortModelLabel } from './assistant/assistant-constants';
import { useAssistantChat } from './assistant/useAssistantChat';
import { MessageBubble } from './assistant/MessageBubble';
import { ActivityPane } from './assistant/ActivityPane';
import { AttachmentPill } from './assistant/AttachmentPill';
import { ModelPickerPanel } from './assistant/popovers/ModelPickerPanel';
import { SlashCommandPopover } from './assistant/popovers/SlashCommandPopover';
import { MentionPopover } from './assistant/popovers/MentionPopover';

export type { SkillProposal, ChatMessage, TaskContext };

export interface WorkflowAssistantPopoutProps {
    isOpen: boolean;
    taskContext?: TaskContext;
    onClose: () => void;
    onApplyDraft?: (rawJson: string) => void | Promise<void>;
    /** Called after any lifecycle tool (claim, submit, delegate, etc.) completes successfully.
     *  Use this to refresh the parent page's task/session state. */
    onTaskMutated?: () => void;
    /** 'workflow' (default) shows Apply-to-Steps banner.
     *  'agent' hides it and uses command-center framing. */
    mode?: 'workflow' | 'agent';
    /** Increment this number to wipe the conversation and start fresh. */
    conversationKey?: number;
    /** When non-empty, this message is auto-injected and sent as the next user turn.
     *  Set from the parent (e.g. "Ask Assistant" per step). Clear after sending. */
    pendingQuery?: string;
    /** Called after pendingQuery has been sent so the parent can clear it. */
    onPendingQuerySent?: () => void;
}

export const WorkflowAssistantPopout: React.FC<WorkflowAssistantPopoutProps> = ({
    isOpen,
    taskContext,
    onClose,
    onApplyDraft,
    onTaskMutated,
    mode = 'workflow',
    conversationKey,
    pendingQuery,
    onPendingQuerySent,
}) => {
    const [modelPickerOpen, setModelPickerOpen] = useState(false);
    const [activityPaneCollapsed, setActivityPaneCollapsed] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);

    const {
        messages,
        chatMessages,
        activityMessages,
        input,
        isStreaming,
        streamError,
        headerTitle,
        providers,
        selectedProvider,
        selectedModel,
        maxToolTurns,
        setMaxToolTurns,
        attachments,
        setAttachments,
        isDragOver,
        isApplyingDraft,
        slashQuery,
        setSlashQuery,
        responseMode,
        setResponseMode,
        orgUsers,
        mentionQuery,
        setMentionQuery,
        tokenCount,
        draftJson,
        canSend,
        user,
        fileInputRef,
        bottomRef,
        activityBottomRef,
        inputRef,
        handleInputChange,
        handleSlashSelect,
        handleMentionSelect,
        handleModelSelect,
        handleFileInput,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleApplyProposal,
        handleEvaluateResponse,
        handleKeyDown,
        handleApply,
        sendMessage,
        answerApproval,
        answerTakeover,
        handleClearConversation,
        handleAbort,
    } = useAssistantChat({
        isOpen,
        mode,
        taskContext,
        conversationKey,
        pendingQuery,
        onPendingQuerySent,
        onTaskMutated,
        onApplyDraft,
        onClose,
    });

    // Close model picker on outside click
    useEffect(() => {
        if (!modelPickerOpen) return;
        const handler = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
                setModelPickerOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [modelPickerOpen]);

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[200] flex items-stretch justify-end">
                    {/* Backdrop */}
                    <motion.div
                        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                    />

                    {/* Panel */}
                    <motion.div
                        ref={panelRef}
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', damping: 28, stiffness: 280 }}
                        className={[
                            'relative z-10 flex h-full w-full max-w-[1040px] flex-col bg-[#0a0c12] border-l border-white/[0.07] shadow-2xl transition-colors',
                            isDragOver ? 'bg-primary/[0.04]' : '',
                        ].join(' ')}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                    >
                        {/* Drag overlay */}
                        <AnimatePresence>
                            {isDragOver && (
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0a0c12]/90 border-2 border-dashed border-primary/30 rounded-none pointer-events-none"
                                >
                                    <Paperclip className="h-8 w-8 text-primary/50" />
                                    <span className="text-[13px] text-primary/70">Drop files to attach</span>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* ── Header ── */}
                        <div className="relative flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#0a0c12]/95 backdrop-blur-xl px-4 py-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                                    <Sparkles className="h-3.5 w-3.5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-white">
                                        {mode === 'agent' ? 'LENS Agent' : 'Workflow Assistant'}
                                    </div>
                                    {headerTitle && (
                                        <div className="mt-0.5 text-[10px] text-slate-500 truncate max-w-[200px]">
                                            {headerTitle}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Controls */}
                            <div className="flex items-center gap-1.5">
                                <button
                                    onClick={() => setModelPickerOpen((o) => !o)}
                                    className="flex items-center gap-1 rounded-md bg-white/[0.04] border border-white/[0.07] px-2 py-1 text-[10px] text-slate-400 hover:text-slate-200 hover:border-white/[0.12] transition-colors font-mono"
                                    title="Switch model"
                                >
                                    <span className="truncate max-w-[110px]">{shortModelLabel(selectedModel)}</span>
                                    <ChevronDown className={['h-2.5 w-2.5 shrink-0 transition-transform', modelPickerOpen ? 'rotate-180' : ''].join(' ')} />
                                </button>
                                {messages.length > 0 && (
                                    <button
                                        onClick={handleClearConversation}
                                        className="shrink-0 rounded-lg px-2 py-1.5 text-[9px] font-bold uppercase tracking-[0.15em] text-slate-600 hover:text-rose-400 hover:bg-rose-500/[0.06] transition-colors"
                                        title="Clear conversation"
                                    >
                                        Clear
                                    </button>
                                )}
                                <button
                                    onClick={onClose}
                                    className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            {/* Model picker dropdown */}
                            <AnimatePresence>
                                {modelPickerOpen && (
                                    <ModelPickerPanel
                                        providers={providers}
                                        selectedProvider={selectedProvider}
                                        selectedModel={selectedModel}
                                        onSelect={handleModelSelect}
                                        onClose={() => setModelPickerOpen(false)}
                                    />
                                )}
                            </AnimatePresence>
                        </div>

                        <div className="flex min-h-0 flex-1">
                            <div className="flex min-w-0 flex-1 flex-col">
                                {/* ── Message thread ── */}
                                <div className="flex-1 overflow-y-auto px-6 py-6">
                                    {chatMessages.map((msg, idx) => (
                                        <MessageBubble
                                            key={msg.id}
                                            message={msg}
                                            isGrouped={isGrouped(chatMessages, idx)}
                                            agentLabel={mode === 'agent' ? 'LENS Agent' : 'Workflow Assistant'}
                                            userRole={user?.role}
                                            busy={isStreaming}
                                            onApplyProposal={handleApplyProposal}
                                            onEvaluateResponse={handleEvaluateResponse}
                                            onAnswerApproval={answerApproval}
                                            onAnswerTakeover={answerTakeover}
                                        />
                                    ))}

                                    {/* Error banner */}
                                    {streamError && (
                                        <div className="mt-3 rounded-lg border border-rose-500/20 bg-rose-500/[0.07] px-3.5 py-2.5 text-[12px] text-rose-300 leading-relaxed">
                                            {streamError}
                                        </div>
                                    )}

                                    <div ref={bottomRef} className="h-1" />
                                </div>

                                {/* ── Input area ── */}
                                <div className="shrink-0 border-t border-white/[0.06] bg-[#0a0c12]/95 backdrop-blur-xl px-5 py-4">
                                    <AnimatePresence>
                                        {mode === 'workflow' && draftJson && (
                                            <motion.div
                                                initial={{ opacity: 0, y: 8 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                exit={{ opacity: 0, y: -4 }}
                                                className="mb-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] p-3.5"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
                                                            <Zap className="h-3 w-3 shrink-0" />
                                                            TaskSequence Ready
                                                        </div>
                                                        <div className="mt-1 text-[12px] text-slate-400 leading-relaxed">
                                                            Workflow JSON is ready — apply it to the task and open the step editor.
                                                        </div>
                                                    </div>
                                                    <button
                                                        onClick={() => handleApply(draftJson)}
                                                        disabled={isApplyingDraft}
                                                        className="shrink-0 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                                                    >
                                                        {isApplyingDraft ? 'Saving' : 'Apply to Steps'}
                                                    </button>
                                                </div>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    {/* Attachment pills */}
                                    <AnimatePresence>
                                        {attachments.length > 0 && (
                                            <motion.div
                                                initial={{ opacity: 0, height: 0 }}
                                                animate={{ opacity: 1, height: 'auto' }}
                                                exit={{ opacity: 0, height: 0 }}
                                                className="flex flex-wrap gap-1.5 mb-3"
                                            >
                                                {attachments.map((f, i) => (
                                                    <AttachmentPill
                                                        key={`${f.name}-${i}`}
                                                        file={f}
                                                        onRemove={() =>
                                                            setAttachments((prev) => prev.filter((_, idx) => idx !== i))
                                                        }
                                                    />
                                                ))}
                                            </motion.div>
                                        )}
                                    </AnimatePresence>

                                    <div className="relative">
                                        {/* Slash command popover */}
                                        <AnimatePresence>
                                            {slashQuery !== null && (
                                                <SlashCommandPopover
                                                    query={slashQuery}
                                                    agentMode={mode === 'agent'}
                                                    onSelect={(id) => handleSlashSelect(id, () => setModelPickerOpen(true))}
                                                    onClose={() => setSlashQuery(null)}
                                                />
                                            )}
                                        </AnimatePresence>

                                        {/* @mention popover */}
                                        <AnimatePresence>
                                            {mentionQuery !== null && orgUsers.length > 0 && (
                                                <MentionPopover
                                                    query={mentionQuery}
                                                    users={orgUsers}
                                                    onSelect={handleMentionSelect}
                                                    onClose={() => setMentionQuery(null)}
                                                />
                                            )}
                                        </AnimatePresence>

                                        {/* Unified input card */}
                                        <div className={[
                                            'rounded-2xl border transition-all duration-200',
                                            isDragOver
                                                ? 'border-primary/40 bg-primary/[0.04]'
                                                : 'border-white/[0.08] bg-white/[0.03] focus-within:border-white/[0.16] focus-within:bg-white/[0.05]',
                                        ].join(' ')}>
                                            <textarea
                                                ref={inputRef}
                                                value={input}
                                                onChange={handleInputChange}
                                                onKeyDown={handleKeyDown}
                                                disabled={isStreaming && mode !== 'agent'}
                                                rows={1}
                                                placeholder={
                                                    isStreaming
                                                        ? mode === 'agent'
                                                            ? 'LENS Agent is working… send a message to steer it'
                                                            : 'Assistant is working…'
                                                        : `Message ${mode === 'agent' ? 'LENS Agent' : 'Workflow Assistant'}… / commands · @ mention`
                                                }
                                                className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[14px] text-white placeholder-slate-700 outline-none leading-relaxed disabled:opacity-50 transition-opacity"
                                            />
                                            <div className="flex items-center justify-between px-3 pb-3 pt-1">
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        onClick={() => fileInputRef.current?.click()}
                                                        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:text-slate-400 hover:bg-white/[0.05] transition-colors"
                                                        title="Attach file"
                                                    >
                                                        <Paperclip className="h-3.5 w-3.5" />
                                                    </button>
                                                    <input
                                                        ref={fileInputRef}
                                                        type="file"
                                                        className="hidden"
                                                        accept=".txt,.md,.csv,.rtf,.xlsx,.xls,.doc,.docx,.json,.yaml,.yml,.pdf"
                                                        multiple
                                                        onChange={handleFileInput}
                                                    />
                                                    <span className="text-[10px] text-slate-800 font-mono">~{tokenCount.toLocaleString()} tok</span>
                                                    {responseMode === 'caveman' && (
                                                        <button
                                                            onClick={() => setResponseMode('standard')}
                                                            className="text-[9px] font-black uppercase tracking-[0.12em] px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-400 border border-orange-500/25 hover:bg-orange-500/25 transition-colors"
                                                            title="Caveman mode active — click to disable"
                                                        >
                                                            [CAVEMAN]
                                                        </button>
                                                    )}
                                                    {mode === 'agent' && responseMode === 'mece' && (
                                                        <button
                                                            onClick={() => setResponseMode('standard')}
                                                            className="rounded-xl border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-primary transition-colors hover:bg-primary/20"
                                                            title="MECE mode active — click to disable"
                                                        >
                                                            [MECE]
                                                        </button>
                                                    )}
                                                    <div className="flex items-center gap-1.5 ml-2 rounded-lg border border-primary/20 bg-primary/[0.06] px-2 py-0.5">
                                                        <span className="text-[9px] font-black uppercase tracking-[0.16em] text-primary/60 select-none">Turns</span>
                                                        <select
                                                            value={maxToolTurns}
                                                            onChange={(e) => setMaxToolTurns(Number(e.target.value))}
                                                            disabled={isStreaming}
                                                            className="h-5 bg-transparent px-0.5 text-[10px] font-bold text-primary outline-none disabled:opacity-40 cursor-pointer"
                                                            title="Max tool turns per message"
                                                        >
                                                            {[1, 3, 5, 10, 15, 20].map((n) => (
                                                                <option key={n} value={n} className="bg-[#0e1018] text-white">{n}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2.5">
                                                    <span className="text-[10px] text-slate-800 hidden sm:block">↵ send · ⇧↵ newline</span>
                                                    {isStreaming && (
                                                        <button
                                                            onClick={handleAbort}
                                                            className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 transition-colors"
                                                            title="Stop"
                                                        >
                                                            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                                                                <rect x="3" y="3" width="10" height="10" rx="1.5" />
                                                            </svg>
                                                        </button>
                                                    )}
                                                    {(!isStreaming || mode === 'agent') && (
                                                        <button
                                                            onClick={() => sendMessage()}
                                                            disabled={!canSend}
                                                            className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-white disabled:opacity-20 hover:bg-primary/80 transition-all shadow-sm shadow-primary/20 disabled:shadow-none"
                                                            title="Send"
                                                        >
                                                            <svg
                                                                width="13" height="13"
                                                                viewBox="0 0 16 16"
                                                                fill="none" stroke="currentColor"
                                                                strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                                                            >
                                                                <path d="M14 2L7 9" />
                                                                <path d="M14 2l-5 12-2-5-5-2 12-5z" />
                                                            </svg>
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <ActivityPane
                                messages={activityMessages}
                                bottomRef={activityBottomRef}
                                collapsed={activityPaneCollapsed}
                                onToggle={() => setActivityPaneCollapsed((value) => !value)}
                            />
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
};

export default WorkflowAssistantPopout;
