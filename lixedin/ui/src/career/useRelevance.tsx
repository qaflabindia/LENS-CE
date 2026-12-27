import { useState } from 'react';
import { api } from '../api';
import type { Relevance } from './source';

export default function useRelevance(saved?: Relevance | null) {
  const [judged, set] = useState(saved);
  const [state, report] = useState<'idle' | 'busy' | string>('idle');
  async function judge() {
    report('busy');
    try {
      const response = await api.post<{ data: Relevance }>('/api/me/career/relevance', { confirm: true }, { timeout: 300_000 });
      set(response.data.data);
      report('idle');
    } catch (err) {
      const answer = err as { response?: { data?: { error?: { message?: string } | string } } };
      const error = answer.response?.data?.error;
      report((typeof error === 'string' ? error : error?.message) || 'The skills could not be judged.');
    }
  }
  const control = (
    <div className="judge">
      <button disabled={state === 'busy'} onClick={() => void judge()}>
        {state === 'busy' ? 'Claude is judging your skills…' : judged ? 'Judge skills again' : 'Judge skills with Claude'}
      </button>
      <p>Sends your role and skill text, contact details masked, to Anthropic through LENS.</p>
      {state !== 'idle' && state !== 'busy' && <p role="alert">{state}</p>}
    </div>
  );
  return { judged, control };
}
