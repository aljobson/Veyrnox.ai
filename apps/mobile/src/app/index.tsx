import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { readFirstRunOnboarding } from '../lib/firstRunOnboarding';
import { colors } from '../theme';

export default function Index() {
    const { status } = useAuth();
    const [firstRunComplete, setFirstRunComplete] = useState<boolean | null>(null);
    useEffect(() => {
        if (status !== 'signedOut') return;
        let alive = true;
        void readFirstRunOnboarding().then(state => { if (alive) setFirstRunComplete(state.completed); });
        return () => { alive = false; };
    }, [status]);
    if (status === 'loading' || (status === 'signedOut' && firstRunComplete === null)) {
        return (
            <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}>
                <ActivityIndicator color={colors.accent} />
            </View>
        );
    }
    return <Redirect href={status === 'signedIn' ? '/(app)/(tabs)' : firstRunComplete ? '/sign-in' : '/onboarding'} />;
}
