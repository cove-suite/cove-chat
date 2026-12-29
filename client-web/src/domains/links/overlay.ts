import type { ReactNode } from 'react';
import { create } from 'zustand';

/** What a link puts over the app (the call question). Filled by lazy code, drawn by the app page. */
export const useLinkOverlay = create<{ node: ReactNode }>(() => ({ node: null }));
