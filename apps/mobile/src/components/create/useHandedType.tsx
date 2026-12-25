import { useState } from 'react';
import { useRouter } from 'expo-router';
import { t } from '../../lib/i18n';
import { handedRoute, wordsOver, type HandedType } from '../../lib/oneCreateBox';
import { Button } from '../ui';
import { ComposerStatus } from './ComposerStatus';
import { createTypeLabel } from './CreateTypeTabs';

/**
 * Song and Music Video open their own screen. `words` null is today's Create, which hands nothing on. In the one box the words
 * go along; words too long are never cut without a word: the notice says by how much, and still offers the way there.
 * `inPlace` is for a page that gives way to the other one.
 */
export function useHandedType(flush: () => Promise<void>, inPlace = false) {
    const router = useRouter();
    const [refused, setRefused] = useState<HandedType | null>(null);
    const go = async (type: HandedType, words = '') => { setRefused(null); await flush(); if (inPlace) router.replace(handedRoute(type, words)); else router.push(handedRoute(type, words)); };
    const hand = async (type: HandedType, words: string | null) => {
        if (wordsOver(type, words ?? '')) setRefused(type); else await go(type, words ?? '');
    };
    // Its own line under the choices, so it never takes the place of an error, a retry or a low balance.
    const notice = (words: string) => {
        const over = refused ? wordsOver(refused, words) : 0;
        return refused && over ? <ComposerStatus messages={[{ text: t('facelessReel.over', { over }), danger: true, testID: 'create-type-refused',
            action: <Button variant="tertiary" label={createTypeLabel(refused)} onPress={() => void go(refused)} /> }]} /> : null;
    };
    return { hand, notice, clear: () => setRefused(null) };
}
