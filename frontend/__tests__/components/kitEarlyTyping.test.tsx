import { useState, type ReactElement } from 'react';
import { act, render } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Picker, SearchField } from '@/components/kit';

let whileWaking: (() => void) | null = null;
/** Stands for the rest of a slow page: the reader acts after the control is read and before the page is ready. */
function RestOfThePage() { whileWaking?.(); return null; }

function Search() {
  const [words, setWords] = useState('');
  return <><SearchField label='Find' value={words} onChange={setWords} /><p>{`Looking for ${words}`}</p><RestOfThePage /></>;
}
function Menu() {
  const [year, setYear] = useState('2024');
  return <><Picker label='Year' value={year} onChange={setYear} options={[{ value: '2024', label: '2024' }, { value: '2023', label: '2023' }]} /><p>{`Year ${year}`}</p><RestOfThePage /></>;
}

/** The ids differ from the server's, as they can on a slow start. */
async function wake(page: ReactElement, reader: (control: HTMLInputElement | HTMLSelectElement) => void) {
  whileWaking = null;
  document.body.innerHTML = `<div id='page'>${renderToString(page)}</div>`;
  const root = document.getElementById('page')!;
  const control = root.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!;
  whileWaking = () => { reader(control); whileWaking = null; };
  await act(async () => { hydrateRoot(root, page, { identifierPrefix: 'other-', onRecoverableError: () => {} }); });
  await act(async () => { await new Promise(done => setTimeout(done, 5)); });
  return { control, page: root };
}

it('keeps what was typed while the page was waking up', async () => {
  const { control, page } = await wake(<Search />, box => { box.value = 'Kisumu'; });
  expect(page).toHaveTextContent('Looking for Kisumu');
  expect(control).toHaveValue('Kisumu');
});

it('keeps a choice made in a menu while the page was waking up', async () => {
  const { control, page } = await wake(<Menu />, menu => { menu.value = '2023'; });
  expect(page).toHaveTextContent('Year 2023');
  expect(control).toHaveValue('2023');
});

it('hands on nothing when the reader did nothing', async () => {
  const { page } = await wake(<Search />, () => {});
  expect(page.querySelector('p')!.textContent).toBe('Looking for ');
});

it.each(['2023', 'not in the list'])('takes a page drawn in the browser, with "%s" already picked, for no choice of the reader', async year => {
  const picked = jest.fn(), typed = jest.fn();
  render(<>
    <Picker label='Year' value={year} onChange={picked} options={[{ value: '2024', label: '2024' }, { value: '2023', label: '2023' }]} />
    <SearchField label='Find' value='Kisumu' onChange={typed} />
  </>);
  await act(async () => { await new Promise(done => setTimeout(done, 5)); });
  expect(picked).not.toHaveBeenCalled();
  expect(typed).not.toHaveBeenCalled();
});
