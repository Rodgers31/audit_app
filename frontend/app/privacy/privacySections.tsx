import type { ReactNode } from 'react';
import Link from 'next/link';

export function PendingFact({ children }: { children: ReactNode }) {
  return <span className='rounded-sm bg-signal-caution/10 px-1 font-semibold text-signal-caution underline decoration-dotted underline-offset-2'>[{children}]</span>;
}

export const privacyShortVersion = (
  <ul>
    <li>You can read AuditGava without creating an account or filling in a form.</li>
    <li>If you subscribe, we keep your email address. <PendingFact>Send the digest only after confirmation.</PendingFact></li>
    <li>If you create an account, we keep your email, an optional name, your watchlist and your alerts.</li>
    <li>No advertising, no tracking cookies, no selling or renting of data.</li>
    <li>You can ask to see, correct, download or delete your data. For questions, contact <PendingFact>privacy@domain</PendingFact>.</li>
  </ul>
);

export const privacySections = [
  {
    id: 'privacy-who-we-are',
    title: 'Who we are',
    body: (
      <p>
        AuditGava is run by <PendingFact>full name or registered organisation</PendingFact>,{' '}
        <PendingFact>postal address</PendingFact>, Kenya. We decide how your personal data is used, so we are the
        “data controller” under Kenya’s Data Protection Act, 2019.{' '}
        <PendingFact>Registered with the Office of the Data Protection Commissioner, certificate number …,
          or confirm the exemption under the Registration Regulations 2021 and explain why it applies.</PendingFact>{' '}
        Our contact for privacy questions is <PendingFact>name or role</PendingFact>, <PendingFact>privacy@domain</PendingFact>.
      </p>
    ),
  },
  {
    id: 'privacy-collection',
    title: 'What we collect, and why',
    body: (
      <>
        <p>
          <strong>When you read the site.</strong> You can read without an account or filling in a form.
          Our hosting providers record technical logs to keep the site running and secure.{' '}
          <PendingFact>Verify each provider’s log fields, including IP address, browser type, page and time.</PendingFact>{' '}
          We use Vercel Web Analytics and Speed Insights to measure page visits and performance without analytics cookies.
          Your browser stores your theme and language preferences on your device.
        </p>
        <p>
          <strong>When you subscribe to the email digest.</strong> We keep your email address and the date you subscribed.{' '}
          <PendingFact>Once the confirmation process is in place, record the confirmation date and wording you agreed to,
            and use the confirmed address to send the digest and related service messages.</PendingFact>{' '}
          Giving your email is voluntary. We need it to send you subscription emails.
        </p>
        <p>
          <strong>When you create an account.</strong> We store your email address, a password stored in scrambled,
          “hashed” form by our authentication provider, an optional display name, the items on your watchlist and
          the alerts we generate for them. Login cookies keep you signed in. Giving this information is voluntary.
          We need an email address and password to create an account.
        </p>
        <p>
          <strong>When you contact us or send a correction.</strong> We use the name, email and message you give us
          to answer you. <PendingFact>Once the corrections and right-of-reply process is in place, confirm how
            messages and records of changes are recorded and published.</PendingFact>
        </p>
        <p>
          <strong>Information about officials in published records.</strong> Audit reports and budget documents sometimes
          name public officers or bodies. We republish what the official document states for public-interest reporting.{' '}
          <PendingFact>Confirm the Media Council of Kenya Code of Conduct or other adopted editorial code.</PendingFact>{' '}
          <PendingFact>Confirm how anyone named can ask for a correction or reply under section 4 of the Terms.</PendingFact>
        </p>
      </>
    ),
  },
  {
    id: 'privacy-legal-basis',
    title: 'Our legal basis',
    body: (
      <>
        <p><PendingFact>Confirm these lawful bases for each purpose with a Kenyan advocate.</PendingFact></p>
        <ul>
          <li><PendingFact>Email digest. Your consent, which you can withdraw at any time. Verify with the confirmation process.</PendingFact></li>
          <li>Account. Providing the service you asked for (contract).</li>
          <li>Logs, security and cookieless analytics. Our legitimate interest in running a secure, working site.</li>
          <li>Published records. Public-interest journalism, statistics and research.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'privacy-service-providers',
    title: 'Who else handles your data',
    body: (
      <>
        <p>We don’t sell, rent or trade personal data, and we don’t use it for advertising. These services help operate AuditGava.</p>
        <ul>
          <li>Supabase for database and account login</li>
          <li>Vercel for website hosting and cookieless analytics</li>
          <li>Render for hosting our data service</li>
          <li><PendingFact>Google (Gmail) or the confirmed production email provider</PendingFact> for sending and receiving email</li>
        </ul>
        <p><PendingFact>Confirm provider roles and contracts, including any private media storage and recovery services.</PendingFact></p>
        <p>
          AuditGava administrators who need to run the service can see account and subscriber email addresses.
          We may disclose data if the law requires it, and will tell you unless the law prevents us.
        </p>
        <p>
          <strong>Administrators’ social media accounts.</strong> When an AuditGava administrator connects a Facebook
          Page, Instagram, Threads or TikTok account to publish our posts, we store that account’s identifiers,
          permissions and encrypted access tokens. Those platforms also process data under their own policies.
          Instructions for removing this data are at <PendingFact>verified URL</PendingFact>.
        </p>
      </>
    ),
  },
  {
    id: 'privacy-international-storage',
    title: 'Data stored outside Kenya',
    body: (
      <p>
        Our providers store data in <PendingFact>confirmed provider regions</PendingFact>.{' '}
        <PendingFact>Confirm encryption, contracts and other safeguards for transfers outside Kenya under sections 48
          and 49 of the Data Protection Act.</PendingFact>
      </p>
    ),
  },
  {
    id: 'privacy-retention',
    title: 'How long we keep it',
    body: (
      <ul>
        <li>
          <strong>Subscriber emails.</strong> Unsubscribing marks the subscription as unsubscribed.{' '}
          <PendingFact>Confirm when the address is deleted and which unsubscribe records are retained.</PendingFact>
        </li>
        <li>
          <strong>Accounts.</strong> Use your Account page to request deletion of your live account.
          Backup copies can remain. <PendingFact>Confirm retention for backup copies and any other retained records.</PendingFact>
        </li>
        <li>
          <strong>Correction and reply records.</strong> <PendingFact>Confirm the retention period after the corrections
            and reply process is in place.</PendingFact>
        </li>
        <li>
          <strong>Server logs.</strong> <PendingFact>Confirm the retention period for each hosting provider.</PendingFact>
        </li>
      </ul>
    ),
  },
  {
    id: 'privacy-your-rights',
    title: 'Your rights',
    body: (
      <>
        <p>Under the Data Protection Act you can:</p>
        <ul>
          <li>Be told how your data is used.</li>
          <li>Get a copy of your data.</li>
          <li>Ask for wrong or misleading data to be corrected or deleted.</li>
          <li>Object to or ask us to restrict how we use your data.</li>
          <li>Receive your data in a machine-readable file and take it elsewhere.</li>
          <li>Withdraw consent, for example by unsubscribing.</li>
        </ul>
        <p>
          You can use the unsubscribe link in subscription emails or delete your account from your Account page.{' '}
          <PendingFact>Confirm the scope and availability of “Download my data” on the Account page.</PendingFact>{' '}
          For other requests, email <PendingFact>privacy@domain</PendingFact>. We may need to confirm it’s you.
        </p>
        <p>
          Kenya’s Data Protection (General) Regulations provide seven days to comply with an access request.{' '}
          <PendingFact>Confirm the process for access requests and the applicable timelines for other types of requests.</PendingFact>
        </p>
        <p>
          If you’re unhappy with how we’ve handled your data, you can complain to the{' '}
          <a className='audit-receipt' href='https://www.odpc.go.ke/file-a-complaint/'>
            Office of the Data Protection Commissioner
          </a>. We’d appreciate the chance to fix it first.
        </p>
      </>
    ),
  },
  {
    id: 'privacy-security',
    title: 'Security',
    body: (
      <>
        <p>
          We use HTTPS for your connection to the site. Our authentication provider stores passwords in hashed
          form. <PendingFact>Confirm encryption at rest and the safeguards used by our service providers.</PendingFact>
        </p>
        <p>
          If a breach puts your data at real risk of harm, the Data Protection Act requires us to notify the Data
          Commissioner without delay and within 72 hours of becoming aware of it. The Act also sets out when
          we must tell you in writing. <PendingFact>Confirm our process for breach notices.</PendingFact>
        </p>
      </>
    ),
  },
  {
    id: 'privacy-children',
    title: 'Children',
    body: (
      <p>
        Anyone can read AuditGava. <PendingFact>Confirm the policy for under-18s using accounts or the email
          digest, including age verification and parent or guardian consent.</PendingFact>{' '}
        If you believe a child has given us data without permission, contact <PendingFact>privacy@domain</PendingFact>.
      </p>
    ),
  },
  {
    id: 'privacy-browser-storage',
    title: 'Cookies and similar storage',
    body: (
      <>
        <p>
          We use login cookies to keep you signed in. Your browser remembers your theme, language choices and
          Constitution reading view. It keeps a short session navigation history in your tab so Back links can
          return you to where you were. We use no advertising, tracking or analytics cookies.
        </p>
        <p>
          If the{' '}
          <Link href='/counties' className='audit-receipt'>
            County Explorer
          </Link>{' '}
          offers &ldquo;Your county&rdquo; and your browser allows site storage, your browser
          remembers the last county page that loaded successfully so you can return to it. This
          preference stays in that browser on your device. To remove it, clear AuditGava&rsquo;s
          site data in your browser settings.
        </p>
        <p>
          When you complete Daily 3 and site storage is available, your browser keeps the latest quiz date and score
          on your device. Clear AuditGava’s site data in your browser settings to remove it.
        </p>
        <p>
          When you save a Constitution article, your browser stores its article number on your device.
          Remove it from your saved articles in the reader or clear AuditGava’s site data in your browser settings.
        </p>
      </>
    ),
  },
  {
    id: 'privacy-changes',
    title: 'Changes to this policy',
    body: (
      <p>
        We will post changes here with a new effective date and keep earlier versions available.{' '}
        <PendingFact>Confirm how we will tell subscribers and account holders about significant changes.</PendingFact>{' '}
        If a change needs your consent, we will ask for it.
      </p>
    ),
  },
  {
    id: 'privacy-contact',
    title: 'Contact',
    body: <p><PendingFact>privacy@domain</PendingFact> · <PendingFact>postal address</PendingFact></p>,
  },
] as const;
