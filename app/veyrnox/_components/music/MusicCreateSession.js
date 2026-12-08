'use client';
import { createContext, useContext } from 'react';
export const MusicCreateSession = createContext({});
export const useMusicCreateSession = () => useContext(MusicCreateSession);
