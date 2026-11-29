import type { Metadata } from 'next';
import FigureEvidencePage from './FigureEvidencePage';
import type { VerificationResponse } from './figureReceipt';
import { figureTable, getFigureVerification } from './verification';

type FigurePageProps = { params: Promise<{ table: string; id: string }> };

// The receipt renders the one title in the server HTML and keeps it in sync
// with the reader's language and the same observation on the client.
export const metadata: Metadata = { title: null };

export default async function Page({ params }: FigurePageProps) {
  const { table, id } = await params;
  const supported = figureTable(table, id);
  let initialReport: VerificationResponse | undefined;
  if (supported) {
    try {
      initialReport = await getFigureVerification(supported, id, AbortSignal.timeout(2200));
    } catch {
      // The client can fetch independently when the bounded server read fails.
    }
  }
  return <FigureEvidencePage table={table} id={id} initialReport={initialReport} />;
}
