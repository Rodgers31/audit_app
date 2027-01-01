import { fireEvent, render, screen, within } from '@testing-library/react';
import { FIGURES, NIGHTS, sampleNight } from '@/app/admin-kit-preview/samples';
import PictureChooser from '@/components/admin/posts/PictureChooser';
import {
  Badge, Dialog, DoneMessage, Facts, FilterChips, NightBars, NoServer, PostPicture, RowNumber, SignedOut, StateMark, Switch, Tick, markOf,
  pictureSource, type FigurePicture,
} from '@/components/admin/kit';

// The parts ask nobody who is signed in, and the real provider needs settings that tests don't have.
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: null }) }));

beforeAll(() => {
  // The test browser has no dialogs of its own.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

test('each mark has its own shape and its own word, so color is never all there is', () => {
  const shapes = (['loaded', 'no_answer', 'failed', 'cut_off', 'not_started'] as const).map(state => {
    const view = render(<StateMark mark={markOf(state)} />), mark = screen.getByRole('img');
    const seen = [mark.getAttribute('aria-label'), mark.innerHTML.replace(/class="[^"]*"/g, '')]; view.unmount(); return seen;
  });
  expect(shapes.map(([word]) => word)).toEqual(['Loaded', 'Site didn’t answer', 'Failed', 'Failed', 'Didn’t start']);
  expect(new Set(shapes.map(([, shape]) => shape)).size).toBe(4);
});

test('the count shows nothing for none and for one that did not load', () => {
  for (const count of [0, null, undefined]) { const { container, unmount } = render(<Badge count={count} what='to check' />); expect(container).toBeEmptyDOMElement(); unmount(); }
  render(<RowNumber value={null} />);
  expect(screen.getByText('We can’t tell right now')).toBeInTheDocument();
  expect(screen.queryByText('0')).not.toBeInTheDocument();
});

test('a switch says On or Off beside it, and one that is off limits says why', () => {
  const change = jest.fn();
  const view = render(<Switch on={false} onChange={change} label='Posting' />);
  const button = screen.getByRole('switch', { name: 'Posting' });
  expect(button).toHaveTextContent('Off'); expect(button).not.toBeChecked();
  fireEvent.click(button); expect(change).toHaveBeenCalledWith(true);
  view.rerender(<Switch on={false} onChange={change} label='Posting' off='Connect an account first.' />);
  expect(button).toBeDisabled(); expect(button).toHaveAccessibleDescription('Connect an account first.');
});

test('ticks and chips tell a screen reader what is chosen', () => {
  const tick = jest.fn(), choose = jest.fn();
  render(<><Tick checked={false} onChange={tick} note='Why'>The figure is wrong</Tick>
    <FilterChips label='Kind' value='a' onChange={choose} items={[{ value: 'a', label: 'Newest' }, { value: 'b', label: 'Audits' }]} /></>);
  fireEvent.click(screen.getByRole('checkbox', { name: /The figure is wrong/ })); expect(tick).toHaveBeenCalledWith(true);
  expect(screen.getByRole('button', { name: 'Newest', pressed: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Audits', pressed: false })); expect(choose).toHaveBeenCalledWith('b');
});

test('a list of facts pairs each label with its value', () => {
  render(<Facts items={[{ label: 'Started', value: 'No', wrong: true }]} />);
  expect(screen.getByRole('term')).toHaveTextContent('Started'); expect(screen.getByRole('definition')).toHaveTextContent('No');
});

test('night bars run from the oldest to the newest, each says its night in words, and each links to it', () => {
  render(<NightBars nights={NIGHTS} href={night => `/admin/data/nights/${night.night}`} timeZone='America/Chicago' />);
  const links = screen.getAllByRole('link');
  expect(links).toHaveLength(14);
  expect(links[0]).toHaveAccessibleName('18 December: 7 of 15 loaded');
  expect(links[13]).toHaveAccessibleName('31 December: didn’t start');
  expect(links[13]).toHaveAttribute('href', '/admin/data/nights/2027-01-01');
});

test('a night that is going, or not due to end, never looks finished', () => {
  render(<NightBars nights={[sampleNight('2027-01-03', 0, { state: 'due' }), sampleNight('2027-01-02', 6, { state: 'running' })]} timeZone='America/Chicago' />);
  expect(screen.getByRole('img', { name: '1 January: 6 of 15 loaded so far' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '2 January: not due to end yet' })).not.toHaveTextContent('0');
});

test('a dialog closes on Escape and on a click outside, and holds nothing while shut', () => {
  const close = jest.fn();
  const body = (open: boolean) => <Dialog open={open} onClose={close} title='Turn posting on?' actions={<button>Turn it on</button>}><p>One post goes out.</p></Dialog>;
  const view = render(body(false));
  expect(screen.queryByText('One post goes out.')).not.toBeInTheDocument();
  view.rerender(body(true));
  const dialog = screen.getByRole('dialog', { name: 'Turn posting on?' });
  fireEvent(dialog, new Event('cancel', { cancelable: true })); expect(close).toHaveBeenCalledTimes(1);
  fireEvent.click(within(dialog).getByText('One post goes out.')); expect(close).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog); expect(close).toHaveBeenCalledTimes(2);
  view.rerender(body(false)); expect(dialog).not.toHaveAttribute('open');
});

test('messages are read out, and Undo is there only when it can be undone', () => {
  const retry = jest.fn();
  const view = render(<NoServer unknown='how last night went' onRetry={retry} />);
  expect(screen.getByRole('alert')).toHaveTextContent('We can’t reach the server, so we don’t know how last night went. The website itself is checked separately.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' })); expect(retry).toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Is the site OK?' })).toHaveAttribute('href', '/admin/health');
  view.rerender(<SignedOut onSignIn={retry} />); expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  view.rerender(<DoneMessage>Approved.</DoneMessage>);
  expect(screen.getByRole('status')).toHaveTextContent('Approved.'); expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

describe('the picture for a post', () => {
  const shown = (picture: Partial<FigurePicture> & Pick<FigurePicture, 'style'>) =>
    render(<PostPicture figure={{ ...FIGURES[picture.style], picture: { ...FIGURES[picture.style].picture, ...picture } }} />).container;

  test.each(Object.values(FIGURES))('$picture.style says its figure and its source to someone who can’t see it', figure => {
    render(<PostPicture figure={figure} />);
    expect(screen.getByRole('img', { name: `${figure.sentence} ${pictureSource(figure)}.` })).toBeInTheDocument();
  });

  test('the source has its page, and an early figure says so', () => {
    expect(pictureSource(FIGURES.big)).toBe('Controller of Budget, p. 52');
    expect(pictureSource(FIGURES.note)).toBe('Treasury, 2025/26, early figure');
  });

  test('the parts are drawn to size', () => {
    expect(shown({ style: 'bar' }).querySelector<HTMLElement>('[class*="bar"] > i')!.style.width).toBe('25%');
    expect(shown({ style: 'stamp' }).querySelectorAll('[class*="squares"] > i')).toHaveLength(47);
    expect(shown({ style: 'stamp' }).querySelectorAll('[class*="squares"] > i[data-first]')).toHaveLength(1);
  });

  test.each([null, undefined, Number.NaN, -1])('a part with no size (%s) draws no share, rather than a wrong one', amount => {
    const parts = [{ label: 'Debt', value: '72', amount: 72 }, { label: 'Everything else', value: '28', amount }];
    expect(shown({ style: 'note', parts }).querySelector('[data-piece]')).toBeNull();
    expect(shown({ style: 'bar', parts }).querySelector('[class*="bar"] > i')).toBeNull();
    expect(shown({ style: 'stamp', parts }).querySelector('[class*="squares"]')).toBeNull();
  });

  test('only a figure that says it is bills gets the pile of bills', () => {
    expect(shown({ style: 'big' }).querySelector('[class*="bills"]')).not.toBeNull();
    expect(shown({ style: 'big', art: null }).querySelector('[class*="bills"]')).toBeNull();
  });

  test('the chooser shows the figure in its own style', () => {
    const { container } = render(<PictureChooser figure={FIGURES.receipt} value={null} onChange={() => {}} />);
    expect(container.querySelector('[data-style]')).toHaveAttribute('data-style', 'receipt');
  });
});
