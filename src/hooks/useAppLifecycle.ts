import { useAuth } from '@/context/AuthContext';
import { useStore } from '@/context/StoreContext';
import * as Network from 'expo-network';
import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { trackResource } from '@/lib/resourceTracker';

/**
 * Hook lifecycle aplikasi (Week 12 / Sprint 10), dipasang sekali di RootNavigator:
 * - Mencatat transisi AppState ke console untuk kemudahan demo.
 * - Saat app ke background/inactive: menyimpan filter UI ke AsyncStorage.
 * - Saat kembali active dari background (jika user login & online): refresh data Firestore dan tampilkan toast.
 * - Menggunakan ref agar listener AppState hanya dipasang sekali dan dibersihkan via subscription.remove().
 */
export function useAppLifecycle(): void {
  const { user } = useAuth();
  const { refresh, showToast, persistFilters } = useStore();

  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || 'active',
  );
  const userRef = useRef(user);
  const refreshRef = useRef(refresh);
  const showToastRef = useRef(showToast);
  const persistFiltersRef = useRef(persistFilters);

  useEffect(() => {
    userRef.current = user;
    refreshRef.current = refresh;
    showToastRef.current = showToast;
    persistFiltersRef.current = persistFilters;
  }, [user, refresh, showToast, persistFilters]);

  useEffect(() => {
    let isMounted = true;
    const release = trackResource('subscription', 'useAppLifecycle:appState');
    const subscription = AppState.addEventListener(
      'change',
      async (nextAppState: AppStateStatus) => {
        const prevAppState = appStateRef.current;
        appStateRef.current = nextAppState;

        if (prevAppState !== nextAppState) {
          console.log(`[lifecycle] ${prevAppState} → ${nextAppState}`);
        }

        if (nextAppState === 'background' || nextAppState === 'inactive') {
          await persistFiltersRef.current();
          return;
        }

        if (prevAppState === 'background' && nextAppState === 'active') {
          if (!userRef.current) return;
          try {
            const net = await Network.getNetworkStateAsync();
            const isOnline =
              Boolean(net.isConnected) && net.isInternetReachable !== false;
            if (!isOnline || !isMounted) return;
            await refreshRef.current();
            if (isMounted) {
              showToastRef.current('Data diperbarui');
            }
          } catch {
            // abaikan error jaringan sesaat saat kembali ke foreground
          }
        }
      },
    );

    return () => {
      isMounted = false;
      subscription.remove();
      release();
    };
  }, []);
}
