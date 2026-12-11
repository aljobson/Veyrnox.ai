import { Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useYourWins } from '../../lib/useYourWins';
import { colors, fonts } from '../../theme';

export default function WinsScreen() {
    const { data, loading } = useYourWins();
    return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: 'Your wins' }} />
        <Text accessibilityRole="header" style={styles.heading}>Your wins</Text>
        {loading ? <Text style={styles.muted}>Loading…</Text> : !data ? <Text style={styles.muted}>Your wins are not available right now.</Text> : <>
            <View style={styles.grid}>
                <Stat label="Creations" value={data.all.creations.total} />
                <Stat label="Posts published" value={data.all.posts} />
                <Stat label="Credits used" value={data.all.credits_used} />
                <Stat label="Video seconds" value={data.all.video_seconds} />
            </View>
        </>}
    </ScrollView>;
}

function Stat({ label, value }: { readonly label: string; readonly value: number }) {
    return <View style={styles.stat}><Text style={styles.number}>{value}</Text><Text style={styles.label}>{label}</Text></View>;
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 18, gap: 18 },
    heading: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 38, lineHeight: 42 },
    muted: { color: colors.muted, fontSize: 15 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    stat: { width: '48%', minHeight: 118, justifyContent: 'center', gap: 5, padding: 16, borderRadius: 18, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    number: { color: colors.text, fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
    label: { color: colors.body, fontSize: 14, fontWeight: '700' },
});
