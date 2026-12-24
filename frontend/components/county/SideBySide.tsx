'use client';

import type { ReactNode } from 'react';
import { CountyOutline } from './countyPictures';
import styles from './SideBySide.module.css';

export interface SideBand {
  id: string;
  title: ReactNode;
  line?: ReactNode;
  /** One for each county, in the same order as the names */
  cells: readonly ReactNode[];
}

/** Two or three counties beside each other, with a heavy line between them. Each band is one subject. */
export default function SideBySide({ counties, bands, foot }: {
  counties: readonly { id: string; name: string; under: string }[];
  bands: readonly SideBand[];
  foot?: readonly ReactNode[];
}) {
  return (
    <div className={styles.table} data-counties={counties.length}>
      {counties.map((county, i) => (
        <div key={county.id} className={styles.plate} data-place={i}>
          <CountyOutline id={county.id} />
          <div><h3>{county.name}</h3><p>{county.under}</p></div>
        </div>
      ))}
      {bands.map(band => (
        <section key={band.id} className={styles.band}>
          <div className={styles.bandHead}><h4>{band.title}</h4>{band.line && <p>{band.line}</p>}</div>
          {band.cells.map((cell, i) => (
            <div key={counties[i].id} className={styles.cell} data-place={i}><span className='sr-only'>{counties[i].name}</span>{cell}</div>
          ))}
        </section>
      ))}
      {foot && <div className={`${styles.band} ${styles.foot}`}>{foot.map((cell, i) => <div key={counties[i].id} className={styles.cell} data-place={i}>{cell}</div>)}</div>}
    </div>
  );
}
