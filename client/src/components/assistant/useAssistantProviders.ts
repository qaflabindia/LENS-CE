import { useCallback, useEffect, useState } from 'react';
import type { OrgUser, ProviderConfig } from './assistant-types';
import { API_ORIGIN } from './assistant-constants';

export function useAssistantProviders(
    isOpen: boolean,
    orgId: string,
    getTenantHeaders: () => Record<string, string>,
) {
    const [providers, setProviders] = useState<ProviderConfig[]>([]);
    const [selectedProvider, setSelectedProvider] = useState('ANTHROPIC');
    const [selectedModel, setSelectedModel] = useState('claude-opus-5');

    const [orgUsers, setOrgUsers] = useState<OrgUser[]>([]);
    const [mentionQuery, setMentionQuery] = useState<string | null>(null);
    const [mentionAnchorPos, setMentionAnchorPos] = useState(0);

    // Load org users for @mentions
    useEffect(() => {
        if (!isOpen || orgUsers.length > 0) return;
        fetch(`${API_ORIGIN}/api/users/`, { headers: getTenantHeaders() })
            .then((r) => (r.ok ? r.json() : { data: [] }))
            .then((body) => {
                const list: OrgUser[] = (Array.isArray(body.data) ? body.data : [])
                    .filter((u: OrgUser) => u.firstName && u.lastName)
                    .map((u: OrgUser) => ({
                        id: u.id,
                        firstName: u.firstName,
                        lastName: u.lastName,
                        email: u.email,
                        role: u.role,
                    }));
                setOrgUsers(list);
            })
            .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Load providers
    useEffect(() => {
        if (!isOpen || providers.length > 0) return;
        fetch(`${API_ORIGIN}/api/workflow-design/providers`, { headers: getTenantHeaders() })
            .then((r) => (r.ok ? r.json() : { providers: [] }))
            .then((data) => {
                if (Array.isArray(data.providers) && data.providers.length > 0) {
                    setProviders(data.providers);
                    const storedModel = localStorage.getItem(`lens_workflow_model_${orgId}`);
                    const storedProvider = localStorage.getItem(`lens_workflow_provider_${orgId}`);
                    if (storedModel && storedProvider) {
                        setSelectedModel(storedModel);
                        setSelectedProvider(storedProvider);
                    } else {
                        const first = data.providers[0];
                        setSelectedProvider(first.providerKey);
                        setSelectedModel(first.model);
                    }
                }
            })
            .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    const handleModelSelect = (providerKey: string, model: string) => {
        setSelectedProvider(providerKey);
        setSelectedModel(model);
        localStorage.setItem(`lens_workflow_model_${orgId}`, model);
        localStorage.setItem(`lens_workflow_provider_${orgId}`, providerKey);
    };

    const handleMentionSelect = useCallback((
        u: OrgUser,
        input: string,
        inputRef: React.RefObject<HTMLTextAreaElement>,
        onUpdateInput: (newVal: string) => void,
    ) => {
        const before = input.slice(0, mentionAnchorPos);
        const after = input.slice(mentionAnchorPos + 1 + (mentionQuery?.length ?? 0));
        const mention = `@${u.firstName} ${u.lastName}`;
        const newVal = `${before}${mention} ${after}`;
        onUpdateInput(newVal);
        setMentionQuery(null);
        setTimeout(() => {
            const el = inputRef.current;
            if (el) {
                const pos = before.length + mention.length + 1;
                el.setSelectionRange(pos, pos);
                el.focus();
            }
        }, 0);
    }, [mentionAnchorPos, mentionQuery]);

    return {
        providers,
        selectedProvider,
        selectedModel,
        orgUsers,
        mentionQuery,
        setMentionQuery,
        mentionAnchorPos,
        setMentionAnchorPos,
        handleModelSelect,
        handleMentionSelect,
    };
}
