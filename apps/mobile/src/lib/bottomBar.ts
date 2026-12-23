import { createContext, useContext } from 'react';

/** Height of the app's bottom bar under the open page; 0 where the bar is not shown. */
export const BottomBarHeight = createContext(0);

/** The bottom inset for a control docked to the end of a page: the app bar below it already clears the home indicator. Sheets cover the bar, so they keep the device's own inset. */
export const useDockInset = (deviceBottom: number): number => useContext(BottomBarHeight) > 0 ? 0 : deviceBottom;
