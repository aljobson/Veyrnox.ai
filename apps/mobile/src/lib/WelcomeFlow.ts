import { createContext, useContext } from 'react';
import type { Href } from 'expo-router';

// The signed-in stack owns the pending tool, never a URL supplied by a deep link.
export const WelcomeFlow = createContext<{
    deferTool: (href: Href) => void;
    finishVibe: () => Href | undefined;
} | null>(null);
export const useWelcomeFlow = () => useContext(WelcomeFlow);
