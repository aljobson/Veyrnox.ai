import { rawText } from '../../../lib/i18n/translate';
import { fetchPublishPlan } from '../../../lib/publishPlan';
import { planManagementKey } from '../../../lib/publishWorkflows';
import { directionalStyle } from '../../../lib/rtl';
import { Button, Card, Text, PriceText, VividCard, themedStyles, useThemedStyles } from '../../../components/ui';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { useBilling } from '../../../billing/BillingProvider';
import { heldPlanText } from '../../../components/paywall/pendingPlanText';
import { StorePrice } from '../../../components/paywall/PlanPrice';
import { TrialTimeline } from '../../../components/paywall/TrialTimeline';
import { runExclusiveRestore } from '../../../billing/storePurchaseStore';
import { paidPublishPackages, subscriptionDays } from '../../../billing/paidOffer';
import { acceptOffer } from '../../../billing/acceptedOffer';
import { paywallsEnabled } from '../../../billing/paywallGate';
import { renewalTerms, toDisplayPackages, type Interval } from '../../../lib/billing';
import { cadenceValueLines } from '../../../lib/creditOffers';
import { formatLocale, t } from '../../../lib/i18n';
import { MENU_ICONS, type MenuIcon } from '../../../lib/menuIcons';
import { defaultCadence } from '../../../lib/planCadence';
import { trialThenLine } from '../../../lib/trialCopy';
import { fetchAccounts, fetchPosts, publishErrorMessage, type PublishAccountsState, type PublishPost } from '../../../lib/publish';
import { brandStore, fetchBrands, reconcileBrand, roleLabel, type Brand } from '../../../lib/publishBrand';
import { accessNotice, accountsRenewingSoon, canConnectAccounts, canPublish, hasPublishPlan, publishDestinations, nextUpTitle, publishSummary, type PublishDestinationId } from '../../../lib/publishDashboard';
import { PublishingWins } from '../../../components/publish/PublishingWins';
import { usePublishApi } from '../../../lib/usePublishApi';
import { VeyCardPeek, peekRoom } from '../../../components/VeyCardPeek';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';
import { ds, VIVID_HUES, type VividHue } from '../../../theme';

const PLAN_LABEL: Record<Interval, string> = { week: 'unlock.plan.week', month: 'unlock.plan.month', year: 'unlock.plan.year' };
const store = Platform.OS === 'ios' ? 'ios' : 'android';
const GROUPS = ['work', 'engage', 'grow', 'manage'] as const;
type Group = (typeof GROUPS)[number];
type Destination = { readonly group: Group; readonly icon: MenuIcon; readonly path: Href; readonly title: string; readonly body: string };

