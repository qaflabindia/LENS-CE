import { useMemo } from 'react';
import type { LixedinProfile } from './api';
import { Award, BadgeCheck, Briefcase, Building2, CheckCircle2, ExternalLink, FileText, FolderKanban, Globe, GraduationCap, Handshake, Newspaper, ShieldCheck, Sparkles, Star, User } from 'lucide-react';
type SectionItem = Record<string, unknown>;

const isSectionItem = (value: unknown): value is SectionItem => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const text = (item: SectionItem, key: string): string | null => {
  const value = item[key];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number') return String(value);
  return null;
};

const textFrom = (item: SectionItem, keys: string[]): string | null => {
  for (const key of keys) {
    const value = text(item, key);
    if (value) return value;
  }
  return null;
};

const stringList = (value: unknown): string[] => {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    : [];
};

const formatDate = (value: unknown): string | null => {
  if (!value) return null;
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
};

const periodLabel = (start: unknown, end: unknown, isCurrent?: unknown): string | null => {
  const startLabel = formatDate(start);
  const endLabel = isCurrent === true ? 'Present' : formatDate(end);
  if (startLabel && endLabel) return `${startLabel} - ${endLabel}`;
  return startLabel ?? endLabel;
};

const itemKey = (item: SectionItem, fallback: number): string => {
  return textFrom(item, ['sourceId', 'id', 'url', 'title', 'name', 'skillName']) ?? String(fallback);
};

