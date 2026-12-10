'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { SeasonInfo } from '@/lib/market/season';

// The season the server read for this page (lib/market/season.ts): the same value on the server and in the browser,
// so seasonal parts never differ between the two renders.
const SeasonContext = createContext<SeasonInfo | null>(null);

export function SeasonProvider({ value, children }: { value: SeasonInfo | null; children: ReactNode }) {
  return <SeasonContext.Provider value={value}>{children}</SeasonContext.Provider>;
}

export const useSeason = () => useContext(SeasonContext);
