import { rawText } from '../../../lib/i18n/translate';
import { subscribeCacheUser } from '../../../lib/appCache';
import { brandStore } from '../../../lib/publishBrand';
import { publishScope, usePublishRole } from '../../../lib/usePublishRole';
import { canPublish } from '../../../lib/publishDashboard';
import { Text as StatusText } from '../../../components/ui/Text';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { WorkflowEditor } from '../../../components/publish/WorkflowEditor';
import { touchTarget } from '../../../lib/a11y';
import { type ApiClient } from '../../../lib/api';
import { formatLocale, t } from '../../../lib/i18n';
import {
    deleteWorkflow, draftOf, fetchWorkflows, fetchWorkflowPlan, planManagementKey, planPeriodKey, saveWorkflow, workflowErrorKey,
    type Workflow, type WorkflowDraft, type WorkflowPlan,
} from '../../../lib/publishWorkflows';
import { PlanLocked } from '../../../components/publish/PlanLocked';
import { isPlanLockKey } from '../../../lib/publishPlanLocked';
import { usePublishApi } from '../../../lib/usePublishApi';
import { colors, LIST_END_PADDING } from '../../../theme';

type ReadState<T> = { api: ApiClient; value: T | null; message: string | null };
const displayDate = (value: string | null): string => value ? new Date(value).toLocaleDateString(formatLocale()) : t('publishWorkflows.unknown');
const displayNumber = (value: number | null): string => value === null ? t('publishWorkflows.unknown') : value.toLocaleString(formatLocale());