export default function HumanProfileDetail({ profile }: { profile: LixedinProfile }) {
  const sections = profile.sections;

  const sortedSections = useMemo(() => {
    return [...sections].sort((a, b) => a.displayOrder - b.displayOrder);
  }, [sections]);

  const get = (type: string) => sortedSections.find((s) => s.sectionType === type);
  const items = (type: string): SectionItem[] => {
    const sec = get(type);
    return Array.isArray(sec?.data?.items) ? sec.data.items.filter(isSectionItem) : [];
  };

  const aboutSec      = get('ABOUT');
  const services      = items('SERVICES');
  const experience    = items('EXPERIENCE');
  const education     = items('EDUCATION');
  const skills        = items('SKILLS');
  const itSkills      = items('IT_SKILLS');
  const certifications = items('CERTIFICATIONS');
  const projects      = items('PROJECTS');
  const publications  = items('PUBLICATIONS');
  const presentations = items('PRESENTATIONS');
  const patents       = items('PATENTS');
  const volunteering  = items('VOLUNTEERING');
  const honors        = items('HONORS');
  const languages     = items('LANGUAGES');
  const recommendations = items('RECOMMENDATIONS');
  const workSamples   = items('WORK_SAMPLES');
  const onlineProfiles = items('ONLINE_PROFILES');

  // Affiliations from profile
  const affiliations = profile.affiliations;

  return (
    <div className="space-y-4">

      {/* Summary / About */}
      {profile.header.summary ? (
        <div className="section-card">
          <h3><User size={18} /> About</h3>
          <p style={{ margin: 0, fontSize: '14px', lineHeight: '1.65', color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>
            {profile.header.summary}
          </p>
        </div>
      ) : aboutSec?.data?.body ? (
        <div className="section-card">
          <h3><User size={18} /> About</h3>
          <p style={{ margin: 0, fontSize: '14px', lineHeight: '1.65', color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>
            {String(aboutSec.data.body)}
          </p>
        </div>
      ) : null}

      {services.length > 0 && (
        <div className="section-card">
          <h3><Handshake size={18} /> Services</h3>
          <div className="resource-grid">
            {services.map((item, idx) => (
              <div key={itemKey(item, idx)} className="resource-card">
                <div className="resource-name">{textFrom(item, ['name', 'title'])}</div>
                {text(item, 'category') && <div className="resource-desc">{text(item, 'category')}</div>}
                {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Affiliations (tenant/employer continuity) */}
      {affiliations.length > 0 && (
        <div className="section-card">
          <h3><Building2 size={18} /> Affiliations</h3>
          <div className="section-list">
            {affiliations.map((aff) => (
              <div key={aff.id} className="affiliation-item">
                <div className="item-title">{aff.tenantName}</div>
                {aff.role && <div className="item-subtitle">{aff.role}</div>}
                <div className="item-date">
                  <span className={`status-pill ${aff.status === 'ACTIVE' ? 'active' : 'historical'}`}>
                    {aff.status}
                  </span>
                  {aff.issuedAt && ` · Since ${new Date(aff.issuedAt).getFullYear()}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Professional Experience */}
      {experience.length > 0 && (
        <div className="section-card">
          <h3><Briefcase size={18} /> Professional Experience</h3>
          <div className="section-list">
            {experience.map((item, idx) => (
              <div key={itemKey(item, idx)} className="experience-item">
                <div className="item-title">{textFrom(item, ['title', 'roleTitle'])}</div>
                <div className="item-subtitle">{textFrom(item, ['company', 'orgName'])}</div>
                <div className="item-date">
                  {periodLabel(item.startDate, item.endDate, item.isCurrent)}
                  {text(item, 'location') && ` · ${text(item, 'location')}`}
                </div>
                {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                {stringList(item.skills).length > 0 && (
                  <div className="skills-grid" style={{ marginTop: '8px' }}>
                    {stringList(item.skills).slice(0, 5).map((s, si) => (
                      <span key={si} className="skill-chip" style={{ fontSize: '10px', padding: '3px 8px' }}>
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Education */}
      {education.length > 0 && (
        <div className="section-card">
          <h3><GraduationCap size={18} /> Education</h3>
          <div className="section-list">
            {education.map((item, idx) => (
              <div key={itemKey(item, idx)} className="education-item">
                <div className="item-title">{textFrom(item, ['school', 'schoolName'])}</div>
                <div className="item-subtitle">
                  {[text(item, 'degree'), text(item, 'fieldOfStudy') ? `in ${text(item, 'fieldOfStudy')}` : ''].filter(Boolean).join(' ')}
                </div>
                <div className="item-date">
                  {[textFrom(item, ['startYear', 'startDate']), textFrom(item, ['endYear', 'endDate'])].filter(Boolean).join(' - ')}
                </div>
                {text(item, 'grade') && <div className="item-desc">Grade: {text(item, 'grade')}</div>}
                {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Skills */}
      {skills.length > 0 && (
        <div className="section-card">
          <h3><Sparkles size={18} /> Skills</h3>
          <div className="skills-grid">
            {skills.map((item, idx) => (
              <div key={itemKey(item, idx)} className={`skill-chip ${text(item, 'verificationSource') === 'TASK_DERIVED' ? 'verified' : ''}`}>
                <BadgeCheck size={12} />
                <span>{textFrom(item, ['skillName', 'name'])}</span>
                {text(item, 'evidenceCount') && (
                  <span style={{ fontSize: '9px', opacity: 0.6 }}>·{text(item, 'evidenceCount')}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {itSkills.length > 0 && (
        <div className="section-card">
          <h3><CheckCircle2 size={18} /> IT Skills</h3>
          <div className="skills-grid">
            {itSkills.map((item, idx) => (
              <div key={itemKey(item, idx)} className="skill-chip verified">
                <span>{textFrom(item, ['skillName', 'name'])}</span>
                {text(item, 'version') && <span className="chip-muted">{text(item, 'version')}</span>}
                {text(item, 'proficiency') && <span className="chip-muted">{text(item, 'proficiency')?.replace(/_/g, ' ')}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Certifications */}
      {certifications.length > 0 && (
        <div className="section-card">
          <h3><BadgeCheck size={18} /> Certifications</h3>
          <div className="section-list">
            {certifications.map((item, idx) => (
              <div key={itemKey(item, idx)} className="cert-item">
                <div className="cert-icon"><Award size={14} /></div>
                <div>
                  <div className="item-title">{text(item, 'name')}</div>
                  {textFrom(item, ['issuingOrg', 'issuingOrganisation']) && <div className="item-subtitle">{textFrom(item, ['issuingOrg', 'issuingOrganisation'])}</div>}
                  <div className="item-date">
                    {formatDate(item.issueDate) && `Issued ${formatDate(item.issueDate)}`}
                    {formatDate(item.expiryDate) && ` · Expires ${formatDate(item.expiryDate)}`}
                    {item.doesNotExpire === true && ' · Does not expire'}
                  </div>
                  {text(item, 'credentialUrl') && (
                    <a href={text(item, 'credentialUrl') ?? '#'} target="_blank" rel="noreferrer" className="resource-link">
                      Show credential <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Projects */}
      {projects.length > 0 && (
        <div className="section-card">
          <h3><FolderKanban size={18} /> Projects</h3>
          <div className="section-list">
            {projects.map((item, idx) => (
              <div key={itemKey(item, idx)} className="project-item">
                <div className="item-title">
                  {textFrom(item, ['name', 'title'])}
                  {textFrom(item, ['projectUrl', 'url']) && (
                    <a href={textFrom(item, ['projectUrl', 'url']) ?? '#'} target="_blank" rel="noreferrer" style={{ marginLeft: '6px', color: '#00e1ff' }}>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
                {textFrom(item, ['clientName', 'associatedOrgName']) && (
                  <div className="item-subtitle">{[text(item, 'clientName'), text(item, 'associatedOrgName')].filter(Boolean).join(' · ')}</div>
                )}
                {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                <div className="item-date">
                  {periodLabel(item.startDate, item.endDate, item.isCurrent)}
                </div>
                {stringList(item.skills).length > 0 && (
                  <div className="skills-grid" style={{ marginTop: '8px' }}>
                    {stringList(item.skills).slice(0, 5).map((s, si) => (
                      <span key={si} className="skill-chip" style={{ fontSize: '10px', padding: '3px 8px' }}>{s}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Publications */}
      {publications.length > 0 && (
        <div className="section-card">
          <h3><Newspaper size={18} /> Publications</h3>
          <div className="section-list">
            {publications.map((item, idx) => (
              <div key={itemKey(item, idx)} className="cert-item">
                <div className="cert-icon"><FileText size={14} /></div>
                <div>
                  <div className="item-title">
                    {text(item, 'url') ? (
                      <a href={text(item, 'url') ?? '#'} target="_blank" rel="noreferrer" style={{ color: '#00e1ff' }}>{text(item, 'title')}</a>
                    ) : text(item, 'title')}
                  </div>
                  {text(item, 'publisher') && <div className="item-subtitle">{text(item, 'publisher')}</div>}
                  {formatDate(item.publishDate) && <div className="item-date">{formatDate(item.publishDate)}</div>}
                  {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                  {stringList(item.coAuthors).length > 0 && <div className="item-date">With {stringList(item.coAuthors).join(', ')}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {presentations.length > 0 && (
        <div className="section-card">
          <h3><FileText size={18} /> Presentations</h3>
          <div className="section-list">
            {presentations.map((item, idx) => (
              <div key={itemKey(item, idx)} className="cert-item">
                <div className="cert-icon"><FileText size={14} /></div>
                <div>
                  <div className="item-title">
                    {text(item, 'url') ? (
                      <a href={text(item, 'url') ?? '#'} target="_blank" rel="noreferrer" style={{ color: '#00e1ff' }}>{text(item, 'title')}</a>
                    ) : text(item, 'title')}
                  </div>
                  {text(item, 'presentedAt') && <div className="item-subtitle">{text(item, 'presentedAt')}</div>}
                  {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {patents.length > 0 && (
        <div className="section-card">
          <h3><ShieldCheck size={18} /> Patents</h3>
          <div className="section-list">
            {patents.map((item, idx) => (
              <div key={itemKey(item, idx)} className="cert-item">
                <div className="cert-icon honor"><ShieldCheck size={14} /></div>
                <div>
                  <div className="item-title">{text(item, 'title')}</div>
                  <div className="item-subtitle">
                    {[text(item, 'patentNumber'), text(item, 'status')?.replace(/_/g, ' ')].filter(Boolean).join(' · ')}
                  </div>
                  <div className="item-date">
                    {[formatDate(item.filedDate) && `Filed ${formatDate(item.filedDate)}`, formatDate(item.grantedDate) && `Granted ${formatDate(item.grantedDate)}`].filter(Boolean).join(' · ')}
                  </div>
                  {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                  {stringList(item.inventors).length > 0 && <div className="item-date">Inventors: {stringList(item.inventors).join(', ')}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Volunteering */}
      {volunteering.length > 0 && (
        <div className="section-card">
          <h3><Handshake size={18} /> Volunteering</h3>
          <div className="section-list">
            {volunteering.map((item, idx) => (
              <div key={itemKey(item, idx)} className="experience-item">
                <div className="item-title">{text(item, 'role')}</div>
                <div className="item-subtitle">{textFrom(item, ['organization', 'organisation'])}</div>
                {text(item, 'cause') && <div className="item-date">{text(item, 'cause')}</div>}
                <div className="item-date">
                  {periodLabel(item.startDate, item.endDate, item.isCurrent)}
                </div>
                {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Honors & Awards */}
      {honors.length > 0 && (
        <div className="section-card">
          <h3><Award size={18} /> Honors &amp; Awards</h3>
          <div className="section-list">
            {honors.map((item, idx) => (
              <div key={itemKey(item, idx)} className="cert-item">
                <div className="cert-icon honor"><Award size={14} /></div>
                <div>
                  <div className="item-title">{text(item, 'title')}</div>
                  {text(item, 'issuedBy') && <div className="item-subtitle">{text(item, 'issuedBy')}</div>}
                  {formatDate(item.issueDate) && <div className="item-date">{formatDate(item.issueDate)}</div>}
                  {text(item, 'description') && <div className="item-desc">{text(item, 'description')}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Languages */}
      {languages.length > 0 && (
        <div className="section-card">
          <h3><Globe size={18} /> Languages</h3>
          <div className="languages-grid">
            {languages.map((item, idx) => (
              <div key={itemKey(item, idx)} className="language-card">
                <div className="item-title" style={{ fontSize: '13px' }}>{text(item, 'language')}</div>
                <div className="item-subtitle" style={{ fontSize: '11px' }}>
                  {text(item, 'proficiency')?.replace(/_/g, ' ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div className="section-card">
          <h3><Star size={18} /> Recommendations</h3>
          <div className="section-list">
            {recommendations.map((item, idx) => (
              <div key={itemKey(item, idx)} className="recommendation-item">
                <div className="rec-header">
                  <div className="rec-avatar">
                    {(textFrom(item, ['giverName', 'recommenderName']) ?? '?')[0].toUpperCase()}
                  </div>
                  <div>
                    <div className="item-title">{textFrom(item, ['giverName', 'recommenderName'])}</div>
                    <div className="item-subtitle">{textFrom(item, ['giverTitle', 'recommenderTitle'])}</div>
                    {formatDate(item.date) && <div className="item-date">{formatDate(item.date)}</div>}
                  </div>
                </div>
                {textFrom(item, ['body', 'recommendationText']) && (
                  <blockquote className="rec-quote">
                    {textFrom(item, ['body', 'recommendationText'])}
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {workSamples.length > 0 && (
        <div className="section-card">
          <h3><FileText size={18} /> Work Samples</h3>
          <div className="resource-grid">
            {workSamples.map((item, idx) => (
              <div key={itemKey(item, idx)} className="resource-card">
                <div className="resource-name">{text(item, 'title')}</div>
                {text(item, 'description') && <div className="resource-desc">{text(item, 'description')}</div>}
                {text(item, 'url') && (
                  <a href={text(item, 'url') ?? '#'} target="_blank" rel="noreferrer" className="resource-link">
                    Open sample <ExternalLink size={10} />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {onlineProfiles.length > 0 && (
        <div className="section-card">
          <h3><Globe size={18} /> Online Profiles</h3>
          <div className="resource-grid">
            {onlineProfiles.map((item, idx) => (
              <div key={itemKey(item, idx)} className="resource-card compact-resource">
                <div className="resource-name">{textFrom(item, ['profileName', 'platform'])}</div>
                {text(item, 'platform') && <div className="resource-desc">{text(item, 'platform')}</div>}
                {text(item, 'url') && (
                  <a href={text(item, 'url') ?? '#'} target="_blank" rel="noreferrer" className="resource-link">
                    Visit profile <ExternalLink size={10} />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}

// Sub-Component: Agent Persona Passport Rendering
