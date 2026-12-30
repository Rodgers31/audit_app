import { act, fireEvent, render, screen } from '@testing-library/react';
import CountyMap, { countyBeside, type CountyMapProps } from '@/components/kit/CountyMap';
import { COUNTY_SHAPES } from '@/components/kit/countyShapes';
import { getCountyRegion } from '@/lib/counties/regions';
import { LangProvider } from '@/lib/i18n/LangProvider';

const counties: CountyMapProps['counties'] = COUNTY_SHAPES.filter(({ id }) => id !== 'nandi')
  .map(({ id }) => id === 'tana-river' ? { id, tone: 'red', says: 'Accounts are wrong. 28 serious findings.' } : { id, tone: 'amberPale', says: 'Problems in parts.' });
const show = (props: Partial<CountyMapProps> = {}) => {
  const onChoose = jest.fn();
  const view = (more: Partial<CountyMapProps> = {}) => <LangProvider><CountyMap label='Verdicts, 2024/25' counties={counties} onChoose={onChoose} legend={[{ tone: 'red', label: 'Accounts are wrong', value: '2' }]} {...props} {...more} /></LangProvider>;
  const result = render(view());
  return { onChoose, again: (more: Partial<CountyMapProps>) => result.rerender(view(more)), container: result.container };
};
const county = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}\\.`) });

it('has the 47 counties, each in a region', () => {
  expect(COUNTY_SHAPES).toHaveLength(47);
  expect(new Set(COUNTY_SHAPES.map(({ id }) => id)).size).toBe(47);
  COUNTY_SHAPES.forEach(({ id }) => expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/));
  expect(COUNTY_SHAPES.filter(({ name }) => !getCountyRegion(name))).toEqual([]);
});

it('says each county and its figure, which one is chosen, and what the colors mean', () => {
  show({ chosen: 'tana-river' });
  expect(screen.getByRole('group', { name: 'Verdicts, 2024/25' })).toHaveAccessibleDescription(/arrow keys/);
  expect(screen.getAllByRole('button')).toHaveLength(47);
  expect(screen.getByRole('button', { name: 'Tana River. Accounts are wrong. 28 serious findings.' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
  expect(screen.getByRole('listitem')).toHaveTextContent('Accounts are wrong2');
});

it('says "No figure" for a county it was given nothing for, in the color for none', () => {
  show();
  expect(screen.getByRole('button', { name: 'Nandi. No figure' })).toHaveAttribute('data-tone', 'none');
});

it('chooses with a click, Enter and Space, once for each press', () => {
  const { onChoose } = show();
  fireEvent.click(county('Kitui'));
  fireEvent.keyDown(county('Lamu'), { key: 'Enter' });
  fireEvent.keyDown(county('Lamu'), { key: 'Enter', repeat: true });
  fireEvent.keyDown(county('Meru'), { key: ' ' });
  expect(onChoose.mock.calls).toEqual([['kitui'], ['lamu'], ['meru']]);
});

it('is one stop for the Tab key, and the arrow keys go to the next county that way', () => {
  const { onChoose } = show({ chosen: 'kitui' });
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  const stops = () => screen.getAllByRole('button').filter(item => item.tabIndex === 0);
  expect(stops()).toEqual([county('Kitui')]);
  act(() => county('Kitui').focus());
  press('ArrowRight');
  expect(county('Tana River')).toHaveFocus();
  press('Home');
  expect(county('Baringo')).toHaveFocus();
  press('End');
  expect(county('West Pokot')).toHaveFocus();
  expect(stops()).toEqual([county('West Pokot')]);
  // Moving is not choosing.
  expect(onChoose).not.toHaveBeenCalled();
});

it('lets the arrow keys reach every county from any other', () => {
  const next = (id: string) => ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map(key => countyBeside(id, key));
  for (const { id } of COUNTY_SHAPES) {
    const seen = [id];
    for (let at = 0; at < seen.length; at += 1) next(seen[at]).forEach(to => { if (!seen.includes(to)) seen.push(to); });
    expect(COUNTY_SHAPES.filter(item => !seen.includes(item.id)).map(item => `${id} to ${item.id}`)).toEqual([]);
  }
});

it('brings a region forward, and the others can still be chosen', () => {
  const { again, onChoose, container } = show();
  const whole = screen.getByRole('group').getAttribute('viewBox')!;
  expect(container.querySelector('[data-county][data-faded]')).toBeNull();
  again({ region: 'western' });
  expect(screen.getByRole('group').getAttribute('viewBox')).not.toBe(whole);
  expect(Array.from(container.querySelectorAll('[data-county]:not([data-faded])'), item => item.getAttribute('data-county'))).toEqual(['bungoma', 'busia', 'kakamega', 'vihiga']);
  fireEvent.click(county('Nandi'));
  expect(onChoose).toHaveBeenCalledWith('nandi');
  again({ region: null });
  expect(screen.getByRole('group').getAttribute('viewBox')).toBe(whole);
});
