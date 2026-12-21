import { createContext } from 'react';
import type { HardPaywallState } from './hardPaywall';

// Vibe reads the signed-in gate's decision without starting a second balance request.
export const GateStateContext = createContext<HardPaywallState>('checking');
