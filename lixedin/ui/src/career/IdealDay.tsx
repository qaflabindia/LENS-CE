import { useState } from 'react';
export const areas = ['Deep work', 'Leadership', 'Learning', 'Collaboration', 'Reflection'];
const colors = [
  'hsl(173 84% 62%)',
  'hsl(255 92% 75%)',
  'hsl(33 100% 65%)',
  'hsl(203 96% 67%)',
  'hsl(336 87% 71%)',
];
const at = (a: number, r: number, h = 0) =>
  [190 + Math.cos(a) * r, 132 + Math.sin(a) * r * 0.59 + h].join(',');
function segment(a: number, b: number) {
  const large = b - a > Math.PI ? 1 : 0;
  return (
    'M' +
    at(a, 158) +
    ' A158 93.22 0 ' +
    large +
    ' 1 ' +
    at(b, 158) +
    ' L' +
    at(b, 83) +
    ' A83 48.97 0 ' +
    large +
    ' 0 ' +
    at(a, 83) +
    'Z'
  );
}
export default function IdealDay({ hours, setHours }: { hours: number[]; setHours: (v: number[]) => void }) {
  const [selected, pick] = useState(0);
  const total = hours.reduce((s, n) => s + n, 0);
  let angle = -Math.PI / 2;
  const paths = hours.map((n) => {
    const a = angle;
    angle += (2 * Math.PI * n) / (total || 1);
    return segment(a + 0.014, angle - 0.014);
  });
  return (
    <section className="career-pane">
      <div className="career-kicker">Preference simulator</div>
      <h2>Ideal day</h2>
      <p>
        Set the hours you want for each activity. These preferences enter the analysis only if you choose to
        include them.
      </p>
      <div className="day-layout">
        <svg
          className="day-vector"
          viewBox="0 0 380 282"
          aria-label={'Ideal day · ' + total + ' hours'}
          role="img"
        >
          <defs>
            <filter id="depth">
              <feGaussianBlur stdDeviation="14" />
            </filter>
          </defs>
          <ellipse
            cx="190"
            cy="171"
            rx="145"
            ry="84"
            opacity=".2"
            filter="url(#depth)"
            fill={colors[selected]}
          />
          {[174, 185].map((r) => (
            <ellipse
              key={r}
              cx="190"
              cy="151"
              rx={r}
              ry={r * 0.59}
              fill="none"
              stroke="var(--border)"
              strokeDasharray="3 6"
            />
          ))}
          {Array.from({ length: 19 }, (_, k) => 18 - k).map((h) => (
            <g key={h}>
              {paths.map(
                (d, i) =>
                  hours[i] > 0 && (
                    <path
                      d={d}
                      key={i}
                      transform={'translate(0 ' + (h - (selected === i ? 9 : 0)) + ')'}
                      fill={colors[i]}
                      style={{ filter: 'brightness(' + (h ? 0.42 + h * 0.013 : 1) + ')', cursor: 'pointer' }}
                      onClick={() => pick(i)}
                    >
                      <title>
                        {areas[i]} · {hours[i]} h
                      </title>
                    </path>
                  ),
              )}
            </g>
          ))}
          <text x="190" y="130" textAnchor="middle" fill="white" fontSize="26" fontWeight="700">
            {total}h
          </text>
          <text x="190" y="151" textAnchor="middle" fill={colors[selected]} fontSize="12">
            {areas[selected]}
          </text>
        </svg>
        <div>
          {areas.map((label, i) => (
            <label className="day-row" key={label}>
              <span>{label}</span>
              <input
                aria-label={label}
                type="range"
                min="0"
                max="8"
                step=".5"
                value={hours[i]}
                style={{ accentColor: colors[i] }}
                onFocus={() => pick(i)}
                onChange={(e) => {
                  pick(i);
                  setHours(hours.map((n, j) => (j === i ? +e.target.value : n)));
                }}
              />
              <b style={{ color: colors[i] }}>{hours[i]}h</b>
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}