const DESTINATIONS: Record<PublishDestinationId, Destination> = {
    accounts: { group: 'manage', icon: 'user', path: '/publish/accounts', title: 'plan.menu.accounts', body: 'publishHome.tool.accounts' },
    posts: { group: 'work', icon: 'send', path: '/publish/posts', title: 'plan.menu.posts', body: 'publishHome.tool.posts' },
    calendar: { group: 'work', icon: 'squares', path: '/publish/calendar', title: 'calendar.title', body: 'publishHome.tool.calendar' },
    analytics: { group: 'grow', icon: 'trophy', path: '/publish/analytics', title: 'analytics.title', body: 'publishHome.tool.analytics' },
    bestTime: { group: 'grow', icon: 'sparkle', path: '/publish/best-time', title: 'plan.menu.bestTime', body: 'publishHome.tool.bestTime' },
    drafts: { group: 'work', icon: 'bookmark', path: '/publish/drafts', title: 'drafts.title', body: 'publishHome.tool.drafts' },
    approvals: { group: 'manage', icon: 'thumbsUp', path: '/publish/approvals', title: 'approvals.title', body: 'publishHome.tool.approvals' },
    brands: { group: 'manage', icon: 'palette', path: '/publish/brands', title: 'brands.title', body: 'publishHome.tool.brands' },
    inbox: { group: 'engage', icon: 'chat', path: '/publish/inbox', title: 'inbox.title', body: 'publishHome.tool.inbox' },
    contacts: { group: 'engage', icon: 'user', path: '/publish/contacts', title: 'contacts.title', body: 'publishHome.tool.contacts' },
    workflows: { group: 'engage', icon: 'wrench', path: '/publish/workflows', title: 'publishWorkflows.title', body: 'publishHome.tool.workflows' },
    smartlink: { group: 'grow', icon: 'play', path: '/publish/smartlink', title: 'smartlink.title', body: 'publishHome.tool.smartlink' },
    queues: { group: 'work', icon: 'squares', path: '/publish/queues', title: 'queues.title', body: 'publishHome.tool.queues' },
    autolists: { group: 'work', icon: 'folder', path: '/publish/autolists', title: 'autolists.title', body: 'publishHome.tool.autolists' },
    reports: { group: 'grow', icon: 'slate', path: '/publish/reports', title: 'reports.title', body: 'publishHome.tool.reports' },
    ads: { group: 'grow', icon: 'flag', path: '/publish/ads', title: 'ads.title', body: 'publishHome.tool.ads' },
    commerce: { group: 'grow', icon: 'coins', path: '/publish/commerce', title: 'commerce.title', body: 'publishHome.tool.commerce' },
    team: { group: 'manage', icon: 'user', path: '/publish/team', title: 'team.title', body: 'publishHome.tool.team' },
    activity: { group: 'manage', icon: 'bookmark', path: '/publish/activity', title: 'activity.title', body: 'publishHome.tool.activity' },
    developer: { group: 'manage', icon: 'wrench', path: '/publish/developer', title: 'dev.row', body: 'publishHome.tool.developer' },
};

