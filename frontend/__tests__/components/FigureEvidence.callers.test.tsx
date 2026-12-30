import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { LangProvider, useLang } from '@/lib/i18n/LangProvider';
import FigureEvidence from '@/components/evidence/FigureEvidence';

jest.mock('framer-motion', () => ({ motion: new Proxy({}, { get: () => ({ children, initial: _i, animate: _a, whileInView: _w, viewport: _v, transition: _t, ...props }: any) => <div {...props}>{children}</div> }) }));
function Controls() { const { setLang } = useLang(); return <>{(['en', 'sw', 'plain'] as const).map(lang => <button key={lang} onClick={() => setLang(lang)}>{lang}</button>)}</>; }
function subject(children: React.ReactNode) { render(<LangProvider><Controls />{children}</LangProvider>); }
beforeEach(() => localStorage.clear());
function evidence(label: string) {
  const el = document.querySelector(`[data-figure-evidence="${label}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing original selector: ${label}`);
  return within(el);
}

it.each([
  ['sw', 'Ushahidi wa takwimu za bajeti ya Nairobi $& {name}', 'Ushahidi wa debt register operands'],
  ['plain', 'Evidence for Nairobi $& {name} budget observations', 'Evidence for debt register operands'],
])('uses only explicit display keys in %s and retains literal entity names and original selector labels', (lang, translated, raw) => {
  subject(<><FigureEvidence label='Nairobi $& {name} budget observations' labelKey='evidence.label.county_named' labelValues={{ name: 'Nairobi $& {name}' }} /><FigureEvidence label='debt register operands' /></>);
  expect(evidence('Nairobi $& {name} budget observations').getByRole('button', { name: name => name.endsWith('Evidence for Nairobi $& {name} budget observations') })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: lang }));
  expect(evidence('Nairobi $& {name} budget observations').getByRole('button', { name: name => name.endsWith(translated) })).toBeInTheDocument();
  expect(evidence('debt register operands').getByRole('button', { name: name => name.endsWith(raw) })).toBeInTheDocument();
});
