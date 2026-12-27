import { createContext, useContext, useState } from 'react';
import { authLogin, LENS_UI_URL, loginWithLensSsoToken, type LoginResult } from './api';

interface Session {
  token: string;
  profile: LoginResult['profile'];
}

interface AuthContextValue {
  session: Session | null;
  login: (email: string, password: string) => Promise<void>;
  loginWithLens: () => Promise<void>;
  completeLensSso: (ssoToken: string) => Promise<void>;
  acceptLinkedInSession: (result: LoginResult) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  login: async () => {},
  loginWithLens: async () => {},
  completeLensSso: async () => {},
  acceptLinkedInSession: () => {},
  logout: () => {},
});

function loadSession(): Session | null {
  try {
    const token = localStorage.getItem('lixedin-token');
    const raw = localStorage.getItem('lixedin-profile');
    if (token && raw) return { token, profile: JSON.parse(raw) };
  } catch {}
  return null;
}

function persistSession(result: LoginResult) {
  localStorage.setItem('lixedin-token', result.token);
  localStorage.setItem('lixedin-profile', JSON.stringify(result.profile));
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession);

  const login = async (email: string, password: string) => {
    const result = await authLogin(email, password);
    persistSession(result);
    setSession({ token: result.token, profile: result.profile });
  };

  const loginWithLens = async () => {
    const returnTo = new URL('/sso', window.location.origin);
    returnTo.searchParams.set('next', '/');
    const target = new URL('/lixedin-sso', LENS_UI_URL);
    target.searchParams.set('prompt', 'login');
    target.searchParams.set('returnTo', returnTo.toString());
    window.location.assign(target.toString());
  };

  const completeLensSso = async (ssoToken: string) => {
    const result = await loginWithLensSsoToken(ssoToken);
    persistSession(result);
    setSession({ token: result.token, profile: result.profile });
  };

  const acceptLinkedInSession = (result: LoginResult) => {
    persistSession(result);
    setSession({ token: result.token, profile: result.profile });
  };

  const logout = () => {
    localStorage.removeItem('lixedin-token');
    localStorage.removeItem('lixedin-profile');
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ session, login, loginWithLens, completeLensSso, acceptLinkedInSession, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
