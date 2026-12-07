import { HStack, Overlay, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { activityBackgroundTint, font, foregroundStyle, hidden, fixedSize, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity } from 'expo-widgets';

// Props are plain numbers and strings: the Lock Screen and Dynamic Island render this without the app running.
// The countdown is a system timer (Text timerInterval), so it keeps counting after the app is closed.
export type GenerationEtaLiveActivityProps = {
    title: string;
    caption: string;
    startMs: number;
    endMs: number;
    settled: 'running' | 'done' | 'failed';
    settledLabel: string;
};

const green = '#34C759';
const secondary = '#A7A7AD';

const GenerationEtaLiveActivity = createLiveActivity<GenerationEtaLiveActivityProps>('VeyrnoxGenerationEta', (props, environment) => {
    'widget';
    const accent = environment.isLuminanceReduced ? '#FFFFFF' : green;
    const running = props.settled === 'running';
    const lower = new Date(props.startMs);
    const upper = new Date(props.endMs);
    const timer = (
        <Overlay alignment="trailing" modifiers={[monospacedDigit(), fixedSize({ horizontal: true, vertical: false })]}>
            <Text modifiers={[hidden()]}>00:00</Text>
            <Overlay.Content>
                <Text timerInterval={{ lower, upper }} countsDown modifiers={[font({ weight: 'semibold' }), foregroundStyle('#FFFFFF')]} />
            </Overlay.Content>
        </Overlay>
    );
    const result = <Text modifiers={[font({ weight: 'semibold' }), foregroundStyle(accent)]}>{props.settledLabel}</Text>;
    return {
        banner: (
            <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 14 }), activityBackgroundTint('#101311')]}>
                <HStack alignment="center" spacing={8}>
                    <Text modifiers={[font({ weight: 'bold' }), foregroundStyle('#FFFFFF')]}>{props.title}</Text>
                    <Spacer />
                    {running ? timer : result}
                </HStack>
                <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>{props.caption}</Text>
            </VStack>
        ),
        compactLeading: <Text modifiers={[font({ weight: 'bold' }), foregroundStyle(accent)]}>✦</Text>,
        compactTrailing: running ? timer : result,
        minimal: <Text modifiers={[font({ weight: 'bold' }), foregroundStyle(accent)]}>✦</Text>,
        expandedLeading: <Text modifiers={[font({ weight: 'bold' }), foregroundStyle(accent)]}>✦ {props.title}</Text>,
        expandedTrailing: running ? timer : result,
        expandedBottom: <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>{props.caption}</Text>,
    };
});

export default GenerationEtaLiveActivity;
