import { act, fireEvent, render } from '@testing-library/react';
import WakePage from '@/lib/navigation/WakePage';

let address = { path: '/counties/siaya', query: '' };
const read = jest.fn(() => address.path);
jest.mock('next/navigation', () => ({
  usePathname: () => read(),
  useSearchParams: () => new URLSearchParams(address.query),
}));

const updates = (ms: number) => {
  const before = read.mock.calls.length;
  for (let past = 0; past < ms; past += 150) act(() => { jest.advanceTimersByTime(150); });
  return read.mock.calls.length - before;
};

beforeEach(() => { jest.useFakeTimers(); address = { path: '/counties/siaya', query: '' }; });
afterEach(() => { jest.useRealTimers(); });

test('does nothing until the reader does something', () => {
  render(<WakePage />);
  expect(updates(5000)).toBe(0);
});

test.each(['click', 'change', 'submit', 'popstate'])('after a %s it updates until the address changes, then stops', event => {
  const { rerender } = render(<WakePage />);
  fireEvent(window, new Event(event));
  expect(updates(600)).toBe(4);
  address = { ...address, query: 'tab=money' };
  rerender(<WakePage />);
  expect(updates(5000)).toBe(0);
});

test('sees a press that a control keeps to itself', () => {
  render(<><WakePage /><button>Open</button></>);
  const button = document.querySelector('button')!;
  button.addEventListener('click', press => press.stopPropagation());
  fireEvent.click(button);
  expect(updates(300)).toBe(2);
});

test('gives up after half a minute', () => {
  render(<WakePage />);
  fireEvent(window, new Event('click'));
  updates(31_000);
  expect(updates(5000)).toBe(0);
});
