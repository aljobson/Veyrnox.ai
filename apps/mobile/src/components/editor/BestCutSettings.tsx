import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { Text } from '../ui';
import { Dropdown } from '../ui/Dropdown';
import { BEST_CUT_LANGUAGES } from '../../lib/bestCutPlan';
import { readBestCutSettings, writeBestCutSettings, type BestCutSettings as Settings } from '../../lib/bestCutSettings';
import { t } from '../../lib/i18n';
import { languageFlag } from '../../lib/language';
export function BestCutSettings({ onChange, disabled = false, showTitle = true }: { disabled?: boolean; showTitle?: boolean; onChange?: (value: Settings) => void }) {
    const [value, setValue] = useState<Settings>({ captions: true, language: 'auto' });
    useEffect(() => { let live = true; void readBestCutSettings().then(v => { if (live) { setValue(v); onChange?.(v); } }); return () => { live = false; }; }, [onChange]);
    const change = (v: Settings) => { setValue(v); onChange?.(v); void writeBestCutSettings(v).catch(() => {}); };
    return <View style={{ gap: 10 }}>{showTitle ? <Text variant="title3">{t('bestCut.settings')}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text variant="bodyStrong" style={{ flex: 1 }}>{t('bestCut.captions')}</Text>
            <Switch disabled={disabled} accessibilityLabel={t('bestCut.captions')} value={value.captions} onValueChange={captions => change({ ...value, captions })} />
        </View>
        <Dropdown testID="best-cut-language" disabled={disabled} label={t('bestCut.language')} value={value.language} onChange={language => change({ ...value, language })}
            options={['auto', ...BEST_CUT_LANGUAGES].map(language => ({ value: language, flag: languageFlag(language),
                label: language === 'auto' ? t('bestCut.auto') : t(`bestCut.language.${language}`) }))} />
        <Text variant="caption" tone="secondary">{t('bestCut.languageHelp')}</Text></View>;
}
