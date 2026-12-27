import { MapWindow } from './MapWindow';
import { useMemo, useState, useEffect } from 'react';
import { Orbit, ChevronLeft, ChevronRight, Sparkles, ArrowUpRight, X } from 'lucide-react';
import { useMap } from './useMap';
import { describe, period, type Source, type Item } from './source';
import { category, kinds, network, title, type Kind } from './connections';
import { chart } from './starLayout';
import Constellation from './Constellation';
import useRelevance from './useRelevance';

const keys = Object.keys(kinds) as Kind[];
export default function TrajectoryGraph({ source }: { source: Source }) {
  const graph = useMemo(() => network(source.items), [source.items]);
  const { nodes } = graph;
  const [group, filter] = useState<Kind | 'All'>('All');
  const [hover, inspect] = useState<Item>();
  const [open, show] = useState(Boolean(location.hash));
  const [selected, pick] = useState(location.hash.slice(1));
  const { busy, error, maps, analyse, stop, total, done } = useMap(source, nodes);
  const { judged, control } = useRelevance(source.relevance);
  useEffect(() => {
    const follow = () => {
      pick(location.hash.slice(1));
      filter('All');
      show(Boolean(location.hash));
      inspect(undefined);
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const events = nodes.filter((i) => group === 'All' || category(i) === group);
  const item =
    events.find((i) => i.id === selected) || events.find((i) => i.kind === 'POSITION') || events[0];
  const sky = useMemo(
    () =>
      chart(
        graph,
        Object.values(maps).flatMap((m) => m.edges),
        judged,
      ),
    [graph, maps, judged],
  );
  const links = sky.neighbours.get(item) || [];
  function highlight(k: Kind | 'All') {
    filter(k);
    show(false);
    pick('');
    inspect(undefined);
    history.replaceState(null, '', location.pathname + location.search);
  }
  function choose(next: Item, k: Kind | 'All' = group) {
    filter(k === 'All' || category(next) === k ? k : 'All');
    pick(next.id);
    show(true);
    inspect(undefined);
    if (location.hash !== '#' + next.id) history.pushState(null, '', '#' + next.id);
  }
  if (!item)
    return (
      <section className="career-pane">
        <h1>Career Constellation</h1>
        <p>
          Add a role, qualification, certification, project, publication or skill to your profile to begin.
        </p>
      </section>
    );
  const index = events.indexOf(item);
  const type = kinds[category(item)],
    Icon = type.icon;
  const f = item.fields;
  const meta = [f.company, f.school, f.publisher, period(f) || f.publishedAt]
    .filter((v) => v && v !== title(item))
    .join(' · ');
  const url = [f.url, f.projectUrl, f.publicationUrl, f.credentialUrl].find((u) =>
    /^https?:\/\//i.test(u || ''),
  );

  const result = maps[item.id];
  return (
    <MapWindow
      render={(controls) => (
        <section className="cosmic">
          <div className="map-head">
          <div className="map-top">
            <div>
              <div className="map-caption">
                {nodes.length} stars
              </div>
              <h1>
                Career <em>Constellation</em>
              </h1>
            </div>
            <div className="top-tools">
              {controls}
              <div className="map-action">
                <button
                  disabled={!source.model || (!busy && !open && !total)}
                  title={
                    busy
                      ? 'Stop mapping'
                      : open
                        ? 'Analyse ' + title(item)
                        : 'Analyse roles, qualifications, certifications, projects and publications in order'
                  }
                  onClick={() => (busy ? stop() : void analyse(open ? item : undefined))}
                >
                  <Sparkles size={17} />
                  {busy
                    ? 'Stop mapping'
                    : open
                      ? result
                        ? 'Refresh AI links'
                        : 'Find AI links'
                      : total && done === total
                        ? 'Remap timeline'
                        : done
                          ? 'Resume AI timeline'
                          : 'Map timeline with AI'}
                </button>
                <small role="status">
                  {busy || done ? done + ' / ' + total + ' milestones · ' : ''}
                  {source.model ? (source.model.local ? 'On device' : 'External AI service') : 'No AI model'}
                </small>
                {error && (
                  <small role="alert">
                    Mapping stopped at {title(nodes.find((n) => n.id === error)!)}. Retry or select a star.
                  </small>
                )}
              </div>
            </div>
          </div>
          <div className="map-tabs">
            {(['All', ...keys] as const).map((k) => {
              const subset = k === 'All' ? nodes : nodes.filter((i) => category(i) === k);
              if (!subset.length) return null;
              const Glyph = k === 'All' ? Orbit : kinds[k].icon;
              return (
                <button key={k} aria-pressed={group === k} onClick={() => highlight(k)}>
                  <Glyph size={16} color={k === 'All' ? undefined : kinds[k].color} />
                  {k === 'All' ? k : kinds[k].name} <span>{subset.length}</span>
                </button>
              );
            })}
          </div>
          </div>
          <div className="map-grid" data-open={open}>
            <Constellation
              sky={sky}
              judge={control}
              group={group}
              item={open ? item : undefined}
              choose={choose}
              hover={hover}
              inspect={inspect}
            />
            {open && (
              <aside key={item.id}>
                <button className="close-star" onClick={() => highlight(group)}>
                  <X size={16} /> Close details
                </button>
                <div className="map-nav">
                  <button
                    aria-label="Previous milestone"
                    disabled={events.length < 2}
                    onClick={() => choose(events[(index + events.length - 1) % events.length])}
                  >
                    <ChevronLeft />
                  </button>
                  <select
                    aria-label="Explore milestone"
                    value={index}
                    onChange={(e) => choose(events[+e.target.value])}
                  >
                    {events.map((v, i) => (
                      <option key={v.id} value={i}>
                        {describe(v)}
                      </option>
                    ))}
                  </select>
                  <button
                    aria-label="Next milestone"
                    disabled={events.length < 2}
                    onClick={() => choose(events[(index + 1) % events.length])}
                  >
                    <ChevronRight />
                  </button>
                </div>
                <div aria-live="polite">
                  <div className="map-caption" style={{ color: type.color }}>
                    <Icon size={16} />
                    {type.label}
                  </div>
                  <h2>{title(item)}</h2>
                  {meta && <p>{meta}</p>}
                </div>
                {url && (
                  <a href={url} target="_blank" rel="noreferrer">
                    Open {type.label.toLowerCase()} <ArrowUpRight size={14} />
                  </a>
                )}
                {item.description && (
                  <details>
                    <summary>Description</summary>
                    <p>{item.description.replace(/https?:\/\/\S+/g, '')}</p>
                  </details>
                )}
                <div className="map-links">
                  <strong>Connections · {links.length}</strong>
                </div>
                {result && (
                  <small role="status">
                    {result.edges.length} AI suggestions from {result.considered} of {result.total} eligible
                    records.
                  </small>
                )}
                {!links.length && (
                  <p>
                    No direct matches yet. Choose another milestone or use Find AI links to look for shared
                    expertise.
                  </p>
                )}
                {links.map(({ other, reason, ai }) => {
                  const info = kinds[category(other)],
                    Glyph = info.icon;
                  return (
                    <div
                      key={other.id}
                      className="map-row"
                      data-lit={hover === other}
                      onMouseEnter={() => inspect(other)}
                      onMouseLeave={() => inspect(undefined)}
                    >
                      <button
                        onFocus={() => inspect(other)}
                        onBlur={() => inspect(undefined)}
                        onClick={() => choose(other)}
                      >
                        <Glyph size={18} color={info.color} />
                        <span>
                          {title(other)}
                          <small>
                            {info.label} · {ai ? 'AI suggestion' : reason}
                          </small>
                        </span>
                        <ChevronRight size={15} />
                      </button>
                      {ai && (
                        <details>
                          <summary>Why this link?</summary>
                          <p>{ai.reason}</p>
                          <blockquote>
                            “{ai.quote}”<small>{title(ai.source === item.id ? item : other)}</small>
                          </blockquote>
                        </details>
                      )}
                    </div>
                  );
                })}
              </aside>
            )}
          </div>
          <div className="map-note">
            Point along the line to see that time. Drag to move, shift-drag or right-drag to turn, pinch to zoom, and select a body
            for its links.
          </div>
        </section>
      )}
    />
  );
}
