import type { ReactNode } from 'react';
import { category, kinds, title } from './connections';
import { tenure } from './starLayout';
import type { Chart } from './scene';
import type { Item } from './source';
import type { Entry } from './hierarchy';

/* The table the sky is drawn from, so every placement can be checked. */
type Props = { sky: Chart; choose: (i: Item) => void; judge?: ReactNode };

export default function HierarchyTable({ sky, choose, judge }: Props) {
  const times = (item: Item) => {
    const seen = sky.table.repeats.get(item);
    return seen ? seen.roles.length : 0;
  };
  const chip = (item: Item, note?: string) => (
    <button key={item.id} title={sky.table.repeats.get(item)?.reason} onClick={() => choose(item)} data-inferred={note === 'related'}>
      {title(item)}
      {times(item) > 1 && ` ×${times(item)}`}
    </button>
  );
  const rows = (entries: Entry[]) =>
    entries.map((e) => (
      <tr key={e.item.id}>
        <td>
          {Math.floor(e.from)} – {!sky.predicted.has(e.item) && e.to >= sky.today - 0.05 ? 'now' : Math.floor(e.to)}
          <small>{tenure(e.to - e.from)}</small>
        </td>
        <td>
          {chip(e.item)}
          <small>
            {[sky.predicted.has(e.item) && 'Predicted', kinds[category(e.item)].label, e.item.fields.company !== e.item.fields.title && e.item.fields.company, e.item.fields.school]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </td>
        <td>
          {e.records.map((r) => (
            <span key={r.id}>
              {chip(r)}
              <small>{kinds[category(r)].label}</small>
            </span>
          ))}
        </td>
        <td>{e.skills.map((s) => chip(s.item, s.basis))}</td>
      </tr>
    ));
  const head = (
    <thead>
      <tr>
        <th>Years</th>
        <th>Role or study</th>
        <th>Under it</th>
        <th>Skills</th>
      </tr>
    </thead>
  );
  return (
    <div className="hierarchy">
      {judge}
      <p>Italics: placed by subject, not named in the record.</p>
      <table>
        {head}
        <tbody>{rows(sky.table.entries)}</tbody>
      </table>
      {!!sky.table.outliers.length && (
        <>
          <h3>Other study, with its skills</h3>
          <table>
            {head}
            <tbody>{rows(sky.table.outliers)}</tbody>
          </table>
        </>
      )}
      {!!sky.table.unlinked.length && (
        <>
          <h3>Other</h3>
          <div>{sky.table.unlinked.map((i) => chip(i))}</div>
        </>
      )}
    </div>
  );
}
