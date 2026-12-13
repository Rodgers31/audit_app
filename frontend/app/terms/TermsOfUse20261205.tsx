import PublishedPolicy from './PublishedPolicy';
import ReuseTerms from './ReuseTerms';
import { march2026Sections } from './TermsOfUse20260301';

const sections = march2026Sections.map(section =>
  section.id === 'intellectual-property' ? { ...section, body: <ReuseTerms /> } : section
);

export default function TermsOfUse20261205({ archived = false }: { archived?: boolean }) {
  return (
    <PublishedPolicy
      title='Terms of Use'
      subtitle='The rules of the road for using AuditGava'
      updated={{ iso: '2026-12-05', label: 'December 5, 2026' }}
      archived={archived}
      archive={archived
        ? { href: '/terms/2026-12-05', dateLabel: '5 December 2026', currentHref: '/terms' }
        : { href: '/terms/2026-03-01', dateLabel: '1 March 2026', currentHref: '/terms' }}
      summary={[
        'AuditGava shares public financial data from official Kenyan sources.',
        'Always verify critical data against original government publications.',
        'AuditGava’s code uses the MIT License. Its original text and charts use CC BY 4.0.',
        'These terms are governed by the laws of the Republic of Kenya.',
        'Contact auditgava@gmail.com about account deletion.',
      ]}
      sections={sections}
      related={{ href: '/privacy', label: 'Privacy Policy' }}
    />
  );
}
