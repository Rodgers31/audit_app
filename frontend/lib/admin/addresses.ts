import type { Section } from '@/components/admin/kit/tabs';

/**
 * Every admin address, its title and where it sits. The page and the shape shown
 * while it loads both read it here, so the title and the tabs never move.
 */
export interface AdminAddress {
  /** `[name]` stands for one part that changes */
  path: string;
  section: Section;
  /** `null` when the title is only known once the page has its data */
  title: string | null;
  line?: string;
  /** Shows the section's tabs */
  tabs?: boolean;
  crumbs?: readonly { label: string; href: string }[];
}

const DATA = [{ label: 'Data', href: '/admin/data' }];
const NEW_REPORTS = [...DATA, { label: 'New reports', href: '/admin/data/new-reports' }];
const POSTS = [{ label: 'Posts', href: '/admin/posts' }];
const READERS = [{ label: 'Readers', href: '/admin/readers' }];

/** Keeps room for a line that comes with the data, so nothing moves: blank, one line at 1280 and two on a phone. */
const LINE_TO_COME = Array(4).fill('\u00a0'.repeat(30)).join(' ');

export const ADDRESSES = [
  { path: '/admin', section: 'today', title: null, line: LINE_TO_COME },
  { path: '/admin/health', section: 'today', title: 'Is the site OK?', line: LINE_TO_COME, crumbs: [{ label: 'Today', href: '/admin' }] },

  { path: '/admin/data', section: 'data', title: 'Data', tabs: true, line: 'All our sources, read every night. This is what loaded and what didn’t.' },
  { path: '/admin/data/needs-a-look', section: 'data', title: 'Needs a look', tabs: true },
  { path: '/admin/data/new-reports', section: 'data', title: 'New reports', tabs: true, line: 'We read each one as soon as it comes out. Readers see it when you say so.' },
  { path: '/admin/data/new-reports/[report]', section: 'data', title: null, line: LINE_TO_COME, crumbs: NEW_REPORTS },
  { path: '/admin/data/new-reports/[report]/counties', section: 'data', title: 'All 47 counties, old and new', line: LINE_TO_COME, crumbs: NEW_REPORTS },
  { path: '/admin/data/sources/[source]', section: 'data', title: null, crumbs: DATA },
  { path: '/admin/data/nights/[night]', section: 'data', title: null, crumbs: DATA },
  { path: '/admin/data/run/[source]', section: 'data', title: null, crumbs: DATA },

  { path: '/admin/posts', section: 'posts', title: 'Posts', tabs: true, line: 'You approve every post. Nothing goes out without you.' },
  { path: '/admin/posts/new', section: 'posts', title: 'Write a post', crumbs: POSTS, line: 'Start from a figure and the words, link, source and picture are filled in for you.' },
  { path: '/admin/posts/scheduled', section: 'posts', title: 'Scheduled', line: 'What goes out and when.', tabs: true },
  { path: '/admin/posts/posted', section: 'posts', title: 'Posted', line: 'What went out and what people did with it.', tabs: true },
  { path: '/admin/posts/pictures', section: 'posts', title: 'Pictures', line: 'Five ready styles, filled in from a figure on the site.', tabs: true },
  { path: '/admin/posts/[postId]', section: 'posts', title: 'Check a post', crumbs: POSTS },

  { path: '/admin/readers', section: 'readers', title: 'Readers', line: 'Mistakes people report, and people who signed up.', tabs: true },
  { path: '/admin/readers/newsletter', section: 'readers', title: 'Newsletter', tabs: true },
  { path: '/admin/readers/mistakes/[id]', section: 'readers', title: null, crumbs: READERS },

  { path: '/admin/settings', section: 'settings', title: 'Settings', tabs: true },
  { path: '/admin/settings/drafts', section: 'settings', title: 'Settings', tabs: true },
  { path: '/admin/settings/alerts', section: 'settings', title: 'Settings', tabs: true },
  { path: '/admin/settings/people', section: 'settings', title: 'Settings', tabs: true },
  { path: '/admin/settings/privacy', section: 'settings', title: 'Settings', tabs: true },
  { path: '/admin/settings/history', section: 'settings', title: 'Settings', tabs: true },
] as const satisfies readonly AdminAddress[];

export type AdminPath = (typeof ADDRESSES)[number]['path'];

const pattern = (path: string) => new RegExp(`^${path.replace(/\[\w+\]/g, '[^/]+')}/?$`);

/** The entry for an address as written in the list, or for one a reader has open. */
export function addressOf(path: string): AdminAddress | undefined {
  return ADDRESSES.find(entry => entry.path === path) ?? ADDRESSES.find(entry => pattern(entry.path).test(path));
}

/** Pages from before the new frame, and the menu item each one is under now. The longest match counts. */
const SECTIONS: readonly [string, Section][] = [
  ['/admin/data', 'data'], ['/admin/ingestion', 'data'], ['/admin/etl', 'data'],
  ['/admin/posts', 'posts'], ['/admin/social', 'posts'],
  ['/admin/readers', 'readers'], ['/admin/corrections', 'readers'],
  ['/admin/settings', 'settings'], ['/admin/users', 'settings'], ['/admin/audit-log', 'settings'],
  ['/admin/social/accounts', 'settings'], ['/admin/social/automation', 'settings'], ['/admin/social/privacy', 'settings'],
];

export function sectionOf(path: string): Section {
  return SECTIONS.filter(([start]) => path === start || path.startsWith(`${start}/`))
    .sort(([a], [b]) => b.length - a.length)[0]?.[1] ?? 'today';
}
