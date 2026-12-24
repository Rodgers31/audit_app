import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  Bar, biggestFirst, BillsBesideBudget, Box, CorrectedFigure, DidNotLoad, Field, FindingsList, GradeLetter, kesAmount, Loading, markQuote, NotPublished,
  NothingFound, paragraphNumber, PartYear, reportHref, shortAmount, SourceLine, TornNote, VerdictTag, type Finding,
} from '@/components/kit';
import { COUNTY_SAMPLE } from '@/app/kit-preview/samples';

const make = (key: string, more: Partial<Finding> = {}): Finding => ({
  key: `oag:test:p10:${key}`, level: 'warning', year: '2024/25', scope: 'county', county: 'nairobi', group: null,
  office: 'County Executive of Nairobi', heading: `Heading ${key}`, text: `The report says ${key}.`, plain: null, amount: null, raised_before: false,
  report: { title: 'Report', page: 10, url: 'https://example.test/report.pdf', copy_url: null, size_mb: null }, ...more,
});

describe('amounts', () => {
  it.each([
    [1760546341, 'KES 1.76B'], [672500000, 'KES 672.5M'], [13.53e12, 'KES 13.53T'], [999_999_999, 'KES 1.00B'],
    [45000, 'KES 45,000'], [0, 'KES 0'], [-2.5e9, 'KES −2.50B'],
  ])('writes %s as %s', (kes, text) => expect(kesAmount(kes)).toBe(text));

  it('keeps a missing amount missing, never 0', () => {
    for (const value of [null, undefined, NaN, Infinity]) expect(shortAmount(value)).toBeNull();
  });

  it('opens a report at its page, and refuses anything that is not a web address', () => {
    expect(reportHref('https://example.test/a.pdf#page=2', 9)).toBe('https://example.test/a.pdf#page=9');
    expect(reportHref('https://example.test/a.pdf', null)).toBe('https://example.test/a.pdf');
    expect(reportHref('javascript:alert(1)', 9)).toBeNull();
    expect(reportHref(null, 9)).toBeNull();
  });
});

describe('the auditor’s words', () => {
  it('marks the quote across line breaks, and marks nothing when it is not there', () => {
    expect(markQuote('The County\n  Executive did not (fully) pay.', 'County Executive did not (fully)')).toEqual({ before: 'The ', marked: 'County\n  Executive did not (fully)', after: ' pay.' });
    expect(markQuote('Something else.', 'County Executive')).toBeNull();
    expect(markQuote('Something else.', null)).toBeNull();
  });

  it('finds every quote in the real sample findings', () => {
    const quoted = COUNTY_SAMPLE.filter(finding => finding.plain?.quote);
    expect(quoted.length).toBeGreaterThan(0);
    for (const finding of quoted) expect(markQuote(finding.text, finding.plain!.quote)).not.toBeNull();
  });

  it('reads the paragraph number from the key', () => {
    expect(paragraphNumber({ key: 'oag:abc:p53:86' })).toBe('86');
    expect(paragraphNumber({ key: 'oag:abc' })).toBeNull();
  });
});

