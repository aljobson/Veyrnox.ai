import { randomUUID } from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import { Image, View } from 'react-native';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { ApiError, type ApiClient } from '../../lib/api';
import { t } from '../../lib/i18n';
import {
    MUSIC_REFERENCE_PROVIDERS,
    addMusicReferenceLink,
    isReferenceUnavailableCode,
    listMusicReferenceLinks,
    musicReferencesEnabled,
    removeMusicReferenceLink,
    safeReferenceCanonicalUrl,
    safeReferenceEmbedUrl,
    safeReferenceThumbnailUrl,
    type MusicReferenceLink,
    type MusicReferenceRightsMode,
} from '../../lib/music/referenceLinks';
import { ds } from '../../theme';
import { Button, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { MusicNotice } from './MusicNotice';

const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';
const SOUNDCLOUD_TERMS_URL = 'https://soundcloud.com/terms-of-use';

type EmbedWebView = ComponentType<{
    source: { uri: string };
    originWhitelist: string[];
    onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
    style: unknown;
}>;

function loadWebView(): EmbedWebView | null {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return (require('react-native-webview') as { WebView?: EmbedWebView }).WebView ?? null;
    } catch {
        return null;
    }
}

function providerLabel(provider: MusicReferenceLink['provider']): string {
    return MUSIC_REFERENCE_PROVIDERS[provider];
}

function addErrorMessage(error: unknown): string {
    const code = error instanceof ApiError ? error.code : '';
    if (code === 'already_saved') return t('musicSources.ref.err.alreadySaved');
    if (code === 'account_not_found') return t('musicSources.ref.err.accountNotFound');
    if (code === 'idempotency_conflict') return t('musicSources.ref.err.idempotencyConflict');
    if (code === 'rate_limited') return t('musicSources.ref.err.rateLimited');
    if (code === 'reference_metadata_invalid') return t('musicSources.ref.err.metadataInvalid');
    if (code === 'reference_not_embeddable') return t('musicSources.ref.err.notEmbeddable');
    if (code === 'reference_not_found') return t('musicSources.ref.err.notFound');
    if (code === 'reference_provider_not_supported') return t('musicSources.ref.err.providerUnsupported');
    if (code === 'reference_rights_invalid') return t('musicSources.ref.err.rightsInvalid');
    if (code === 'reference_upstream_timeout') return t('musicSources.ref.err.upstreamTimeout');
    if (code === 'reference_upstream_rate_limited') return t('musicSources.ref.err.upstreamRateLimited');
    if (code === 'reference_upstream_unavailable') return t('musicSources.ref.err.upstreamUnavailable');
    if (code === 'reference_url_invalid') return t('musicSources.ref.err.urlInvalid');
    if (code === 'rights_confirmation_required') return t('musicSources.ref.err.rightsRequired');
    if (code === 'reference_limit_reached') return t('musicSources.ref.err.limitReached');
    if (code === 'network') return t('musicSources.offline');
    return t('musicSources.ref.err.addFailed');
}

function removeErrorMessage(error: unknown): string {
    const code = error instanceof ApiError ? error.code : '';
    if (code === 'rate_limited') return t('musicSources.ref.err.rateLimitedRemove');
    if (code === 'network') return t('musicSources.offline');
    return t('musicSources.ref.err.removeFailed');
}

export function MusicReferenceLinksCard({
    api,
    enabled = musicReferencesEnabled(),
    sourcesEnabled = false,
    initialOpen = false,
}: {
    readonly api: ApiClient;
    readonly enabled?: boolean;
    readonly sourcesEnabled?: boolean;
    readonly initialOpen?: boolean;
}) {
    if (!enabled) return null;
    return <MusicReferenceLinksCardBody api={api} sourcesEnabled={sourcesEnabled} initialOpen={initialOpen} />;
}

