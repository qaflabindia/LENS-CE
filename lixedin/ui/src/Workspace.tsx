import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type ProfessionalClaim } from './api';
import { useAuth } from './AuthContext';
import { useRemote } from './useRemote';

type Member = { handle: string; displayName: string };
type Relation = { id: string; from: Member; to: Member; type: string; status: string; note?: string };
type Notice = {
  id: string;
  title: string;
  isRead: boolean;
  type: string;
  referenceId: string;
  createdAt: string;
  sourceActor?: Member;
};
type Post = { id: string; type: string; body: string; title?: string; publishedAt: string };
type Message = { id: string; sender: Member; body: string; createdAt: string };
type Thread = {
  id: string;
  participants: { profile: Member }[];
  messages: Message[];
  viewerState: { mutedAt: string | null; archivedAt: string | null };
};

function View({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="page workspace">
      <span className="eyebrow">LixedIn Exchange</span>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
function Pager({ page, more, set }: { page: number; more?: boolean; set: (p: number) => void }) {
  return (
    <div className="actions">
      {page > 1 && <button onClick={() => set(page - 1)}>Previous</button>}
      {more && <button onClick={() => set(page + 1)}>Next</button>}
    </div>
  );
}
export function Network() {
  const [params] = useSearchParams();
  const [incoming, setIncoming] = useState(!params.has('sent'));
  const r = useRemote<Relation[]>('/api/me/relationships?direction=' + (incoming ? 'incoming' : 'outgoing'));
  const rows = r.data
    ?.filter(
      (x) =>
        ['ACTIVE', 'PENDING'].includes(x.status) &&
        ['CONNECT', 'FOLLOW', 'SUBSCRIBE', 'BLOCK'].includes(x.type),
    )
    .sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'));
  return (
    <View title="My network">
      <div className="actions">
        <button aria-pressed={incoming} onClick={() => setIncoming(true)}>
          Received
        </button>
        <button aria-pressed={!incoming} onClick={() => setIncoming(false)}>
          Sent & blocked
        </button>
      </div>
      {r.error && <p role="alert">{r.error}</p>}
      {rows?.length === 0 && (
        <p>
          No relationships here yet. <Link to="/">Browse the directory</Link>
        </p>
      )}
      {rows?.map((item) => {
        const person = incoming ? item.from : item.to;
        const pending = item.status === 'PENDING';
        const path = '/api/me/relationships/' + item.id;
        return (
          <article className="glass-card entry" key={item.id}>
            <Link to={'/' + person.handle}>{person.displayName}</Link>
            <p>
              {item.type === 'CONNECT'
                ? pending
                  ? 'Connection request'
                  : 'Connected'
                : item.type === 'BLOCK'
                  ? 'Blocked'
                  : item.type === 'FOLLOW'
                    ? incoming
                      ? 'Follows you'
                      : 'Following'
                    : incoming
                      ? 'Subscriber'
                      : 'Subscribed'}
            </p>
            {item.note && <p>{item.note}</p>}
            <div className="actions">
              {pending && incoming && (
                <button disabled={r.busy} onClick={() => r.run(() => api.post(path + '/accept'))}>
                  Accept
                </button>
              )}
              {item.type === 'CONNECT' && !pending && (
                <Link to={'/me/messages?to=' + person.handle}>Message</Link>
              )}
              <button
                disabled={r.busy}
                onClick={() => {
                  if (pending || confirm('End this relationship with @' + person.handle + '?'))
                    void r.run(() => api.delete(path));
                }}
              >
                {pending ? (incoming ? 'Decline' : 'Withdraw') : item.type === 'BLOCK' ? 'Unblock' : 'Remove'}
              </button>
            </div>
          </article>
        );
      })}
    </View>
  );
}

export function Notifications() {
  const [page, set] = useState(1);
  const r = useRemote<Notice[]>('/api/me/notifications?page=' + page);
  const mark = (path: string) =>
    r.run(async () => {
      await api.put('/api/me/notifications/' + path);
      window.dispatchEvent(new Event('notifications'));
    });
  return (
    <View title="Notifications">
      <div className="actions">
        <button disabled={r.busy} onClick={() => mark('read-all')}>
          Mark all as read
        </button>
      </div>
      {r.error && <p role="alert">{r.error}</p>}
      {r.data?.length === 0 && <p>You’re all caught up.</p>}
      {r.data?.map((n) => (
        <article key={n.id} className="glass-card entry">
          <Link
            to={
              n.type === 'MESSAGE_RECEIVED'
                ? '/me/messages?thread=' + n.referenceId
                : n.type === 'CONNECTION_REQUEST'
                  ? '/me/network'
                  : n.sourceActor
                    ? '/' + n.sourceActor.handle
                    : '/me/network'
            }
          >
            {n.title}
          </Link>
          <small>{new Date(n.createdAt).toLocaleString()}</small>
          {!n.isRead && <button onClick={() => mark(n.id + '/read')}>Mark as read</button>}
        </article>
      ))}
      <Pager page={page} set={set} more={r.hasMore} />
    </View>
  );
}

export function Messages() {
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const threads = useRemote<Thread[]>('/api/me/messages');
  const [archived, setArchived] = useState(false);
  const [body, setBody] = useState('');
  const [page, setPage] = useState(1);
  const target = params.get('to');
  const member = (t: Thread) =>
    t.participants.find((p) => p.profile.handle !== session?.profile.handle)?.profile;
  const selected = threads.data?.find((t) =>
    target ? member(t)?.handle === target : t.id === params.get('thread'),
  );
  const path = selected ? '/api/me/messages/' + selected.id : '';
  const detail = useRemote<Thread>(path ? path + '?page=' + page : '');
  useEffect(() => {
    setBody('');
    setPage(1);
  }, [target, params]);
  useEffect(() => {
    if (detail.data && path && !detail.hasMore) void api.put(path + '/read').catch(() => undefined);
  }, [detail.data, path, detail.hasMore]);
  const muted = selected?.viewerState.mutedAt;
  const update = (action: string) =>
    threads.run(async () => {
      await api.put(path + '/' + action);
      if (action === 'archive') setParams({});
    });
  return (
    <View title="Messages">
      <div className="actions">
        <button onClick={() => setArchived(!archived)}>{archived ? 'Inbox' : 'Archived'}</button>
        <button
          onClick={() => {
            threads.refresh();
            detail.refresh();
          }}
        >
          Refresh
        </button>
        <Link to="/me/network">Choose a connection</Link>
      </div>
      {(threads.error || detail.error) && <p role="alert">{threads.error || detail.error}</p>}
      <div className="mail">
        <aside>
          {threads.data
            ?.filter((t) => Boolean(t.viewerState.archivedAt) === archived)
            .map((t) => (
              <button
                key={t.id}
                aria-pressed={selected?.id === t.id}
                onClick={() => setParams({ thread: t.id })}
              >
                {member(t)?.displayName}
                <small>{t.messages[0]?.body.slice(0, 65)}</small>
              </button>
            ))}
        </aside>
        {threads.data && (selected || target) ? (
          <article className="glass-card entry">
            <h2>{selected ? member(selected)?.displayName : 'Message @' + target}</h2>
            {selected && (
              <div className="actions">
                <button onClick={() => update(muted ? 'unmute' : 'mute')}>{muted ? 'Unmute' : 'Mute'}</button>
                {!selected.viewerState.archivedAt && (
                  <button onClick={() => update('archive')}>Archive</button>
                )}
              </div>
            )}
            {detail.data?.messages.map((m) => (
              <div key={m.id}>
                <small>
                  {m.sender.displayName} · {new Date(m.createdAt).toLocaleString()}
                </small>
                <p>{m.body}</p>
              </div>
            ))}
            <Pager page={page} set={setPage} more={detail.hasMore} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void threads.run(async () => {
                  const result = await api.post<{ data: { id: string; threadId?: string } }>(
                    path || '/api/me/messages',
                    { body: body.trim(), targetHandle: target },
                  );
                  setBody('');
                  setParams({ thread: selected?.id || result.data.data.threadId || result.data.data.id });
                  detail.refresh();
                });
              }}
            >
              <textarea
                required
                maxLength={10000}
                aria-label="Message"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a message"
              />
              <button disabled={threads.busy || !body.trim()}>Send</button>
            </form>
          </article>
        ) : (
          <p>Open a conversation or choose a connection to start one.</p>
        )}
      </div>
    </View>
  );
}

