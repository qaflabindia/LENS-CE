import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { LogOut, Bell, Layers, MessageCircle } from 'lucide-react';
import { useAuth } from './AuthContext';
import { api } from './api';

export function Shell() {
  const { session, logout } = useAuth();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (!session) return;
    let current = true;
    const refresh = () =>
      api
        .get<{ total: number }>('/api/me/notifications?unreadOnly=true&limit=1')
        .then((r) => {
          if (current) setUnread(r.data.total);
        })
        .catch(() => undefined);
    void refresh();
    window.addEventListener('notifications', refresh);
    return () => {
      current = false;
      window.removeEventListener('notifications', refresh);
    };
  }, [session, pathname]);
  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" to="/">
          <span className="brand-mark">
            <Layers size={22} />
          </span>
          LixedIn
        </Link>
        <nav aria-label="Main">
          <NavLink to="/">Directory</NavLink>
          {session ? (
            <>
              <NavLink to="/me/network">Network</NavLink>
              <NavLink to="/me/audience">Audience</NavLink>
              <NavLink to="/me/chakra">Career Constellation</NavLink>
              <NavLink to="/me/cv">Infographic CV</NavLink>
              <NavLink to="/privacy">Privacy</NavLink>
              <NavLink to="/me/messages" title="Messages" aria-label="Messages">
                <MessageCircle size={19} />
              </NavLink>
              <NavLink
                to="/me/notifications"
                title="Notifications"
                aria-label={'Notifications, ' + unread + ' unread'}
              >
                <Bell size={19} />
                {unread || ''}
              </NavLink>
              <NavLink to="/me" end>
                My profile
              </NavLink>
              <button className="theme-toggle" title="Sign out" onClick={logout}>
                <LogOut size={16} />
              </button>
            </>
          ) : (
            <>
              <NavLink to="/sign-in">Sign in</NavLink>
              <Link className="topbar-signin" to="/sign-up">
                Join LixedIn
              </Link>
            </>
          )}
        </nav>
      </header>
      {!session && (pathname.startsWith('/me/') || pathname === '/me' || pathname === '/privacy') ? (
        <Navigate replace to={'/sign-in?next=' + encodeURIComponent(pathname)} />
      ) : (
        <Outlet />
      )}
    </div>
  );
}
