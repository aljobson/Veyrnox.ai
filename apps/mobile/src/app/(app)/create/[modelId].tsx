import { useLocalSearchParams } from 'expo-router';
import { CreateForm, type CreateEntry } from '../../../components/create/CreateForm';

export default function CreateWithModel() {
    const params = useLocalSearchParams<CreateEntry & Record<string, string>>();
    return <CreateForm entry={params} />;
}
