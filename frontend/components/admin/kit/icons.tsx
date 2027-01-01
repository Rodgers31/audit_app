import type { Section } from './tabs';

const SHAPES = {
  today: <><path d='M4 11l8-7 8 7' /><path d='M6 10v10h12V10' /></>,
  data: <><ellipse cx='12' cy='6' rx='7.5' ry='3' /><path d='M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6' /><path d='M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3' /></>,
  posts: <><path d='M20 4L3.5 10.5l6.5 3 3 6.5z' /><path d='M20 4l-10 9.5' /></>,
  readers: <path d='M4 5h16v11H11l-5 4v-4H4z' />,
  settings: <><path d='M4 7h9M17 7h3M4 17h3M11 17h9' /><circle cx='15' cy='7' r='2' /><circle cx='9' cy='17' r='2' /></>,
  out: <><path d='M14 4h6v6M20 4l-9 9' /><path d='M18 14v6H4V6h6' /></>,
  next: <path d='M9 5l7 7-7 7' />,
  prev: <path d='M15 5l-7 7 7 7' />,
  search: <><circle cx='10.5' cy='10.5' r='6.5' /><path d='M15.5 15.5L21 21' /></>,
  copy: <><rect x='8' y='8' width='12' height='12' rx='1.5' /><path d='M16 8V4H4v12h4' /></>,
  plus: <path d='M12 5v14M5 12h14' />,
  down: <path d='M5 9l7 7 7-7' />,
} satisfies Record<Section, React.ReactNode> & Record<string, React.ReactNode>;

/** The drawn icons. Always beside a word, so they are never read out. */
export function Icon({ name, size = 18 }: { name: keyof typeof SHAPES; size?: number }) {
  return (
    <svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' aria-hidden='true' focusable='false' style={{ flex: 'none' }}>
      {SHAPES[name]}
    </svg>
  );
}
