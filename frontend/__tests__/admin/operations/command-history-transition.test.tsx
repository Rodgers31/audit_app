import { createContext, startTransition, Suspense, useContext, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CommandHistory } from '@/app/admin/etl/CommandHistory';
import type { EtlAccess } from '@/app/admin/etl/useEtlAccess';

const mockQuery = createContext('');
const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(useContext(mockQuery)),
}));

const access: EtlAccess = {
  actorId: 'inert-admin', authActorId: 'inert-admin', lifetime: 0,
  isAdmin: true, isLoading: false, visible: true, denied: false, enabled: false,
  current: () => false,
  read: async () => { throw new Error('This transition does not read receipts'); },
  controller: () => new AbortController(), release: jest.fn(), rejectAccess: jest.fn(),
};

it('keeps pending command filters when an intermediate router render suspends', async () => {
  const selected = 'source=oag&status=completed';
  const client = new QueryClient();
  const waiting = new Promise<void>(() => {});
  const deferredRender = jest.fn();
  let updateQuery: (query: string) => void = () => { throw new Error('Router is not mounted'); };

  function DeferredSibling() {
    if (useContext(mockQuery) === selected) {
      deferredRender();
      throw waiting;
    }
    return null;
  }

  function Router() {
    const [query, setQuery] = useState('');
    updateQuery = setQuery;
    return (
      <mockQuery.Provider value={query}>
        <Suspense fallback={<p>Navigation pending</p>}>
          <CommandHistory access={access} />
          <DeferredSibling />
        </Suspense>
      </mockQuery.Provider>
    );
  }

  render(<QueryClientProvider client={client}><Router /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Command source'), { target: { value: 'oag' } });
  fireEvent.change(screen.getByLabelText('Command status'), { target: { value: 'completed' } });
  expect(mockRouter.push).toHaveBeenLastCalledWith(`/admin/etl?${selected}`);

  await act(async () => startTransition(() => updateQuery(selected)));
  expect(deferredRender).toHaveBeenCalled();
  expect(screen.getByLabelText('Command status')).toHaveValue('');
  expect(screen.queryByText('Navigation pending')).toBeNull();

  const combined = `${selected}&page_size=10`;
  fireEvent.change(screen.getByLabelText('Commands per page'), { target: { value: '10' } });
  expect(mockRouter.push).toHaveBeenLastCalledWith(`/admin/etl?${combined}`);
  await act(async () => startTransition(() => updateQuery(combined)));
  expect(screen.getByLabelText('Command source')).toHaveValue('oag');
  expect(screen.getByLabelText('Command status')).toHaveValue('completed');
  expect(screen.getByLabelText('Commands per page')).toHaveValue('10');
});
