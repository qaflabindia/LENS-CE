import { useRef, useState } from 'react';
import type { AttachedFile } from './assistant-types';
import { API_ORIGIN } from './assistant-constants';

const BINARY_EXTENSIONS = new Set(['.xlsx', '.xls', '.doc', '.docx']);

export function useAssistantFiles(
    mode: 'workflow' | 'agent',
    getTenantHeaders: () => Record<string, string>,
) {
    const [attachments, setAttachments] = useState<AttachedFile[]>([]);
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const attachFile = async (file: File) => {
        const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
        const isBinary = BINARY_EXTENSIONS.has(ext);

        if (mode === 'agent' || isBinary) {
            const form = new FormData();
            form.append('file', file);
            try {
                const resp = await fetch(`${API_ORIGIN}/api/workflow-design/upload`, {
                    method: 'POST',
                    headers: getTenantHeaders(),
                    body: form,
                });
                if (resp.ok) {
                    const body = await resp.json();
                    const uploadedAs: string = body?.data?.filename ?? file.name;
                    setAttachments((prev) => [
                        ...prev,
                        { name: file.name, size: file.size, content: '', uploadedAs },
                    ]);
                    return;
                }
            } catch {
                if (isBinary) return;
            }
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const content = e.target?.result as string;
            setAttachments((prev) => [...prev, { name: file.name, size: file.size, content }]);
        };
        reader.readAsText(file);
    };

    const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        Array.from(e.target.files ?? []).forEach(attachFile);
        e.target.value = '';
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(true);
    };

    const handleDragLeave = () => setIsDragOver(false);

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(false);
        Array.from(e.dataTransfer.files).forEach(attachFile);
    };

    return {
        attachments,
        setAttachments,
        isDragOver,
        fileInputRef,
        handleFileInput,
        handleDragOver,
        handleDragLeave,
        handleDrop,
    };
}
