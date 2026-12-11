import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import { useYourWins } from '../../lib/useYourWins';
import { nextMilestone } from '../../lib/yourWins';

const milestoneName = (key: string) => key === 'first_post' ? 'First post published' : key.replaceAll('_', ' ');

export function YourWinsCard() {
    const router = useRouter();
    const { data, loading } = useYourWins();
    if (!data) return loading ? <View style={[styles.card, styles.placeholder]} accessibilityElementsHidden /> : null;
    const next = nextMilestone(data);
    const width = next && next.target > 0 ? `${Math.min(100, Math.max(0, next.progress / next.target * 100))}%` : '0%';
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Your wins. ${data.all.creations.total} creations. ${data.all.posts} posts published.`}
            onPress={() => router.push('/wins')}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        >
            <Text style={styles.title}>Your wins</Text>
            <View style={styles.stats}>
                <View style={styles.stat}><Text style={styles.number}>{data.all.creations.total}</Text><Text style={styles.label}>Creations</Text></View>
                <View style={styles.stat}><Text style={styles.number}>{data.all.posts}</Text><Text style={styles.label}>Posts published</Text></View>
            </View>
            {next ? <>
                <Text style={styles.next}>Next: {milestoneName(next.key)} · {next.progress} of {next.target}</Text>
                <View style={styles.track}><View style={[styles.fill, { width }]} /></View>
            </> : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: { overflow: 'hidden', gap: 14, padding: 17, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
    placeholder: { minHeight: 174 },
    pressed: { opacity: 0.86, transform: [{ scale: 0.994 }] },
    title: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 25, lineHeight: 29, letterSpacing: -0.6 },
    stats: { flexDirection: 'row', gap: 24 },
    stat: { flex: 1, gap: 2 },
    number: { color: colors.text, fontSize: 31, lineHeight: 35, fontWeight: '800', fontVariant: ['tabular-nums'] },
    label: { color: colors.body, fontSize: 13, lineHeight: 18, fontWeight: '700' },
    next: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '700' },
    track: { height: 6, overflow: 'hidden', borderRadius: 3, backgroundColor: colors.border },
    fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
});
