import { t } from '../../lib/i18n';
import { useEffect, useState } from 'react';
import { Pressable, Text, View, ScrollView } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { fetchCatalog, mediaApi } from '../../lib/media';
import { libraryChoices } from '../../lib/librarySource';
import type { Tile } from '../../lib/canvasV2';
import { Preview } from './Preview';
import { ui } from './Controls';

export function Assets({ saved, choose }: { saved: Tile[]; choose: (n: Tile) => void }) {
    const { api } = useAuth();
    const [items, set] = useState<Tile[]>([]),
        [note, say] = useState('Loading Library…');
    useEffect(() => {
        let live = true;
        Promise.all([mediaApi(api).listJobs(), fetchCatalog()]).then(
            ([page, models]) => {
                if (!live) return;
                const nodes = (['image', 'video', 'audio'] as const).flatMap((kind) =>
                    libraryChoices(page.jobs, models, kind).map(({ name, jobId }) => ({
                        id: 'asset-' + jobId,
                        title: name,
                        x: 0,
                        y: 0,
                        type: 'reference' as const,
                        body: '',
                        media: { kind, jobId },
                    })),
                );
                set(nodes);
                say(nodes.length ? 'Recent Library creations' : 'No available recent creations.');
            },
            () => {
                if (live) say('Library unavailable. Reopen Assets to retry.');
            },
        );
        return () => {
            live = false;
        };
    }, [api]);
    return (
        <ScrollView>
            {[saved, items].map((group, i) => (
                <View key={i}>
                    <Text style={ui.hint}>{i ? note : t('canvas.saved')}</Text>
                    {group.map((n) => (
                        <Pressable
                            key={n.id}
                            accessibilityRole="button"
                            accessibilityLabel={t('app.create.addFiles.add') + ' ' + n.title}
                            style={[ui.row, { paddingVertical: 6 }]}
                            onPress={() => choose(n)}
                        >
                            <View
                                pointerEvents="none"
                                style={{
                                    width: 110,
                                    height: 72,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    overflow: 'hidden',
                                }}
                            >
                                <Preview node={n} />
                            </View>
                            <Text style={[ui.text, { flex: 1 }]}>{n.title}</Text>
                        </Pressable>
                    ))}
                </View>
            ))}
        </ScrollView>
    );
}
