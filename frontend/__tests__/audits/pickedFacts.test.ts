/**
 * Facts picked by hand for the audit pages. Each needs its page and the
 * auditor's exact words. `auditor-words-picked.json` holds those findings as
 * the server gives them, copied on 23 December 2026.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import * as audits from '@/data/pages/audits';
import * as buildings from '@/data/pages/buildings';
import * as failed from '@/data/pages/failedAccounts';
import { MINISTRY_GROUPS } from '@/data/pages/ministries';
import * as facts from '@/data/pages/ministryFacts';
import * as unaccounted from '@/data/pages/unaccounted';
import { county } from '@/app/audits/places';
import { UNACCOUNTED_FACTS_SW } from '@/lib/i18n/messages/unaccountedFunds';

type Fact = Record<string, unknown> & { quote?: string; key?: string; page?: number; kes?: number | null };
type Source = { office: string; year: string; level: string; heading: string; text: string };
const words: Record<string, Source> = JSON.parse(readFileSync(join(__dirname, '../fixtures/records/auditor-words-picked.json'), 'utf8'));

/** Every object with a quote or a finding's key, with the path to it. */
function gather(value: unknown, path: string): [string, Fact][] {
  if (!value || typeof value !== 'object') return [];
  const own = 'quote' in value || 'key' in value ? [[path, value as Fact] as [string, Fact]] : [];
  return [...own, ...Object.entries(value).flatMap(([name, inner]) => gather(inner, `${path}.${name}`))];
}
const FACTS = Object.entries({ audits, buildings, failed, facts, unaccounted }).flatMap(([name, file]) => gather(file, name));
const letters = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');
const same = (text: string) => text.replace(/\s+/g, ' ').replace(/[‘’]/g, "'");

it('finds the facts it is meant to check', () => {
  expect(FACTS.length).toBeGreaterThan(130);
  expect(FACTS.filter(([, { key }]) => key).length).toBeGreaterThan(75);
});

it.each(FACTS)('%s has a page and the auditor’s words', (_, { quote, key, page }) => {
  expect(quote?.length).toBeGreaterThan(9);
  expect(page ?? Number(/:p(\d+):/.exec(key ?? '')?.[1])).toBeGreaterThan(0);
});

it.each(FACTS.filter(([, { key }]) => key))('%s says what the auditor wrote', (_, { key, quote, kes, level }) => {
  const source = words[key!];
  expect(source).toBeDefined();
  expect(same(source.text)).toContain(same(quote!));
  if (typeof kes === 'number') expect(source.text.replace(/,/g, '')).toContain(String(kes));
  if (level) expect(level).toBe(source.level);
});

it('has one fact for each of the ten ministry groups', () => {
  expect(Object.keys(audits.ONE_FROM_EACH).sort()).toEqual(MINISTRY_GROUPS.map(({ slug }) => slug as string).sort());
});

describe('money not accounted for', () => {
  const { UNACCOUNTED, UNACCOUNTED_FINDINGS } = unaccounted;

  it('lists only findings the auditor titled that way, once each', () => {
    for (const { key } of UNACCOUNTED_FINDINGS) expect(words[key].heading.replace(/\s+/g, ' ')).toMatch(/^unaccounted\b|\bloss\s+of\s+funds\b/i);
    expect(new Set(UNACCOUNTED_FINDINGS.map(({ key }) => key)).size).toBe(UNACCOUNTED_FINDINGS.length);
    expect(UNACCOUNTED).toEqual({ findings: 37, counties: 27, offices: 2 });
  });

  it('names the right county or office and the right year', () => {
    for (const { key, county: id, year, assembly } of UNACCOUNTED_FINDINGS) {
      expect(words[key].year).toBe(year);
      if (!id) continue;
      expect(letters(words[key].office)).toContain(letters(county(id)!.name));
      expect(words[key].office.startsWith('County Assembly')).toBe(!!assembly);
    }
  });

  it('never says what was not shown is lost, and has every title in Kiswahili', () => {
    for (const { says, notShown, title } of UNACCOUNTED_FINDINGS) {
      expect(`${says} ${notShown.join(' ')}`).not.toMatch(/missing|stolen|no papers/i);
      for (const text of [title, ...notShown]) expect(UNACCOUNTED_FACTS_SW[text]).toBeTruthy();
    }
  });
});
