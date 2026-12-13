import { useLocalSearchParams } from 'expo-router';
import { CreateForm } from '../../../components/create/CreateForm';
import type { CreateEntry } from '../../../components/create/createEntry';

export default function CreateWithModel() {
    const params = useLocalSearchParams<CreateEntry & Record<string, string>>();
    return <CreateForm entry={params} />;
}