describe('the findings list', () => {
  const amount = (kes: number) => ({ amount: { kes, label: 'Owed' } });

  it('puts the biggest amounts first and findings with no amount last, in the report’s order', () => {
    const list = biggestFirst([make('a'), make('b', amount(5e6)), make('c'), make('d', amount(9e6))]);
    expect(list.map(finding => finding.heading)).toEqual(['Heading d', 'Heading b', 'Heading a', 'Heading c']);
  });

  it('opens the first finding and swaps to the one the reader picks', () => {
    const onOpen = jest.fn();
    render(<FindingsList title='What the auditor found' findings={[make('a', amount(9e6)), make('b')]} group='none' onOpen={onOpen} />);
    expect(screen.getByRole('button', { name: /Heading a.*KES 9\.0M/ })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Heading b/ }));
    expect(onOpen).toHaveBeenCalledWith('oag:test:p10:b');
    expect(screen.getByRole('button', { name: /Heading a/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('The report says b.')).toBeInTheDocument();
  });

  it('shows the auditor’s heading and words when there is no plain version, and invents nothing', () => {
    render(<FindingsList title='Findings' findings={[make('a')]} group='none' />);
    expect(screen.getByRole('heading', { level: 3, name: 'Heading a' })).toBeInTheDocument();
    expect(screen.queryByText('What happened')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Heading a/ })).toHaveTextContent('No single amount');
    expect(document.body).not.toHaveTextContent('KES 0');
    expect(screen.getByRole('link', { name: /page 10/i })).toHaveAttribute('href', 'https://example.test/report.pdf#page=10');
  });

  it('has no button to a report it has no address for, and says so when told what to say', () => {
    const lost = make('a', { report: { title: 'Report', page: 10, url: null, copy_url: null, size_mb: null } });
    render(<FindingsList title='Findings' findings={[lost]} group='none' noReport={() => 'The report is not online.'} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('The report is not online.')).toBeInTheDocument();
  });

  it('counts each level, and a tab shows only that level', () => {
    render(<FindingsList title='Findings' findings={[make('a', { level: 'serious' }), make('b'), make('c'), make('d', { level: 'note' })]} />);
    const tabs = within(screen.getByRole('group', { name: 'How serious' }));
    expect(tabs.getAllByRole('button').map(tab => tab.querySelector('b')!.textContent)).toEqual(['4', '1', '2', '1']);
    fireEvent.click(tabs.getByRole('button', { name: /Warnings/ }));
    expect(screen.queryByRole('button', { name: /Heading a/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Heading/ })).toHaveLength(2);
  });

  it('searches titles, words and offices, and says when nothing matches', () => {
    render(<FindingsList title='Findings' search findings={[make('a', { office: 'Murang’a County Assembly' }), make('b')]} group='none' />);
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: "murang'a" } });
    expect(screen.getAllByRole('button', { name: /Heading/ })).toHaveLength(1);
    fireEvent.change(field, { target: { value: 'zzz' } });
    expect(screen.queryByRole('button', { name: /Heading/ })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
  });

  it('opens a finding from the page’s address even when it sits past "See all"', () => {
    const many = Array.from({ length: 12 }, (_, i) => make(`n${i}`, amount((20 - i) * 1e6)));
    render(<FindingsList title='Findings' findings={many} open='oag:test:p10:n11' />);
    expect(screen.getByRole('button', { name: /Heading n11/ })).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('messages for each state', () => {
  it('says loading, and never that a figure is missing', () => {
    render(<Loading title='Total debt' />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(document.body).not.toHaveTextContent(/unavailable|not published|no figure|withheld/i);
  });

  it('offers to try again when something did not load', () => {
    const retry = jest.fn();
    const { rerender } = render(<DidNotLoad onRetry={retry} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<DidNotLoad onRetry={retry} retrying />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDisabled();
  });

  it('gives the reason and the page when a figure was not published', () => {
    render(<NotPublished reason='The report has no table for this.' source={{ publisher: 'Controller of Budget', page: 43, href: 'https://example.test/r.pdf#page=43' }} />);
    expect(screen.getByText('The report has no table for this.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Controller of Budget.*43/ })).toHaveAttribute('href', 'https://example.test/r.pdf#page=43');
  });

  it('has nothing found, part of a year and corrected', () => {
    const clear = jest.fn();
    render(<>
      <NothingFound words='zzz' onChange={jest.fn()} onClear={clear} searchLabel='Search' />
      <PartYear percent={45} text='45%' tone='green' label='45% spent' explain='Nine months of spending.' period='July to March' />
      <CorrectedFigure explain='Was 9. Now 61.' date='22 December 2026' />
    </>);
    expect(screen.getByRole('heading', { name: /zzz/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(clear).toHaveBeenCalled();
    expect(screen.getByRole('img', { name: '45% spent' })).toBeInTheDocument();
    expect(screen.getByText('July to March')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the correction' })).toHaveAttribute('href', '/corrections');
  });
});

describe('small parts', () => {
  it('names each picture, grade and bar for screen readers', () => {
    render(<>
      <TornNote label='KES 60 of every 100 spent' pieces={[{ share: 60, tone: 'green', text: '60' }, { share: 40, tone: 'left' }]} />
      <GradeLetter letter='B' />
      <Bar percent={140} tone='red' label='50% owed, the limit is 20%' mark={20} />
      <VerdictTag verdict='wrong' />
    </>);
    expect(screen.getByRole('img', { name: 'KES 60 of every 100 spent' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /B/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '50% owed, the limit is 20%' }).querySelector('i')).toHaveStyle({ width: '100.00%' });
  });

  it('ties a label, hint and error to the field', () => {
    render(<Field label='Email' hint='We send one link.' error='Check the address.' />);
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('We send one link. Check the address.');
    expect(screen.getByLabelText('Email')).toBeInvalid();
  });

  it('names a box by its title, or by its caption when the page title already says it', () => {
    render(<><Box title='Debt'>1</Box><Box caption='One figure'>2</Box></>);
    expect(screen.getByRole('region', { name: 'Debt' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'One figure' })).toBeInTheDocument();
  });

  it('leaves the source as plain text when there is no address', () => {
    render(<SourceLine publisher='National Treasury' detail='June 2026' />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('National Treasury, June 2026')).toBeInTheDocument();
  });
});

describe('the pile of unpaid bills', () => {
  const nairobi = [['Over 3 years', 49], ['2 to 3 years', 13.6], ['1 to 2 years', 12.4], ['Under 1 year', 11.9]] as const;
  const kiswahili = [['Zaidi ya miaka 3', 49], ['Miaka 2 hadi 3', 13.6], ['Mwaka 1 hadi 2', 12.4], ['Chini ya mwaka 1', 11.9]] as const;
  it.each([['English', nairobi], ['Kiswahili', kiswahili]])('keeps each age clear of the next one at every width, in %s', (_, rows) => {
    const { container } = render(<BillsBesideBudget label='Bills' budget={{ text: '44.62B', caption: 'A year’s budget', billions: 44.62 }}
      bills={{ text: '86.90B', caption: 'Unpaid bills', billions: 86.9, ages: rows.map(([label, billions], i) => ({ label, billions, text: `${billions}B`, age: (3 - i) as 0 | 1 | 2 | 3 })) }} />);
    const drawings = Array.from(container.querySelectorAll('svg')).filter(svg => svg.querySelector('text'));
    expect(drawings.length).toBeGreaterThan(3);
    for (const svg of drawings) {
      const beside = Array.from(svg.querySelectorAll('text[text-anchor="start"]')).map(text => ({ says: text.textContent, y: Number(text.getAttribute('y')), size: parseFloat((text as SVGTextElement).style.fontSize) })).sort((a, b) => a.y - b.y);
      beside.slice(1).forEach((next, i) => {
        const gap = next.y - next.size * 0.72 - beside[i].y;
        expect(`${svg.getAttribute('viewBox')} ${beside[i].says} / ${next.says}: ${gap > 1 ? 'clear' : gap.toFixed(1)}`).toBe(`${svg.getAttribute('viewBox')} ${beside[i].says} / ${next.says}: clear`);
      });
    }
    // On an ordinary phone every age is named
    const phone = drawings.find(svg => svg.getAttribute('viewBox')?.startsWith('0 0 320 '))!;
    for (const [label, billions] of rows) {
      expect(phone.textContent).toContain(`${billions}B`);
      expect(phone.textContent!.replace(/\s/g, '')).toContain(label.replace(/\s/g, ''));
    }
  });
});
