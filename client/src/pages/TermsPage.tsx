import React, { useRef, useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ScrollText, CheckCircle, AlertCircle, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

interface TermsPageProps {
    onAccept: () => void;
}

export const TERMS_VERSION = '2.0';
const EFFECTIVE_DATE = '22 July 2026';

export const TermsPage: React.FC<TermsPageProps> = ({ onAccept }) => {
    const scrollRef  = useRef<HTMLDivElement>(null);
    const [read, setRead]       = useState(false);
    const [checked, setChecked] = useState(false);
    const [pulse, setPulse]     = useState(false);

    const handleScroll = () => {
        const el = scrollRef.current;
        if (!el || read) return;
        if (el.scrollHeight - el.scrollTop <= el.clientHeight + 48) {
            setRead(true);
        }
    };

    useEffect(() => {
        if (!read) {
            const id = setInterval(() => setPulse(v => !v), 1800);
            return () => clearInterval(id);
        }
    }, [read]);

    return (
        <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#030612] relative overflow-hidden py-10">
            <div className="absolute top-[-10%] right-[-5%] w-[700px] h-[700px] bg-primary/8 rounded-full blur-[160px] pointer-events-none" />
            <div className="absolute bottom-[-10%] left-[-5%] w-[700px] h-[700px] bg-secondary/8 rounded-full blur-[140px] pointer-events-none" />

            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-[780px] relative z-10"
            >
                <div className="glass-card border-white/[0.06] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.7)] overflow-hidden">

                    {/* Header */}
                    <div className="px-10 pt-10 pb-6 border-b border-white/[0.05]">
                        <div className="flex items-center gap-3 mb-3">
                            <div className="p-2 rounded-xl bg-primary/10 border border-primary/20">
                                <ScrollText className="w-5 h-5 text-primary" />
                            </div>
                            <span className="text-[9px] font-black uppercase tracking-[0.28em] text-primary">
                                Subscription Agreement · v{TERMS_VERSION} · {EFFECTIVE_DATE}
                            </span>
                        </div>
                        <h1 className="text-3xl font-extrabold tracking-tighter text-white font-outfit uppercase">
                            Terms of Service &amp; <span className="text-luxury-gradient">Subscription Agreement.</span>
                        </h1>
                        <p className="text-slate-400 text-sm mt-2">
                            Read the entire agreement before establishing your Sovereign Identity.
                        </p>
                    </div>

                    {/* Scroll-to-read indicator */}
                    <AnimatePresence>
                        {!read && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: pulse ? 1 : 0.5 }}
                                exit={{ opacity: 0 }}
                                className="px-10 py-2 bg-amber-500/10 border-b border-amber-500/20 flex items-center gap-2"
                            >
                                <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
                                <span className="text-[9px] font-black uppercase tracking-[0.22em] text-amber-400">
                                    Scroll to the end to enable acceptance
                                </span>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Terms body */}
                    <div
                        ref={scrollRef}
                        onScroll={handleScroll}
                        className="h-[420px] overflow-y-auto px-10 py-8 space-y-7 custom-scrollbar text-slate-300 text-[13px] leading-relaxed"
                    >
                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">1. Parties</h2>
                            <p>
                                This Subscription Agreement and Terms of Service ("<strong>Agreement</strong>") is entered into between
                                <strong> Gigkri Technology Private Limited</strong>, a company incorporated under the Companies Act, 2013,
                                having its registered office at Chennai – 600056, Tamil Nadu, India ("<strong>Company</strong>", "<strong>We</strong>", "<strong>Us</strong>"),
                                and the individual or entity accessing or using the LENS Enterprise Productivity Platform
                                ("<strong>Subscriber</strong>", "<strong>You</strong>", "<strong>Second Party</strong>").
                            </p>
                            <p className="mt-2">
                                By clicking "I Accept &amp; Establish Identity" or by accessing the Platform, the Second Party accepts
                                and agrees to be bound by this Agreement. If You do not agree, do not access or use the Platform.
                            </p>
                            <p className="mt-2">
                                The Second Party represents and warrants that it is accessing and using the Platform for business,
                                professional, or trade purposes, and not as a consumer acting for purposes outside its trade,
                                business, profession, or occupation. If the Second Party is a natural person, they represent that
                                they are acting on behalf of, and are authorised to bind, the entity identified during registration.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">2. Definitions</h2>
                            <ul className="space-y-1.5 list-none">
                                {[
                                    ['"Platform"', 'The LENS Enterprise Productivity Platform, accessible at lens.tagof.org and associated APIs.'],
                                    ['"Hub"', 'A tenant workspace within the Platform corresponding to an organisation or entity.'],
                                    ['"Seat"', 'A licence entitlement for one (1) human user within a Hub.'],
                                    ['"Free Tier"', 'Up to ten (10) Seats per Hub at no charge.'],
                                    ['"Subscription"', 'A paid plan granting additional Seats beyond the Free Tier.'],
                                    ['"Subscription Fee"', 'The amount payable per additional Seat for the applicable billing period, as published on the Platform at the time of purchase.'],
                                    ['"Third-Party Gateway Services"', 'External payment, communication, messaging, identity, verification, cloud, analytics, or integration services used by or connected to the Platform.'],
                                    ['"Output"', 'Any work product, document, analysis, code, or content generated by an AI Persona in the course of executing a task within a Hub.'],
                                    ['"Second Party Data"', 'Any documents, prompts, messages, files, or other content submitted by the Second Party or its users to the Platform.'],
                                    ['"Effective Date"', EFFECTIVE_DATE + ', or the date the Second Party first accesses the Platform, whichever is earlier.'],
                                ].map(([term, def]) => (
                                    <li key={term} className="flex gap-2">
                                        <span className="text-primary font-bold shrink-0">{term}</span>
                                        <span className="text-slate-400">{def}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">3. Grant of Licence</h2>
                            <p>
                                Subject to the terms of this Agreement and timely payment of applicable Subscription Fees,
                                the Company grants the Second Party a limited, non-exclusive, non-transferable, revocable
                                licence to access and use the Platform solely for the Second Party's internal business operations
                                during the Subscription term.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">4. Acceptable Use &amp; Prohibited AI Practices</h2>
                            <p>
                                The Second Party shall not use the Platform, and shall not configure or instruct any AI Persona, to
                                engage in practices prohibited under Article 5 of the EU AI Act or equivalent law, including but
                                not limited to:
                            </p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li>social scoring of natural persons leading to detrimental or unfavourable treatment;</li>
                                <li>biometric categorisation to infer or deduce race, political opinions, trade union membership,
                                    religious or philosophical beliefs, sex life, or sexual orientation;</li>
                                <li>emotion inference in the workplace or educational settings, except for medical or safety
                                    reasons permitted by law;</li>
                                <li>real-time remote biometric identification in publicly accessible spaces for law enforcement
                                    purposes;</li>
                                <li>subliminal, manipulative, or deceptive techniques intended to materially distort a person's
                                    behaviour in a manner that causes harm; or</li>
                                <li>exploitation of the vulnerabilities of any specific group of persons due to age, disability,
                                    or a specific social or economic situation.</li>
                            </ul>
                            <p className="mt-2">
                                The Second Party shall not use the Platform for any unlawful purpose, to generate Output that
                                infringes third-party rights, or to process special category or sensitive personal data through
                                an AI Persona without an independent, documented lawful basis and, where applicable, a completed
                                data protection impact assessment.
                            </p>
                            <p className="mt-2">
                                Where the Second Party configures an AI Persona for a use case falling within Annex III of the EU
                                AI Act (including employment, creditworthiness, or access to essential services decisions), the
                                Second Party acts as the "deployer" of a high-risk AI system and is solely responsible for
                                satisfying the conformity, transparency, and human-oversight obligations applicable to that use
                                case. The Company provides audit logging and human-review ("Checker") tooling under Clause 10.5
                                to support, but not substitute for, that responsibility.
                            </p>
                            <p className="mt-2">
                                Breach of this Clause is a material breach entitling the Company to suspend or terminate access
                                under Clause 9.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">5. Free Tier</h2>
                            <p>
                                Each Hub is entitled to a Free Tier of up to <strong>ten (10) Seats</strong> at no charge.
                                The Free Tier is provided on an "as-is" basis without any service-level commitments or
                                warranties, express or implied. The Company reserves the right to modify or discontinue the
                                Free Tier at any time with thirty (30) days' prior notice.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">6. Subscription Fees &amp; Payment</h2>
                            <p>
                                For each Seat beyond the Free Tier, the Subscription Fee is as published on the Platform
                                at the time of purchase. All amounts are quoted exclusive of applicable taxes including
                                Goods and Services Tax (GST).
                            </p>
                            <p className="mt-2">
                                Payments are processed through Razorpay Payments Private Limited, a payment aggregator duly
                                authorised by the Reserve Bank of India. By proceeding to payment, the Second Party expressly
                                authorises the Company to route payment-related information to Razorpay and agrees that Razorpay's
                                terms of service, privacy policy, data handling terms, and applicable policies govern Razorpay's
                                collection, processing, storage, verification, and handling of any personal, payment, financial,
                                or sensitive data submitted through the payment gateway.
                            </p>
                            <p className="mt-2">
                                Subscription Fees are due at the time of seat purchase and cover a twelve (12) month period
                                from the date of payment ("<strong>Subscription Period</strong>"). The Subscription does not
                                auto-renew unless the Second Party explicitly purchases a renewal.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">7. No Refund Policy</h2>
                            <p>
                                <strong>ALL SUBSCRIPTION FEES PAID ARE STRICTLY NON-REFUNDABLE.</strong> Once a payment is
                                processed and confirmed, no refund, credit, or setoff shall be issued for any reason, including
                                but not limited to:
                            </p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li>Cancellation of the Subscription before the end of the Subscription Period;</li>
                                <li>Reduction in the number of active users or Seats utilised;</li>
                                <li>Dissatisfaction with the Platform or any feature thereof;</li>
                                <li>Downtime, outages, or service interruptions not attributable to the Company's wilful misconduct;</li>
                                <li>Change in the Second Party's business requirements or strategy.</li>
                            </ul>
                            <p className="mt-2">
                                This no-refund policy is a material term of this Agreement and has been clearly disclosed prior to
                                payment. The Second Party acknowledges having read and understood this clause.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">8. Cancellation</h2>
                            <p>
                                The Second Party may cancel the Subscription at any time through the Platform's subscription
                                management interface or via <a href="https://tagof.org/contact/" target="_blank" rel="noopener noreferrer" className="text-primary underline">tagof.org/contact</a>. Upon cancellation:
                            </p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li>The Subscription will not renew at the end of the current Subscription Period;</li>
                                <li>Access to paid Seats shall continue until the expiry of the Subscription Period for which
                                    fees have been paid;</li>
                                <li>No refund shall be issued for the remainder of the Subscription Period (see Clause 7).</li>
                            </ul>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">9. Term, Suspension &amp; Termination</h2>
                            <p>
                                This Agreement commences on the Effective Date and continues until terminated in accordance with
                                this Clause or Clause 8 (Cancellation).
                            </p>
                            <p className="mt-2">
                                The Company may suspend or restrict the Second Party's access to the Platform, or any Hub, Seat,
                                or AI Persona capability, with or without prior notice where the Company reasonably believes:
                                (a) the Second Party has breached Clause 4 (Acceptable Use &amp; Prohibited AI Practices) or any
                                applicable law; (b) continued access poses a security, integrity, or availability risk to the
                                Platform or other Hubs; or (c) Subscription Fees due have not been paid within thirty (30) days
                                of the due date.
                            </p>
                            <p className="mt-2">
                                The Company may terminate this Agreement immediately on written notice if the Second Party
                                becomes insolvent, enters liquidation or administration, or ceases to operate in the ordinary
                                course of business.
                            </p>
                            <p className="mt-2">
                                On termination for any reason, the Second Party's right to access the Platform ceases, and
                                Clauses 7 (No Refund Policy), 10 (Data Privacy Statement), 11 (Intellectual Property &amp; Output
                                Ownership), 13 (Indemnification), 14 (Limitation of Liability), 15 (Governing Law &amp;
                                Jurisdiction), 16 (Dispute Resolution), and 17 (General Provisions) survive termination.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">10. Data Privacy Statement</h2>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-1">10.1 Scope &amp; Applicable Law</h3>
                            <p>
                                This Data Privacy Statement describes how <strong>Gigkri Technology Private Limited</strong> (the
                                "<strong>Company</strong>", "<strong>Controller</strong>") collects, uses, discloses, transfers, and
                                protects personal data processed through the LENS Enterprise Productivity Platform. It is drafted to
                                satisfy, to the extent applicable to the Second Party's use of the Platform: (a) the Indian Information
                                Technology Act, 2000 and the Digital Personal Data Protection Act, 2023 ("<strong>DPDPA</strong>");
                                (b) the EU General Data Protection Regulation (Regulation (EU) 2016/679, "<strong>GDPR</strong>") and
                                corresponding member-state implementing legislation (including Germany's Bundesdatenschutzgesetz,
                                "<strong>BDSG</strong>"), where the Second Party or its end users are located in the European Union
                                / European Economic Area or the Company otherwise offers services to, or monitors the behaviour of,
                                data subjects there; and (c) Regulation (EU) 2024/1689 (the "<strong>EU AI Act</strong>"), to the
                                extent the Platform's AI Personas and agentic capabilities are made available to users in the EU.
                                Where these frameworks impose differing obligations, the Company applies the higher standard of
                                protection.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.2 Controller, Processor Roles &amp; Privacy Contact</h3>
                            <p>
                                The Company acts as an independent <strong>data controller</strong> in respect of Identity &amp;
                                account data, Usage &amp; platform data, and Technical data described in Clause 10.3, which it
                                processes for its own purposes under Clause 10.4.
                            </p>
                            <p className="mt-2">
                                In respect of Second Party Data that contains personal data of the Second Party's own employees,
                                customers, or other third parties, the Company acts as a <strong>data processor</strong> on
                                behalf of the Second Party, who remains the controller of that data. Processing of Second Party
                                Data is governed by the terms set out in this Clause 10 and, where the Second Party requires it,
                                a separate Data Processing Addendum incorporating the mandatory terms of GDPR Article 28(3)
                                (subject matter, duration, nature and purpose of processing, categories of data subjects,
                                processor obligations, and the Company's obligation to process Second Party Data only on the
                                Second Party's documented instructions, to maintain confidentiality, to implement Article 32
                                security measures, to assist with data subject requests and data protection impact assessments,
                                and to delete or return Second Party Data at the end of the Subscription save where retention is
                                required by law), available on request from the privacy contact below.
                            </p>
                            <p className="mt-2">
                                The data controller (and, where applicable, the "provider" and "deployer" of AI systems as those
                                terms are defined in the EU AI Act) is <strong>Gigkri Technology Private Limited</strong>, registered
                                office at Chennai – 600056, Tamil Nadu, India. All privacy inquiries, data subject rights requests,
                                DPDPA grievances, GDPR Article 12–23 requests, Data Processing Addendum requests, and EU AI Act
                                transparency queries shall be directed to the Company's designated privacy contact:
                            </p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li>Privacy &amp; Data Protection Contact: <strong className="text-white">Lakshminarasimhan Santhanam</strong> — <strong className="text-white">lakshminarasimhan.santhanam@gigkri.com</strong></li>
                            </ul>
                            <p className="mt-2">
                                The Company will acknowledge privacy requests within seven (7) days and respond substantively within
                                thirty (30) days, or such shorter period as mandated by applicable law.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.3 Categories of Personal Data Processed</h3>
                            <ul className="mt-1 space-y-1 list-disc list-inside text-slate-400">
                                <li><strong>Identity &amp; account data:</strong> name, email address, User ID, phone number, Hub role, authentication credentials.</li>
                                <li><strong>Usage &amp; platform data:</strong> Other Usage Data, Product Interaction, Seat activity, task and workflow records, capability invocations, Persona interaction logs, audit trail entries.</li>
                                <li><strong>Content data:</strong> documents, prompts, messages, and files submitted by the Second Party or its users to the Platform ("<strong>Second Party Data</strong>"), which remains the property of the Second Party.</li>
                                <li><strong>Payment data:</strong> processed exclusively by Razorpay Payments Private Limited; the Company does not store full card or bank details.</li>
                                <li><strong>Technical data:</strong> IP address, device and browser identifiers, session tokens, log and diagnostic data.</li>
                            </ul>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.4 Purposes &amp; Legal Basis for Processing</h3>
                            <p>
                                The Company processes personal data to: (a) perform this Agreement and provide the Platform
                                (GDPR Art. 6(1)(b) — contractual necessity); (b) comply with tax, accounting, and regulatory
                                obligations (Art. 6(1)(c) — legal obligation); (c) safeguard Platform security, prevent fraud and
                                abuse, and maintain audit and governance records (Art. 6(1)(f) — legitimate interest); and
                                (d) improve the Platform and communicate service updates, only where the Second Party has
                                consented or such use is not objected to under applicable law (Art. 6(1)(a)). The Company does not
                                sell personal data.
                            </p>
                            <p className="mt-2">
                                The Company does not use Second Party Data to train or fine-tune any underlying third-party or
                                proprietary AI model without the Second Party's prior written consent. Second Party Data is used
                                solely to generate Output within the Second Party's own Hub.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.4A App Privacy &amp; No Tracking</h3>
                            <p>
                                The Platform may collect Email Address, User ID, Product Interaction, and Other Usage Data only
                                to create and secure accounts, provide Hub functionality, operate support, measure reliability,
                                maintain audit trails, and improve business features within LENS. The Company does not use these
                                categories to track users across third-party apps, websites, or offline properties, does not sell
                                them, and does not share them with data brokers or advertising networks for cross-context behavioural
                                advertising or measurement.
                            </p>
                            <p className="mt-2">
                                On Apple platforms, LENS does not collect data for tracking as defined by Apple's App Tracking
                                Transparency framework unless a future version first presents the required system permission prompt
                                and the user grants permission.
                            </p>
                            <p className="mt-2">
                                During registration, users must expressly acknowledge this App Privacy and No Tracking notice.
                                This acknowledgement is not permission for cross-app or cross-website tracking. If LENS ever
                                begins collecting data for tracking on Apple platforms, the Company will first update this
                                Agreement, update the App Store privacy information, and request permission through Apple's
                                App Tracking Transparency framework where required.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.5 AI Personas &amp; EU AI Act Transparency</h3>
                            <p>
                                The Platform enables AI Personas to execute governed work autonomously or alongside human users
                                under the Maker–Checker–Client model. In accordance with EU AI Act Articles 13 and 50, the Company:
                            </p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li>discloses to end users, in the Platform interface, when they are interacting with an AI Persona rather than a human;</li>
                                <li>maintains human oversight ("Checker") over AI Persona output before it takes effect on Client-facing or governed workflows, as configured within the Hub;</li>
                                <li>does not use AI Personas to make solely-automated decisions producing legal or similarly significant effects on a data subject without a human review step;</li>
                                <li>logs AI Persona actions and capability calls to support traceability, auditability, and incident investigation; and</li>
                                <li>will notify affected Hub administrators without undue delay of any known malfunction or incident materially affecting AI Persona output reliability.</li>
                            </ul>
                            <p className="mt-2">
                                The Second Party remains responsible for configuring Hub-level human oversight appropriate to its
                                own regulatory obligations where it acts as a "deployer" of the Platform's AI systems under the
                                EU AI Act.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.6 Data Subject Rights (GDPR / DPDPA)</h3>
                            <p>Subject to identity verification and applicable legal exceptions, data subjects may exercise the following rights by writing to the privacy contact in Clause 10.2:</p>
                            <ul className="mt-2 space-y-1 list-disc list-inside text-slate-400">
                                <li><strong>Access</strong> — obtain confirmation and a copy of personal data held (GDPR Art. 15 / DPDPA §11);</li>
                                <li><strong>Rectification</strong> — correct inaccurate or incomplete data (Art. 16 / §12);</li>
                                <li><strong>Erasure</strong> — request deletion where retention is no longer necessary (Art. 17 / §12);</li>
                                <li><strong>Restriction</strong> — limit processing pending dispute resolution (Art. 18);</li>
                                <li><strong>Portability</strong> — receive data in a structured, machine-readable format (Art. 20);</li>
                                <li><strong>Objection</strong> — object to processing based on legitimate interest or direct marketing (Art. 21);</li>
                                <li><strong>Withdraw consent</strong> — at any time, without affecting the lawfulness of prior processing (Art. 7(3));</li>
                                <li><strong>Grievance redressal</strong> — lodge a grievance with the Company's grievance officer under DPDPA §13, or with the relevant EU supervisory authority / India's Data Protection Board.</li>
                            </ul>
                            <p className="mt-2">
                                If a user withdraws optional consent, objects to processing, or requests deletion of account data
                                necessary to provide the Platform, the Company may disable the affected optional feature, restrict
                                access, or terminate the account or Subscription where continued service is no longer legally or
                                technically possible. Such termination is subject to Clauses 7, 8, and 9, including the disclosed
                                non-refundable payment policy and retention needed for legal, tax, security, audit, dispute, and
                                regulatory obligations.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.7 International Data Transfers</h3>
                            <p>
                                The Platform's primary infrastructure is hosted in India, with cloud infrastructure that may
                                involve processing in other jurisdictions. Where personal data originating in the EU/EEA is
                                transferred to India or another jurisdiction not subject to a European Commission adequacy
                                decision, the Company relies on the European Commission's Standard Contractual Clauses (SCCs) or
                                another valid transfer mechanism recognised under GDPR Chapter V, incorporated by reference into
                                this Agreement upon written request to the privacy contact.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.8 Retention</h3>
                            <p>
                                Personal data and Second Party Data are retained for the duration of the Subscription plus a
                                period of ninety (90) days thereafter to allow for export or account recovery, except where a
                                longer period is required to comply with tax, accounting, audit-trail, or other statutory
                                obligations, or to establish, exercise, or defend legal claims. Data is securely deleted or
                                anonymised upon expiry of the applicable retention period.
                            </p>
                            <p className="mt-2">
                                Backup copies containing Second Party Data are deleted or overwritten within ninety (90) days of
                                deletion of the corresponding primary data, in the ordinary course of the Company's backup
                                rotation.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.9 Security Measures</h3>
                            <p>
                                The Company implements appropriate technical and organisational measures under GDPR Article 32
                                and the DPDPA's "reasonable security safeguards" standard, including encryption of data in
                                transit, access controls scoped by Hub and role, audit logging of capability and Persona
                                actions, and periodic review of Third-Party Gateway Service integrations. No system is
                                guaranteed to be completely secure; the Second Party is responsible for safeguarding its own
                                account credentials.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.10 Breach Notification</h3>
                            <p>
                                In the event of a personal data breach likely to result in a risk to the rights and freedoms of
                                data subjects, the Company shall notify the affected Second Party without undue delay, and in
                                any event within seventy-two (72) hours of becoming aware of the breach, consistent with GDPR
                                Articles 33–34 and the DPDPA's breach-notification obligations, and shall notify the competent
                                supervisory authority or Data Protection Board where required by law.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.11 Sub-Processors &amp; Third-Party Gateway Services</h3>
                            <p>
                                The Platform may interoperate with Third-Party Gateway Services, including payment gateways
                                (e.g. Razorpay), communication and messaging gateways, identity or verification providers,
                                cloud hosting services, analytics services, and other integrations enabled by the Second Party
                                or its Hub administrators. Such providers act as independent sub-processors or controllers in
                                their own right. By enabling such features, the Second Party agrees to the applicable terms,
                                privacy notices, data-processing terms, security policies, and data-retention practices of the
                                respective third-party service providers, which govern their collection, processing, storage,
                                transfer, retention, and deletion of information, in addition to this Agreement.
                            </p>
                            <p className="mt-2">
                                The Company maintains a current list of sub-processors engaged in the processing of Second Party
                                Data, available on request from the privacy contact. The Company shall provide the Second Party
                                with prior notice of any intended addition or replacement of a sub-processor engaged in
                                processing Second Party Data, and the Second Party may object on reasonable data-protection
                                grounds within fourteen (14) days of such notice. If the parties cannot resolve the objection in
                                good faith, the Second Party may suspend the affected feature or terminate the Subscription
                                under Clause 9 without penalty.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.12 Children's Data</h3>
                            <p>
                                The Platform is intended for business use by individuals over the age of eighteen (18) and is
                                not directed at children. The Company does not knowingly collect personal data from children as
                                defined under the GDPR or DPDPA.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">10.13 Changes to this Data Privacy Statement</h3>
                            <p>
                                The Company may update this Data Privacy Statement to reflect changes in law (including future
                                EU AI Act implementing acts and DPDPA rules) or Platform functionality, by posting an updated
                                version with at least fifteen (15) days' prior notice, consistent with Clause 18.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">11. Intellectual Property &amp; Output Ownership</h2>
                            <p>
                                The Platform, including all software, algorithms, trade names, trademarks, and documentation,
                                is and shall remain the exclusive intellectual property of <strong>Gigkri Technology Private Limited</strong>.
                                The LENS source code is licensed under the Creative Commons Attribution-NonCommercial 4.0
                                International Licence (CC BY-NC 4.0). The LENS iOS application is commercial and is not covered
                                by that licence. Any unauthorised copying, reverse engineering, decompilation,
                                or distribution of the Platform is strictly prohibited and shall constitute a breach of this Agreement
                                and applicable copyright law.
                            </p>
                            <p className="mt-2">
                                <strong>Output.</strong> As between the parties, the Second Party owns all right, title, and
                                interest in Output generated by an AI Persona for the Second Party's Hub, subject to: (a) the
                                Company's underlying intellectual property in the Platform, models, prompts, and Persona
                                configurations used to generate it; and (b) any third-party rights in material embedded in the
                                Output. The Company gives no warranty that Output is accurate, complete, non-infringing, or fit
                                for any particular purpose, and the Second Party is responsible for reviewing Output (through
                                its Checker role) before relying on or publishing it.
                            </p>
                            <p className="mt-2">
                                <strong>Feedback.</strong> If the Second Party provides suggestions, feature requests, or other
                                feedback regarding the Platform, the Company may use such feedback without restriction or
                                compensation, and without obligation of confidentiality.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">12. Warranties &amp; Disclaimer</h2>
                            <p>
                                Each party warrants that it has the full right and authority to enter into this Agreement.
                            </p>
                            <p className="mt-2">
                                Except as expressly stated in this Agreement, the Platform and all Output are provided "as is"
                                and "as available," without warranties of any kind, whether express, implied, or statutory,
                                including without limitation any implied warranties of merchantability, fitness for a
                                particular purpose, non-infringement, or that the Platform will be uninterrupted, error-free,
                                or that AI Persona output will be accurate or reliable. The Second Party acknowledges that
                                AI-generated Output may contain errors and requires human review before reliance, consistent
                                with the Maker–Checker model.
                            </p>
                            <p className="mt-2">
                                Nothing in this Clause excludes or limits either party's liability for fraud or fraudulent
                                misrepresentation, or any liability that cannot be excluded or limited under applicable law.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">13. Indemnification</h2>
                            <p>
                                The Company shall defend the Second Party against any third-party claim that the Platform, as
                                provided by the Company and used in accordance with this Agreement, infringes that third
                                party's registered intellectual property rights, and shall indemnify the Second Party against
                                damages finally awarded as a result, provided the Second Party promptly notifies the Company
                                of the claim, gives the Company sole control of the defence and settlement, and provides
                                reasonable cooperation at the Company's expense. This obligation does not apply to claims
                                arising from Second Party Data, Output, or use of the Platform in combination with materials
                                not provided by the Company.
                            </p>
                            <p className="mt-2">
                                The Second Party shall indemnify and hold harmless the Company against any third-party claim,
                                loss, or liability arising out of: (a) Second Party Data or Output; (b) the Second Party's use
                                of the Platform in breach of Clause 4 (Acceptable Use &amp; Prohibited AI Practices) or
                                applicable law; or (c) the Second Party's breach of its data controller obligations in respect
                                of Second Party Data.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">14. Limitation of Liability</h2>
                            <p>
                                To the maximum extent permitted by applicable law, each party's aggregate liability to the
                                other for any and all claims arising under or in connection with this Agreement shall not
                                exceed the total Subscription Fees paid by the Second Party in the twelve (12) months
                                immediately preceding the claim.
                            </p>
                            <p className="mt-2">
                                In no event shall either party be liable for any indirect, incidental, special, exemplary,
                                punitive, or consequential damages, including but not limited to loss of profits, loss of data,
                                business interruption, or loss of goodwill, even if the party has been advised of the
                                possibility of such damages.
                            </p>
                            <p className="mt-2">
                                <strong>Carve-outs.</strong> Nothing in this Clause limits or excludes either party's liability
                                for: (a) fraud or fraudulent misrepresentation; (b) gross negligence or wilful misconduct;
                                (c) breach of Clause 11 (Intellectual Property &amp; Output Ownership) or Clause 13
                                (Indemnification); (d) breach of confidentiality obligations under Clause 17.2; (e) a party's
                                liability under Clause 10 (Data Privacy Statement) arising from its own negligent or unlawful
                                processing of personal data; or (f) any other liability that cannot be excluded or limited
                                under applicable law.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">15. Governing Law &amp; Jurisdiction</h2>
                            <p>
                                This Agreement shall be governed by and construed in accordance with the laws of the Republic of India,
                                including the Indian Contract Act, 1872, the Information Technology Act, 2000, and all other applicable
                                statutes and regulations.
                            </p>
                            <p className="mt-2">
                                The courts of <strong>Chennai, Tamil Nadu, India</strong> shall have exclusive jurisdiction to settle
                                any dispute, controversy, or claim arising out of or relating to this Agreement, or its breach,
                                termination, or validity. The Second Party irrevocably submits to the exclusive jurisdiction of such
                                courts.
                            </p>
                            <p className="mt-2">
                                Nothing in this Clause restricts a data subject's right to lodge a complaint with a supervisory
                                authority in their jurisdiction of habitual residence or place of work under GDPR Article 77, or
                                overrides any provision of applicable data protection law that cannot be varied or waived by
                                contract.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">16. Dispute Resolution</h2>
                            <p>
                                The parties agree to attempt to resolve any dispute amicably within thirty (30) days of written notice.
                                If unresolved, either party may refer the dispute to arbitration under the Arbitration and Conciliation
                                Act, 1996, with the seat of arbitration at Chennai, Tamil Nadu, India, conducted in the English language.
                                The decision of the arbitral tribunal shall be final and binding on both parties.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">17. General Provisions</h2>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-1">17.1 Relationship of the Parties</h3>
                            <p>
                                The parties are independent contractors. Nothing in this Agreement creates a partnership, joint
                                venture, agency, or employment relationship between the parties.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.2 Confidentiality</h3>
                            <p>
                                Each party shall protect the other's non-public business, technical, and financial information
                                disclosed under this Agreement with the same degree of care it uses for its own confidential
                                information of like kind, and not less than reasonable care, and shall use such information
                                solely to perform its obligations under this Agreement. This Clause does not apply to
                                information that is or becomes public through no fault of the receiving party, was rightfully
                                known to the receiving party before disclosure, or is required to be disclosed by law or court
                                order.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.3 Force Majeure</h3>
                            <p>
                                Neither party shall be liable for any delay or failure to perform its obligations (other than
                                payment obligations) arising from causes beyond its reasonable control, including natural
                                disasters, war, terrorism, civil unrest, governmental action, internet or power outages, or
                                failures of third-party infrastructure or Third-Party Gateway Services.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.4 Assignment</h3>
                            <p>
                                The Second Party may not assign or transfer this Agreement, in whole or in part, without the
                                Company's prior written consent. The Company may assign this Agreement without consent in
                                connection with a merger, acquisition, corporate reorganisation, or sale of all or substantially
                                all of its assets, provided the assignee assumes the Company's obligations under this
                                Agreement.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.5 Notices</h3>
                            <p>
                                Except as otherwise stated in this Agreement, formal legal notices shall be in writing and sent
                                to the privacy contact (Clause 10.2) or the cancellation contact (Clause 8) for the Company,
                                and to the email address registered by the Second Party's Hub administrator, and shall be
                                deemed received one (1) business day after sending.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.6 Severability</h3>
                            <p>
                                If any provision of this Agreement is held invalid, illegal, or unenforceable by a court or
                                tribunal of competent jurisdiction, that provision shall be modified to the minimum extent
                                necessary to make it enforceable, or if it cannot be so modified, severed, and the remaining
                                provisions of this Agreement shall continue in full force and effect.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.7 Waiver</h3>
                            <p>
                                No failure or delay by either party in exercising any right under this Agreement shall operate
                                as a waiver of that right, nor shall any single or partial exercise of a right preclude any
                                other or further exercise of that right.
                            </p>

                            <h3 className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-400 mb-1.5 mt-3">17.8 Publicity</h3>
                            <p>
                                The Company may identify the Second Party as a customer of the Platform, including by name and
                                logo, in customer lists and marketing materials, unless the Second Party opts out in writing to
                                the privacy contact.
                            </p>
                        </section>

                        <section>
                            <h2 className="text-[10px] font-black uppercase tracking-[0.22em] text-primary mb-3">18. Entire Agreement &amp; Amendments</h2>
                            <p>
                                This Agreement constitutes the entire agreement between the parties with respect to its subject matter
                                and supersedes all prior agreements, representations, and understandings. The Company reserves the right
                                to amend this Agreement at any time by posting an updated version on the Platform with at least fifteen
                                (15) days' prior notice. Continued use of the Platform after the effective date of the amendment
                                constitutes acceptance of the amendment, save that where an amendment introduces a new purpose of
                                processing based on consent under Clause 10.4(d), the Company shall seek the Second Party's
                                affirmative opt-in consent to that new purpose separately, and continued use alone shall not
                                constitute such consent.
                            </p>
                        </section>

                        {/* End sentinel */}
                        <div className="pt-4 border-t border-white/[0.05] text-center">
                            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-600">
                                — End of Agreement — Version {TERMS_VERSION} — {EFFECTIVE_DATE} —
                            </p>
                            <p className="text-[10px] text-slate-600 mt-1">
                                Gigkri Technology Private Limited · Chennai – 600056 · Tamil Nadu · India
                            </p>
                        </div>
                    </div>

                    {/* Acceptance footer */}
                    <div className="px-10 py-8 border-t border-white/[0.05] space-y-5">
                        {read ? (
                            <motion.div
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20"
                            >
                                <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-400">
                                    Agreement read in full
                                </span>
                            </motion.div>
                        ) : (
                            <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                                <AlertCircle className="w-4 h-4 text-slate-600 shrink-0" />
                                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-600">
                                    Scroll to the bottom to unlock acceptance
                                </span>
                            </div>
                        )}

                        <label className={cn(
                            'flex items-start gap-3 cursor-pointer select-none',
                            !read && 'opacity-40 pointer-events-none',
                        )}>
                            <div
                                onClick={() => read && setChecked(v => !v)}
                                className={cn(
                                    'mt-0.5 w-5 h-5 rounded-md border-2 shrink-0 flex items-center justify-center transition-all',
                                    checked
                                        ? 'bg-primary border-primary'
                                        : 'border-white/20 bg-white/[0.03]',
                                )}
                            >
                                {checked && <CheckCircle className="w-3.5 h-3.5 text-black" />}
                            </div>
                            <span className="text-slate-300 text-sm leading-relaxed">
                                I have read, understood, and agree to the{' '}
                                <strong className="text-white">Terms of Service and Subscription Agreement</strong> of
                                Gigkri Technology Private Limited, including the{' '}
                                <strong className="text-white">non-refundable payment policy</strong>,
                                the <strong className="text-white">third-party gateway service terms and data practices</strong>,
                                the <strong className="text-white">Data Privacy Statement</strong>, the{' '}
                                <strong className="text-white">App Privacy and No Tracking notice</strong>, my rights to withdraw
                                optional consent, request deletion, and cancel or terminate as stated above, the jurisdiction clause
                                (Chennai, India), and all terms stated above.
                            </span>
                        </label>

                        <button
                            onClick={() => checked && read && onAccept()}
                            disabled={!checked || !read}
                            className={cn(
                                'w-full h-14 rounded-xl border text-[11px] font-black uppercase tracking-[0.22em] transition-all flex items-center justify-center gap-3',
                                checked && read
                                    ? 'btn-luxury'
                                    : 'border-white/[0.06] bg-white/[0.02] text-slate-600 cursor-not-allowed',
                            )}
                        >
                            <CheckCircle className="w-4 h-4" />
                            I Accept &amp; Proceed to Registration
                        </button>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};

export default TermsPage;
