'use client';

import { createContext, useContext } from 'react';

// The one Create box (ADR-0406): the request-time `oneCreateBox` runtime key. Off is today's Create screen, untouched.
const OneCreateBox = createContext(false);

export function OneCreateBoxProvider({ enabled, children }) {
  return <OneCreateBox.Provider value={enabled === true}>{children}</OneCreateBox.Provider>;
}

export function useOneCreateBox() {
  return useContext(OneCreateBox);
}
