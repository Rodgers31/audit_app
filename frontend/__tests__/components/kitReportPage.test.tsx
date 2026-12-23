import { fireEvent, render, screen } from '@testing-library/react';
import { OpenFinding } from '@/components/kit';
import bill from '../fixtures/records/s2-finding-malaria-bill.json';

type Shown = Parameters<typeof OpenFinding>[0]['finding'];
const finding = bill as unknown as Shown;
const said = (text: string, quote: string | null, key = finding.key) => ({ ...finding, key, text, plain: { ...finding.plain!, quote } }) as Shown;
const button = () => screen.queryByRole('button', { name: 'Show the whole paragraph' });
const paper = (container: HTMLElement) => container.querySelector('.paperBody') as HTMLElement;
/** The words left on show while the rest is out of sight. */
const lead = (container: HTMLElement) => container.querySelector('blockquote .lead');

const FILLER = 'The records were reviewed. '.repeat(60);
const LONG = `${FILLER}The fund kept no records. ${FILLER}`.trim();

it('keeps a paragraph of up to 1,500 characters whole, unless a page asks for less on phones', () => {
  const { container, rerender } = render(<OpenFinding finding={finding} />);
  expect(button()).toBeNull();
  expect(container.querySelector('blockquote')!.textContent).toBe(`779. ${finding.text}`);
  rerender(<OpenFinding briefOnPhone finding={finding} />);
  expect(button()).not.toBeNull();
  expect(paper(container)).toHaveAttribute('data-brief', 'phone');
  // Too short to be worth a button.
  rerender(<OpenFinding briefOnPhone finding={said('The fund kept no records. It was asked for them twice.', 'The fund kept no records.')} />);
  expect(button()).toBeNull();
});

it('never scrolls inside the page: a longer paragraph shows its marked words, with a button, at any width', () => {
  const { container } = render(<OpenFinding finding={said(LONG, 'The fund kept no records.')} />);
  expect(paper(container)).toHaveAttribute('data-brief', 'always');
  expect(paper(container)).not.toHaveAttribute('tabindex');
  expect(paper(container).className).not.toMatch(/long/);
  expect(lead(container)!.textContent).toBe('The fund kept no records.');
  expect(lead(container)).toHaveAttribute('data-before');
  expect(lead(container)).toHaveAttribute('data-after');
  // Everything is in the page once, for search and for a screen reader.
  expect(container.querySelector('blockquote')!.textContent).toBe(`779. ${LONG}`);
});

it('says where text is left out, before or after', () => {
  const { container, rerender } = render(<OpenFinding finding={said(`The fund kept no records. ${FILLER}`, 'The fund kept no records.')} />);
  expect(lead(container)).not.toHaveAttribute('data-before');
  expect(lead(container)).toHaveAttribute('data-after');
  rerender(<OpenFinding finding={said(`${FILLER}The fund kept no records.`, 'The fund kept no records.')} />);
  expect(lead(container)).toHaveAttribute('data-before');
  expect(lead(container)).not.toHaveAttribute('data-after');
});

it('opens in place and closes again, keeps the focus, and says which it is', () => {
  const { container } = render(<OpenFinding finding={said(LONG, 'The fund kept no records.')} />);
  const toggle = button()!;
  toggle.focus();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(paper(container)).toHaveAttribute('data-open');
  expect(toggle).toHaveTextContent('Show less');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(toggle).toHaveFocus();
  fireEvent.click(toggle);
  expect(paper(container)).not.toHaveAttribute('data-open');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
});

it('starts the next finding closed', () => {
  const { container, rerender } = render(<OpenFinding finding={said(LONG, null, 'one')} />);
  fireEvent.click(button()!);
  rerender(<OpenFinding finding={said(LONG, null, 'two')} />);
  expect(button()).not.toBeNull();
  expect(paper(container)).not.toHaveAttribute('data-open');
});

it('has no button when the marked words are the whole paragraph', () => {
  const { container } = render(<OpenFinding briefOnPhone finding={said(LONG, LONG.replace(/\.$/, ''))} />);
  expect(button()).toBeNull();
  expect(paper(container)).not.toHaveAttribute('data-brief');
});

it('shows the first sentences when nothing is marked, and is not fooled by a short form', () => {
  const { container, rerender } = render(<OpenFinding finding={said(`Payment voucher No. 45 of Kshs. 2,000 was not shown. It was paid to Mr. Test Ltd. In June. ${FILLER}`, null)} />);
  expect(lead(container)!.textContent).toBe('Payment voucher No. 45 of Kshs. 2,000 was not shown. It was paid to Mr. Test Ltd. In June. The records were reviewed.');
  expect(container.querySelector('mark')).toBeNull();
  // Two are enough when they are long.
  const long = `${'The county paid for works that were not done '.repeat(4).trim()}.`;
  rerender(<OpenFinding finding={said(`${long} ${long} ${FILLER}`, null)} />);
  expect(lead(container)!.textContent).toBe(`${long} ${long}`);
  // A table has no sentences, so it stops at a word.
  rerender(<OpenFinding finding={said('Dispensary 45,000 '.repeat(200).trim(), null)} />);
  expect(lead(container)!.textContent!.length).toBeLessThanOrEqual(600);
  expect(lead(container)!.textContent).toMatch(/(Dispensary|45,000)$/);
});
