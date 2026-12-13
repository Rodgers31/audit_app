'use client';

import { useEffect, useId, useState } from 'react';
import styles from './terms.module.css';

export default function PolicyContents({ title, sections }: {
  title: string;
  sections: readonly { id: string; label: string }[];
}) {
  const heading = useId();
  const [location, setLocation] = useState('');

  useEffect(() => {
    const update = () => setLocation(window.location.hash.slice(1));
    update();
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  const current = sections.find(({ id }) => id === location) ?? sections[0];
  return (
    <nav aria-labelledby={heading} className={styles.contents}>
      <h2 id={heading}>{title}</h2>
      <ol lang='en'>
        {sections.map(({ id, label }) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={id === current?.id ? 'location' : undefined}>
              <span>{label}</span>
              <span aria-hidden='true'>›</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
