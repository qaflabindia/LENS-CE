import type { Design, Style } from './templates';

export const parts = {
  background: 'Page background',
  name: 'Name',
  headline: 'Headline',
  heading: 'Subheadings',
  title: 'Titles',
  paragraph: 'Paragraph',
} as const;
export type Part = keyof typeof parts;
export type TextPart = Exclude<Part, 'background'>;
export const partKeys = Object.keys(parts) as Part[];
export const textParts = partKeys.filter((p): p is TextPart => p !== 'background');
export const partSelectors: Record<Part, string> = {
  name: 'h1',
  headline: '.tag',
  heading: 'h2',
  title: 'h3,article>strong',
  paragraph: '.summary,li,p,address,time',
  background: 'main',
};

export const fonts = {
  roboto: { label: 'Roboto', stack: 'LocalRoboto,Roboto,"Helvetica Neue",sans-serif' },
  helvetica: { label: 'Helvetica', stack: '"Helvetica Neue",Helvetica,Arial,sans-serif' },
  verdana: { label: 'Verdana', stack: 'Verdana,Tahoma,sans-serif' },
  trebuchet: { label: 'Trebuchet', stack: '"Trebuchet MS","Lucida Grande",sans-serif' },
  georgia: { label: 'Georgia', stack: 'Georgia,"Times New Roman",serif' },
  palatino: { label: 'Palatino', stack: '"Palatino Linotype",Palatino,"Book Antiqua",serif' },
  garamond: { label: 'Garamond', stack: 'Garamond,"Hoefler Text","Times New Roman",serif' },
  times: { label: 'Times', stack: '"Times New Roman",Times,serif' },
  mono: { label: 'Monospace', stack: 'ui-monospace,"SF Mono",Menlo,Consolas,monospace' },
} as const;
export type FontKey = keyof typeof fonts;
export const fontKeys = Object.keys(fonts) as FontKey[];

export type Custom = {
  colors?: Partial<Record<Part, string>>;
  fonts?: Partial<Record<TextPart, FontKey>>;
  chart?: string[];
};

export function luminance(color: string) {
  const channels = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
export const contrast = (color: string) => (luminance(color) > 0.179 ? 'black' : 'white');
export function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function mix(a: string, b: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const v = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
        return v.toString(16).padStart(2, '0');
      })
      .join('')
  );
}

