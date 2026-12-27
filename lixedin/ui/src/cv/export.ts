import { artwork } from './artwork';
import themes from './themes.css?raw';
import { blocks, contrast, luminance, validate, type Design, type Assets, type Block } from './templates';
import { chartColors, interactiveLayer, lookCss, resolveLook, type Part } from './look';
import type { CV } from '../career/source';
import { focus } from './tailor';
import fontUrl from '../../node_modules/@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2?url';
import library from '../../node_modules/chart.js/dist/chart.umd.min.js?raw';
import fontLicense from '../../node_modules/@fontsource-variable/roboto/LICENSE?raw';
import css from './print.css?raw';
const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const list = (items: string[]) =>
  items.length ? '<ul>' + items.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>' : '';
const section = (title: string, content: string) =>
  content ? '<section><h2>' + title + '</h2>' + content + '</section>' : '';
const badges = (xs: string[]) =>
  xs.length ? '<div class="badges">' + xs.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '';
let font: Promise<string> | undefined;
function fontData() {
  return (font ??= fetch(fontUrl)
    .then((r) => r.blob())
    .then(
      (b) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(b);
        }),
    ));
}
export async function renderCV(
  cv: CV,
  highlights: string[],
  download: boolean,
  design: Design,
  assets: Assets,
  interactive?: { selected: Part | null; scrollY: number },
) {
  const { style: s, main, side } = validate(design);
  const name = assets.privateMode ? 'Candidate profile' : cv.name;
  const picture = (key: 'photo' | 'logo') =>
    !assets.privateMode && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(assets[key])
      ? '<img class="' + key + '" alt="" src="' + assets[key] + '">'
      : '';
  const entries = (value: string) => [
    ...new Set(
      value
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
  const vars =
    ':root{--accent:' +
    s.accent +
    ';--ink:' +
    s.ink +
    ';--text:' +
    (luminance(s.ink) > 0.18 ? 'black' : s.ink) +
    ';--on:' +
    contrast(s.accent) +
    ';--inverse:' +
    contrast(s.ink) +
    '}';
  const classes = [s.layout, s.type, s.header, s.depth, s.badges, s.portrait, s.timeline, s.density].join(
    ' ',
  );

  const look = resolveLook(design);
  const pageColor = look.colors.background ?? '#ffffff';
  const labelColor = look.colors.paragraph;
  const layer = interactive ? interactiveLayer(interactive.selected, interactive.scrollY) : undefined;
  const embedded = await fontData();
  const data = focus(cv);
  const config = JSON.stringify({
    type: s.chart,
    data: {
      labels: data.labels.map((label, i) => label + ' ' + data.values[i] + '%'),
      datasets: [
        {
          label: 'Estimated focus (%)',
          data: data.values,
          backgroundColor: chartColors(design),
          borderColor: pageColor,
          borderWidth: 2,
          hoverOffset: 20,
        },
      ],
    },
    options: {
      animation: false,
      ...(s.chart === 'bar'
        ? {
            indexAxis: 'y',
            scales: {
              x: { beginAtZero: true, max: 100, ticks: { color: labelColor } },
              y: { ticks: { font: { size: 10 }, color: labelColor } },
            },
          }
        : {}),
      responsive: false,
      devicePixelRatio: 3,
      plugins: {
        legend: {
          display: s.chart !== 'bar',
          position: 'bottom',
          labels: { boxWidth: 10, padding: 7, font: { size: 12 }, color: labelColor },
        },
        tooltip: { enabled: true },
      },
    },
  }).replace(/</g, '\\u003c');
  const roles = cv.roles
    .filter((r) => r.company || r.title || r.bullets.length)
    .map(
      (r, i) =>
        (i === 6 ? '<h3>Earlier roles</h3>' : '') +
        '<article><header><h3>' +
        esc(r.title) +
        '</h3><time>' +
        esc(r.period) +
        '</time></header><strong>' +
        esc(r.company) +
        '</strong>' +
        list(r.bullets) +
        '</article>',
    )
    .join('');
  const chart =
    '<canvas id="productivityChart" width="250" height="250"></canvas><small>Estimated from role titles, responsibilities and skills. This is a text-based estimate of emphasis, not a time log.</small>';
  const content: Record<Block, string> = {
    profile: cv.summary ? '<div class="summary">' + esc(cv.summary) + '</div>' : '',
    impact: list(highlights),
    experience: roles,
    skills: badges(cv.skills),
    technologies: badges(cv.technologies),
    focus: chart,
    certifications: list(entries(assets.certifications)),
    portfolio: list(entries(assets.portfolio)),
    education: cv.education
      .filter(Boolean)
      .map((d) => '<p>' + esc(d) + '</p>')
      .join(''),
  };
  const column = (keys: Block[]) => keys.map((key) => section(blocks[key], content[key])).join('');
  const sidebar = column(side);
  const heading =
    '<div class="mast">' +
    picture('photo') +
    '<div class="identity">' +
    picture('logo') +
    '<h1>' +
    esc(name) +
    '</h1><div class="tag">' +
    esc(cv.tagline) +
    '</div><address>' +
    (assets.privateMode ? '' : esc(cv.contact)) +
    '</address></div>' +
    (assets.logo ? '' : artwork(s)) +
    '</div>';
  const online = download
    ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;600;700&amp;display=swap"><link rel="alternate" type="application/javascript" href="https://cdn.jsdelivr.net/npm/chart.js@4.6.3/dist/chart.umd.min.js" integrity="sha384-15+MaZPOQzB6LgzespevqKOM2SRE6r5627BhWsFOtm0OQQS0adbw35Gsmt3mxPVE" crossorigin="anonymous">'
    : '';
  return (
    '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    esc(name) +
    ' · CV</title><style>@font-face{font-family:LocalRoboto;src:url(' +
    embedded +
    ') format("woff2");font-weight:100 900}' +
    css +
    themes +
    vars +
    lookCss(design) +
    '</style>' +
    (layer ? layer.css : '') +
    online +
    '</head><body class="' +
    classes +
    '"><main>' +
    heading +
    '<div class="columns"><div class="core">' +
    column(main) +
    '</div>' +
    (sidebar ? '<aside>' + sidebar + '</aside>' : '') +
    '</div></main><!-- Roboto license ' +
    fontLicense.replace(/--/g, '–') +
    ' --><script>if(!window.Chart){\n' +
    library.replace(/\/\/# sourceMappingURL=.*/g, '') +
    '\n}\nwindow.productivityChart=new Chart(document.getElementById("productivityChart").getContext("2d"),' +
    config +
    ');</script>' +
    (layer ? layer.script : '') +
    '</body></html>'
  );
}