export function Activity({ handle, persona }: { handle: string; persona: boolean }) {
  const { session } = useAuth();
  const [body, setBody] = useState('');
  const [page, set] = useState(1);
  const r = useRemote<Post[]>(
    '/api/public/' + (persona ? 'agents' : 'humans') + '/' + handle + '/feed?limit=5&page=' + page,
  );
  const mine = handle === session?.profile.handle;
  const [editing, setEditing] = useState<Post | null>(null);
  if (!mine && !r.data?.length && !r.error) return null;
  return (
    <section className="section-card entry">
      <h3>Activity</h3>
      {mine && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void r.run(async () => {
              await api.post('/api/me/content', { type: 'POST', body: body.trim(), visibility: 'PUBLIC' });
              setBody('');
              set(1);
            });
          }}
        >
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Share an update"
            aria-label="Share an update"
            maxLength={30000}
          />
          <button disabled={!body.trim() || r.busy}>Post publicly</button>
        </form>
      )}
      {r.error && <p role="alert">{r.error}</p>}
      {r.data?.map((post) => (
        <article key={post.id}>
          <small>{new Date(post.publishedAt).toLocaleString()}</small>
          <strong>{post.title}</strong>
          {mine && editing?.id === post.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void r.run(async () => {
                  await api.put('/api/me/content/' + post.id, { body: editing.body.trim() });
                  setEditing(null);
                });
              }}
            >
              <textarea
                aria-label="Edit post"
                maxLength={30000}
                value={editing.body}
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
              />
              <div className="actions">
                <button disabled={r.busy || !editing.body.trim()}>Save post</button>
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <p>{post.body}</p>
              {mine && post.type === 'POST' && (
                <div className="actions">
                  <button disabled={r.busy} onClick={() => setEditing(post)}>
                    Edit post
                  </button>
                  <button
                    disabled={r.busy}
                    onClick={() => {
                      if (confirm('Remove this public post?'))
                        void r.run(async () => {
                          await api.delete('/api/me/content/' + post.id);
                          if (r.data?.length === 1 && page > 1) set(page - 1);
                        });
                    }}
                  >
                    Remove post
                  </button>
                </div>
              )}
            </>
          )}
        </article>
      ))}
      <Pager page={page} set={set} more={r.hasMore} />
    </section>
  );
}
export function PublicClaims({ handle }: { handle: string }) {
  const r = useRemote<ProfessionalClaim[]>('/api/public/profiles/' + handle + '/claims');
  if (!r.data?.length) return null;
  return (
    <details className="panel-card">
      <summary>Professional claims ({r.data.length})</summary>
      {r.data.map((c) => (
        <div className="entry" key={c.id}>
          <strong>{c.title}</strong>
          <small>{c.status}</small>
          <p>{c.summary}</p>
        </div>
      ))}
    </details>
  );
}
