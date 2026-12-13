import Link from 'next/link';
import PublishedPolicy, { type PolicySection } from '../terms/PublishedPolicy';

const summary = [
  'Newsletter sign-up asks for your email address.',
  'We do not sell, rent, or trade personal information.',
  'We do not use advertising or cross-site tracking cookies.',
  'Contact auditgava@gmail.com about account deletion.',
  'You can request a copy of your personal data.',
];

const sections = (includesSentryDisclosure: boolean): readonly PolicySection[] => [
  {
    id: 'overview',
    label: 'Overview',
    body: (
      <>
        <p>
          AuditGava (&quot;we&quot;, &quot;us&quot;, &quot;the platform&quot;) is a civic technology
          project that makes Kenya&apos;s public financial data accessible. We are committed to
          treating your personal information with the same transparency we demand from government.
        </p>
        <p>
          This policy explains what data we collect, why, and how we protect it. If anything is
          unclear, email us at{' '}
          <a href='mailto:auditgava@gmail.com' className='text-neutral-text underline underline-offset-2'>
            auditgava@gmail.com
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: 'information-we-collect',
    label: '1. Information We Collect',
    body: (
      <>
        <div className='bg-white dark:bg-surface-base rounded-xl p-5 border border-neutral-border shadow-surface space-y-4'>
          <div>
            <h4 className='font-semibold text-neutral-text mb-1'>
              Newsletter Subscription
            </h4>
            <p>
              When you subscribe to our newsletter, we collect your <strong>email address</strong>{' '}
              only. We do not require your name, phone number, or any other personal information.
            </p>
          </div>
          <div>
            <h4 className='font-semibold text-neutral-text mb-1'>
              Account Registration (Optional)
            </h4>
            <p>
              If you create an account to use watchlist and alert features, we store your{' '}
              <strong>email address</strong> and a securely hashed password. We never store
              passwords in plain text.
            </p>
          </div>
          <div>
            <h4 className='font-semibold text-neutral-text mb-1'>
              Connected Social Accounts (Administrators)
            </h4>
            <p>
              When an authorised administrator connects a Facebook Page or Instagram account, we
              store the selected account identifiers, profile metadata, granted permissions,
              connection status, and encrypted authorisation credentials. We use these records to
              manage the connection and support separately approved publishing. Connecting an
              account does not itself publish content.
            </p>
          </div>
          <div>
            <h4 className='font-semibold text-neutral-text mb-1'>Usage Analytics</h4>
            <p>
              We use <strong>Vercel Analytics</strong> and <strong>Vercel Speed Insights</strong> to
              understand how visitors use the platform (page views, load times). These tools collect{' '}
              <strong>anonymised, aggregate data</strong> — no cookies, no personal identifiers, no
              cross-site tracking.
            </p>
          </div>
          <div>
            <h4 className='font-semibold text-neutral-text mb-1'>What We Do Not Collect</h4>
            <ul className='list-disc list-inside space-y-1'>
              <li>We do not use advertising cookies or trackers</li>
              <li>We do not collect financial or payment information</li>
              <li>We do not collect location data beyond country-level (from IP)</li>
              <li>We do not access your contacts, camera, or microphone</li>
            </ul>
          </div>
        </div>
      </>
    ),
  },
  {
    id: 'how-we-use-your-information',
    label: '2. How We Use Your Information',
    body: (
      <>
        <ul className='list-disc list-inside space-y-2'>
          <li>
            <strong>Newsletter emails:</strong> To send weekly digests about new audit reports,
            budget updates, and economic indicators. We never share your email with third parties.
          </li>
          <li>
            <strong>Account features:</strong> To power your personal watchlist and data alerts.
          </li>
          <li>
            <strong>Analytics:</strong> To improve the platform — for example, understanding which
            county pages are most visited so we prioritise data quality there.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'where-your-data-is-stored',
    label: '3. Where Your Data Is Stored',
    body: (
      <>
        <p>
          Your data is stored securely in a PostgreSQL database with encryption at rest and in
          transit. Our infrastructure is hosted on industry-standard cloud platforms with data
          centres in secure, audited facilities.
        </p>
        <p>
          Database access is restricted via Row Level Security (RLS) policies. No one — including
          our team — can access your account data without proper authentication.
        </p>
        <p>
          Private database recovery copies can include account and connected-account records.
          Disconnecting an account does not erase those copies. Recovery and retention must be
          handled separately from the live account records; a successful database restore is not
          evidence that every retained copy or deletion request has been resolved.
        </p>
      </>
    ),
  },
  {
    id: 'data-sharing',
    label: '4. Data Sharing',
    body: (
      <>
        <p>
          <strong>We do not sell, rent, or trade your personal information.</strong> Period.
        </p>
        <p>
          We may share anonymised, aggregate statistics (e.g., &quot;10,000 people visited the
          Nairobi County page this month&quot;) in public reports about platform usage. These
          statistics never identify individuals.
        </p>
        <p>
          We use hosting, database, and private media-storage providers to operate the platform.
          {includesSentryDisclosure && <>
            {' '}We use Sentry to receive technical error reports, such as the app version and the code
            location of a failure. We configure those reports to exclude account details, credentials,
            and request bodies.
          </>}
          {' '}
          Connected Facebook and Instagram accounts also involve processing by Meta under its own
          policies. Provider-held records and copies must be considered separately from records
          in our application; removing a local connection does not confirm their deletion.
        </p>
      </>
    ),
  },
  {
    id: 'your-rights',
    label: '5. Your Rights',
    body: (
      <>
        <div className='rounded-xl border border-gov-sage/10 bg-gov-sage/5 p-5 text-neutral-text'>
          <p className='mb-3'>You have the right to:</p>
          <ul className='list-disc list-inside space-y-2'>
            <li>
              <strong>Unsubscribe</strong> from the newsletter at any time using the link in every
              email, or via our{' '}
              <Link href='/newsletter/unsubscribe' className='underline underline-offset-2'>
                unsubscribe page
              </Link>
              .
            </li>
            <li>
              <strong>Request deletion of your account and associated data</strong> by contacting us
              at{' '}
              <a href='mailto:auditgava@gmail.com' className='underline underline-offset-2'>
                auditgava@gmail.com
              </a>
              .
            </li>
            <li>
              <strong>Request a copy</strong> of any personal data we hold about you.
            </li>
            <li>
              <strong>Correct</strong> any inaccurate information.
            </li>
          </ul>
          <p className='mt-3'>
            For connected Facebook or Instagram data, you can use the same contact address to
            request removal. Disconnecting an account blocks its local connection. Requests to
            deauthorise an app or delete data are tracked separately; neither a disconnection nor
            an acknowledgement confirms that credential history, media, audit records, backups,
            or provider-held copies have all been erased. These categories require a separate
            review. We do not treat a pending request or a completed partial erasure as
            confirmation that the whole request is complete.
          </p>
          <p className='mt-3'>We will respond to any data request within 14 days.</p>
        </div>
      </>
    ),
  },
  {
    id: 'cookies',
    label: '6. Cookies',
    body: (
      <>
        <p>
          We use <strong>essential cookies only</strong> — specifically for authentication sessions
          (if you create an account). We do not use advertising, marketing, or cross-site tracking
          cookies.
        </p>
        <p>
          If the{' '}
          <Link href='/counties' className='text-neutral-text underline underline-offset-2'>
            County Explorer
          </Link>{' '}
          offers &ldquo;Your county&rdquo; and your browser allows site storage, your browser
          remembers the last county page that loaded successfully so you can return to it. This
          preference stays in that browser on your device. To remove it, clear AuditGava&rsquo;s
          site data in your browser settings.
        </p>
      </>
    ),
  },
  {
    id: 'childrens-privacy',
    label: "7. Children's Privacy",
    body: (
      <>
        <p>
          AuditGava is a public information platform suitable for all ages. We do not knowingly
          collect personal information from children under 13. If you believe a child has provided
          us with personal data, please contact us and we will delete it promptly.
        </p>
      </>
    ),
  },
  {
    id: 'changes',
    label: '8. Changes to This Policy',
    body: (
      <>
        <p>
          We may update this policy from time to time. Material changes will be announced via our
          newsletter and posted on this page with an updated date. Continued use of the platform
          after changes constitutes acceptance.
        </p>
      </>
    ),
  },
  {
    id: 'contact',
    label: '9. Contact Us',
    body: (
      <>
        <p>
          Questions about this policy? Email{' '}
          <a
            href='mailto:auditgava@gmail.com'
            className='text-gov-sage hover:underline font-medium'>
            auditgava@gmail.com
          </a>
        </p>
      </>
    ),
  },
];

export default function PrivacyPolicy20261022({ edition }: { edition?: 'original' | 'sentry-disclosure' }) {
  return (
    <PublishedPolicy
      title='Privacy Policy'
      subtitle='How we handle your data — plainly and honestly'
      updated={{ iso: '2026-10-22', label: 'October 22, 2026' }}
      archive={{ href: '/privacy/2026-10-22', dateLabel: '22 October 2026', currentHref: '/privacy',
        note: edition === 'sentry-disclosure' ? 'This copy includes the Sentry disclosure added after 22 October 2026.' : undefined }}
      archived={edition !== undefined}
      summary={summary}
      sections={sections(edition !== 'original')}
      related={{ href: '/terms', label: 'Terms of Use' }}
    />
  );
}
