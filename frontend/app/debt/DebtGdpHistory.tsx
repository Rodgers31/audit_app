import { useLang } from '@/lib/i18n/LangProvider';
import { ratioPath } from './debtCostPlot';

type Point = { year: number; value: number | null };
type History = {
  points: Point[];
  release: { publishedAt: string; url: string; worksheet: string; row: number };
};

const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;

function workbookUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.origin === 'https://data.imf.org' && !url.username && !url.password &&
      !url.search && !url.hash && /^\/-\/media\/.*\/WEO[A-Za-z]{3}\d{4}all\.xlsx$/.test(url.pathname)
      ? url.href : null;
  } catch { return null; }
}

export function qualifiedDebtGdpHistory(
  value: unknown, ratio: number, year: number | undefined, vintage: string | undefined
): History | null {
  const history = object(value);
  if (!history || history.series !== 'KEN.GGXWDG_NGDP.A' || history.unit !== 'percent' ||
      history.latest_actual_year !== year || !vintage || history.acquired_at !== vintage ||
      history.reporting_period !== 'calendar_year_average_of_fiscal_years' ||
      history.coverage !== 'central_government') return null;

  const release = object(history.release);
  const locator = object(release?.locator);
  const url = workbookUrl(release?.url);
  if (!release || typeof release.dataset_id !== 'string' || !/^IMF\.RES:WEO\(\d+\.\d+\.\d+\)$/.test(release.dataset_id) ||
      typeof release.published_at !== 'string' || !Number.isFinite(Date.parse(release.published_at)) ||
      typeof release.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(release.sha256) || !url ||
      !locator || locator.worksheet !== 'Countries' || typeof locator.series_row !== 'number' ||
      !Number.isInteger(locator.series_row) || locator.series_row < 2 ||
      locator.actual_year_cell !== `P${locator.series_row}`) return null;

  if (!Array.isArray(history.points) || history.points.length < 2 || history.points.length > 100) return null;
  const points: Point[] = [];
  for (const entry of history.points) {
    const point = object(entry);
    const previous = points.at(-1);
    if (!point || typeof point.year !== 'number' || !Number.isInteger(point.year) || point.year < 1900 ||
        (previous && point.year !== previous.year + 1) ||
        (point.value !== null && (typeof point.value !== 'number' || !Number.isFinite(point.value) || point.value < 0))) {
      return null;
    }
    points.push({ year: point.year, value: point.value });
  }
  const latest = points.at(-1);
  if (latest?.year !== year || latest?.value !== ratio ||
      points.filter(point => point.value !== null).length < 2) return null;

  return {
    points,
    release: { publishedAt: release.published_at, url, worksheet: locator.worksheet, row: locator.series_row },
  };
}

export default function DebtGdpHistory({ history }: { history: History }) {
  const { lang, t } = useLang();
  const locale = lang === 'sw' ? 'sw-KE' : 'en-KE';
  const { points, release } = history;
  const edition = new Intl.DateTimeFormat(locale, {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(release.publishedAt));
  const formatValue = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const values = points.map(point => point.value);
  const maximum = Math.ceil(Math.max(100, ...values.map(value => value ?? 0)) / 50) * 50;
  const title = t('debt.gdp.history_title');

  return (
    <figure className='max-w-3xl space-y-3 py-3'>
      <figcaption>
        <h3 className='text-base font-semibold'>{title}</h3>
        <p className='mt-1 text-sm text-neutral-muted'>{t('debt.gdp.history_period')}</p>
        <p className='text-sm text-neutral-muted'>{t('debt.gdp.history_coverage')}</p>
      </figcaption>
      <div role='img' aria-label={title} className='pt-2'>
        <div aria-hidden='true' className='relative ml-12 h-28 text-neutral-text sm:h-36'>
          {[maximum, maximum / 2, 0].map(tick => (
            <div key={tick} className='absolute inset-x-0 border-t border-neutral-border'
              style={{ bottom: `${tick / maximum * 100}%` }}>
              <span className='absolute right-full -mt-2 pr-2 text-sm leading-none text-neutral-muted'>{tick}%</span>
            </div>
          ))}
          <svg className='absolute inset-0 h-full w-full overflow-visible' viewBox={`0 0 ${points.length} 100`}
            preserveAspectRatio='none'>
            <path d={ratioPath(values, maximum)} fill='none' stroke='currentColor' strokeWidth='2'
              vectorEffect='non-scaling-stroke' />
          </svg>
          {points.map(({ year, value }, index) => value === null ? null : (
            <span key={year} className='absolute size-1.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-current'
              style={{ left: `${(index + 0.5) / points.length * 100}%`, bottom: `${value / maximum * 100}%` }} />
          ))}
        </div>
        <div aria-hidden='true' className='ml-12 mt-2 flex justify-between text-sm tabular-nums text-neutral-muted'>
          <span>{points[0].year}</span>
          {points.length > 2 && <span>{points[Math.floor(points.length / 2)].year}</span>}
          <span>{points.at(-1)?.year}</span>
        </div>
      </div>
      <p className='flex flex-wrap items-center gap-x-3 text-sm text-neutral-muted'>
        <a className='audit-receipt' href={release.url} target='_blank' rel='noopener noreferrer'>
          {t('debt.gdp.history_workbook').replace('{edition}', edition)}
        </a>
        <span>{t('debt.gdp.history_locator').replace('{sheet}', release.worksheet).replace('{row}', String(release.row))}</span>
      </p>
      <details>
        <summary className='audit-control min-h-11 cursor-pointer py-3 text-sm font-semibold'>
          {t('foundation.chart_table')}
        </summary>
        <table aria-label={title} className='w-full border-t border-neutral-border text-sm tabular-nums'>
          <thead>
            <tr>
              <th scope='col' className='py-2 text-left'>{t('debt.gdp.history_year')}</th>
              <th scope='col' className='py-2 text-right'>{t('debt.gdp.title')}</th>
            </tr>
          </thead>
          <tbody className='divide-y divide-neutral-border'>
            {points.map(({ year, value }) => (
              <tr key={year}>
                <th scope='row' className='py-1.5 text-left font-normal'>{year}</th>
                <td className='py-1.5 text-right'>
                  {value === null ? t('foundation.no_chart_value') : `${formatValue.format(value)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
