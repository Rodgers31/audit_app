import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import Mistakes from '@/app/admin/readers/Mistakes';
import OneMistake from '@/app/admin/readers/mistakes/[id]/OneMistake';
import { EMPTY, mistake, ONE, READY, row, WORDS } from '@/tests/adminMistakes';
import { dialogs, ME, refused, settle, show } from '@/tests/adminPeople';

const mockGet = jest.fn(), mockPost = jest.fn(), mockPut = jest.fn();
let mockUser: { id: string; roles: string[] };
jest.mock('next/navigation', () => ({ usePathname: () => '/admin/readers' }));
jest.mock('@/lib/auth/AuthProvider', () => ({ useAuth: () => ({ user: mockUser, authUser: { id: mockUser.id }, isAuthenticated: true, isLoading: false }) }));
jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a), put: (...a: unknown[]) => mockPut(...a) } }));
jest.mock('@/lib/admin/waiting', () => ({ useWaiting: () => ({ data: undefined }) }));

const write = jest.fn();
beforeEach(() => {
  jest.resetAllMocks();
  dialogs();
  window.scrollTo = jest.fn();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write.mockResolvedValue(undefined) }, configurable: true });
  mockUser = { id: ME, roles: ['admin'] };
});
const answers = (answer: unknown) => mockGet.mockImplementation(async () => { if (answer instanceof Error) throw answer; return { data: answer }; });
const list = (setup: object, mistakes: object[] = [], total: number | null = mistakes.length) => ({ setup: { ...READY, ...setup }, total, mistakes });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialog = () => within(screen.getByRole('dialog'));

