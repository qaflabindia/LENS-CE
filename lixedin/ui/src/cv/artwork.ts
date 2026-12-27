import type { Style } from './templates';
const repeat = (n: number, draw: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => draw(i)).join('');
export function artwork({ motif, depth }: Style) {
  if (motif === 'none') return '';
  const cube =
    '<path fill="currentColor" d="M0 20 34 0 68 20 34 40Z"/><path fill="currentColor" opacity=".68" d="M0 20 34 40V80L0 60Z"/><path fill="currentColor" opacity=".38" d="M34 40 68 20V60L34 80Z"/><path fill="white" opacity=".36" d="M0 20 34 0 68 20 34 22Z"/>';
  const graphics = {
    prism: [
      [46, 58],
      [118, 58],
      [82, 18],
      [82, 100],
    ]
      .map(([x, y]) => '<g transform="translate(' + x + ' ' + y + ')">' + cube + '</g>')
      .join(''),
    orbit:
      '<circle cx="120" cy="92" r="51" fill="url(#sphere)"/>' +
      repeat(
        5,
        (i) =>
          '<ellipse cx="120" cy="92" rx="108" ry="34" transform="rotate(' +
          (i * 14 - 48) +
          ' 120 92)" opacity=".75"/>',
      ),
    waves: repeat(
      18,
      (i) => '<path transform="translate(0 ' + i * 6 + ')" d="M0 58 Q48 -12 120 36T245 18"/>',
    ),
    grid: repeat(
      10,
      (i) =>
        '<path d="M' +
        i * 24 +
        ' 0v180M0 ' +
        i * 20 +
        'h240" opacity=".35"/><circle fill="currentColor" cx="' +
        i * 24 +
        '" cy="' +
        20 * (8 - (i % 4)) +
        '" r="4"/>',
    ),
    contours: repeat(
      17,
      (i) =>
        '<ellipse cx="124" cy="90" rx="' +
        (20 + i * 6) +
        '" ry="' +
        (9 + i * 4) +
        '" transform="rotate(' +
        (i * 5 - 70) +
        ' 124 90)"/>',
    ),
    ribbon: repeat(
      28,
      (i) => '<path d="M10 ' + (15 + i * 3) + 'C90 198 135 -60 232 ' + (164 - i * 4) + '" opacity=".8"/>',
    ),
  };
  return (
    '<svg class="art ' +
    depth +
    '" aria-hidden="true" viewBox="0 0 240 180" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="sphere" cx=".3" cy=".25" r=".78"><stop stop-color="white"/><stop offset=".38" stop-color="currentColor"/><stop offset="1" stop-color="currentColor" stop-opacity=".2"/></radialGradient></defs><g fill="none" stroke="currentColor" stroke-width="1.6">' +
    graphics[motif] +
    '</g></svg>'
  );
}
