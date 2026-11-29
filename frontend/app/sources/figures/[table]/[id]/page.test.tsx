/** @jest-environment node */
import api from '@/lib/api/axios';
import Page from './page';

jest.mock('@/lib/api/axios', () => ({ __esModule: true, default: { get: jest.fn() } }));
jest.mock('./FigureEvidencePage', () => ({ __esModule: true, default: () => null }));

const get = jest.mocked(api.get);

beforeEach(() => get.mockReset());

it('uses the direct public observation to name the figure on the server', async () => {
  const report = {
    value: 'KES 800,000 (Synthetic bond series A)',
    reason: null,
    qualifications: { outstanding: { identity: { measure: 'outstanding', dimensions: { lender: 'Synthetic bond series A' } } } },
  };
  get.mockResolvedValue({ data: report });

  const page = await Page({ params: Promise.resolve({ table: 'loans', id: '8' }) });
  expect(page.props.initialReport).toBe(report);
  expect(get).toHaveBeenCalledWith('/provenance/verify/loans', {
    params: { record_id: '8' }, signal: expect.any(AbortSignal),
  });
});

it('keeps the evidence title when the observation cannot be retrieved', async () => {
  get.mockRejectedValue(new Error('Unavailable figure'));

  const page = await Page({ params: Promise.resolve({ table: 'loans', id: '8' }) });
  expect(page.props.initialReport).toBeUndefined();
});

it.each([['unknown', '8'], ['loans', '08'], ['loans', '2?other=1']])(
  'validates the table %s and record %s before reading the API', async (table, id) => {
    const page = await Page({ params: Promise.resolve({ table, id }) });
    expect(page.props.initialReport).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  }
);
