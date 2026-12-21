import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { ds } from '../../theme';
import { rawText, t } from '../../lib/i18n';
import { fetchAgentListing } from '../../lib/montage';
import { OptionChip } from './OptionChip';

/** The other ways to start, one tap away on the Create tab. The form's own box has the Templates button; without a form it is here. */
export function CreateMoreWays({ templates = false, faceless }: { templates?: boolean; faceless: boolean }) {
    const router = useRouter();
    const [agent, setAgent] = useState(false);
    const [more, setMore] = useState(false);
    useEffect(() => {
        let live = true;
        fetchAgentListing().then(listing => { if (live) setAgent(!!listing); }, () => undefined);
        return () => { live = false; };
    }, []);
    return <ScrollView testID="create-more-ways" horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={rawText(t('create.startFrom'))}
        style={{ flexGrow: 0 }} contentContainerStyle={{ gap: ds.space.sm, paddingVertical: ds.space.sm }}>
        {process.env.EXPO_PUBLIC_CANVAS_V2 === '1' && <OptionChip arrow={false} icon="gridFour" setting={rawText(t('editor.shape'))} onPress={() => router.push('/canvas')} />}
        {templates ? <OptionChip arrow={false} icon="layout" setting={t('label.Templates')} onPress={() => router.push('/create/presets')} /> : null}
        <OptionChip arrow={false} icon="waveform" setting={t('beat.title')} onPress={() => router.push('/beats')} />
        <OptionChip arrow={false} icon="vinylRecord" setting={t('musicLicensed.entry')} onPress={() => router.push('/music/licensed')} />
        {more ? <>
            {faceless ? <OptionChip arrow={false} icon="film" setting={t('facelessReel.chip')} onPress={() => router.push('/faceless-reel')} /> : null}
            {agent ? <OptionChip arrow={false} icon="filmReel" setting={t('create.agentTitle')} onPress={() => router.push('/create/agent')} /> : null}
            <OptionChip arrow={false} icon="chat" setting={t('chat.skills.title')} onPress={() => router.push('/chat/skills')} />
        </> : <OptionChip arrow={false} icon="plus" setting={t('create.more')} onPress={() => setMore(true)} />}
    </ScrollView>;
}
