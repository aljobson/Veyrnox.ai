import { useLocalSearchParams } from 'expo-router';
import { SpeechStudio } from '../../components/speech/SpeechStudio';
export default function SpeechRoute() {
    const { reopen, retired } = useLocalSearchParams<{ reopen?: string | string[]; retired?: string }>();
    return <SpeechStudio reopen={reopen} retired={retired === '1'} />;
}
