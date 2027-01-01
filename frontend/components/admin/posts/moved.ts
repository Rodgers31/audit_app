import { redirect } from 'next/navigation';

/** Sends an old address to its new one, with everything that was behind the question mark. */
export async function moved(to: string, search: Promise<Record<string, string | string[] | undefined>>): Promise<never> {
  const query = new URLSearchParams(Object.entries(await search).flatMap(([name, value]) => [value ?? []].flat().map(one => [name, one]))).toString();
  redirect(query ? `${to}?${query}` : to);
}
