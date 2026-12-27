import OpenAI from 'openai';

export async function createOpenAICompatibleChatCompletion(params: {
    apiKey: string;
    baseUrl: string;
    model: string;
    maxTokens: number;
    systemPrompt: string;
    userPrompt: string;
}): Promise<string> {
    const client = new OpenAI({ apiKey: params.apiKey, baseURL: params.baseUrl });
    const response = await client.chat.completions.create({
        model: params.model,
        max_tokens: params.maxTokens,
        messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
        ],
    });

    return response.choices[0]?.message?.content?.trim() ?? '';
}
