import { useDockInset } from '../../../lib/bottomBar';
import { t } from '../../../lib/i18n';
import { Redirect, Stack, useRouter, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
    AppState,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    Text,
    TextInput,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { arrange, fit, inputsFor, link, pinch, type Board, type Tile, type Viewport } from '../../../lib/canvasV2';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../../lib/canvasV2Examples.mjs';
import { addCanvasV2Node, removeCanvasV2Node } from '../../../lib/canvasV2Graph.mjs';
import { example } from '../../../lib/canvasExample';
import { mediaApi } from '../../../lib/media';
import { stageCreativeSourceHandoff } from '../../../lib/creativeSourceHandoff';
import { shareOutput } from '../../../lib/output';
import { useBalance } from '../../../lib/useBalance';
import { Key, mint, ui } from '../../../components/canvas/Controls';
import { Stage } from '../../../components/canvas/Stage';
import { Preview } from '../../../components/canvas/Preview';
import { Assets } from '../../../components/canvas/Assets';
import { Composer } from '../../../components/canvas/Composer';
import { useBoard } from '../../../components/canvas/useBoard';
import { useReducedMotionResolved } from '../../../components/ui/useReducedMotion';
import { modalAnimationType } from '../../../components/ui/modalMotion';

export default function CanvasScreen() {
    const owner = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    if (process.env.EXPO_PUBLIC_CANVAS_V2 !== '1') return <Redirect href="/create" />;
    return owner ? <Workspace key={owner} owner={owner} /> : <Text>{t('canvas.opening')}</Text>;
}

type Panel = 'Add node' | 'Expand' | 'Assets' | 'Comment' | 'Compose' | 'View' | 'Options';
function Workspace({ owner }: { owner: string }) {
    const reducedMotion = useReducedMotionResolved();
    const router = useRouter(),
        safe = useSafeAreaInsets(),
        dockInset = useDockInset(safe.bottom),
        balance = useBalance();
    const { api } = useAuth();
    const [focused, focus] = useState(false),
        [active, play] = useState<string>(),
        [panel, open] = useState<Panel>(),
        [locked, lock] = useState(false);
    const [selected, select] = useState<string>(),
        [connecting, connect] = useState<string>(),
        [message, say] = useState('');
    const [{ w, h }, size] = useState({ w: 0, h: 0 }),
        [camera, pan] = useState<Viewport>();
    const [previous, savePrevious] = useState<Board>();
    const [undo, remember] = useState<Tile[]>();
    useFocusEffect(
        useCallback(() => {
            focus(true);
            const sub = AppState.addEventListener('change', (s) => {
                focus(s === 'active');
                if (s !== 'active') play(undefined);
            });
            return () => {
                focus(false);
                play(undefined);
                sub.remove();
            };
        }, []),
    );
    const { doc, edit, update, patch, error, retry } = useBoard(owner, focused);
    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => say(''), 4500);
        return () => clearTimeout(timer);
    }, [message]);

    if (!doc)
        return (
            <View style={{ flex: 1, backgroundColor: '#202227', justifyContent: 'center' }}>
                <Text style={ui.text}>{error || t('canvas.opening')}</Text>
                {!!error && <Key label={t('beat.retry')} onPress={retry} />}
            </View>
        );
    const b = doc.board,
        n = b.nodes.find((t) => t.id === selected),
        job = n?.media?.jobId,
        kind = n?.media?.kind;
    const v = camera ?? fit(b.nodes, w, h);
    const linked =
        !!n &&
        b.edges.some(
            (e) => e.from === n.id && b.nodes.some((t) => t.id === e.to && t.run?.idempotencyKey && !t.run.jobId),
        );
    const running = !!n?.run && ['queued', 'running'].includes(n.run.state);
    function choose(tile?: Tile) {
        play(undefined);
        if (connecting && tile) {
            const next = link(b, connecting, tile.id);
            if (next && !(tile.run?.idempotencyKey && !tile.run.jobId)) void edit(() => next);
            else say('This connection is unavailable. Check for loops, duplicate inputs or pending requests.');
            connect(undefined);
            return;
        }
        connect(undefined);
        select(tile?.id);
        if (tile) pan(fit([tile], w, h));
    }
    function add(type: Tile['type'], title: string, asset?: Tile) {
        if (b.nodes.length >= 80) {
            say('Canvas holds up to 80 nodes.');
            return;
        }
        const next = addCanvasV2Node(b, type, {
            title,
            body: '',
            media: asset?.media,
            allowList: CANVAS_V2_EXAMPLE_ASSETS,
        });
        const last = next.nodes[next.nodes.length - 1];
        void edit(() => next);
        remember(undefined);
        choose(last);
        open(asset ? undefined : 'Compose');
    }
    function zoom(r: number) {
        pan(pinch(v, w / 2, h / 2, r));
    }
    function close() {
        open(undefined);
    }
    function upscale() {
        if (!job || !kind || kind === 'audio') return;
        const modelId = kind === 'image' ? 'topaz-upscale' : 'topaz-upscale-video';
        const sourceHandoff = stageCreativeSourceHandoff({
            recipe: 'canvas',
            modelId,
            fromLibrary: { [kind]: job },
            uploaded: {},
        });
        router.push({ pathname: '/create/[modelId]', params: { modelId, recipe: 'canvas', sourceHandoff } });
    }
    async function download() {
        if (!job) return;
        try {
            const a = await mediaApi(api).getAsset(job);
            if (owner === getCacheUser()) await shareOutput(a.url, job, a.mime_type);
        } catch {
            say('Download unavailable. Try again.');
        }
    }
    const fitAll = () => {
        pan(undefined);
        select(undefined);
        play(undefined);
        connect(undefined);
    };
    return (
        <View style={{ flex: 1, backgroundColor: '#202227', paddingTop: safe.top, paddingBottom: dockInset + 10 }}>
            <Stack.Screen options={{ headerShown: false, gestureEnabled: !locked }} />
            <View style={[ui.row, { paddingHorizontal: 12, paddingVertical: 8 }]}>
                <Key
                    label={t('public.vey.back')}
                    icon="arrowLeft"
                    compact
                    onPress={() => (router.canGoBack() ? router.back() : router.replace('/create'))}
                />
                <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={ui.title}>
                        {b.title || t('editor.shape')}
                    </Text>
                    <Text style={ui.hint}>{b.kind === 'example' ? t('canvas.example') : t('canvas.local')}</Text>
                </View>
                <Key label={t('film.assets')} icon="folder" onPress={() => open('Assets')} />
            </View>
            <View
                style={{ flex: 1 }}
                onLayout={({ nativeEvent: { layout } }) => {
                    if (w !== layout.width || h !== layout.height) {
                        pan(undefined);
                        size({ w: layout.width, h: layout.height });
                    }
                }}
            >
                {!!w && !!h && (
                    <Stage
                        b={b}
                        v={v}
                        w={w}
                        h={h}
                        selected={selected}
                        active={!panel && focused ? active : undefined}
                        pan={pan}
                        move={(id, x, y) => void patch(id, { x, y })}
                        select={choose}
                        play={(t) => {
                            choose(t);
                            play(t.id);
                        }}
                    />
                )}
                {n && !connecting && (
                    <View style={[ui.bar, { position: 'absolute', left: 10, right: 10, top: 6 }]}>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ gap: 4 }}
                        >
                            {n.type !== 'reference' && (
                                <Key
                                    primary
                                    label={n.type === 'prompt' ? t('canvas.editText') : t('canvas.compose')}
                                    disabled={running || linked}
                                    onPress={() => open('Compose')}
                                />
                            )}
                            <Key
                                label={t('canvas.clip')}
                                disabled={!job || kind !== 'video'}
                                onPress={() => router.push({ pathname: '/editor/new', params: { jobId: job } })}
                            />
                            <Key
                                label={t('canvas.send')}
                                disabled={!job || kind !== 'image'}
                                onPress={() => router.push({ pathname: '/chat/new', params: { asset: job } })}
                            />
                            <Key label={t('toolDirectory.expand')} disabled={!n.media} onPress={() => open('Expand')} />
                            <Key label={t('explore.more')} onPress={() => open('Options')} />
                        </ScrollView>
                    </View>
                )}
                {!!error && (
                    <View style={{ position: 'absolute', bottom: 56, left: 20 }}>
                        <Key label={t('beat.midiRecord.recovery.retry')} onPress={() => void edit((d) => ({ ...d }))} />
                    </View>
                )}
                <View
                    pointerEvents="none"
                    style={{ position: 'absolute', bottom: 10, left: 12, right: 12, alignItems: 'center' }}
                >
                    <Text
                        style={[
                            ui.hint,
                            {
                                color: message || error || connecting ? mint : '#B6BBC5',
                                backgroundColor: '#111216',
                                padding: 8,
                                borderRadius: 10,
                            },
                        ]}
                    >
                        {error ||
                            message ||
                            (connecting
                                ? t('canvas.target')
                                : n?.comment ||
                                  (!n
                                      ? t('canvas.gestures')
                                      : n.media?.staticSrc
                                        ? t('canvas.study')
                                        : t('canvas.deselect')))}
                    </Text>
                </View>
            </View>
            <View style={[ui.bar, { marginHorizontal: 10, justifyContent: 'space-around' }]}>
                <Key label={t('canvas.view')} icon="layout" compact onPress={() => open('View')} />
                <Key label={t('canvas.fit')} icon="expand" compact onPress={fitAll} />
                <Key label={t('beat.zoom.out')} icon="minus" compact onPress={() => zoom(0.8)} />
                <Text style={ui.text}>{Math.round(v.zoom * 100)}%</Text>
                <Key label={t('beat.zoom.in')} icon="plus" compact onPress={() => zoom(1.25)} />
                <Key
                    primary
                    label={t('canvas.addNode')}
                    icon="plus"
                    compact={w < 370}
                    onPress={() => open('Add node')}
                />
            </View>
            <Modal
                transparent
                animationType={modalAnimationType(reducedMotion, 'slide')}
                visible={!!panel}
                onRequestClose={() => {
                    if (!locked) close();
                }}
            >
                <KeyboardAvoidingView
                    style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006', paddingTop: safe.top }}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('cinema.progress.dismiss')}
                        disabled={locked}
                        style={{ flex: 1 }}
                        onPress={close}
                    />
                    <View
                        style={{
                            backgroundColor: '#111216',
                            borderTopLeftRadius: 24,
                            borderTopRightRadius: 24,
                            gap: 12,
                            padding: 16,
                            paddingBottom: safe.bottom + 12,
                            maxHeight: '92%',
                            height:
                                panel === 'Expand' || panel === 'Assets'
                                    ? '88%'
                                    : panel === 'Compose'
                                      ? '66%'
                                      : undefined,
                        }}
                    >
                        <View style={ui.row}>
                            <Text style={[ui.title, { flex: 1 }]}>
                                {panel &&
                                    {
                                        'Add node': t('canvas.addNode'),
                                        Expand: t('toolDirectory.expand'),
                                        Assets: t('film.assets'),
                                        Comment: t('canvas.comment'),
                                        Compose: t('canvas.compose'),
                                        View: t('canvas.view'),
                                        Options: t('commerce.options'),
                                    }[panel]}
                            </Text>
                            <Key label={t('chat.make.close')} disabled={locked} icon="close" compact onPress={close} />
                        </View>
                        {panel === 'Add node' && (
                            <View style={[ui.row, { flexWrap: 'wrap' }]}>
                                {(['prompt', 'image', 'video', 'audio'] as const).map((type) => {
                                    const title = {
                                        prompt: t('editor.text'),
                                        image: t('model.media.image'),
                                        video: t('model.media.video'),
                                        audio: t('model.media.audio'),
                                    }[type];
                                    return <Key key={type} label={title} onPress={() => add(type, title)} />;
                                })}
                                <Key label={t('canvas.fromAssets')} onPress={() => open('Assets')} />
                            </View>
                        )}
                        {panel === 'Assets' && (
                            <Assets saved={doc.saved} choose={(t) => add('reference', t.title, t)} />
                        )}
                        {panel === 'View' && (
                            <ScrollView contentContainerStyle={{ gap: 8 }}>
                                <Key
                                    label={t('canvas.layout')}
                                    onPress={() => {
                                        remember(b.nodes);
                                        void edit(arrange);
                                        fitAll();
                                        close();
                                    }}
                                />
                                {undo && (
                                    <Key
                                        label={t('canvas.undoLayout')}
                                        onPress={() => {
                                            void edit((d) => ({
                                                ...d,
                                                nodes: d.nodes.map((t) => {
                                                    const old = undo.find((o) => o.id === t.id);
                                                    return old ? { ...t, x: old.x, y: old.y } : t;
                                                }),
                                            }));
                                            remember(undefined);
                                            fitAll();
                                            close();
                                        }}
                                    />
                                )}
                                <Key
                                    label={t('canvas.fit')}
                                    onPress={() => {
                                        fitAll();
                                        close();
                                    }}
                                />
                                <Key
                                    label="100%"
                                    onPress={() => {
                                        zoom(1 / v.zoom);
                                        close();
                                    }}
                                />
                                {b.kind === 'example' && (
                                    <Key
                                        label={t('canvas.blank')}
                                        disabled={b.nodes.some(
                                            (t) => t.run?.idempotencyKey && !['failed', 'done'].includes(t.run.state),
                                        )}
                                        onPress={() => {
                                            savePrevious(b);
                                            void edit(() => ({ ...b, title: '', kind: 'blank', nodes: [], edges: [] }));
                                            remember(undefined);
                                            fitAll();
                                            close();
                                        }}
                                    />
                                )}
                                {previous && !b.nodes.length && (
                                    <Key
                                        label={t('canvas.undoBlank')}
                                        onPress={() => {
                                            void edit(() => previous);
                                            fitAll();
                                            close();
                                        }}
                                    />
                                )}
                                {!b.nodes.length && (
                                    <Key
                                        label={t('canvas.restore')}
                                        onPress={() => {
                                            void edit(() => example());
                                            fitAll();
                                            close();
                                        }}
                                    />
                                )}
                            </ScrollView>
                        )}
                        {panel === 'Expand' && n && (
                            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                                <Preview node={n} active={focused} />
                            </View>
                        )}
                        {panel === 'Comment' && n && (
                            <TextInput
                                autoFocus
                                multiline
                                maxLength={2000}
                                placeholder={t('canvas.addComment')}
                                placeholderTextColor="#B6BBC5"
                                accessibilityLabel={t('canvas.comment')}
                                value={n.comment}
                                style={ui.input}
                                onChangeText={(comment) => void patch(n.id, { comment })}
                            />
                        )}
                        {panel === 'Compose' && n && (
                            <Composer
                                key={n.id}
                                node={n}
                                inputs={inputsFor(b, n.id)}
                                balance={balance}
                                patch={(updates) => patch(n.id, updates)}
                                close={close}
                                lock={lock}
                                unlink={(id) =>
                                    void edit((d) => ({
                                        ...d,
                                        edges: d.edges.filter((e) => e.from !== id || e.to !== n.id),
                                    }))
                                }
                            />
                        )}
                        {panel === 'Options' && n && (
                            <ScrollView contentContainerStyle={{ gap: 8 }}>
                                <Key
                                    label={t('toolDirectory.upscale')}
                                    disabled={!job || kind === 'audio'}
                                    onPress={() => {
                                        close();
                                        upscale();
                                    }}
                                />
                                <Key label={t('canvas.comment')} onPress={() => open('Comment')} />
                                <Key
                                    label={t('canvas.save')}
                                    disabled={!n.media || doc.saved.length >= 80}
                                    onPress={() => {
                                        const id =
                                            doc.saved.find(
                                                (s) =>
                                                    s.media?.jobId === n.media?.jobId &&
                                                    s.media?.staticSrc === n.media?.staticSrc,
                                            )?.id ?? 'saved-' + Date.now();
                                        void update((d) => ({
                                            ...d,
                                            saved: [
                                                {
                                                    id,
                                                    title: n.title,
                                                    type: 'reference',
                                                    body: '',
                                                    x: 0,
                                                    y: 0,
                                                    media: n.media,
                                                },
                                                ...d.saved.filter((t) => t.id !== id),
                                            ],
                                        }));
                                        open('Assets');
                                    }}
                                />
                                <Key
                                    label={t('app.music.songTool.export')}
                                    disabled={!job}
                                    onPress={() => {
                                        close();
                                        void download();
                                    }}
                                />
                                <Key
                                    label={t('connect.button')}
                                    onPress={() => {
                                        close();
                                        pan(undefined);
                                        connect(n.id);
                                    }}
                                />
                                <Key
                                    label={t('canvas.remove')}
                                    disabled={running || linked || !!(n.run?.idempotencyKey && !n.run.jobId)}
                                    onPress={() => {
                                        void edit((d) => removeCanvasV2Node(d, n.id));
                                        choose();
                                        close();
                                    }}
                                />
                                <Text style={ui.hint}>{t('canvas.actions')}</Text>
                            </ScrollView>
                        )}
                    </View>
                </KeyboardAvoidingView>
            </Modal>
        </View>
    );
}