const when = (iso: string | null): string => iso ? new Date(iso).toLocaleString(formatLocale(undefined), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

export default function Publish() {
    const styles = useThemedStyles(sheets);
    const { api: baseApi } = useAuth();
    const api = usePublishApi();
    const router = useRouter();
    const selectedBrand = useSyncExternalStore(brandStore.subscribe, brandStore.get, () => null);
    const { status: billingStatus, offerings, canPurchase, canRestore, publishActive, publishConfirmed, purchase, restore, refreshSales } = useBilling();
    useFocusEffect(useCallback(() => { void refreshSales(); }, [refreshSales]));
    const [plan, setPlan] = useState<Awaited<ReturnType<typeof fetchPublishPlan>> | null>(null);
    const managementKey = plan?.tier === 'publish' ? planManagementKey(plan.source) : null;
    const [data, setData] = useState<PublishAccountsState | null>(null);
    const [posts, setPosts] = useState<PublishPost[]>([]);
    const [postsFailed, setPostsFailed] = useState(false);
    const [brands, setBrands] = useState<Brand[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    // A purchase can start a second read while the first is out; only the newest may draw the page.
    const newestLoad = useRef(0);
    const load = useCallback(async () => {
        const turn = ++newestLoad.current;
        try {
            setPlan(null);
            const nextData = await fetchAccounts(api);
            const [nextPosts, nextBrands, nextPlan] = await Promise.all([
                fetchPosts(api).catch(() => null),
                fetchBrands(baseApi).catch(() => null),
                (hasPublishPlan(nextData) || publishActive) && nextData.plansEnabled ? fetchPublishPlan(baseApi) : Promise.resolve(null),
            ]);
            if (turn !== newestLoad.current) return;
            setData(nextData);
            setPlan(nextPlan);
            setPostsFailed(!nextPosts);
            if (nextPosts) setPosts(nextPosts);
            if (nextBrands) {
                reconcileBrand(nextBrands);
                setBrands(nextBrands);
            }
            setError(null);
        } catch (err) {
            if (turn === newestLoad.current) setError(publishErrorMessage(err));
        }
    }, [api, baseApi, publishActive]);

    // Read again when the server has a plan just bought: until then it answers with the free menu.
    useFocusEffect(useCallback(() => { void load(); }, [load, publishConfirmed]));

    const summary = useMemo(() => data ? publishSummary(data, posts) : null, [data, posts]);
    const renewing = useMemo(() => data ? accountsRenewingSoon(data.accounts) : [], [data]);
    const visible = useMemo(() => data ? publishDestinations(data) : [], [data]);
    const chosenBrand = selectedBrand ? brands.find((brand) => brand.id === selectedBrand) ?? null : null;
    const brandName = chosenBrand?.label ?? t('brands.mine');
    const paid = data ? hasPublishPlan(data) || publishActive : publishActive;
    // Only a known Publish plan with verified store terms is offered.
    const paidPackages = paidPublishPackages(offerings?.all.publish?.availablePackages ?? []);
    const trialIds = new Set(paidPackages.filter(pkg => subscriptionDays(pkg.product) === 3).map(pkg => pkg.product.identifier));
    const plans = toDisplayPackages(paidPackages).map(plan => ({ ...plan, trialDays: trialIds.has(plan.productId) ? 3 : null })).filter((plan) => plan.interval !== null);
    const chosenPlan = plans.find((plan) => plan.id === (selectedPlan ?? plans.find((item) => item.interval === defaultCadence(plans))?.id)) ?? null;
    const trialThen = trialThenLine(chosenPlan);
    const canCreate = data ? canPublish(data.brandRole) : false;
    // Social OAuth currently belongs to the person's default brand. Never send a client-brand collaborator through a
    // flow that would silently connect the account somewhere else, and respect the account limit before offering it.
    const canConnect = data ? canConnectAccounts(data, selectedBrand) : false;
    const primaryPath: Href = summary?.connected && canCreate ? '/publish/compose' : canConnect ? '/publish/connect' : '/publish/accounts';
    const primaryLabel = summary?.connected && canCreate ? t('publishHome.newPost') : canConnect ? t('publishHome.connectAccount') : t('plan.menu.accounts');
    const primaryIcon: MenuIcon = summary?.connected && canCreate ? 'send' : 'user';

    async function subscribe() {
        const pkg = paidPackages.find((item) => item.identifier === chosenPlan?.id);
        if (!pkg || busy) return;
        setBusy(true);
        setMessage(null);
        try {
            const accepted = acceptOffer(pkg, 'publish', null);
            if (!accepted) throw new Error('offer_unavailable');
            const result = await purchase(pkg, undefined, accepted);
            if (result === 'purchased') {
                setMessage(t('plan.thanks'));
                await load();
            } else if (result === 'pending') {
                setMessage(heldPlanText(pkg.product.identifier));
            }
        } catch (error) {
            setMessage(t(error instanceof Error && error.message === 'purchase_busy' ? 'paywallOffer.busy' : 'plan.notCompleted'));
        } finally {
            setBusy(false);
        }
    }

    async function onRestore() {
        setBusy(true);
        setMessage(null);
        try {
            // Shares the purchase lock and reports only what this account's own entitlement proves.
            // Only a Publish entitlement counts here: a restore that found only Generation is not "Restored".
            const verdict = await runExclusiveRestore(lease => restore(lease, 'publish'));
            if (verdict === 'stale') return; // The account changed while it ran: this screen no longer speaks for it.
            setMessage(t(verdict === 'restored' ? 'plan.restored'
                : verdict === 'none' ? 'paywallOffer.none'
                : verdict === 'busy' ? 'paywallOffer.busy' : 'paywallOffer.restorePending'));
            if (verdict !== 'busy') await load();
        } catch {
            setMessage(t('plan.restoreFailed'));
        } finally {
            setBusy(false);
        }
    }

    return (
        <ScrollView
            style={styles.screen}
            contentContainerStyle={styles.body}
            refreshControl={<RefreshControl refreshing={refreshing} tintColor={styles.accentInk.color} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        >
            <Stack.Screen options={{ title: t('tabs.publish') }} />
            <View style={styles.hero}>
                <Text variant="caption" style={styles.eyebrow}>{t('publishHome.eyebrow')}</Text>
                <Text variant="display" style={styles.title} accessibilityRole="header">{t('publishHome.title')}</Text>
                <Card accessibilityRole="button" accessibilityLabel={rawText(t('publishHome.changeBrand', { brand: brandName }))} style={[styles.brand]} onPress={() => router.push('/publish/brands')}>
                    <View style={styles.brandMark}><Text variant="bodyStrong" style={styles.brandInitial}>{brandName.slice(0, 1).toUpperCase()}</Text></View>
                    <View style={styles.brandCopy}>
                        <Text variant="caption" style={styles.brandLabel}>{t('publishHome.publishingFor')}</Text>
                        <Text variant="bodyStrong" style={styles.brandName} numberOfLines={1}>{brandName}</Text>
                        {data ? <Text variant="footnote" style={styles.brandRole}>{t('publishHome.role', { role: roleLabel(data.brandRole) })}</Text> : null}
                    </View>
                    <Image source={MENU_ICONS.caretRight} style={[styles.caret, directionalStyle()]} tintColor={styles.mutedInk.color} contentFit="contain" accessibilityElementsHidden />
                </Card>
                {data ? <View style={styles.heroActions}>
                    <Button label={primaryLabel} variant="primary" containerStyle={styles.grow} accessibilityRole="button" onPress={() => router.push(primaryPath)}>
                        <Image source={MENU_ICONS[primaryIcon]} style={styles.buttonIcon} tintColor={styles.onAccentInk.color} contentFit="contain" accessibilityElementsHidden />
                        <Text variant="bodyStrong" style={styles.primaryText}>{primaryLabel}</Text>
                    </Button>
                    <Button label={t('publishHome.library')} variant="secondary" accessibilityRole="button" onPress={() => router.push('/library')}>
                        <Image source={MENU_ICONS.image} style={styles.buttonIcon} tintColor={styles.textInk.color} contentFit="contain" accessibilityElementsHidden />
                        <Text variant="bodyStrong" style={styles.secondaryText}>{t('publishHome.library')}</Text>
                    </Button>
                </View> : null}
            </View>

            {!data && !error ? <View style={styles.loading}><LoadingSkeleton label={t('publishHome.loading')} variant="dashboard" /></View> : null}
            {error ? (
                <View style={styles.errorCard}>
                    <Text variant="footnote" style={styles.error} accessibilityRole="alert">{error}</Text>
                    <Button label={t('publishHome.retry')} variant="tertiary" accessibilityRole="button" onPress={() => void load()}><Text variant="bodyStrong" style={styles.retryText}>{t('publishHome.retry')}</Text></Button>
                </View>
            ) : null}

            {postsFailed && !error ? <Text variant="footnote" style={styles.error} accessibilityRole="alert">{t('publishHome.postsFailed')}</Text> : null}

            {data && summary ? (
                <>
                    <View style={styles.stats}>
                        <Stat value={summary.connected} label={t('publishHome.connected')} />
                        <Stat value={summary.scheduled} label={t('publishHome.scheduled')} />
                        <Stat value={summary.attention + summary.failed} label={t('publishHome.attention')} danger={summary.attention + summary.failed > 0} onPress={() => router.push(summary.attention > 0 ? '/publish/accounts' : '/publish/posts')} />
                    </View>

                    {renewing.map((account) => (
                        <Text key={account.id} variant="footnote" style={styles.error} accessibilityRole="alert">{`${account.displayName}: ${t(accessNotice(account) ?? 'app.publish.accessEnds', { value1: new Date(account.tokenExpiresAt as string).toLocaleDateString(formatLocale()) })}`}</Text>
                    ))}

                    <Card accessibilityRole="button" style={[styles.nextCard]} onPress={() => router.push(summary.nextScheduled ? '/publish/calendar' : canCreate && summary.connected ? '/publish/compose' : '/publish/posts')}>
                        <View style={styles.nextIcon}><Image source={MENU_ICONS.squares} style={styles.toolIcon} tintColor={styles.accentInk.color} contentFit="contain" accessibilityElementsHidden /></View>
                        <View style={styles.nextCopy}>
                            <Text variant="caption" style={styles.sectionKicker}>{summary.nextScheduled ? t('publishHome.nextUp') : t('publishHome.schedule')}</Text>
                            <Text variant="bodyStrong" style={styles.nextTitle} numberOfLines={1}>{nextUpTitle(summary.nextScheduled, t('calendar.noText'), t('publishHome.nothingScheduled'))}</Text>
                            <Text variant="footnote" style={styles.muted} numberOfLines={1}>{summary.nextScheduled ? when(summary.nextScheduled.scheduledAt) : t('publishHome.scheduleHint')}</Text>
                        </View>
                        <Image source={MENU_ICONS.caretRight} style={[styles.caret, directionalStyle()]} tintColor={styles.mutedInk.color} contentFit="contain" accessibilityElementsHidden />
                    </Card>

                    {!paid && data.plansEnabled ? (
                        <Card style={styles.planCard}>
                            <View style={styles.planHeading}>
                                <View style={styles.planBadge}><Text variant="caption" style={styles.planBadgeText}>{t('publishHome.upgradeBadge')}</Text></View>
                                <Text variant="title2" style={styles.planTitle}>{t('plan.headline')}</Text>
                                <Text variant="footnote" style={styles.planLead}>{t('publishHome.upgradeLead')}</Text>
                            </View>
                            {billingStatus === 'loading' ? <ActivityIndicator color={styles.accentInk.color} /> : plans.length ? (
                                <>
                                    <View style={styles.plans}>
                                        {plans.map((plan) => (
                                            <Card key={plan.id} accessibilityRole="radio" accessibilityState={{ selected: chosenPlan?.id === plan.id }} style={[styles.plan, chosenPlan?.id === plan.id && [styles.planOn, { marginTop: peekRoom(72) }]]} onPress={() => setSelectedPlan(plan.id)}>
                                                {chosenPlan?.id === plan.id ? <VeyCardPeek width={72} /> : null}
                                                <View style={styles.planInfo}>
                                                    <View style={styles.planLabel}>
                                                        <Text variant="bodyStrong" style={[styles.planName, chosenPlan?.id === plan.id && styles.planTextOn]}>{plan.interval ? t(PLAN_LABEL[plan.interval]) : plan.title}</Text>
                                                        {plans.length > 1 && plan.interval === 'year' ? <View style={styles.recommended}><Text variant="caption" style={styles.recommendedText}>{t('paywallOffer.recommended')}</Text></View> : null}
                                                    </View>
                                                    {plan.interval ? <StorePrice price={plan.priceString} interval={plan.interval} size="title1" /> : null}
                                                    {cadenceValueLines(plan, plans).map(line => <Text key={line} variant="caption" tone="secondary">{line}</Text>)}
                                                </View>
                                            </Card>
                                        ))}
                                    </View>
                                    {chosenPlan?.interval ? <TrialTimeline plan={{ ...chosenPlan, interval: chosenPlan.interval }} /> : null}
                                    {trialThen ? <Text variant="bodyStrong">{trialThen}</Text> : null}
                                    {chosenPlan?.interval ? <PriceText accessibilityLanguage="en" variant="caption" tone="secondary" text={renewalTerms(chosenPlan.interval, chosenPlan.priceString, store)} price={chosenPlan.priceString} /> : null}
                                    {!canPurchase ? <Text variant="footnote" style={styles.muted}>{t('unlock.notOpen')}</Text> : null}
                                    <Button label={chosenPlan?.trialDays === 3 ? t('credits.hardPaywall.buyTrial', { days: '3' }) : t('unlock.subscribe')} variant="primary" loading={busy} disabled={!canPurchase || busy || !chosenPlan} onPress={() => void subscribe()} />
                                    {paywallsEnabled() && canPurchase && !paidPackages.some(pkg => pkg.product.introPrice || subscriptionDays(pkg.product) === 3) ? <Button label={t('billing.paywall.seePublish')} variant="tertiary" accessibilityRole="button" disabled={busy} onPress={() => router.push({ pathname: '/paywall', params: { offering: 'publish' } })}><Text variant="footnote" style={styles.link}>{t('billing.paywall.seePublish')}</Text></Button> : null}
                                </>
                            ) : <Text variant="footnote" style={styles.muted}>{t('plan.unavailable')}</Text>}
                            {message ? <Text variant="footnote" style={styles.planMessage} accessibilityLiveRegion="polite">{message}</Text> : null}
                            <View style={styles.planLinks}>
                                <Button label={t('account.restore')} variant="tertiary" accessibilityRole="button" disabled={busy || !canRestore} onPress={() => void onRestore()}><Text variant="footnote" style={styles.link}>{t('account.restore')}</Text></Button>
                                <Button label={t('plan.terms')} variant="tertiary" accessibilityRole="link" onPress={() => void router.push('/legal/terms')}><Text variant="footnote" style={styles.link}>{t('plan.terms')}</Text></Button>
                                <Button label={t('plan.privacy')} variant="tertiary" accessibilityRole="link" onPress={() => void router.push('/legal/privacy')}><Text variant="footnote" style={styles.link}>{t('plan.privacy')}</Text></Button>
                            </View>
                        </Card>
                    ) : (
                        <View style={styles.activePlan}><View style={styles.liveDot} /><View><Text variant="footnote" style={styles.activePlanText}>{t('publishHome.fullPublishing')}</Text>{paid && data.plansEnabled && managementKey ? <Text variant="footnote" style={styles.muted}>{t(managementKey)}</Text> : null}</View></View>
                    )}

                    {GROUPS.map((group) => {
                        const items = visible.filter((id) => DESTINATIONS[id].group === group);
                        if (!items.length) return null;
                        return (
                            <View key={group} style={styles.group}>
                                <Text variant="title2" accessibilityRole="header" style={styles.groupTitle}>{t(`publishHome.group.${group}`)}</Text>
                                <Text variant="footnote" style={styles.groupLead}>{t(`publishHome.group.${group}.lead`)}</Text>
                                <View style={styles.grid}>
                                    {items.map((id, index) => <ToolCard key={id} hue={VIVID_HUES[(GROUPS.indexOf(group) * 2 + index) % VIVID_HUES.length]} destination={DESTINATIONS[id]} onPress={() => router.push(DESTINATIONS[id].path)} />)}
                                </View>
                            </View>
                        );
                    })}
                </>
            ) : null}
            {data && summary ? <PublishingWins /> : null}
        </ScrollView>
    );
}

function Stat({ value, label, danger = false, onPress }: { readonly value: number; readonly label: string; readonly danger?: boolean; readonly onPress?: () => void }) {
    const styles = useThemedStyles(sheets);
    return <Card style={styles.stat} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={onPress ? `${label}: ${value}` : undefined} onPress={onPress}><Text variant="title1" accessibilityRole={undefined} style={[styles.statValue, danger && styles.statDanger]}>{value}</Text><Text variant="footnote" style={styles.statLabel}>{label}</Text></Card>;
}

function ToolCard({ destination, hue, onPress }: { readonly destination: Destination; readonly hue: VividHue; readonly onPress: () => void }) {
    return <VividCard hue={hue} icon={destination.icon} title={t(destination.title)} detail={t(destination.body)} accessibilityHint={t(destination.body)} style={stylesStatic.tool} onPress={onPress} />;
}

const stylesStatic = { tool: { width: '48.5%' as const, minHeight: 160 } };

const sheets = themedStyles((p) => ({
    textInk: { color: p.textPrimary },
    mutedInk: { color: p.textSecondary },
    accentInk: { color: p.accent },
    onAccentInk: { color: p.onAccent },
    grow: { flex: 1 },
    screen: { flex: 1, backgroundColor: p.bg },
    body: { paddingHorizontal: ds.space.gutter, paddingTop: ds.space.lg, paddingBottom: ds.space.huge, gap: ds.space.xl },
    hero: { gap: ds.space.sm, paddingTop: 4 },
    eyebrow: { color: p.textSecondary },
    title: { color: p.textPrimary },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface, borderRadius: ds.radius.md, padding: 12, marginTop: 4 },
    brandMark: { width: 42, height: 42, borderRadius: ds.radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accentSubtle, borderWidth: 1, borderColor: p.accent },
    brandInitial: { color: p.accent },
    brandCopy: { flex: 1, gap: ds.space.xxs },
    brandLabel: { color: p.textSecondary },
    brandName: { color: p.textPrimary },
    brandRole: { color: p.textSecondary },
    caret: { width: 16, height: 16 },
    heroActions: { flexDirection: 'row', gap: ds.space.sm, marginTop: 2 },
    primaryText: { color: p.onAccent },
    secondaryText: { color: p.textPrimary },
    buttonIcon: { width: 19, height: 19 },
    loading: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: ds.space.sm },
    errorCard: { borderRadius: ds.radius.md, borderWidth: 1, borderColor: p.danger, backgroundColor: p.surface, padding: 16, gap: 12 },
    error: { color: p.danger },
    retryText: { color: p.accent },
    stats: { flexDirection: 'row', gap: 8 },
    stat: { flex: 1, minHeight: 84, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface, borderRadius: 14, padding: 12, justifyContent: 'space-between' },
    statValue: { color: p.textPrimary },
    statDanger: { color: p.danger },
    statLabel: { color: p.textSecondary },
    nextCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.surface, borderRadius: ds.radius.md, padding: ds.space.lg },
    nextIcon: { width: 42, height: 42, borderRadius: ds.radius.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accentSubtle },
    nextCopy: { flex: 1, gap: 2 },
    sectionKicker: { color: p.textSecondary },
    nextTitle: { color: p.textPrimary },
    muted: { color: p.textSecondary },
    planCard: { borderWidth: 1, borderColor: p.accent, backgroundColor: p.surface, borderRadius: ds.radius.lg, padding: 16, gap: 12 },
    planHeading: { gap: ds.space.xs },
    planBadge: { alignSelf: 'flex-start', borderRadius: 999, backgroundColor: p.accentSubtle, paddingHorizontal: ds.space.sm, paddingVertical: ds.space.xs },
    planBadgeText: { color: p.textSecondary },
    planTitle: { color: p.textPrimary },
    planLead: { color: p.textSecondary },
    plans: { gap: 8 },
    plan: { flexDirection: 'row', justifyContent: 'space-between', gap: ds.space.md, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.sm, padding: ds.space.md },
    planOn: { backgroundColor: p.accentSubtle, borderColor: p.accent },
    planInfo: { flex: 1, gap: ds.space.xs },
    planLabel: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: ds.space.sm },
    recommended: { borderRadius: 999, backgroundColor: p.accent, paddingHorizontal: ds.space.sm, paddingVertical: 2 },
    recommendedText: { color: p.onAccent },
    planName: { color: p.textPrimary },
    planTextOn: { color: p.accent },
    planMessage: { color: p.textSecondary },
    planLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: ds.space.lg },
    link: { color: p.textSecondary, textDecorationLine: 'underline' },
    activePlan: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, borderRadius: 999, backgroundColor: p.accentSubtle, paddingHorizontal: 12, paddingVertical: ds.space.sm },
    liveDot: { width: 7, height: 7, borderRadius: ds.radius.pill, backgroundColor: p.accent },
    activePlanText: { color: p.accent },
    group: { gap: 8 },
    groupTitle: { color: p.accent, marginTop: ds.space.sm, letterSpacing: 0.3 },
    groupLead: { color: p.textSecondary },
    // Two 48.5% tiles pushed to the two edges, so the right column ends on the gutter; the 3% left over is the gap.
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: ds.space.sm },
    toolIcon: { width: 21, height: 21 },
}));
