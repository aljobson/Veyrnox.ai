import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { fetchYourWins, type YourWins } from './yourWins';

export function useYourWins() {
    const { api, userId } = useAuth();
    const [data, setData] = useState<YourWins | null>(null);
    const [loading, setLoading] = useState(true);

    useFocusEffect(useCallback(() => {
        let live = true;
        setLoading(true);
        void fetchYourWins(api).then((wins) => {
            if (!live) return;
            setData(wins);
            setLoading(false);
        });
        return () => { live = false; };
    }, [api, userId]));

    return { data, loading };
}