describe('the list', () => {
  test('new ones, who wrote, and when', async () => {
    answers(list({}, [row(), row({ id: 'b', title: 'Example ministry', message: 'We have since paid this bill.', sender: 'ministry', received_at: '2026-12-30T10:00:00', started: true })]));
    show(<Mistakes website />);
    const rows = within(await screen.findByRole('list', { name: 'Reported mistakes' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(`Example County, What the auditor found New“${WORDS}”A reader, 2 January`);
    expect(rows[1]).toHaveTextContent('A reply from the ministry itself, 30 December 2026. Saved for later');
    expect(within(rows[0]).getByRole('link', { name: /^Check it/ })).toHaveAttribute('href', `/admin/readers/mistakes/${ONE}`);
    expect(screen.queryByText(/switched off/)).toBeNull();
    expect(mockGet).toHaveBeenCalledWith('/admin/mistakes', expect.objectContaining({ params: { done: false, offset: 0, limit: 20 } }));
  });

  test('done ones say who was right, also after their words are deleted', async () => {
    answers(list({}, [row({ state: 'we_right', message: null })]));
    show(<Mistakes website />);
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mockGet).toHaveBeenLastCalledWith('/admin/mistakes', expect.objectContaining({ params: { done: true, offset: 0, limit: 20 } })));
    const one = within(await screen.findByRole('list', { name: 'Reported mistakes' })).getByRole('listitem');
    expect(one).toHaveTextContent('We were right');
    expect(one).toHaveTextContent('Their words were deleted after 90 days.');
    expect(within(one).getByRole('link', { name: /^Open/ })).toBeVisible();
  });

  test('while it is off it says so, shows no examples, and lists what is missing', async () => {
    answers(list({ tables: false, email: true, server: false }, [], null));
    show(<Mistakes website={false} />);
    expect(await screen.findByText('“Report a mistake” is switched off.')).toBeVisible();
    expect(screen.queryByText(/example/i)).toBeNull();
    expect(await screen.findByText('No one has reported anything')).toBeVisible();
    press('Turn it on');
    expect(dialog().getAllByRole('listitem').map(one => [within(one).getByText(/^The (tables|.* settings?)$/).textContent, within(one).getByText(/^(Ready|Missing)$/).textContent])).toEqual([
      ['The tables', 'Missing'], ['The email settings', 'Ready'], ['The server’s setting', 'Missing'], ['The website’s setting', 'Missing']]);
    expect(dialog().getByText(/3 are missing\./)).toBeVisible();
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test.each([['the website’s setting', READY, false], ['the server’s setting', { ...READY, server: false }, true]])('it is off without %s alone', async (_, setup, website) => {
    answers(list(setup));
    show(<Mistakes website={website} />);
    expect(await screen.findByText('“Report a mistake” is switched off.')).toBeVisible();
  });

  test('the website knows by itself that it is off, so the bar is there before the server answers and stays while the list changes', async () => {
    let answer = (_: unknown) => {};
    mockGet.mockImplementation(() => new Promise(done => { answer = done; }));
    show(<Mistakes website={false} />);
    const bar = screen.getByText('“Report a mistake” is switched off.');
    await settle();
    answer({ data: list({}, [row()]) });
    await screen.findByText(`“${WORDS}”`);
    press('Done');
    expect(screen.getByText('“Report a mistake” is switched off.')).toBe(bar);
    expect(screen.queryByText(`“${WORDS}”`)).toBeNull(); // a new one is never shown as done
  });

  test('when the server doesn’t answer, the bar says what the website knows, and asks nothing of it', async () => {
    answers(new Error('down'));
    show(<Mistakes website={false} />);
    expect(await screen.findByText(/we don’t know what readers reported/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Turn it on' })).toBeNull();
  });

  test('on, without email settings, says what doesn’t work', async () => {
    answers(list({ email: false }));
    show(<Mistakes website />);
    expect(await screen.findByText('No answer can go out by email yet.')).toBeVisible();
    expect(screen.queryByText(/switched off/)).toBeNull();
    expect(screen.getByText('No mistakes are waiting.')).toBeVisible();
  });

  test.each([['no answer', new Error('down')], ['a wrong answer', { setup: READY, total: '0', mistakes: [] }]])('%s is not an empty list and not "off"', async (_, given) => {
    answers(given);
    show(<Mistakes website />);
    expect(await screen.findByText(/we don’t know what readers reported/)).toBeVisible();
    expect(screen.queryByText(/You’re done|switched off|No one has/)).toBeNull();
  });
});

describe('one mistake', () => {
  const open = async (more: object = {}) => {
    answers(mistake(more));
    const view = show(<OneMistake at='/admin/readers/mistakes/[id]' id={ONE} />);
    await screen.findByText(`“${WORDS}”`);
    return view;
  };
  const fill = () => {
    type(/In the report/, '2023/24');
    press('They’re right');
    type('What readers will see', 'We had the wrong year.');
    type('Your answer to them', 'Thank you. It is fixed.');
  };
  const WORK = { verdict: 'they_right', figure: 'Year', report_says: '2023/24', public_summary: 'We had the wrong year.', named_body: null, answer: 'Thank you. It is fixed.' };

  test('what they said, with our own figure beside the report', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Example County, What the auditor found');
    expect(screen.getByText('2 January, 10:14 am')).toBeVisible();
    expect(screen.getByText('A reader who left an email')).toBeVisible();
    expect(screen.getByText('2024/25')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the page' })).toHaveAttribute('href', '/counties/nairobi-county?tab=auditor');
    expect(screen.getByRole('link', { name: 'Open the report' })).toHaveAttribute('href', 'https://example.com/report.pdf#page=391');
    expect(screen.getByText('Say who is right first.')).toBeVisible();
    expect(screen.queryByLabelText('What readers will see')).toBeNull();
  });

  test('their link is text that never opens', async () => {
    await open();
    press('The link they sent');
    expect(screen.getByText('https://example.com/their-report')).toBeVisible();
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).not.toContain('https://example.com/their-report');
    press('Copy it');
    expect(await screen.findByText('Copied')).toBeVisible();
    expect(write).toHaveBeenCalledWith('https://example.com/their-report');
  });

  test('the address shows only when opened, and is gone without the role', async () => {
    mockPost.mockResolvedValue({ data: { email: 'reader@example.invalid' } });
    const view = await open();
    press('Show it');
    expect(await screen.findByText('reader@example.invalid')).toBeVisible();
    expect(mockPost.mock.calls).toEqual([[`/admin/mistakes/${ONE}/email`]]);
    mockUser = { id: ME, roles: [] };
    view.again();
    await settle();
    expect(screen.queryByText('reader@example.invalid')).toBeNull();
  });

  test('nothing goes out until both are read and confirmed', async () => {
    mockPost.mockResolvedValue({ data: mistake({ state: 'they_right', revision: 2, work: WORK, done: { at: '2027-01-02T12:00:00', published: true, answer: 'sent', site_says: '2024/25' } }) });
    await open();
    fill();
    press('Publish and send');
    expect(mockPost).not.toHaveBeenCalled();
    expect(dialog().getByText('We had the wrong year.')).toBeVisible();
    expect(dialog().getByText(/^You told AuditGava about a mistake on this page/)).toHaveTextContent('Thank you. It is fixed.');
    expect(dialog().getByText(/The site still says 2024\/25\. Put it right first/)).toBeVisible();
    fireEvent.click(dialog().getByRole('button', { name: 'Publish and send' }));
    expect(await screen.findByText('Done. It’s on the Corrections page. The answer is sent.')).toBeVisible();
    expect(mockPost.mock.calls).toEqual([[`/admin/mistakes/${ONE}/finish`, { revision: 1, work: WORK }]]);
    expect(screen.queryByRole('button', { name: 'Publish and send' })).toBeNull();
  });

  test('an answer we can’t be sure about isn’t called sent', async () => {
    mockPost.mockResolvedValue({ data: mistake({ state: 'they_right', revision: 2, work: WORK, done: { at: '2027-01-02T12:00:00', published: true, answer: 'unconfirmed', site_says: null } }) });
    await open();
    fill();
    press('Publish and send');
    fireEvent.click(dialog().getByRole('button', { name: 'Publish and send' }));
    expect(await screen.findByText(/We can’t tell if the answer arrived/)).toBeVisible();
    expect(screen.queryByText(/The answer is sent/)).toBeNull();
  });

  test('without an email there is no answer box, and the button only publishes', async () => {
    await open({ left_email: false });
    expect(screen.queryByRole('button', { name: 'Show it' })).toBeNull();
    press('They’re right');
    expect(screen.queryByLabelText('Your answer to them')).toBeNull();
    expect(button('Publish')).toBeDisabled();
    type('What readers will see', 'We had the wrong year.');
    expect(button('Publish')).toBeEnabled();
  });

  test('"They’re right" says where to put the figure right', async () => {
    await open();
    press('They’re right');
    expect(screen.getByText(/This doesn’t change the figure on the site/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Needs a look' })).toHaveAttribute('href', '/admin/data/needs-a-look');
  });

  test.each(['We’re right', 'Not about a figure'])('%s puts nothing on the site', async words => {
    await open();
    press(words);
    expect(screen.getByText('Nothing goes on the site.')).toBeVisible();
    expect(screen.queryByText('Opens once you say they’re right.')).toBeNull();
    expect(screen.queryByLabelText('What readers will see')).toBeNull();
    press('Close it');
    expect(dialog().getByText('They asked for an answer, and you haven’t written one.')).toBeVisible();
    fireEvent.click(dialog().getByRole('button', { name: 'Not yet' }));
    type('Your answer to them', 'The report says the same.');
    expect(button('Send the answer')).toBeEnabled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  test('an office’s reply is printed as theirs, under a name the admin writes', async () => {
    await open({ sender: 'ministry', organisation: 'Made-up Ministry' });
    expect(screen.getByText(/Anyone can write the name of an office/)).toBeVisible();
    press('We’re right');
    type('What readers will see', 'They say they have paid.');
    expect(screen.getByText('Write whose reply it is first.')).toBeVisible();
    expect(button('Publish')).toBeDisabled();
    type('Whose reply it is', 'Ministry of Examples');
    press('Publish');
    expect(dialog().getByText('Reply from Ministry of Examples')).toBeVisible();
  });

  test('saved for later, with what stands in a closed box', async () => {
    mockPut.mockResolvedValue({ data: mistake({ revision: 2, saved_at: '2027-01-02T11:00:00' }) });
    await open();
    fill();
    press('We’re right');
    press('Save for later');
    expect(await screen.findByText('Saved. Readers don’t see it.')).toBeVisible();
    expect(mockPut).toHaveBeenCalledWith(`/admin/mistakes/${ONE}`, { revision: 1, work: { ...WORK, verdict: 'we_right' } });
    press('Save for later');
    await waitFor(() => expect(mockPut).toHaveBeenLastCalledWith(`/admin/mistakes/${ONE}`, { revision: 2, work: { ...WORK, verdict: 'we_right' } }));
  });

  test('when the other admin saved first, nothing is lost and nothing is overwritten unseen', async () => {
    mockPut.mockRejectedValue(refused(409, 'changed'));
    await open();
    fill();
    answers(mistake({ revision: 5, saved_at: '2027-01-02T09:42:00', work: { ...EMPTY, verdict: 'we_right', report_says: 'Their figure' } }));
    press('Save for later');
    expect(await screen.findByText(/The other admin saved it at 9:42 am/)).toBeVisible();
    expect(screen.getByLabelText('What readers will see')).toHaveValue('We had the wrong year.');
    expect(button('Save for later')).toBeDisabled();
    press('See both');
    expect(screen.getByText('Their figure')).toBeVisible();
    press('Keep mine');
    mockPut.mockResolvedValue({ data: mistake({ revision: 6 }) });
    press('Save for later');
    await waitFor(() => expect(mockPut).toHaveBeenLastCalledWith(`/admin/mistakes/${ONE}`, { revision: 5, work: WORK }));
  });

  test.each([['private_words', /holds the sender’s own words/], ['switched_off', /switched off/], [undefined, /We can’t tell if that went through/]])('refused with %s, it says why and keeps the words', async (why, words) => {
    mockPost.mockRejectedValue(why ? refused(422, why) : new Error('down'));
    await open();
    fill();
    press('Publish and send');
    fireEvent.click(dialog().getByRole('button', { name: 'Publish and send' }));
    expect(await dialog().findByRole('alert')).toHaveTextContent(words);
    expect(screen.getByLabelText('What readers will see')).toHaveValue('We had the wrong year.');
  });

  test('switched off, it can be worked on but nothing goes out', async () => {
    await open({ setup: { ...READY, server: false } });
    fill();
    expect(button('Publish and send')).toBeDisabled();
    expect(button('Save for later')).toBeEnabled();
  });

  test('a figure we can’t read is not shown as right or wrong', async () => {
    await open({ on_the_site: null });
    expect(screen.getByText('We can’t tell right now.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the page' })).toBeVisible();
  });

  test('a page with several figures asks which one they mean', async () => {
    await open({ on_the_site: [{ name: 'Unpaid bills', says: 'KES 86.9 billion', report_url: null }, { name: 'Budget spent', says: '71%', report_url: null }] });
    expect(screen.getByText('Pick a figure above.')).toBeVisible();
    type('Which figure', 'Budget spent');
    expect(screen.getByText('71%')).toBeVisible();
  });

  test('one that is gone says so', async () => {
    answers(refused(404, 'gone'));
    show(<OneMistake at='/admin/readers/mistakes/[id]' id={ONE} />);
    expect(await screen.findByText(/There is no report at this address/)).toBeVisible();
  });
});
