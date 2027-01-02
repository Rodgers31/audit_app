'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { TYPED_YEARS, type Years } from '@/lib/years';

const Context = createContext<Years>(TYPED_YEARS);

/**
 * Gives a page the years its server read. The server and the browser then ask
 * for the same figures, so nothing is read twice and nothing changes in front
 * of the reader.
 */
export const YearsProvider = ({ years, children }: { years: Years; children: ReactNode }) => <Context.Provider value={years}>{children}</Context.Provider>;

export const useYears = () => useContext(Context);
