'use client';

import { useQuery } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useYears } from '@/components/YearsProvider';
import { Page, PageHeader, PageTabs } from '@/components/kit';
import { COUNTY_NAMES, whole } from '@/lib/counties/figures';
import { rememberCounty } from '../lastViewedCounty';
import { countyQueries } from './countyQueries';
import { TABS, tabFrom, viewQuery } from './countyView';
import Actions from './county/Actions';
import AuditorTab from './county/AuditorTab';
import MoneyTab from './county/MoneyTab';
import Overview from './county/Overview';
import Scores from './county/Scores';
import { useCountySay } from './county/shared';

const SHOWS = { overview: Overview, money: MoneyTab, auditor: AuditorTab, scores: Scores };

/** One county, in four tabs. The tab, the year and the open finding are in the address. */
export default function CountyPageClient({ id }: { id: string }) {
  const say = useCountySay();
  const path = usePathname();
  const tab = tabFrom(useSearchParams().get('tab'));
  const name = COUNTY_NAMES[id];
  const budget = useQuery(countyQueries.budget(id, useYears()));
  const about = useQuery(countyQueries.about(id));
  useEffect(() => rememberCounty(name), [name]);

  const people = budget.data?.people.people;
  const line = [
    people && say('people', { people: people >= 1e6 ? say('million', { number: (people / 1e6).toFixed(2) }) : whole(people) }),
    about.data?.governor && say('governorLine', { name: about.data.governor.name }),
  ].filter(Boolean).join(' ');
  const title = say('title', { county: name });
  const items = TABS.map(which => ({ href: `${path}${viewQuery({ tab: which })}`, label: say(which), short: which === 'auditor' ? say('auditorShort') : undefined }));
  const Tab = SHOWS[tab];
  return (
    <Page header={<PageHeader title={title} line={line || ' '} crumbs={[{ label: say('counties'), href: '/counties' }]} actions={<Actions id={id} name={name} />} />}
      tabs={<PageTabs label={title} items={items} current={items[TABS.indexOf(tab)].href} />}>
      <Tab key={tab} id={id} name={name} />
    </Page>
  );
}
