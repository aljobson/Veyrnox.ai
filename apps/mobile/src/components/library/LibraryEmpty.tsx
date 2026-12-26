import { useRouter } from 'expo-router';
import { requestCreateType, type FormType } from '../../lib/createType';
import { t } from '../../lib/i18n';
import { EXAMPLE, ExamplePrompts } from '../create/FirstGoalCard';
import { EmptyState } from '../EmptyState';

/** A Library with nothing in it yet. An example opens Create with its words already in the box. */
export function LibraryEmpty() {
    const router = useRouter();
    const open = (kind: FormType) => {
        requestCreateType(kind, EXAMPLE[kind]());
        router.push('/create');
    };
    return <EmptyState title={t('empty.library.title')} body={t('library.empty')} actionLabel={t('empty.library.action')} href="/create">
        <ExamplePrompts onChoose={open} />
    </EmptyState>;
}
