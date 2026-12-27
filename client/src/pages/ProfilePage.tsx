import { Building, EyeOff, Mail, ShieldCheck, UserRound } from 'lucide-react';
import Layout from '../components/layout/Layout';
import { ProfileDevicePairing } from '../components/ProfileDevicePairing';
import { useAuthStore } from '../store/authStore';

export default function ProfilePage() {
    const user = useAuthStore((state) => state.user);
    if (!user) return null;

    const displayName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email;

    return (
        <Layout>
            <div className="flex-1 overflow-y-auto p-6 md:p-10">
                <div className="mx-auto max-w-5xl space-y-8">
                    <header className="flex items-center gap-5">
                        <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                            <UserRound className="h-8 w-8 text-primary" />
                        </div>
                        <div>
                            <p className="text-xs font-black uppercase tracking-[0.22em] text-primary">Account</p>
                            <h1 className="mt-1 text-4xl font-extrabold tracking-tight text-text-primary">Your Profile</h1>
                            <p className="mt-2 text-sm text-text-secondary">
                                Manage your identity and pair devices assigned to your LENS account.
                            </p>
                        </div>
                    </header>

                    <section className="glass-card grid gap-5 p-6 md:grid-cols-3">
                        <ProfileField icon={UserRound} label="Name" value={displayName} />
                        <ProfileField icon={Mail} label="Email" value={user.email} />
                        <ProfileField icon={ShieldCheck} label="Role" value={user.role.replaceAll('_', ' ')} />
                        <div className="md:col-span-3">
                            <ProfileField icon={Building} label="Hub ID" value={user.orgId} monospace />
                        </div>
                    </section>

                    <section className="glass-card p-6">
                        <div className="flex items-start gap-4">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                                <EyeOff className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                                <p className="text-xs font-black uppercase tracking-[0.22em] text-primary">App Privacy</p>
                                <h2 className="mt-1 text-xl font-extrabold tracking-tight text-text-primary">No Cross-App Tracking</h2>
                                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                                    LENS may process Email Address, User ID, Product Interaction, and Other Usage Data to provide and secure your account, operate Hub workflows, maintain audit trails, support the service, and improve reliability. LENS does not use this data to track you across third-party apps or websites, sell it, or share it with advertising networks or data brokers for cross-context advertising.
                                </p>
                                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                                    You may withdraw optional consent, request deletion, or terminate/cancel under the Agreement through the privacy contact in the Terms. Essential account, security, tax, audit, dispute, and regulatory records may be retained where required by law or needed to operate the contract.
                                </p>
                            </div>
                        </div>
                    </section>

                    <ProfileDevicePairing />
                </div>
            </div>
        </Layout>
    );
}

function ProfileField({
    icon: Icon,
    label,
    value,
    monospace = false,
}: {
    icon: typeof UserRound;
    label: string;
    value: string;
    monospace?: boolean;
}) {
    return (
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-4">
            <div className="flex items-center gap-2 text-primary">
                <Icon className="h-4 w-4" />
                <span className="text-xs font-black uppercase tracking-wider">{label}</span>
            </div>
            <p className={`mt-2 break-all text-sm font-bold text-text-primary ${monospace ? 'font-mono' : ''}`}>
                {value}
            </p>
        </div>
    );
}
