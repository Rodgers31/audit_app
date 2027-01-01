import { webcrypto } from 'node:crypto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TextEncoder } from 'node:util';
import CorrectionsPage from '@/components/corrections/CorrectionsPage';

let answers: { status: number; body?: unknown }[], sent: { key: string; body: Record<string, unknown> }[];
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  Object.assign(globalThis, { TextEncoder });
  AbortSignal.timeout ??= () => new AbortController().signal;
});
beforeEach(() => {
  answers = []; sent = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    if (String(url).includes('/log?')) return { ok: true, status: 200, json: async () => [] };
    sent.push({ key: (init.headers as Record<string, string>)['Idempotency-Key'], body: JSON.parse(init.body as string) });
    const { status, body } = answers.shift()!;
    return { ok: status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
});
const RECEIVED = { status: 201, body: { receiptId: 'receipt-1', outcome: 'received' } };
const show = async () => {
  render(<CorrectionsPage page='/debt' form={{ keptDays: 45 }} />);
  await screen.findByText('There are no published corrections or replies yet.');
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));

test('a reader says what is wrong and leaves nothing about themselves', async () => {
  answers = [RECEIVED];
  await show();
  expect(screen.getByText(/we delete it after 45 days/)).toBeVisible();
  expect(screen.getByLabelText('Page link')).toHaveValue('/debt');
  for (const name of ['Your email', 'Which office?', 'Name']) expect(screen.queryByLabelText(name)).toBeNull();
  type('What is wrong?', 'The year is wrong.');
  send();
  expect(await screen.findByText('Thank you. We have it, and we will check it against the report.')).toHaveFocus();
  expect(sent[0].body).toEqual({ page: '/debt', message: 'The year is wrong.', evidence: null, kind: 'error', organisation: null, email: null });
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
});

test('it never says there are no corrections above a list of them', async () => {
  const entry = { id: 'one', date: '2027-01-02', status: 'published', path: '/debt', kind: 'error', summary: 'Our debt total was a month behind.', namedBody: null };
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => [entry] })) as unknown as typeof fetch;
  render(<CorrectionsPage page='' form={{ keptDays: 90 }} />);
  expect(await screen.findByText('Our debt total was a month behind.')).toBeVisible();
  expect(screen.queryByText(/No corrections yet/)).toBeNull();
});

test('we ask for an email only from someone who wants an answer', async () => {
  answers = [RECEIVED];
  await show();
  type('What is wrong?', 'The year is wrong.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'I want an answer by email' }));
  expect(screen.getByText('We use it only to answer you.')).toBeVisible();
  send();
  expect(await screen.findByText('Enter a valid email address.')).toBeVisible();
  expect(screen.getByLabelText('Your email')).toHaveFocus();
  expect(sent).toEqual([]);
  type('Your email', 'reader@example.invalid');
  send();
  await screen.findByText(/^Thank you\./);
  expect(sent[0].body.email).toBe('reader@example.invalid');
});

test('an office says which one it is', async () => {
  answers = [RECEIVED];
  await show();
  fireEvent.click(screen.getByRole('checkbox', { name: 'I am replying for an office named on the page' }));
  type('Your reply', 'We paid this bill.');
  send();
  expect(await screen.findByText('Say which office you are replying for.')).toBeVisible();
  type('Which office?', 'Made-up Treasury');
  send();
  await screen.findByText(/^Thank you\./);
  expect(sent[0].body).toMatchObject({ kind: 'reply', organisation: 'Made-up Treasury', message: 'We paid this bill.' });
});

test.each([[429, undefined, /Wait before trying again/], [422, undefined, /Check the page link/], [503, undefined, /could not confirm receipt/], [201, { outcome: 'received' }, /could not confirm receipt/]])(
  'after %s the words stay, and trying again is the same report', async (status, body, words) => {
    answers = [{ status, body }, { status: 409, body: { receiptId: 'receipt-1', outcome: 'duplicate' } }];
    await show();
    type('What is wrong?', 'The year is wrong.');
    send();
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.getByLabelText('What is wrong?')).toHaveValue('The year is wrong.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).not.toHaveAttribute('aria-disabled', 'true'));
    send();
    await screen.findByText('We already have this one. Thank you.');
    expect(sent[0].key).toBe(sent[1].key);
  });

test('the hidden box goes along only when something filled it in', async () => {
  answers = [{ status: 422 }];
  await show();
  const trap = document.querySelector<HTMLInputElement>('input[name=website]')!;
  expect(trap).not.toBeVisible();
  trap.value = 'https://robot.example';
  type('What is wrong?', 'x');
  send();
  await screen.findByText(/Check the page link/);
  expect(sent[0].body.website).toBe('https://robot.example');
});
