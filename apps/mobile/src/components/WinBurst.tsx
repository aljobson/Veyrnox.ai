import { useState } from 'react';
import { View } from 'react-native';
import { Confetti } from './CelebrationHost';
import { READY_MOTION_MS } from './ReadyCard';
import { VeyCharacter } from './VeyCharacter';
import { useReducedMotion } from './ui/useReducedMotion';

/** Vey and confetti inside an open sheet, where the app's own celebration card would be hidden underneath it. */
export function WinBurst() {
    const reduced = useReducedMotion();
    const [height, setHeight] = useState(0);
    return <View testID="win-burst" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ alignItems: 'center' }}
        onLayout={event => setHeight(event.nativeEvent.layout.height)}>
        <VeyCharacter width={88} mood={reduced ? 'cheer' : 'clap'} still={reduced} />
        {reduced || !height ? null : <Confetti durationMs={READY_MOTION_MS} originTop={height / 2} />}
    </View>;
}
