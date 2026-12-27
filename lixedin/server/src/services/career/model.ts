import { AppError } from '../../middleware/errorHandler.js';
import { llmSettings, generateText } from '../linkedin-assess.llm.js';

export function careerModel() {
  const base = process.env.CAREER_OLLAMA_URL;
  const model = process.env.CAREER_OLLAMA_MODEL;
  if (base && model)
    return {
      provider: 'ollama',
      model,
      local: ['localhost', '127.0.0.1', 'host.docker.internal'].includes(new URL(base).hostname),
    };
  const s = llmSettings();
  return s ? { provider: s.provider, model: s.model, local: s.local } : null;
}

export async function generate(system: string, input: string, tokens: number, json = false) {
  const config = careerModel();
  if (!config) throw new AppError(503, 'Configure a model before running AI analysis.');
  try {
    const base = process.env.CAREER_OLLAMA_URL;
    if (base && process.env.CAREER_OLLAMA_MODEL) {
      const r = await fetch(base + '/api/chat', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(150000),
        body: JSON.stringify({
          model: config.model,
          stream: false,
          think: false,
          format: json ? 'json' : undefined,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: input },
          ],
          options: { temperature: 0.15, num_ctx: 16384, num_predict: tokens },
        }),
      });
      if (!r.ok) throw new Error();
      const out = (await r.json()) as { message?: { content?: string }; done_reason?: string };
      if (!out.message?.content?.trim() || out.done_reason === 'length') throw new Error();
      return out.message.content.trim();
    }
    return await generateText(system, input, llmSettings()!, tokens);
  } catch {
    throw new AppError(
      502,
      'The model could not finish this step. Check the model connection or shorten the input and try again.',
    );
  }
}

export function mask(input: string) {
  return input
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/\+?\d[\d ().-]{8,}\d/g, (value) => (value.replace(/\D/g, '').length >= 9 ? '[phone]' : value));
}
