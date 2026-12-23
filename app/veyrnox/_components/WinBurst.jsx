'use client';
import { useEffect } from 'react';
import { useReducedMotion } from 'motion/react';
import { playCelebrationSound } from '../_lib/celebrationSound';
import { ConfettiBurst } from './ConfettiBurst';
import VeyCharacter from './VeyCharacter';

/** Vey and confetti inside an open dialog, where the page's own celebration card would be hidden behind it. */
export function WinBurst() {
  const reduced = useReducedMotion();
  useEffect(() => { playCelebrationSound(); }, []);
  return <div data-win-burst aria-hidden="true" className="mx-auto w-24">
    {reduced ? null : <ConfettiBurst />}
    <VeyCharacter pose="cheer" mood="happy" reducedMotion={reduced !== false} />
  </div>;
}
