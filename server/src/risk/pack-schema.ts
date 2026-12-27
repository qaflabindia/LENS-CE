// Framework packs are content, not code (docs/risk-module-lens-adaptation.md §2).
// JSON here is isomorphic to the pack YAML in the design docs — no YAML
// dependency exists in the server, so packs ship as .pack.json.

export interface GrcPackRequirement {
    ref:       string;
    title:     string;
    text?:     string;
    children?: GrcPackRequirement[];
}

export interface GrcPackControlTemplate {
    key:         string;
    name:        string;
    description: string;
    domain:      string;
}

export interface GrcPackSuggestedMapping {
    requirement:     string;
    controlTemplate: string;
    strength:        'FULL' | 'PARTIAL';
}

export interface GrcFrameworkPack {
    framework:          string;
    version:            string;
    metadata:           { name: string; authority?: string; domain?: string };
    requirements:       GrcPackRequirement[];
    controlTemplates?:  GrcPackControlTemplate[];
    suggestedMappings?: GrcPackSuggestedMapping[];
}

export type GrcPackValidation =
    | { ok: true; pack: GrcFrameworkPack }
    | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

function collectRefs(nodes: unknown, path: string, errors: string[], refs: string[]): void {
    if (!Array.isArray(nodes)) {
        errors.push(`${path} must be an array`);
        return;
    }
    nodes.forEach((node, i) => {
        const at = `${path}[${i}]`;
        if (!isRecord(node)) {
            errors.push(`${at} must be an object`);
            return;
        }
        if (!isNonEmptyString(node.ref)) errors.push(`${at}.ref is required`);
        else refs.push(node.ref);
        if (!isNonEmptyString(node.title)) errors.push(`${at}.title is required`);
        if (node.children !== undefined) collectRefs(node.children, `${at}.children`, errors, refs);
    });
}

export function validateGrcPack(input: unknown): GrcPackValidation {
    const errors: string[] = [];
    if (!isRecord(input)) return { ok: false, errors: ['pack must be a JSON object'] };

    if (!isNonEmptyString(input.framework)) errors.push('framework is required');
    if (!isNonEmptyString(input.version)) errors.push('version is required');
    if (!isRecord(input.metadata) || !isNonEmptyString(input.metadata.name)) {
        errors.push('metadata.name is required');
    }

    const refs: string[] = [];
    collectRefs(input.requirements, 'requirements', errors, refs);
    if (refs.length === 0 && errors.length === 0) errors.push('requirements must not be empty');
    const dupRefs = refs.filter((r, i) => refs.indexOf(r) !== i);
    dupRefs.forEach((r) => errors.push(`duplicate requirement ref "${r}"`));

    const templateKeys: string[] = [];
    if (input.controlTemplates !== undefined) {
        if (!Array.isArray(input.controlTemplates)) errors.push('controlTemplates must be an array');
        else {
            input.controlTemplates.forEach((t, i) => {
                if (!isRecord(t) || !isNonEmptyString(t.key) || !isNonEmptyString(t.name)
                    || !isNonEmptyString(t.description) || !isNonEmptyString(t.domain)) {
                    errors.push(`controlTemplates[${i}] requires key, name, description, domain`);
                    return;
                }
                if (templateKeys.includes(t.key)) errors.push(`duplicate controlTemplates key "${t.key}"`);
                templateKeys.push(t.key);
            });
        }
    }

    if (input.suggestedMappings !== undefined) {
        if (!Array.isArray(input.suggestedMappings)) errors.push('suggestedMappings must be an array');
        else {
            input.suggestedMappings.forEach((m, i) => {
                if (!isRecord(m)) {
                    errors.push(`suggestedMappings[${i}] must be an object`);
                    return;
                }
                if (!isNonEmptyString(m.requirement) || !refs.includes(m.requirement)) {
                    errors.push(`suggestedMappings[${i}].requirement "${String(m.requirement)}" does not match any requirement ref`);
                }
                if (!isNonEmptyString(m.controlTemplate) || !templateKeys.includes(m.controlTemplate)) {
                    errors.push(`suggestedMappings[${i}].controlTemplate "${String(m.controlTemplate)}" does not match any controlTemplates key`);
                }
                if (m.strength !== 'FULL' && m.strength !== 'PARTIAL') {
                    errors.push(`suggestedMappings[${i}].strength must be FULL or PARTIAL`);
                }
            });
        }
    }

    if (errors.length > 0) return { ok: false, errors };
    return { ok: true, pack: input as unknown as GrcFrameworkPack };
}

export interface FlatRequirement {
    ref:       string;
    title:     string;
    text:      string | null;
    parentRef: string | null;
}

export function flattenRequirements(
    nodes: GrcPackRequirement[],
    parentRef: string | null = null,
): FlatRequirement[] {
    return nodes.flatMap((n) => [
        { ref: n.ref, title: n.title, text: n.text ?? null, parentRef },
        ...flattenRequirements(n.children ?? [], n.ref),
    ]);
}

export interface MappingProposal {
    requirementRef: string;
    controlId:      string;
    strength:       'FULL' | 'PARTIAL';
}

export interface MappingProposalResult {
    proposals:          MappingProposal[];
    unmatchedTemplates: string[];
}

/** Matches suggested mappings against the org's controls via templateKey lineage. */
export function proposeMappings(
    suggested: GrcPackSuggestedMapping[],
    controlIdByTemplateKey: ReadonlyMap<string, string>,
): MappingProposalResult {
    const proposals: MappingProposal[] = [];
    const unmatched = new Set<string>();
    for (const s of suggested) {
        const controlId = controlIdByTemplateKey.get(s.controlTemplate);
        if (controlId) {
            proposals.push({ requirementRef: s.requirement, controlId, strength: s.strength });
        } else {
            unmatched.add(s.controlTemplate);
        }
    }
    return { proposals, unmatchedTemplates: [...unmatched] };
}
