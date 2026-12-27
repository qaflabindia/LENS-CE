/**
 * Lexical relevance primitives shared by memory retrieval (prefetch ranking)
 * and memory utilisation scoring (post-session attribution).
 *
 * Both consumers need the same feature extraction, but normalise the overlap
 * differently: retrieval compares two comparably-sized texts, utilisation
 * compares one short memory against a long session digest.
 */

function stemToken(token: string): string {
    return token.replace(/(?:ing|ed|es|s)$/i, '').trim();
}

export function tokens(text: string): string[] {
    return text
        .toLowerCase()
        .split(/\W+/)
        .map(stemToken)
        .filter((w) => w.length > 3);
}

export function tokenFeatures(text: string): Set<string> {
    const parts = tokens(text);
    const features = new Set(parts);
    for (let i = 0; i < parts.length - 1; i += 1) {
        features.add(`${parts[i]} ${parts[i + 1]}`);
    }
    return features;
}

function intersectionSize(a: Set<string>, b: Set<string>): number {
    const [small, large] = a.size <= b.size ? [a, b] : [b, a];
    let count = 0;
    for (const feature of small) {
        if (large.has(feature)) count += 1;
    }
    return count;
}

/**
 * Overlap normalised by the smaller feature set.
 *
 * Dividing by the task's feature count alone made relevance collapse toward
 * zero for long task descriptions: a memory that matched every word it had
 * still scored 3/40. Normalising by the smaller set keeps the measure stable
 * when the two texts differ sharply in length.
 */
export function keywordRelevance(content: string, taskDescription: string): number {
    if (!taskDescription) return 0;
    const taskFeatures = tokenFeatures(taskDescription);
    const memoryFeatures = tokenFeatures(content);
    const denominator = Math.min(taskFeatures.size, memoryFeatures.size);
    if (denominator === 0) return 0;
    return intersectionSize(taskFeatures, memoryFeatures) / denominator;
}

/** Fraction of `target`'s features that appear in `corpus`. */
export function featureCoverage(target: string, corpus: string): number {
    const targetFeatures = tokenFeatures(target);
    if (targetFeatures.size === 0) return 0;
    return intersectionSize(targetFeatures, tokenFeatures(corpus)) / targetFeatures.size;
}
