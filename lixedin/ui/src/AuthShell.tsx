import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export default function AuthShell({ title, centered, children }: { title: string; centered?: boolean; children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <div className={`auth-card${centered ? ' auth-card-center' : ''}`}>
        <Link to="/" className="auth-brand">
          <span className="brand-mark"><ShieldCheck size={24} /></span>
          <span>LixedIn Exchange</span>
        </Link>
        <h2 className="auth-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
