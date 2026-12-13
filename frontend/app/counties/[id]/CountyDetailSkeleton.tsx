'use client';

import { Skeleton } from '@/components/ui/Skeleton';
import { useLang } from '@/lib/i18n/LangProvider';
import { COUNTY_TAB_LABELS } from '@/lib/i18n/messages/countyDetail';
import styles from '../CountyExperience.module.css';
import tabStyles from './CountyTabs.module.css';
import TabSkeleton from './tabs/TabSkeleton';

/** Both streaming and query loading use the county report's responsive layout.
 * No name, period, grade or financial amount is inferred before data arrives. */
export default function CountyDetailSkeleton() {
  const { lang, t } = useLang();
  return (
    <div className={styles.detail} role='status' aria-busy='true' aria-live='polite'>
      <div className={styles.container}>
        <div className={styles.backLinks} aria-hidden='true'>
          <span className={styles.loadingBackLink}><Skeleton className='h-4 w-28' /></span>
        </div>
        <div className={tabStyles.layout}>
          <div className={`${tabStyles.rail} ${tabStyles.loadingRail}`}>
            <header className={`${styles.detailHeader} ${tabStyles.header}`}>
              <div className={`${styles.detailIdentity} ${tabStyles.headerIdentity}`}>
                <div>
                  <p className={`${styles.eyebrow} ${tabStyles.headerContext}`}>{t('county.hero.eyebrow')}</p>
                  <h1>{t('county.page.title_fallback')}</h1>
                  <p className={`${styles.detailDescription} ${tabStyles.headerContext}`}>{t('county.page.subtitle')}</p>
                  <p className={styles.detailDescription} aria-hidden='true'>
                    <span className={styles.loadingCopy} />
                  </p>
                  <p className={styles.detailYear} aria-hidden='true'>
                    <span className={styles.loadingYear} />
                  </p>
                </div>
                <div className={`${styles.detailActions} ${tabStyles.headerActions}`} aria-hidden='true'>
                  <Skeleton className='h-11 w-[101px]' />
                  <Skeleton className='size-11' />
                  <div className={styles.detailGrades}>
                    {[0, 1].map((i) => <div key={i} className={`${styles.gradeBadge} ${tabStyles.loadingGrade}`} data-grade='loading'>
                      <Skeleton className='h-12 w-full' />
                      <Skeleton className='h-9 w-full' />
                    </div>)}
                  </div>
                </div>
              </div>
              <div className={`${styles.detailMetrics} ${tabStyles.headerMetrics}`} aria-hidden='true'>
                {[0, 1, 2, 3, 4].map((i) => <div key={i}>
                  <div className={`${styles.loadingMetric} ${tabStyles.loadingMetric}`}><Skeleton className='h-8 w-28 max-w-full' /></div>
                  <div className={`${styles.loadingMetricLabel} ${tabStyles.loadingMetricLabel}`}><Skeleton className='h-[18px] w-20 max-w-full' /></div>
                </div>)}
              </div>
            </header>
            <div className={tabStyles.sticky} aria-hidden='true'>
              <div className={tabStyles.identity}>
                <Skeleton className='h-4 w-28' />
                <Skeleton className='h-4 w-20' />
              </div>
              <div className={tabStyles.list}>
                {Object.entries(COUNTY_TAB_LABELS).map(([id, labels]) => (
                  <button key={id} type='button' disabled>{labels[lang]}</button>
                ))}
              </div>
            </div>
          </div>
          <div className={`${styles.reportBody} ${tabStyles.panel}`} aria-hidden='true'><TabSkeleton /></div>
        </div>
        <p className='sr-only'>{t('county.loading')}</p>
      </div>
    </div>
  );
}