function MusicReferenceLinksCardBody({
    api,
    sourcesEnabled,
    initialOpen,
}: {
    readonly api: ApiClient;
    readonly sourcesEnabled: boolean;
    readonly initialOpen: boolean;
}) {
    const s = useThemedStyles(sheets);
    const mounted = useRef(true);
    const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null);
    const [open, setOpen] = useState(initialOpen);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState('');
    const [unavailable, setUnavailable] = useState(false);
    const [links, setLinks] = useState<readonly MusicReferenceLink[]>([]);
    const [url, setUrl] = useState('');
    const [rightsMode, setRightsMode] = useState<MusicReferenceRightsMode>('inspiration');
    const [rightsConfirmed, setRightsConfirmed] = useState(false);
    const [activeId, setActiveId] = useState('');
    const [removeId, setRemoveId] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const load = useCallback(async () => {
        const owner = getCacheUser();
        if (!owner) return;
        setLoading(true);
        setError('');
        try {
            const next = await listMusicReferenceLinks(api);
            if (mounted.current && getCacheUser() === owner) {
                setLinks(next);
                setUnavailable(false);
            }
        } catch (reason) {
            if (!mounted.current || getCacheUser() !== owner) return;
            const code = reason instanceof ApiError ? reason.code : '';
            if (code === 'no_token' || code === 'unauthenticated' || code === 'not_authenticated') return;
            if (isReferenceUnavailableCode(code)) setUnavailable(true);
            else setError(t('musicSources.ref.err.loadFailed'));
        } finally {
            if (mounted.current && getCacheUser() === owner) setLoading(false);
        }
    }, [api]);

    useEffect(() => {
        mounted.current = true;
        const reset = () => {
            attemptRef.current = null;
            setLinks([]);
            setUrl('');
            setRightsMode('inspiration');
            setRightsConfirmed(false);
            setActiveId('');
            setRemoveId('');
            setUnavailable(false);
            setBusy('');
            setLoading(false);
            setError('');
            setNotice('');
            setOpen(initialOpen);
        };
        const unsubscribe = subscribeCacheUser(reset);
        if (initialOpen) void load();
        return () => {
            mounted.current = false;
            unsubscribe();
        };
    }, [initialOpen, load]);

    async function add() {
        const trimmed = url.trim();
        if (!trimmed || busy || (rightsMode === 'owned_or_licensed' && !rightsConfirmed)) return;
        const owner = getCacheUser();
        if (!owner) return;
        setBusy('add');
        setError('');
        setNotice('');
        const fingerprint = `${trimmed}:${rightsMode}`;
        const attempt = attemptRef.current?.fingerprint === fingerprint
            ? attemptRef.current
            : { fingerprint, key: `music-reference.${randomUUID()}` };
        attemptRef.current = attempt;
        try {
            const result = await addMusicReferenceLink(api, {
                url: trimmed,
                rights_mode: rightsMode,
                rights_confirmed: rightsMode === 'owned_or_licensed' ? rightsConfirmed : false,
                idempotency_key: attempt.key,
            });
            if (!mounted.current || getCacheUser() !== owner) return;
            attemptRef.current = null;
            setLinks(current => [result.link, ...current.filter(item => item.id !== result.link.id)]);
            setUrl('');
            setRightsMode('inspiration');
            setRightsConfirmed(false);
            setNotice(t('musicSources.ref.saved'));
        } catch (reason) {
            if (!mounted.current || getCacheUser() !== owner) return;
            const code = reason instanceof ApiError ? reason.code : '';
            if (isReferenceUnavailableCode(code)) setUnavailable(true);
            else setError(addErrorMessage(reason));
        } finally {
            if (mounted.current && getCacheUser() === owner) setBusy('');
        }
    }

    async function remove(id: string) {
        if (busy) return;
        const owner = getCacheUser();
        if (!owner) return;
        setBusy(`remove:${id}`);
        setError('');
        setNotice('');
        try {
            await removeMusicReferenceLink(api, id);
            if (!mounted.current || getCacheUser() !== owner) return;
            setLinks(current => current.filter(item => item.id !== id));
            if (activeId === id) setActiveId('');
            setRemoveId('');
            setNotice(t('musicSources.ref.removed'));
        } catch (reason) {
            if (!mounted.current || getCacheUser() !== owner) return;
            const code = reason instanceof ApiError ? reason.code : '';
            if (code === 'reference_not_found') {
                setLinks(current => current.filter(item => item.id !== id));
                if (activeId === id) setActiveId('');
                setRemoveId('');
                setNotice(t('musicSources.ref.alreadyRemoved'));
            } else {
                setError(removeErrorMessage(reason));
            }
        } finally {
            if (mounted.current && getCacheUser() === owner) setBusy('');
        }
    }

    if (!open) {
        return <View style={s.card} testID="music-reference-links-collapsed">
            <Text variant="title3" accessibilityRole="header">{t('musicSources.ref.title')}</Text>
            <Text variant="footnote" tone="secondary">{t('musicSources.ref.body')}</Text>
            <Button variant="secondary" testID="music-reference-links-open" label={t('musicSources.ref.open')}
                onPress={() => { setOpen(true); void load(); }} />
        </View>;
    }

    const canSubmit = Boolean(url.trim()) && !busy && (rightsMode !== 'owned_or_licensed' || rightsConfirmed);

    return <View style={s.card} testID="music-reference-links-card">
        <Text variant="caption" tone="secondary">{t('musicSources.ref.kicker')}</Text>
        <Text variant="title3" accessibilityRole="header">{t('musicSources.ref.title')}</Text>
        <Text variant="footnote" tone="secondary">{t('musicSources.ref.body')}</Text>
        <Button variant="secondary" label={t('musicSources.ref.close')} onPress={() => setOpen(false)} disabled={Boolean(busy)} />

        {unavailable ? (
            <View style={s.noticeBox} testID="music-reference-links-unavailable">
                <Text variant="footnote" tone="secondary">{t('musicSources.ref.unavailable')}</Text>
            </View>
        ) : (
            <View style={s.form}>
                <TextField
                    testID="music-reference-url-input"
                    label={t('musicSources.ref.urlLabel')}
                    placeholder={t('musicSources.ref.urlPlaceholder')}
                    value={url}
                    onChangeText={next => { setUrl(next); setError(''); }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                />
                <Text variant="footnote">{t('musicSources.ref.rightsLegend')}</Text>
                <Button
                    variant={rightsMode === 'inspiration' ? 'primary' : 'secondary'}
                    testID="music-reference-rights-inspiration"
                    accessibilityRole="radio"
                    accessibilityState={{ checked: rightsMode === 'inspiration' }}
                    label={t('musicSources.ref.rightsInspiration')}
                    onPress={() => { setRightsMode('inspiration'); setRightsConfirmed(false); }}
                    disabled={Boolean(busy)}
                />
                <Button
                    variant={rightsMode === 'owned_or_licensed' ? 'primary' : 'secondary'}
                    testID="music-reference-rights-owned"
                    accessibilityRole="radio"
                    accessibilityState={{ checked: rightsMode === 'owned_or_licensed' }}
                    label={t('musicSources.ref.rightsOwned')}
                    onPress={() => setRightsMode('owned_or_licensed')}
                    disabled={Boolean(busy)}
                />
                {rightsMode === 'owned_or_licensed' ? (
                    <Button
                        variant="secondary"
                        testID="music-reference-rights-confirm"
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: rightsConfirmed }}
                        label={t('musicSources.ref.rightsConfirm')}
                        onPress={() => setRightsConfirmed(value => !value)}
                        disabled={Boolean(busy)}
                    />
                ) : null}
                <Button
                    testID="music-reference-submit"
                    label={busy === 'add' ? t('musicSources.ref.checking') : t('musicSources.ref.add')}
                    onPress={() => void add()}
                    disabled={!canSubmit}
                />
            </View>
        )}

        {error ? <MusicNotice message={error} retry={error === t('musicSources.ref.err.loadFailed') ? () => void load() : undefined} /> : null}
        {notice ? <Text variant="footnote" accessibilityRole="alert" testID="music-reference-notice">{notice}</Text> : null}
        {loading ? <Text variant="footnote" tone="secondary">{t('musicSources.ref.loading')}</Text> : null}
        {!loading && links.length === 0 ? (
            <Text variant="footnote" tone="secondary" testID="music-reference-empty">
                {unavailable ? t('musicSources.ref.emptyUnavailable') : t('musicSources.ref.empty')}
            </Text>
        ) : null}

        {links.map(reference => {
            const provider = providerLabel(reference.provider);
            const embedUrl = safeReferenceEmbedUrl(reference);
            const thumbUrl = safeReferenceThumbnailUrl(reference);
            const canonicalUrl = safeReferenceCanonicalUrl(reference);
            const active = activeId === reference.id;
            const removing = removeId === reference.id;
            const owned = reference.rights_mode === 'owned_or_licensed';

            return <View key={reference.id} style={s.item} testID={`music-reference-item-${reference.id}`}>
                {active && embedUrl ? (
                    <View style={s.playerWrap} testID={`music-reference-player-${reference.id}`}>
                        {(() => {
                            const EmbedPlayer = loadWebView();
                            return EmbedPlayer ? (
                                <EmbedPlayer
                                    source={{ uri: embedUrl }}
                                    originWhitelist={['https://w.soundcloud.com', 'https://www.youtube-nocookie.com']}
                                    onShouldStartLoadWithRequest={request => request.url === embedUrl}
                                    style={s.player}
                                />
                            ) : null;
                        })()}
                    </View>
                ) : thumbUrl ? (
                    <Image
                        source={{ uri: thumbUrl }}
                        accessibilityLabel={t('musicSources.ref.thumbAlt', { title: reference.title, provider })}
                        style={s.thumb}
                        resizeMode="cover"
                    />
                ) : null}
                <View style={s.itemText}>
                    <Text variant="bodyStrong">{reference.title}</Text>
                    <Text variant="footnote" tone="secondary">{`${reference.creator} · ${provider}`}</Text>
                    <Text variant="caption" tone="secondary">
                        {owned
                            ? sourcesEnabled ? t('musicSources.ref.ownedNoteEnabled') : t('musicSources.ref.ownedNotePlaybackOnly')
                            : t('musicSources.ref.inspirationNote')}
                    </Text>
                </View>
                <View style={s.actions}>
                    {embedUrl ? (
                        <Button
                            size="sm"
                            variant="secondary"
                            testID={`music-reference-play-${reference.id}`}
                            label={active ? t('musicSources.ref.hidePlayer') : t('musicSources.ref.play', { provider })}
                            onPress={() => setActiveId(active ? '' : reference.id)}
                            disabled={Boolean(busy)}
                        />
                    ) : null}
                    {canonicalUrl ? (
                        <Button
                            size="sm"
                            variant="tertiary"
                            testID={`music-reference-open-provider-${reference.id}`}
                            label={t('musicSources.ref.openProvider', { provider })}
                            onPress={() => void WebBrowser.openBrowserAsync(canonicalUrl)}
                        />
                    ) : null}
                    {!removing ? (
                        <Button
                            size="sm"
                            variant="tertiary"
                            testID={`music-reference-remove-${reference.id}`}
                            label={t('musicSources.ref.remove')}
                            onPress={() => setRemoveId(reference.id)}
                            disabled={Boolean(busy)}
                        />
                    ) : (
                        <>
                            <Button
                                size="sm"
                                variant="secondary"
                                testID={`music-reference-confirm-remove-${reference.id}`}
                                label={t('musicSources.ref.confirmRemove')}
                                onPress={() => void remove(reference.id)}
                                disabled={Boolean(busy)}
                            />
                            <Button
                                size="sm"
                                variant="tertiary"
                                testID={`music-reference-cancel-remove-${reference.id}`}
                                label={t('musicSources.ref.cancelRemove')}
                                onPress={() => setRemoveId('')}
                                disabled={Boolean(busy)}
                            />
                        </>
                    )}
                </View>
            </View>;
        })}

        <View style={s.terms}>
            <Text variant="caption" tone="secondary">{t('musicSources.ref.termsNote')}</Text>
            <View style={s.actions}>
                <Button size="sm" variant="tertiary" accessibilityRole="link" label={t('musicSources.ref.youtubeTerms')}
                    onPress={() => void WebBrowser.openBrowserAsync(YOUTUBE_TERMS_URL)} />
                <Button size="sm" variant="tertiary" accessibilityRole="link" label={t('musicSources.ref.soundcloudTerms')}
                    onPress={() => void WebBrowser.openBrowserAsync(SOUNDCLOUD_TERMS_URL)} />
            </View>
        </View>
    </View>;
}

const sheets = themedStyles(p => ({
    card: { gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.lg, backgroundColor: p.surface },
    form: { gap: ds.space.sm },
    noticeBox: { padding: ds.space.sm, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 },
    item: { gap: ds.space.sm, padding: ds.space.sm, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 },
    itemText: { gap: ds.space.xs },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.xs },
    thumb: { width: '100%', height: 160, borderRadius: ds.radius.sm },
    playerWrap: { width: '100%', height: 200, borderRadius: ds.radius.sm, overflow: 'hidden', backgroundColor: p.bg },
    player: { flex: 1 },
    terms: { gap: ds.space.xs },
}));
