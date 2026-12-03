'use client';
import { useFirstRunEnabled } from '../_components/FirstRunFlag';

// ADR-0380 phase 5: true when Create prints its price once, in the receipt, under the kind's artwork.
export const useReceiptLayout = useFirstRunEnabled;
