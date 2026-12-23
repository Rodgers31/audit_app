import { act, fireEvent, render, screen } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Picker, SearchField } from '@/components/kit';

const OPTIONS = ['all', 'health', 'education'].map(value => ({ value, label: value }));
const picker = (value: string, onChange: (value: string) => void) => <Picker label='Ministry' options={OPTIONS} value={value} onChange={onChange} />;

/** The page as the server sent it, what the reader did to it, then the page's own start. */
async function start(sent: string, value: string, pick?: string, control = picker) {
  const onChange = jest.fn();
  const box = document.createElement('div');
  document.body.append(box);
  box.innerHTML = renderToString(control(sent, onChange));
  if (pick) box.querySelector<HTMLSelectElement | HTMLInputElement>('select, input')!.value = pick;
  let root: Root;
  await act(async () => { root = hydrateRoot(box, control(value, onChange), { onRecoverableError: () => {} }); });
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

describe('the search box', () => {
  const search = (value: string, onChange: (value: string) => void) => <SearchField label='Find' value={value} onChange={onChange} />;

  it('keeps words typed before the page was ready, and says them once', async () => {
    expect((await start('', '', 'water', search)).mock.calls).toEqual([['water']]);
  });

  it('says nothing when the reader typed nothing, even if the address has words of its own', async () => {
    expect(await start('', '', undefined, search)).not.toHaveBeenCalled();
    expect(await start('', 'fuel', undefined, search)).not.toHaveBeenCalled();
  });

  it('keeps the id and the browser hints a page gives it', () => {
    render(<SearchField label='Find' value='' onChange={() => {}} id='mine' autoComplete='email' />);
    expect(screen.getByRole('searchbox', { name: 'Find' })).toHaveAttribute('id', 'mine');
    expect(screen.getByRole('searchbox', { name: 'Find' })).toHaveAttribute('autocomplete', 'email');
  });
});
