import { Placeholder } from '../terms/termsSections';

// Preserve the approved #l-privacy wording and unresolved facts for review.

export const privacyShortVersion = (
  <ul>
    <li>You can read everything on AuditGava without giving us any personal information.</li>
    <li>If you subscribe, we keep your email address and send email only after you confirm.</li>
    <li>If you create an account, we keep your email, an optional name, your watchlist and your alerts.</li>
    <li>No advertising, no tracking cookies, no selling or renting of data.</li>
    <li>You can see, correct, download or delete your data. Questions: <Placeholder>[privacy@domain]</Placeholder>.</li>
  </ul>
);

export const privacySections = [
  {
    id: 'who-we-are',
    title: 'Who we are',
    body: (
      <>
        <p>AuditGava is run by <Placeholder>[full name or registered organisation]</Placeholder>, <Placeholder>[postal address]</Placeholder>, Kenya. We decide how your personal data is used, so we are the “data controller” under Kenya’s Data Protection Act, 2019. <Placeholder>[Registered with the Office of the Data Protection Commissioner, certificate no. …, or: exempt from registration under the Registration Regulations 2021 because …]</Placeholder>. Our contact for privacy questions is <Placeholder>[name or role]</Placeholder>, <Placeholder>[privacy@domain]</Placeholder>.</p>
      </>
    ),
  },
  {
    id: 'what-we-collect',
    title: 'What we collect, and why',
    body: (
      <>
        <p><b>When you just read the site:</b> no account, no form, nothing you type. Our hosting providers automatically record technical logs (IP address, browser type, the page requested and the time) to keep the site running and secure. We use Vercel Web Analytics and Speed Insights, which count page visits and loading speed without cookies and without identifying you. Your browser stores your theme and language choice on your device only.</p>
        <p><b>When you subscribe to the email digest:</b> your email address, the date you subscribed and confirmed, and the wording you agreed to. We use it only to send the digest and related service messages. Giving it is voluntary; without it we can’t send you the digest.</p>
        <p><b>When you create an account:</b> your email address, a password (stored only in scrambled, “hashed” form by our authentication provider), an optional display name, the counties and topics on your watchlist, and the alerts we generate for them. A login cookie keeps you signed in. Giving this is voluntary; without an email and password we can’t create an account.</p>
        <p><b>When you contact us or send a correction:</b> your name, email and what you send us, to answer you and, for corrections and replies, to keep a record of what we changed.</p>
        <p><b>Information about officials in published records:</b> audit reports and budget documents sometimes name public officers or bodies. We republish only what the official document states, for public-interest reporting, and we follow <Placeholder>[the Media Council of Kenya Code of Conduct]</Placeholder> when doing so. Anyone named can ask for a correction or reply (Terms, section 4).</p>
      </>
    ),
  },
  {
    id: 'legal-basis',
    title: 'Our legal basis',
    body: (
      <>
        <ul>
          <li>Email digest: your consent, which you can withdraw at any time.</li>
          <li>Account: to provide the service you asked for (contract).</li>
          <li>Logs, security and cookieless analytics: our legitimate interest in running a secure, working site.</li>
          <li>Published records: public-interest journalism, statistics and research.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'service-providers',
    title: 'Who else handles your data',
    body: (
      <>
        <p>We don’t sell, rent or trade personal data, and we don’t use it for advertising. We use these service providers, who process it only on our instructions:</p>
        <ul>
          <li>Supabase: database and account login</li>
          <li>Vercel: website hosting and cookieless analytics</li>
          <li>Render: hosting of our data service</li>
          <li><Placeholder>[Google (Gmail) or your email provider]</Placeholder>: sending and receiving email</li>
        </ul>
        <p>A small number of AuditGava administrators can see account and subscriber email addresses in order to run the service. We may disclose data if the law requires it, and will tell you unless the law prevents us.</p>
        <p><b>Administrators’ social media accounts:</b> when an AuditGava administrator connects a Facebook Page, Instagram, Threads or TikTok account to publish our posts, we store that account’s identifiers, permissions and encrypted access tokens. Those platforms also process data under their own policies. Instructions for removing this data are at <Placeholder>[URL]</Placeholder>.</p>
      </>
    ),
  },
  {
    id: 'transfers',
    title: 'Data stored outside Kenya',
    body: (
      <>
        <p>Our providers store data in <Placeholder>[regions, e.g. the European Union and the United States]</Placeholder>. We use providers that encrypt data in transit and at rest and that commit by contract to protect it, and we transfer data abroad only under the conditions in sections 48 and 49 of the Data Protection Act.</p>
      </>
    ),
  },
  {
    id: 'retention',
    title: 'How long we keep it',
    body: (
      <>
        <ul>
          <li>Subscriber emails: until you unsubscribe, then deleted within <Placeholder>[30]</Placeholder> days, keeping only a record that the address unsubscribed so we don’t email it again.</li>
          <li>Accounts: until you delete your account. Deletion is immediate in our live database; backup copies are overwritten within <Placeholder>[30]</Placeholder> days.</li>
          <li>Correction and reply records: for as long as the related page is published, plus <Placeholder>[2]</Placeholder> years.</li>
          <li>Server logs: as long as our hosting providers keep them, typically <Placeholder>[30]</Placeholder> days or less.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'your-rights',
    title: 'Your rights',
    body: (
      <>
        <p>Under the Data Protection Act you can:</p>
        <ul>
          <li>be told how your data is used (this policy);</li>
          <li>get a copy of your data, which we provide within 7 days;</li>
          <li>have wrong or misleading data corrected or deleted;</li>
          <li>object to or ask us to restrict how we use your data;</li>
          <li>receive your data in a machine-readable file and take it elsewhere;</li>
          <li>withdraw consent at any time, for example by unsubscribing.</li>
        </ul>
        <p>You can do most of this yourself: unsubscribe from any email, edit or delete your account, or use “Download my data” on your Account page. Otherwise email <Placeholder>[privacy@domain]</Placeholder>. We may need to confirm it’s you. We respond within 7 days to requests for a copy of your data and within 14 days to other requests.</p>
        <p>If you’re unhappy with how we’ve handled your data, you can complain to the Office of the Data Protection Commissioner (odpc.go.ke). We’d appreciate the chance to fix it first.</p>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security',
    body: (
      <>
        <p>Data is encrypted in transit (HTTPS) and at rest. Access to the database is limited to the people and services that need it. Passwords are never stored in readable form. If a breach puts your data at real risk, we will tell the Data Commissioner within 72 hours and tell you in writing as soon as reasonably practicable.</p>
      </>
    ),
  },
  {
    id: 'children',
    title: 'Children',
    body: (
      <>
        <p>Anyone can read AuditGava. Accounts and the email digest are for people aged 18 or over, or under-18s with a parent’s or guardian’s permission. If you believe a child has given us data without permission, contact us and we will delete it.</p>
      </>
    ),
  },
  {
    id: 'cookies',
    title: 'Cookies and similar storage',
    body: (
      <>
        <p>We use only a login cookie for signed-in users, plus browser storage for your theme and language. We use no advertising, tracking or analytics cookies, so we don’t show a cookie banner.</p>
      </>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: (
      <>
        <p>We will post changes here with a new effective date, keep earlier versions available, and email subscribers and account holders about significant changes. If a change needs your consent, we will ask for it.</p>
      </>
    ),
  },
  {
    id: 'contact',
    title: 'Contact',
    body: (
      <>
        <p><Placeholder>[privacy@domain]</Placeholder> · <Placeholder>[postal address]</Placeholder></p>
      </>
    ),
  },
];
