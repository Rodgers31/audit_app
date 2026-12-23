import { render, screen } from '@testing-library/react';
import { OpenFinding } from '@/components/kit';
import bill from '../fixtures/records/s2-finding-malaria-bill.json';

type Shown = Parameters<typeof OpenFinding>[0]['finding'];
const finding = bill as unknown as Shown;
const button = () => screen.queryByRole('button', { name: 'Show the whole paragraph' });

it('keeps the whole paragraph, with no button, unless a page asks for less', () => {
  const { container } = render(<OpenFinding finding={finding} />);
  expect(button()).toBeNull();
  expect(container.querySelector('blockquote')!.textContent).toBe(`779. ${finding.text}`);
});

it('offers the rest only when there is more than the marked words', () => {
  const only = (text: string, quote: string | null) => ({ ...finding, text, plain: { ...finding.plain!, quote } }) as Shown;
  const { rerender } = render(<OpenFinding briefOnPhone finding={finding} />);
  expect(button()).not.toBeNull();
  rerender(<OpenFinding briefOnPhone finding={only('The fund kept no records.', 'The fund kept no records')} />);
  expect(button()).toBeNull();
  // With nothing marked, the paragraph is all there is to show.
  rerender(<OpenFinding briefOnPhone finding={only('The fund kept no records.', null)} />);
  expect(button()).toBeNull();
});
