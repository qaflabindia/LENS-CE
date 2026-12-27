export const normalizeCapabilityNames = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value
        .map((capability) => {
            if (typeof capability === 'string') return capability;
            if (!capability || typeof capability !== 'object' || Array.isArray(capability)) return null;
            const name = (capability as Record<string, unknown>).name;
            return typeof name === 'string' ? name : null;
        })
        .filter((capability): capability is string => Boolean(capability));
};
