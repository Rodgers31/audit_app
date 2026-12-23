/* The complete note keeps the provenance of the figures the reader opens. */
import ModelledDataNote from '@/components/ModelledDataNote';
import { LangProvider } from '@/lib/i18n/LangProvider';
import { MESSAGES } from '@/lib/i18n/messages';
import { SOURCES_MESSAGES } from '@/lib/i18n/messages/sources';
import { fireEvent, render, screen } from '@testing-library/react';

const renderNote = (props: React.ComponentProps<typeof ModelledDataNote> = {}) =>
  render(
    <LangProvider>
      <ModelledDataNote {...props} />
    </LangProvider>
  );

function noteText() {
  const trigger = screen.getByRole('button', { name: 'What counts as county debt?' });
  const sheet = document.getElementById(trigger.getAttribute('aria-controls')!);
  expect(sheet).not.toBeNull();
  if (!sheet!.hasAttribute('open')) {
    Object.defineProperty(sheet, 'showModal', { value: () => sheet!.setAttribute('open', '') });
    fireEvent.click(trigger);
  }
  return screen.getByRole('dialog', { name: 'What counts as county debt?' }).textContent ?? '';
}

/** The budget clauses, verbatim. Since #238 the pending-bills clause names the
 *  Controller of Budget too, so "mentions the CoB" no longer tells a budget
 *  claim from a pending-bills one; these do. */
const BUDGET_CLAUSES = [
  MESSAGES['counties.provenance.budget_cbirr'].en,
  MESSAGES['counties.provenance.budget_cra'].en,
  MESSAGES['counties.provenance.budget_mixed'].en,
];

/** The sentence that must not appear over Controller of Budget figures. */
const MODELLED_CLAIM = /modelled estimate/i;
const NOT_OFFICIAL_CLAIM = /not official Controller of Budget figures/i;

describe('ModelledDataNote — budget provenance', () => {
  it.each([
    [null, 'missing', 'text-neutral-muted'],
    ['cob_cbirr', 'missing', 'text-neutral-muted'],
    ['cra_model', 'projection', 'text-signal-caution'],
    ['mixed', 'mixed_projection', 'text-signal-caution'],
  ] as const)('leads with a short %s note and leaves the explanation closed', (budgetSource, key, color) => {
    renderNote({ budgetSource });
    const summary = screen.getByText(MESSAGES[`counties.provenance.${key}`].en);
    expect(summary).toHaveClass(color);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('note')).not.toHaveTextContent('trade payables');
  });

  it('does not call CBIRR figures a modelled estimate', () => {
    renderNote({ budgetSource: 'cob_cbirr' });
    const text = noteText();
    expect(text).not.toMatch(MODELLED_CLAIM);
    expect(text).not.toMatch(NOT_OFFICIAL_CLAIM);
  });

  it('credits the Controller of Budget for CBIRR figures', () => {
    renderNote({ budgetSource: 'cob_cbirr' });
    const text = noteText();
    expect(text).toContain(MESSAGES['counties.provenance.budget_cbirr'].en);
  });

  it('still calls a CRA projection a modelled estimate', () => {
    // Pointed the other way: a fix that just hardcodes the CBIRR wording is
    // the same defect, and would now overclaim official provenance.
    renderNote({ budgetSource: 'cra_model' });
    const text = noteText();
    expect(text).toMatch(MODELLED_CLAIM);
    expect(text).toMatch(/equitable-share/i);
  });

  it('keeps the clauses about the other figures in every case', () => {
    // Pending bills, county debt and audit findings have their own
    // provenance; switching the budget clause must not drop them.
    for (const budgetSource of ['cob_cbirr', 'cra_model', undefined] as const) {
      const { unmount } = renderNote({ budgetSource });
      const text = noteText();
      expect(text).toMatch(/pending bills/i);
      expect(text).toMatch(/Auditor-General/i);
      expect(text).toMatch(/dash/i);
      unmount();
    }
  });

  it('says nothing about budget provenance when no budget was published', () => {
    // Absence has no source. Defaulting to either label prints a provenance
    // note about a figure the page never showed.
    renderNote({ budgetSource: null });
    const text = noteText();
    expect(text).not.toMatch(MODELLED_CLAIM);
    for (const clause of BUDGET_CLAUSES) expect(text).not.toContain(clause);
    expect(text).toMatch(/Auditor-General/i);
  });

  // ── Mixed pages (list / compare) ────────────────────────────────────────

  it('accepts a list of counties and agrees when they all agree', () => {
    renderNote({ budgetSource: ['cob_cbirr', 'cob_cbirr', null] });
    expect(noteText()).not.toMatch(MODELLED_CLAIM);
    expect(noteText()).toContain(MESSAGES['counties.provenance.budget_cbirr'].en);
  });

  it('does not claim one source for a page showing both', () => {
    renderNote({ budgetSource: ['cob_cbirr', 'cra_model'] });
    const text = noteText();
    expect(text).toContain(MESSAGES['counties.provenance.budget_mixed'].en);
    expect(text).toMatch(/equitable-share/i);
  });

  // ── No sector split (#1324) ─────────────────────────────────────────────

  it.each([
    ['budget_cbirr', MESSAGES['counties.provenance.budget_cbirr']],
    ['budget_mixed', MESSAGES['counties.provenance.budget_mixed']],
    ['countyMethod', SOURCES_MESSAGES.countyMethod],
  ])('%s does not speak of a sector split the site no longer has', (_key, entry) => {
    for (const lang of ['en', 'sw', 'plain'] as const) {
      expect(entry[lang]).not.toMatch(/sector|sekta/i);
    }
  });

  it('countyMethod claims no estimates for future periods either', () => {
    expect(SOURCES_MESSAGES.countyMethod.en).not.toMatch(/modelled|future/i);
    expect(SOURCES_MESSAGES.countyMethod.sw).not.toMatch(/kadiri|vijavyo/i);
    expect(SOURCES_MESSAGES.countyMethod.plain).not.toMatch(/estimate|future/i);
  });

  // ── Translations ────────────────────────────────────────────────────────

  it('carries every new clause in all three languages', () => {
    const keys = Object.keys(MESSAGES).filter((k) =>
      k.startsWith('counties.provenance.')
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const entry = (MESSAGES as any)[key];
      for (const lang of ['en', 'sw', 'plain']) {
        expect(typeof entry[lang]).toBe('string');
        expect(entry[lang].length).toBeGreaterThan(0);
      }
    }
  });
});
