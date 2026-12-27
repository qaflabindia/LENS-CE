import { Sparkles } from 'lucide-react';
import type { ChatMessage, SkillProposal } from './assistant-types';
import { formatTime } from './assistant-constants';
import { renderContent, renderMentionText } from './markdown-renderer';
import { ToolCallCard } from './cards/ToolCallCard';
import { ThinkingCard } from './cards/ThinkingCard';
import { ApprovalCard } from './cards/ApprovalCard';
import { TakeoverCard } from './cards/TakeoverCard';
import { TypingDots } from './cards/TypingDots';
import { IterationPickerCard } from './cards/IterationPickerCard';
import { ResponseEvaluation } from './cards/ResponseEvaluation';

export function MessageBubble({ message, isGrouped, agentLabel, userRole, busy = false, onApplyProposal, onEvaluateResponse, onAnswerApproval, onAnswerTakeover }: {
    message: ChatMessage;
    isGrouped: boolean;
    agentLabel: string;
    userRole?: string;
    busy?: boolean;
    onApplyProposal: (proposal: SkillProposal) => void;
    onEvaluateResponse: (message: ChatMessage) => void;
    onAnswerApproval?: (messageId: string, decision: 'approve' | 'deny', scope: 'once' | 'run') => void;
    onAnswerTakeover?: (messageId: string, takeOver: boolean) => void;
}) {
    if (message.role === 'tool') {
        return <ToolCallCard message={message} isGrouped={isGrouped} />;
    }
    if (message.role === 'thinking') {
        return <ThinkingCard message={message} isGrouped={isGrouped} />;
    }

    const isUser = message.role === 'user';
    const showTyping = !isUser && message.streaming && !message.content;

    if (isUser) {
        return (
            <div className={['flex justify-end', isGrouped ? 'mt-2' : 'mt-8'].join(' ')}>
                <div className="max-w-[72%] flex flex-col items-end gap-1">
                    {!isGrouped && (
                        <span className="text-[10px] text-slate-700 mr-0.5">{formatTime(message.timestamp)}</span>
                    )}
                    <div className={[
                        'bg-gradient-to-br from-primary to-[#2563eb] text-white rounded-2xl rounded-tr-sm px-4 py-3 text-[13.5px] leading-relaxed shadow-lg shadow-primary/10 break-words',
                        message.steer ? 'opacity-60' : '',
                    ].join(' ')}>
                        <div className="whitespace-pre-wrap">{renderMentionText(message.content)}</div>
                    </div>
                    {message.steer && (
                        <span className="text-[10px] text-slate-500 mr-0.5">
                            {message.steer === 'sending' ? 'Sending…' : `Queued: ${agentLabel} reads it at its next step`}
                        </span>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className={isGrouped ? 'mt-3' : 'mt-9'}>
            {!isGrouped && (
                <div className="flex items-center gap-2.5 mb-3">
                    <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-primary/20 to-violet-500/10 border border-primary/20 flex items-center justify-center flex-shrink-0 shadow-sm shadow-primary/5">
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                    </div>
                    <span className="text-[11px] font-semibold text-primary/70 tracking-wide">{agentLabel}</span>
                    <span className="text-[10px] text-slate-700">{formatTime(message.timestamp)}</span>
                </div>
            )}
            <div className={isGrouped ? 'pl-[38px]' : 'pl-[38px]'}>
                {message.approval ? (
                    <ApprovalCard
                        approval={message.approval}
                        agentLabel={agentLabel}
                        busy={busy}
                        onAnswer={(decision, scope) => onAnswerApproval?.(message.id, decision, scope)}
                    />
                ) : message.takeover ? (
                    <TakeoverCard
                        holders={message.takeover.holders}
                        state={message.takeover.state}
                        busy={busy}
                        onAnswer={(takeOver) => onAnswerTakeover?.(message.id, takeOver)}
                    />
                ) : showTyping ? (
                    <TypingDots />
                ) : (
                    <div className="space-y-1 min-w-0">
                        {renderContent(message.content)}
                        {message.streaming && message.content && (
                            <span className="inline-block w-0.5 h-4 bg-primary/70 animate-pulse ml-0.5 translate-y-1 align-middle" />
                        )}
                        {!message.streaming && message.proposals && message.proposals.length > 0 && (
                            <IterationPickerCard
                                proposals={message.proposals}
                                skillName={message.skillName ?? 'skill'}
                                userRole={userRole}
                                onApply={onApplyProposal}
                            />
                        )}
                        {!message.streaming && message.content.trim() && (
                            <ResponseEvaluation
                                message={message}
                                onEvaluate={() => onEvaluateResponse(message)}
                            />
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
