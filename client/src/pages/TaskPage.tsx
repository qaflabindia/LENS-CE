import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Workflow } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '../components/layout/Layout';
import TaskModal from '../components/TaskModal';
import api from '../lib/api';
import { useTaskSocket } from '../hooks/useTaskSocket';

class TaskModalErrorBoundary extends React.Component<
    { children: React.ReactNode; onClose: () => void; message?: string },
    { hasError: boolean; renderErrorMessage: string | null }
> {
    constructor(props: { children: React.ReactNode; onClose: () => void; message?: string }) {
        super(props);
        this.state = { hasError: false, renderErrorMessage: null };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error: Error) {
        console.error('Task modal rendering failed:', error);
        this.setState({ renderErrorMessage: error?.message || 'Unknown rendering error' });
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
                    <div className="absolute inset-0 bg-[#030612]/90 backdrop-blur-xl" />
                    <div className="relative w-full max-w-2xl rounded-[2rem] border border-rose-500/20 bg-[#080c1d] p-8 text-center">
                        <div className="text-sm font-black uppercase tracking-[0.2em] text-rose-300">Task Details Failed To Render</div>
                        <p className="mt-4 text-sm text-slate-300">
                            {this.state.renderErrorMessage || this.props.message || 'The task details view crashed while rendering. Please go back and retry.'}
                        </p>
                        <button
                            onClick={this.props.onClose}
                            className="mt-6 inline-flex items-center gap-2 rounded-2xl border border-primary/20 bg-primary/10 px-5 py-3 text-xs font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/15"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            Back
                        </button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

const TaskPage: React.FC = () => {
    const navigate = useNavigate();
    const { taskId } = useParams<{ taskId: string }>();
    const [searchParams] = useSearchParams();
    const openChat = searchParams.get('openChat') === '1';
    const [task, setTask] = useState<any | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchTask = useCallback(async (silent = false) => {
        if (!taskId) {
            setTask(null);
            setError('Task identifier is missing from the URL');
            setIsLoading(false);
            return;
        }

        if (!silent) setIsLoading(true);
        try {
            const response = await api.get(`/tasks/${taskId}`);
            setTask(response.data.data || null);
            setError(null);
        } catch (err: any) {
            setTask(null);
            setError(err.response?.data?.message || 'Failed to load task');
        } finally {
            if (!silent) setIsLoading(false);
        }
    }, [taskId]);

    useEffect(() => {
        fetchTask();
    }, [fetchTask]);

    useTaskSocket(() => fetchTask(true), { taskId });

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12">
                <div className="mb-6 flex items-center justify-between gap-4">
                    <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs font-black uppercase tracking-[0.2em] text-slate-200 hover:border-primary/30 hover:text-primary"
                    >
                        <ArrowLeft className="h-4 w-4" />
                        Back
                    </button>
                    <div className="inline-flex items-center gap-2 rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-[10px] font-black uppercase tracking-[0.2em] text-primary">
                        <Workflow className="h-4 w-4" />
                        Task Workspace
                    </div>
                </div>

                {isLoading ? (
                    <div className="rounded-[2rem] border border-white/[0.08] bg-white/[0.03] p-6">
                        <div className="inline-flex items-center gap-3 text-sm font-bold text-slate-200">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            Loading task details...
                        </div>
                    </div>
                ) : null}

                {error ? (
                    <div className="rounded-[2rem] border border-rose-500/20 bg-rose-500/10 p-6 text-sm font-bold text-rose-300">
                        {error}
                    </div>
                ) : null}
            </div>

            <TaskModalErrorBoundary
                onClose={() => navigate(-1)}
                message="Try reopening this task from Home. If this continues, the task data payload may be malformed and needs server-side cleanup."
            >
                <TaskModal
                    isOpen={Boolean(task)}
                    task={task}
                    onClose={() => navigate(-1)}
                    onUpdate={fetchTask}
                    initialOpenChat={openChat}
                />
            </TaskModalErrorBoundary>
        </Layout>
    );
};

export default TaskPage;
