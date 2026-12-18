import { createContext } from 'react';

// Keep quote labels independent of the native purchase SDK.
export const GenerationAccessContext = createContext({
    generationActive: false,
    generationAccessResolved: false,
});
