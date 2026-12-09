import { useEffect, useRef } from 'react';
import { Platform, AppState, AppStateStatus } from 'react-native';
import * as Network from 'expo-network';
import { forceFirestoreReconnect } from '@/lib/firebase';
import { trackResource } from '@/lib/resourceTracker';

export async function checkIsDeviceOnline(): Promise<boolean> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    return navigator.onLine;
  }
  try {
    const state = await Network.getNetworkStateAsync();
    const connected = state.isConnected ?? true;
    const reachable = state.isInternetReachable ?? connected;
    return connected && reachable;
  } catch {
    return true;
  }
}

export function useAutoReconnect(onReconnect: () => void, isEnabled: boolean) {
  const onReconnectRef = useRef(onReconnect);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    if (!isEnabled) return;

    let isMounted = true;

    const handleReconnect = async () => {
      if (!isMounted) return;
      console.log('[AutoReconnect] Connection restored event detected!');
      await forceFirestoreReconnect();
      if (isMounted) {
        onReconnectRef.current();
      }
    };

    // 1. Web online event
    let releaseWebOnline: (() => void) | null = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      releaseWebOnline = trackResource('listener', 'useAutoReconnect:webOnline');
      window.addEventListener('online', handleReconnect);
    }

    // 2. Native Network state listener
    let networkSub: { remove: () => void } | null = null;
    let releaseNetwork: (() => void) | null = null;
    try {
      if (typeof Network.addNetworkStateListener === 'function') {
        releaseNetwork = trackResource('subscription', 'useAutoReconnect:network');
        networkSub = Network.addNetworkStateListener((state) => {
          const isConnected = state.isConnected ?? true;
          const isInternetReachable = state.isInternetReachable ?? isConnected;
          if (isConnected && isInternetReachable) {
            handleReconnect();
          }
        });
      }
    } catch (e) {
      releaseNetwork?.();
      releaseNetwork = null;
      console.warn('Network listener error in useAutoReconnect:', e);
    }

    // 3. AppState listener (misal saat user kembali dari pengaturan koneksi)
    const releaseAppState = trackResource('subscription', 'useAutoReconnect:appState');
    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        handleReconnect();
      }
    });

    return () => {
      isMounted = false;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('online', handleReconnect);
      }
      releaseWebOnline?.();
      networkSub?.remove();
      releaseNetwork?.();
      appStateSub.remove();
      releaseAppState();
    };
  }, [isEnabled]);
}