export default function Workflows() {
    const api = usePublishApi();
    const role = usePublishRole(api);
    const canWrite = role !== null && canPublish(role);
    const canWriteRef = useRef(canWrite); canWriteRef.current = canWrite;
    const generation = useRef(0), currentApi = useRef(api), running = useRef(false);
    currentApi.current = api;
    const [scopeTick, setScopeTick] = useState(0);
    function guard() {
        const version = generation.current, scope = publishScope();
        return () => version === generation.current && scope === publishScope() && currentApi.current === api;
    }
    const [workflows, setWorkflows] = useState<ReadState<Workflow[]> | null>(null);
    const [plan, setPlan] = useState<ReadState<WorkflowPlan> | null>(null);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [reload, setReload] = useState(0);
    // Editing and switching on or off save the whole workflow, like the web (PUT); a new one starts from this blank draft.
    const [editing, setEditing] = useState<string | 'new' | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const BLANK: WorkflowDraft = { id: null, accountId: null, name: '', kind: null, matchMode: 'contains', keyword: '', replyText: '', enabled: true };

    useEffect(() => {
        const reset = () => {
            generation.current++; canWriteRef.current = false; running.current = false;
            setWorkflows(null); setPlan(null); setExpanded(null); setEditing(null); setBusy(false); setNote(null);
            setScopeTick(n => n + 1);
        };
        const userOff = subscribeCacheUser(reset), brandOff = brandStore.subscribe(reset);
        return () => { generation.current++; canWriteRef.current = false; userOff(); brandOff(); };
    }, []);

    async function write(run: () => Promise<unknown>) {
        if (running.current || !canWriteRef.current) return;
        const valid = guard(); running.current = true;
        setBusy(true);
        setNote(null);
        try {
            await run();
            if (!valid()) return;
            setEditing(null);
            setReload((n) => n + 1);
        } catch (err) {
            if (valid()) setNote(t(workflowErrorKey(err)));
        } finally {
            if (valid()) { running.current = false; setBusy(false); }
        }
    }

    const toggle = (w: Workflow, enabled: boolean) => write(() => saveWorkflow(api, { ...draftOf(w), enabled }));
    const confirmDelete = (w: Workflow) => {
        if (!canWriteRef.current) return;
        const valid = guard();
        Alert.alert(t('publish.deletethisworkflow'), t('publish.itstopssuggestingrepliesThiscannotbe'), [
            { text: t('publish.cancel2'), style: 'cancel' },
            { text: t('publish.delete'), style: 'destructive', onPress: () => { if (valid()) void write(() => deleteWorkflow(api, w.id)); } },
        ]);
    };

    useFocusEffect(useCallback(() => {
        // Drop old-brand results on focus/refresh, and ignore requests completed after blur or a brand change.
        let active = true;
        const valid = guard();
        setWorkflows(null);
        setPlan(null);
        setExpanded(null);
        void fetchWorkflows(api).then(
            (value) => { if (active && valid()) setWorkflows({ api, value, message: null }); },
            (error) => { if (active && valid()) setWorkflows({ api, value: null, message: workflowErrorKey(error) }); },
        );
        // Independent reads: a closed inbox must not hide a person's plan status.
        void fetchWorkflowPlan(api).then(
            (value) => { if (active && valid()) setPlan({ api, value, message: value ? null : 'publishWorkflows.unavailable' }); },
            (error) => { if (active && valid()) setPlan({ api, value: null, message: workflowErrorKey(error) }); },
        );
        return () => { active = false; };
    }, [api, reload, scopeTick]));

    const currentWorkflows = workflows?.api === api ? workflows : null;
    const currentPlan = plan?.api === api ? plan : null;


    return (
        <View style={styles.screen}>
            <Stack.Screen options={{ title: t('publishWorkflows.title') }} />
            {!canWrite ? <Text style={styles.muted}>{t('publishOps.readOnly')}</Text> : null}
            <FlatList
                data={currentWorkflows?.value ?? []}
                keyExtractor={(item) => item.id}
                extraData={[expanded, editing, busy]}
                contentContainerStyle={styles.content}
                ListHeaderComponent={
                    <View style={styles.section}>
                        <Text accessibilityRole="header" style={styles.heading}>{t('publishWorkflows.title')}</Text>
                        <Pressable accessibilityRole="button" style={[styles.action, touchTarget]} onPress={() => setReload((n) => n + 1)}>
                            <Text style={styles.link}>{t('publishWorkflows.refresh')}</Text>
                        </Pressable>
                        {canWrite && currentWorkflows?.value ? (
                            editing === 'new' ? (
                                <View style={styles.card}>
                                    <Text accessibilityRole="header" style={styles.name}>{t('publish.newworkflow')}</Text>
                                    <WorkflowEditor initial={BLANK} busy={busy} onSave={(d) => void write(() => saveWorkflow(api, d))} onCancel={() => setEditing(null)} />
                                </View>
                            ) : (
                                <Pressable accessibilityRole="button" style={[styles.action, touchTarget]} onPress={() => setEditing('new')}>
                                    <Text style={styles.link}>{t('publish.newworkflow2')}</Text>
                                </Pressable>
                            )
                        ) : null}
                        {note ? <StatusText variant="inherit" style={styles.muted} accessibilityRole="alert">{note}</StatusText> : null}
                        <PlanCard state={currentPlan} />
                    </View>
                }
                ListEmptyComponent={
                    currentWorkflows?.message && isPlanLockKey(currentWorkflows.message) ? <PlanLocked message={t(currentWorkflows.message)} /> :
                    <StatusText variant="inherit" style={styles.muted} accessibilityLiveRegion="polite">
                        {t(currentWorkflows?.message ?? (currentWorkflows ? 'publishWorkflows.empty' : 'publishWorkflows.loading'))}
                    </StatusText>
                }
                renderItem={({ item }) => (
                    <View style={styles.card}>
                        <View style={styles.titleRow}>
                            <Text accessibilityRole="header" style={[styles.name, styles.titleText]}>{item.name || t('publishWorkflows.unnamed')}</Text>
                            {item.enabled !== null ? (
                                <Switch
                                    accessibilityLabel={rawText(`${item.name || t('publishWorkflows.unnamed')}: ${t(item.enabled ? 'publishWorkflows.on' : 'publishWorkflows.off')}`)}
                                    value={item.enabled}
                                    disabled={!canWrite || busy}
                                    onValueChange={(on) => void toggle(item, on)}
                                    trackColor={{ true: colors.accent, false: colors.border }}
                                />
                            ) : null}
                        </View>
                        <Text style={styles.body}>{t('publishWorkflows.status', {
                            state: t(item.enabled === null ? 'publishWorkflows.unknown' : item.enabled ? 'publishWorkflows.on' : 'publishWorkflows.off'),
                        })}</Text>
                        <Text style={styles.body}>{t('publishWorkflows.trigger', {
                            kind: t(`publishWorkflows.kind.${item.kind}`), match: t(`publishWorkflows.match.${item.matchMode}`),
                            keyword: item.keyword || t('publishWorkflows.unknown'),
                        })}</Text>
                        <Text style={styles.muted}>{t('publishWorkflows.suggestions', { count: displayNumber(item.suggestionCount) })}</Text>
                        <Text style={styles.muted}>{t('publishWorkflows.lastEdited', { date: displayDate(item.updatedAt) })}</Text>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={rawText(t('publishWorkflows.detailsLabel', { name: item.name || t('publishWorkflows.unnamed') }))}
                            accessibilityState={{ expanded: expanded === item.id }}
                            style={[styles.action, touchTarget]}
                            onPress={() => setExpanded(expanded === item.id ? null : item.id)}
                        >
                            <Text style={styles.link}>{t(expanded === item.id ? 'publishWorkflows.hideDetails' : 'publishWorkflows.details')}</Text>
                        </Pressable>
                        {canWrite ? (editing === item.id ? (
                            <WorkflowEditor initial={draftOf(item)} busy={busy} onSave={(d) => void write(() => saveWorkflow(api, d))} onCancel={() => setEditing(null)} />
                        ) : (
                            <View style={styles.titleRow}>
                                <Pressable accessibilityRole="button" disabled={!canWrite || busy} style={[styles.action, touchTarget]} onPress={() => setEditing(item.id)}><Text style={styles.link}>{t('publish.edit')}</Text></Pressable>
                                <Pressable accessibilityRole="button" disabled={!canWrite || busy} style={[styles.action, touchTarget]} onPress={() => confirmDelete(item)}><Text style={styles.danger}>{t('publish.delete')}</Text></Pressable>
                            </View>
                        )) : null}
                        {expanded === item.id ? (
                            <View style={styles.section}>
                                <Text style={styles.body}>{item.allAccounts ? t('publishWorkflows.allAccounts') : t('publishWorkflows.accounts', {
                                    account: [item.network, item.accountName].filter(Boolean).join(' · ') || t('publishWorkflows.unknown'),
                                })}</Text>
                                <Text accessibilityRole="header" style={styles.name}>{t('publishWorkflows.reply')}</Text>
                                <Text style={styles.body}>{item.replyText || t('publishWorkflows.unknown')}</Text>
                            </View>
                        ) : null}
                    </View>
                )}
            />
        </View>
    );
}

