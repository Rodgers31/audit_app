/** @jest-environment node */
import { renderToString } from 'react-dom/server';
import { Picker, SearchField } from '@/components/kit';

it('draws on the server, where there is no page to read an early choice from', () => {
  expect(typeof document).toBe('undefined');
  const html = renderToString(<Picker label='Ministry' options={[{ value: 'all', label: 'All' }, { value: 'health', label: 'Health' }]} value='health' onChange={() => {}} />);
  expect(html).toContain('<option value="health" selected="">Health</option>');
});

it('draws the search box there too', () => {
  expect(renderToString(<SearchField label='Find' value='' onChange={() => {}} />)).toContain('type="search"');
});
