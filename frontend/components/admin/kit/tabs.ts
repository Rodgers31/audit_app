/** The five menu items and the tabs under each. */
export type Section = 'today' | 'data' | 'posts' | 'readers' | 'settings';

export const MENU: readonly { section: Section; label: string; href: string }[] = [
  { section: 'today', label: 'Today', href: '/admin' },
  { section: 'data', label: 'Data', href: '/admin/data' },
  { section: 'posts', label: 'Posts', href: '/admin/posts' },
  { section: 'readers', label: 'Readers', href: '/admin/readers' },
  { section: 'settings', label: 'Settings', href: '/admin/settings' },
];

export interface AdminTab {
  label: string;
  href: string;
  /** The gold count beside the word: what waits behind this tab */
  waits?: 'posts_to_check' | 'findings_held_back' | 'new_reports';
}

export const TABS: Record<Exclude<Section, 'today'>, readonly AdminTab[]> = {
  data: [
    { label: 'Sources', href: '/admin/data' },
    { label: 'New reports', href: '/admin/data/new-reports', waits: 'new_reports' },
    { label: 'Needs a look', href: '/admin/data/needs-a-look', waits: 'findings_held_back' },
  ],
  posts: [
    { label: 'To check', href: '/admin/posts', waits: 'posts_to_check' },
    { label: 'Scheduled', href: '/admin/posts/scheduled' },
    { label: 'Posted', href: '/admin/posts/posted' },
    { label: 'Pictures', href: '/admin/posts/pictures' },
  ],
  readers: [
    { label: 'Mistakes', href: '/admin/readers' },
    { label: 'Newsletter', href: '/admin/readers/newsletter' },
  ],
  settings: [
    { label: 'Posting', href: '/admin/settings' },
    { label: 'Automatic drafts', href: '/admin/settings/drafts' },
    { label: 'Alerts', href: '/admin/settings/alerts' },
    { label: 'People', href: '/admin/settings/people' },
    { label: 'Privacy', href: '/admin/settings/privacy' },
    { label: 'History', href: '/admin/settings/history' },
  ],
};
