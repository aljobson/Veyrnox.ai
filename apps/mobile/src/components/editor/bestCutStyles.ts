import { StyleSheet } from 'react-native';
import { ds, studioColors as colors } from '../../theme';

const card = { gap: ds.space.md, padding: ds.space.lg, borderRadius: ds.radius.lg, backgroundColor: colors.surface } as const;
const row = { flexDirection: 'row', alignItems: 'center' } as const;

/** Shared by the first page and the settings page of Best Cut. */
export const styles = StyleSheet.create({
    header: { ...row, minHeight: 52, justifyContent: 'space-between' },
    headerButton: { width: 44, height: 44, borderRadius: ds.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    batchAction: { minHeight: 44, minWidth: 96, alignItems: 'flex-end', justifyContent: 'center' },
    heroPreview: { height: 260, overflow: 'hidden', borderRadius: ds.radius.lg, backgroundColor: colors.background },
    emptyPreview: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: ds.space.md, paddingHorizontal: ds.space.xxl, backgroundColor: colors.surface },
    heroCopy: { alignItems: 'center', gap: ds.space.xs },
    centred: { textAlign: 'center' },
    links: { ...row, flexWrap: 'wrap', justifyContent: 'center', columnGap: ds.space.xxl },
    link: { ...row, minHeight: 44, justifyContent: 'center', gap: ds.space.sm },
    card,
    heading: { ...row, justifyContent: 'space-between', gap: ds.space.md },
    shrink: { flex: 1, minWidth: 0, gap: ds.space.xs },
    clipStrip: { gap: ds.space.sm },
    clipPill: { ...row, width: 220, minHeight: 52, gap: ds.space.sm, paddingHorizontal: ds.space.md, borderRadius: ds.radius.md, backgroundColor: colors.background },
    skipped: { gap: ds.space.xs },
    sources: { flexDirection: 'row', gap: ds.space.sm },
    source: { flex: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: ds.space.xs, paddingHorizontal: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: colors.background },
    addField: { ...row, flex: 1, minHeight: 52, justifyContent: 'center', gap: ds.space.sm, borderRadius: ds.radius.md, backgroundColor: colors.accentSoft },
    input: { minHeight: 112, color: colors.text, borderRadius: ds.radius.md, padding: ds.space.md, textAlignVertical: 'top', backgroundColor: colors.background },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    outlined: { ...card, borderWidth: 1, borderColor: colors.accent },
    consent: { ...card, flexDirection: 'row', alignItems: 'flex-start' },
    footer: { gap: ds.space.sm, paddingTop: ds.space.md, backgroundColor: colors.background },
    footerRow: { ...row, gap: ds.space.md },
    back: { width: 56, height: 56, borderRadius: ds.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    fill: { flex: 1 },
    create: { minHeight: 56, borderRadius: ds.radius.pill },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.7 },
});
