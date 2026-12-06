type Point = { year: number; value: number | null };
export type DebtGdpHistory = {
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
): DebtGdpHistory | null {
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
