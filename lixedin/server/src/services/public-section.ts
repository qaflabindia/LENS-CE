export function publicSectionData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicSectionData);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'archiveFingerprint')
    .map(([key, item]) => [key, publicSectionData(item)]));
}
