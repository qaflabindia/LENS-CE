import { HELP_TOPICS, type HelpTopic } from '../content/helpContent';

export interface HelpSearchResult {
    topic: HelpTopic;
    score: number;
    snippet: string;
}

function firstMatchingSnippet(topic: HelpTopic, query: string): string {
    const q = query.toLowerCase();
    const hit = topic.body.find((line) => line.toLowerCase().includes(q));
    return hit ?? topic.summary;
}

/** Simple, dependency-free relevance search — exact substring matches, weighted by field. */
export function searchHelpTopics(query: string, limit = 8): HelpSearchResult[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results: HelpSearchResult[] = [];

    for (const topic of HELP_TOPICS) {
        let score = 0;

        if (topic.title.toLowerCase().includes(q)) score += 10;
        if (topic.title.toLowerCase().startsWith(q)) score += 5;
        if (topic.keywords.some((k) => k.toLowerCase().includes(q))) score += 6;
        if (topic.summary.toLowerCase().includes(q)) score += 3;
        if (topic.body.some((line) => line.toLowerCase().includes(q))) score += 2;

        if (score > 0) {
            results.push({ topic, score, snippet: firstMatchingSnippet(topic, q) });
        }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
