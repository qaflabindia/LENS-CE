import { contrast, luminance, validLook, type Custom, type ThemeKey } from './look';
export { contrast, luminance };
export const blocks = {
  profile: 'Profile',
  impact: 'Selected impact',
  experience: 'Professional experience',
  skills: 'Skills',
  technologies: 'Technologies',
  focus: 'Productivity focus',
  certifications: 'Certifications',
  education: 'Education',
  portfolio: 'Selected work',
};
export type Block = keyof typeof blocks;
export const choices = {
  layout: ['right', 'left', 'single'],
  header: ['plain', 'band', 'center', 'split', 'stripe'],
  motif: ['none', 'orbit', 'waves', 'prism', 'grid', 'contours', 'ribbon'],
  type: ['modern', 'editorial', 'technical'],
  density: ['compact', 'regular', 'airy'],
  depth: ['flat', 'raised', 'glass'],
  badges: ['solid', 'outline', 'text'],
  chart: ['pie', 'doughnut', 'bar'],
  timeline: ['dots', 'cards', 'line'],
  portrait: ['circle', 'rounded', 'square'],
} as const;
export type Style = { [K in keyof typeof choices]: (typeof choices)[K][number] } & {
  ink: string;
  accent: string;
};
export type Design = {
  version: 1;
  name: string;
  style: Style;
  main: Block[];
  side: Block[];
  theme?: ThemeKey;
  custom?: Custom;
};
export type Assets = {
  photo: string;
  logo: string;
  certifications: string;
  portfolio: string;
  privateMode: boolean;
};
export const emptyAssets: Assets = {
  photo: '',
  logo: '',
  certifications: '',
  portfolio: '',
  privateMode: false,
};
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
export const palettes = [
  ['Aurum', 0x18293c, 0xdaa520],
  ['Lagoon', 0x073a42, 0x39e1c5],
  ['Cobalt', 0x14245d, 0x5374ed],
  ['Mulberry', 0x452039, 0xd95991],
  ['Copper', 0x392921, 0xe57c49],
  ['Juniper', 0x133930, 0x7ebb81],
  ['Slate', 0x242c38, 0x78889b],
  ['Iris', 0x332657, 0xa888ff],
  ['Signal', 0x26263e, 0xff594b],
  ['Glacier', 0x133550, 0x6ac9fb],
].map(([name, ink, accent]) => ({ name: String(name), ink: hex(Number(ink)), accent: hex(Number(accent)) }));
const base: Style = {
  ink: palettes[0].ink,
  accent: palettes[0].accent,
  layout: 'right',
  header: 'plain',
  motif: 'none',
  type: 'modern',
  density: 'regular',
  depth: 'flat',
  badges: 'solid',
  chart: 'pie',
  timeline: 'dots',
  portrait: 'circle',
};
const main: Block[] = ['profile', 'impact', 'experience', 'portfolio'];
const side: Block[] = ['skills', 'technologies', 'focus', 'certifications', 'education'];
function template(name: string, p: number, style: Partial<Style>, primary = main, secondary = side): Design {
  const { ink, accent } = palettes[p];
  return { version: 1, name, style: { ...base, ink, accent, ...style }, main: primary, side: secondary };
}
export const templates = [
  template('Aurum', 0, {}),
  template(
    'Meridian',
    1,
    {
      header: 'band',
      motif: 'orbit',
      depth: 'glass',
      chart: 'doughnut',
      badges: 'outline',
      layout: 'left',
      timeline: 'cards',
    },
    main,
    ['focus', 'skills', 'technologies', 'certifications', 'education'],
  ),
  template(
    'Blueprint',
    2,
    {
      header: 'split',
      type: 'technical',
      motif: 'grid',
      density: 'compact',
      badges: 'outline',
      chart: 'bar',
      portrait: 'square',
      timeline: 'line',
    },
    ['impact', 'profile', 'experience', 'portfolio'],
  ),
  template(
    'Édition',
    3,
    {
      header: 'center',
      type: 'editorial',
      density: 'airy',
      motif: 'contours',
      badges: 'text',
      layout: 'single',
      timeline: 'line',
    },
    ['profile', 'impact', 'experience', 'education', 'portfolio'],
    ['certifications', 'skills', 'technologies', 'focus'],
  ),
  template(
    'Foundry',
    4,
    {
      header: 'stripe',
      layout: 'left',
      motif: 'prism',
      depth: 'raised',
      portrait: 'rounded',
      timeline: 'cards',
    },
    ['impact', 'experience', 'portfolio', 'profile'],
  ),
  template(
    'Canopy',
    5,
    {
      header: 'plain',
      type: 'editorial',
      motif: 'waves',
      badges: 'outline',
      chart: 'doughnut',
      density: 'airy',
    },
    main,
    ['education', 'certifications', 'skills', 'technologies', 'focus'],
  ),
  template(
    'Ledger',
    6,
    {
      header: 'stripe',
      layout: 'single',
      density: 'compact',
      timeline: 'line',
      type: 'technical',
      chart: 'bar',
      badges: 'text',
    },
    ['profile', 'skills', 'experience', 'impact', 'portfolio'],
    ['technologies', 'certifications', 'education', 'focus'],
  ),
  template(
    'Prism',
    7,
    {
      header: 'band',
      motif: 'prism',
      depth: 'raised',
      chart: 'doughnut',
      portrait: 'rounded',
      timeline: 'cards',
    },
    ['profile', 'portfolio', 'impact', 'experience'],
    ['focus', 'certifications', 'skills', 'technologies', 'education'],
  ),
  template(
    'Studio',
    8,
    {
      header: 'center',
      motif: 'ribbon',
      layout: 'left',
      density: 'compact',
      badges: 'text',
      portrait: 'square',
    },
    ['portfolio', 'profile', 'experience', 'impact'],
  ),
  template(
    'Horizon',
    9,
    {
      header: 'split',
      motif: 'waves',
      type: 'editorial',
      depth: 'glass',
      badges: 'outline',
      chart: 'bar',
      timeline: 'line',
    },
    ['profile', 'experience', 'impact', 'portfolio'],
    ['certifications', 'focus', 'education', 'skills', 'technologies'],
  ),
];
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
export function validate(input: unknown): Design {
  const err = new Error(
    'Invalid LixedIn template. Use an exported version 1 JSON design with each section listed once.',
  );
  if (
    !record(input) ||
    input.version !== 1 ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 60 ||
    Object.keys(input).some((k) => !['version', 'name', 'style', 'main', 'side', 'theme', 'custom'].includes(k)) ||
    ['style', 'main', 'side'].some((k) => !has(input, k)) ||
    !validLook(input)
  )
    throw err;
  const s = input.style;
  if (!record(s) || Object.keys(s).length !== Object.keys(base).length) throw err;
  for (const [key, values] of Object.entries(choices))
    if (!(values as readonly unknown[]).includes(s[key])) throw err;
  for (const c of [s.ink, s.accent]) if (typeof c !== 'string' || !/^#[\da-f]{6}$/i.test(c)) throw err;
  if (!Array.isArray(input.main) || !input.main.length || !Array.isArray(input.side)) throw err;
  const all = [...input.main, ...input.side];
  if (
    all.length !== Object.keys(blocks).length ||
    new Set(all).size !== all.length ||
    all.some((k) => typeof k !== 'string' || !has(blocks, k))
  )
    throw err;
  return input as Design;
}
export function applyPatch(design: Design, patch: Partial<Style> & { first?: Block }) {
  const { first, ...style } = patch;
  return validate({
    ...design,
    style: { ...design.style, ...style },
    main: first ? [first, ...design.main.filter((b) => b !== first)] : design.main,
    side: first ? design.side.filter((b) => b !== first) : design.side,
  });
}