type Theme = {
  name: string;
  blurb: string;
  dark: boolean;
  ink: string;
  accent: string;
  page: string;
  canvas: string;
  strip: [string, string];
  colors: Record<TextPart, string>;
  fonts: Record<TextPart, FontKey>;
  caps: boolean;
  rule: number;
};
const sans = 'helvetica' as const;
export const themes = {
  obsidian: {
    name: 'Obsidian & Gold',
    blurb: 'Black lacquer, brushed gold',
    dark: true,
    ink: '#1b2232',
    accent: '#c9a227',
    page: '#0c0f16',
    canvas: '#05070b',
    strip: ['#8a6d1d', '#f0d98a'],
    colors: { name: '#f3e7c3', headline: '#c9a227', heading: '#e8d08a', title: '#f4f1e8', paragraph: '#cfd3da' },
    fonts: { name: 'georgia', headline: sans, heading: 'georgia', title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  ivory: {
    name: 'Ivory & Emerald',
    blurb: 'Cream stock, antique gold',
    dark: false,
    ink: '#12372a',
    accent: '#b08d3c',
    page: '#fbf8f1',
    canvas: '#eee9dc',
    strip: ['#12372a', '#b08d3c'],
    colors: { name: '#12372a', headline: '#7a6428', heading: '#12372a', title: '#1d2a24', paragraph: '#2f3a35' },
    fonts: { name: 'palatino', headline: 'palatino', heading: 'palatino', title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  sapphire: {
    name: 'Midnight Sapphire',
    blurb: 'Deep navy, ice highlights',
    dark: true,
    ink: '#16284f',
    accent: '#8fb4ff',
    page: '#0a1428',
    canvas: '#040a16',
    strip: ['#2f5bd1', '#9bbcff'],
    colors: { name: '#eef3ff', headline: '#9bbcff', heading: '#c4d6ff', title: '#f2f5fb', paragraph: '#c3cde0' },
    fonts: { name: 'georgia', headline: sans, heading: sans, title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  porcelain: {
    name: 'Porcelain',
    blurb: 'Cool white, steel hairlines',
    dark: false,
    ink: '#2b3440',
    accent: '#8794a6',
    page: '#fcfcfd',
    canvas: '#eceef1',
    strip: ['#2b3440', '#aab4c2'],
    colors: { name: '#1c232c', headline: '#5b6878', heading: '#1c232c', title: '#232b35', paragraph: '#3a4450' },
    fonts: { name: sans, headline: sans, heading: sans, title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  terracotta: {
    name: 'Terracotta Atelier',
    blurb: 'Warm sand, fired clay',
    dark: false,
    ink: '#4a2c20',
    accent: '#b5562f',
    page: '#fbf3ea',
    canvas: '#ecdfd0',
    strip: ['#b5562f', '#e2b27a'],
    colors: { name: '#3d2418', headline: '#a2492a', heading: '#4a2c20', title: '#3d2418', paragraph: '#55413a' },
    fonts: { name: 'georgia', headline: 'georgia', heading: 'georgia', title: sans, paragraph: sans },
    caps: false,
    rule: 2,
  },
  bordeaux: {
    name: 'Bordeaux Reserve',
    blurb: 'Claret on soft ivory',
    dark: false,
    ink: '#4a1622',
    accent: '#8c2f3f',
    page: '#fcf7f4',
    canvas: '#eadfdb',
    strip: ['#4a1622', '#b9808a'],
    colors: { name: '#3a0f1a', headline: '#8c2f3f', heading: '#4a1622', title: '#2b1a1e', paragraph: '#473a3d' },
    fonts: { name: 'times', headline: 'times', heading: 'times', title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  graphite: {
    name: 'Graphite Teal',
    blurb: 'Carbon grey, oxidised teal',
    dark: true,
    ink: '#1f272e',
    accent: '#3fb8a8',
    page: '#11151a',
    canvas: '#07090c',
    strip: ['#1f8c80', '#8ee5d8'],
    colors: { name: '#eaf6f4', headline: '#55cdbd', heading: '#b8e8e1', title: '#f0f4f5', paragraph: '#c4ccd1' },
    fonts: { name: sans, headline: 'mono', heading: 'mono', title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  champagne: {
    name: 'Champagne Noir',
    blurb: 'Onyx, pale champagne',
    dark: true,
    ink: '#26221c',
    accent: '#d8c79a',
    page: '#0d0c0a',
    canvas: '#050504',
    strip: ['#9b8a5c', '#efe2bd'],
    colors: { name: '#efe2bd', headline: '#d8c79a', heading: '#e9dcb8', title: '#f3eee0', paragraph: '#cbc6b8' },
    fonts: { name: 'times', headline: 'garamond', heading: 'garamond', title: sans, paragraph: sans },
    caps: true,
    rule: 1,
  },
  nordic: {
    name: 'Nordic Frost',
    blurb: 'Pale glacier, slate blue',
    dark: false,
    ink: '#27455e',
    accent: '#5b8bb0',
    page: '#f6f9fb',
    canvas: '#e3ebf1',
    strip: ['#27455e', '#9ec1dc'],
    colors: { name: '#1d3447', headline: '#3f6d90', heading: '#27455e', title: '#1d3447', paragraph: '#3a4f5f' },
    fonts: { name: 'roboto', headline: 'roboto', heading: 'roboto', title: 'roboto', paragraph: 'roboto' },
    caps: false,
    rule: 1,
  },
  rosewood: {
    name: 'Rosewood Quartz',
    blurb: 'Plum ink, dusty rose',
    dark: false,
    ink: '#3b2a3f',
    accent: '#a5607a',
    page: '#fbf6f7',
    canvas: '#eadde1',
    strip: ['#3b2a3f', '#cfa0b2'],
    colors: { name: '#33223a', headline: '#9a566f', heading: '#3b2a3f', title: '#2e2231', paragraph: '#4a3d4d' },
    fonts: { name: 'palatino', headline: 'palatino', heading: 'palatino', title: sans, paragraph: sans },
    caps: false,
    rule: 1,
  },
} satisfies Record<string, Theme>;
export type ThemeKey = keyof typeof themes;
export const themeKeys = Object.keys(themes) as ThemeKey[];
const themeOf = (key: ThemeKey | undefined): Theme | undefined => (key ? themes[key] : undefined);

export function resolveLook(d: Design) {
  const t = themeOf(d.theme);
  const style: Style = t ? { ...d.style, ink: t.ink, accent: t.accent } : d.style;
  const colors: Partial<Record<Part, string>> = {
    ...(t ? { ...t.colors, background: t.page } : {}),
    ...d.custom?.colors,
  };
  const fontMap: Partial<Record<TextPart, FontKey>> = { ...t?.fonts, ...d.custom?.fonts };
  return { style, colors, fonts: fontMap, theme: t };
}

const bodyText = (s: Style) => (luminance(s.ink) > 0.18 ? '#000000' : s.ink);
export function effectiveColor(d: Design, part: Part) {
  const { style, colors } = resolveLook(d);
  if (colors[part]) return colors[part] as string;
  if (part === 'background') return '#ffffff';
  if ((part === 'name' || part === 'headline') && ['band', 'split'].includes(style.header))
    return contrast(style.ink) === 'white' ? '#ffffff' : '#000000';
  return bodyText(style);
}
export function surfaceFor(d: Design, part: Part) {
  const { style, colors } = resolveLook(d);
  if ((part === 'name' || part === 'headline') && ['band', 'split'].includes(style.header)) return style.ink;
  return colors.background ?? '#ffffff';
}

const lightHeaders = ':not(.band):not(.split)';
function textRules(
  colors: Partial<Record<Part, string>>,
  fontMap: Partial<Record<TextPart, FontKey>>,
  scoped: boolean,
) {
  let out = '';
  for (const part of textParts) {
    const color = colors[part];
    const font = fontMap[part];
    const sel = partSelectors[part];
    const guard = scoped && (part === 'name' || part === 'headline');
    if (color)
      out +=
        (guard
          ? sel
              .split(',')
              .map((s) => 'body' + lightHeaders + ' ' + s)
              .join(',')
          : sel) +
        '{color:' +
        color +
        '!important}';
    if (color && part === 'paragraph' && !scoped) out += 'li::marker{color:' + color + '!important}';
    if (font) out += sel + '{font-family:' + fonts[font].stack + '!important}';
  }
  return out;
}
function themeCss(t: Theme) {
  const muted = mix(t.colors.paragraph, t.page, 0.3);
  const strip = 'linear-gradient(90deg,' + t.strip[0] + ',' + t.strip[1] + ',' + t.strip[0] + ')';
  return (
    '/* theme · ' +
    t.name +
    ' */:root{--paper:' +
    t.page +
    ';--text:' +
    t.colors.paragraph +
    '}@media screen{body{background:' +
    t.canvas +
    '!important}main{box-shadow:0 22px 60px rgba(0,0,0,' +
    (t.dark ? '.6' : '.13') +
    ')}}main{background:' +
    strip +
    ' top/100% 6px no-repeat,' +
    t.page +
    ';background-origin:border-box;border-top-color:transparent}' +
    'small{color:' +
    muted +
    '}li::marker{color:var(--accent)}article{border-left-color:color-mix(in srgb,var(--accent) 50%,var(--paper))}' +
    '.cards article{background:color-mix(in srgb,var(--accent) 10%,var(--paper))}' +
    '.stripe .mast{background:color-mix(in srgb,var(--accent) 12%,var(--paper))}' +
    '.glass aside section,.glass article{background:linear-gradient(130deg,color-mix(in srgb,var(--accent) 14%,var(--paper)),transparent)}' +
    'h2{border-bottom-width:' +
    t.rule +
    'px' +
    (t.caps ? ';text-transform:uppercase;letter-spacing:.09em;font-size:17px' : '') +
    '}@media print{main{padding:8mm}}' +
    textRules(t.colors, t.fonts, !t.dark)
  );
}
export function lookCss(d: Design) {
  const t = themeOf(d.theme);
  let css = t ? themeCss(t) : '';
  const c = d.custom;
  if (c) {
    css += '/* custom */' + textRules(c.colors ?? {}, c.fonts ?? {}, false);
    if (c.colors?.background) css += 'main{background:' + c.colors.background + '!important}';
  }
  return css;
}
export const chartPresets = {
  gold: ['#daa520', '#f39c12', '#e67e22', '#d35400', '#c0392b'],
  emerald: ['#0f6b4f', '#2f9e74', '#6cc4a1', '#b08d3c', '#12372a'],
  sapphire: ['#16347a', '#2f5bd1', '#6f97f0', '#aac3fa', '#0a1428'],
  rose: ['#7a2e4a', '#a5607a', '#cfa0b2', '#e8c9d3', '#3b2a3f'],
  slate: ['#27455e', '#5b8bb0', '#9ec1dc', '#c9dbe8', '#1d3447'],
  sunset: ['#b5562f', '#e0803f', '#e2b27a', '#8c2f3f', '#4a1622'],
} as const;
export const chartColors = (d: Design): string[] => {
  const { style, theme } = resolveLook(d);
  const own = d.custom?.chart;
  if (own?.length) return Array.from({ length: 5 }, (_, i) => own[i % own.length]);
  if (theme?.dark)
    return [
      style.accent,
      ...[0.3, 0.55, 0.75].map((x) => mix(style.accent, '#ffffff', x)),
      mix(style.accent, '#000000', 0.35),
    ];
  if (style.accent.toLowerCase() === '#daa520') return [...chartPresets.gold];
  return [style.accent, style.ink, ...[0.25, 0.7, 0.45].map((t) => mix(style.accent, style.ink, t))];
};

export function interactiveLayer(selected: Part | null, scrollY: number) {
  const all = partKeys.map((p) => partSelectors[p]).join(',');
  const hover = textParts
    .map((p) =>
      partSelectors[p]
        .split(',')
        .map((s) => s + ':hover')
        .join(','),
    )
    .join(',');
  const css =
    '<style>' +
    all +
    '{cursor:pointer}' +
    hover +
    '{outline:1px dashed rgba(30,144,255,.75);outline-offset:2px}' +
    (selected ? partSelectors[selected] + '{outline:2px solid #1e90ff!important;outline-offset:3px}' : '') +
    '</style>';
  const y = Number.isFinite(scrollY) ? Math.max(0, Math.round(scrollY)) : 0;
  const script =
    '<script>(function(){var P=' +
    JSON.stringify(partSelectors) +
    ',O=' +
    JSON.stringify([...textParts, 'background']) +
    ',Y=' +
    y +
    ';addEventListener("load",function(){scrollTo(0,Y)});document.addEventListener("click",function(e){for(var i=0;i<O.length;i++){if(e.target.closest&&e.target.closest(P[O[i]])){e.preventDefault();parent.postMessage({type:"lixedin-cv-part",part:O[i]},"*");return}}},true);var t;addEventListener("scroll",function(){clearTimeout(t);t=setTimeout(function(){parent.postMessage({type:"lixedin-cv-scroll",y:scrollY},"*")},120)})})();</script>';
  return { css, script };
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const hexColor = (v: unknown) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
export function validLook(input: Record<string, unknown>) {
  if (
    input.theme !== undefined &&
    !(typeof input.theme === 'string' && themeKeys.includes(input.theme as ThemeKey))
  )
    return false;
  if (input.custom === undefined) return true;
  const c = input.custom;
  if (!record(c) || Object.keys(c).some((k) => k !== 'colors' && k !== 'fonts' && k !== 'chart')) return false;
  if (c.chart !== undefined && !(Array.isArray(c.chart) && c.chart.length >= 1 && c.chart.length <= 5 && c.chart.every(hexColor)))
    return false;
  if (c.colors !== undefined) {
    if (!record(c.colors)) return false;
    for (const [k, v] of Object.entries(c.colors)) if (!partKeys.includes(k as Part) || !hexColor(v)) return false;
  }
  if (c.fonts !== undefined) {
    if (!record(c.fonts)) return false;
    for (const [k, v] of Object.entries(c.fonts))
      if (!textParts.includes(k as TextPart) || typeof v !== 'string' || !fontKeys.includes(v as FontKey))
        return false;
  }
  return true;
}

export function withTheme(d: Design, key?: ThemeKey): Design {
  const { theme, ...rest } = d;
  void theme;
  return key ? { ...rest, theme: key } : rest;
}
export function withCustom(d: Design, custom: Custom): Design {
  const { custom: old, ...rest } = d;
  void old;
  const colors = Object.fromEntries(Object.entries(custom.colors ?? {}).filter(([, v]) => v));
  const fontMap = Object.fromEntries(Object.entries(custom.fonts ?? {}).filter(([, v]) => v));
  const chart = (custom.chart ?? []).filter(Boolean);
  const next: Custom = {
    ...(Object.keys(colors).length ? { colors } : {}),
    ...(chart.length ? { chart } : {}),
    ...(Object.keys(fontMap).length ? { fonts: fontMap } : {}),
  };
  return Object.keys(next).length ? { ...rest, custom: next } : rest;
}
export function carryLayers(next: Design, from: Design): Design {
  return withCustom(withTheme(next, from.theme), from.custom ?? {});
}
