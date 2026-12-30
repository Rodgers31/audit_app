'use client';

import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

/**
 * A link in the menu or the footer. Its page starts loading when someone
 * points at it or touches it, not as soon as it is on the screen.
 *
 * Every page carries these links, so loading them all early made one visit
 * ask for up to 14 more pages. On 27 December 2026 a crawler's 74 visits
 * became about 1,000 requests that way.
 */
export default function MenuLink({ onPointerEnter, ...link }: Omit<ComponentProps<typeof Link>, 'prefetch'>) {
  const [wanted, setWanted] = useState(false);
  return <Link {...link} prefetch={wanted ? null : false} onPointerEnter={event => {
    setWanted(true);
    onPointerEnter?.(event);
  }} />;
}