function PlanCard({ state }: { state: ReadState<WorkflowPlan> | null }) {
    const plan = state?.value;
    const managementKey = plan ? planManagementKey(plan.source) : null;
    return (
        <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.heading}>{t('publishWorkflows.planTitle')}</Text>
            {!plan ? <Text style={styles.muted}>{t(state?.message ?? 'publishWorkflows.loading')}</Text> : (
                <>
                    <Text style={styles.body}>{t('publishWorkflows.currentPlan', { plan: t(`publishWorkflows.tier.${plan.tier}`) })}</Text>
                    {plan.tier === 'publish' && plan.periodEnd ? <Text style={styles.body}>{t(planPeriodKey(plan), { date: displayDate(plan.periodEnd) })}</Text> : null}
                    <Text style={styles.body}>{plan.accountLimit === null ? t('publishWorkflows.unlimitedAccounts') : t('publishWorkflows.accountLimit', { count: displayNumber(plan.accountLimit) })}</Text>
                    <Text style={styles.body}>{t('publishWorkflows.analyticsDays', { count: displayNumber(plan.analyticsDays) })}</Text>
                    <Text style={styles.body}>{t('publishWorkflows.bestTime', {
                        state: t(plan.bestTimeEnabled === null ? 'publishWorkflows.unknown' : plan.bestTimeEnabled ? 'publishWorkflows.enabled' : 'publishWorkflows.disabled'),
                    })}</Text>
                    {managementKey ? <Text style={styles.muted}>{t(managementKey)}</Text> : null}
                </>
            )}
        </View>
    );
}

// No custom animation, including the inline detail view and loading state.
const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 8 },
    content: { gap: 12, paddingBottom: LIST_END_PADDING },
    section: { gap: 8 },
    card: { gap: 6, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, padding: 14 },
    heading: { color: colors.text, fontSize: 18, fontWeight: '700' },
    name: { color: colors.text, fontSize: 16, fontWeight: '600' },
    body: { color: colors.body, fontSize: 14 },
    muted: { color: colors.muted, fontSize: 13, paddingVertical: 2 },
    action: { minWidth: 44, paddingHorizontal: 8 },
    link: { color: colors.accent, textDecorationLine: 'underline' },
    danger: { color: colors.danger, textDecorationLine: 'underline' },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    titleText: { flex: 1 },
});
