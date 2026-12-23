import { act, fireEvent, render, screen } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Picker } from '@/components/kit';

const OPTIONS = ['all', 'health', 'education'].map(value => ({ value, label: value }));
const picker = (value: string, onChange: (value: string) => void) => <Picker label='Ministry' options={OPTIONS} value={value} onChange={onChange} />;

/** The page as the server sent it, what the reader did to it, then the page's own start. */
async function start(sent: string, value: string, pick?: string) {
  const onChange = jest.fn();
  const box = document.createElement('div');
  document.body.append(box);
  box.innerHTML = renderToString(picker(sent, onChange));
  if (pick) box.querySelector('select')!.value = pick;
  let root: Root;
  await act(async () => { root = hydrateRoot(box, picker(value, onChange), { onRecoverableError: () => {} }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  await act(async () => { root.unmount(); });
  box.remove();
  return onChange;
}

let quiet: jest.SpyInstance;
beforeEach(() => { quiet = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { quiet.mockRestore(); });

it('keeps a choice made before the page was ready, and says it once', async () => {
  const onChange = await start('health', 'health', 'education');
  expect(onChange.mock.calls).toEqual([['education']]);
});

it('says nothing when the reader chose nothing', async () => {
  expect(await start('health', 'health')).not.toHaveBeenCalled();
});

it('never takes the server’s own value for a choice when the address asks for another', async () => {
  expect(await start('all', 'education')).not.toHaveBeenCalled();
});

it('still passes on each later choice', () => {
  const onChange = jest.fn();
  render(picker('all', onChange));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Ministry' }), { target: { value: 'health' } });
  expect(onChange.mock.calls).toEqual([['health']]);
});
