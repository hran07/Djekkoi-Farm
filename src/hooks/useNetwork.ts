import { useState, useEffect, useCallback, useRef } from 'react';
import { Platform } from 'react-native';
import * as Network from 'expo-network';
import { trackResource } from '@/lib/resourceTracker';

export interface NetworkInfo {
  isOnline: boolean;
  isConnected: boolean;
  isInternetReachable: boolean;
  type: string;
  isChecking: boolean;
  checkConnection: () => Promise<boolean>;
}

export function useNetwork(): NetworkInfo {
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isInternetReachable, setIsInternetReachable] = useState<boolean>(true);
  const [networkType, setNetworkType] = useState<string>('UNKNOWN');
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const evaluateState = useCallback((state: Network.NetworkState) => {
    const connected = state.isConnected ?? true;
    const reachable = state.isInternetReachable ?? connected;
    setIsConnected(connected);
    setIsInternetReachable(reachable);
    setNetworkType(state.type || 'UNKNOWN');
    return connected && reachable;
  }, []);

  const checkConnection = useCallback(async (): Promise<boolean> => {
    if (isMountedRef.current) setIsChecking(true);
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
        const browserOnline = navigator.onLine;
        if (isMountedRef.current) {
          setIsConnected(browserOnline);
          setIsInternetReachable(browserOnline);
        }
        if (!browserOnline) {
          if (isMountedRef.current) setIsChecking(false);
          return false;
        }
      }

      const state = await Network.getNetworkStateAsync();
      if (!isMountedRef.current) {
        const connected = state.isConnected ?? true;
        return connected && (state.isInternetReachable ?? connected);
      }
      const online = evaluateState(state);
      setIsChecking(false);
      return online;
    } catch {
      // Fallback
      const fallbackOnline =
        Platform.OS === 'web' && typeof navigator !== 'undefined'
          ? navigator.onLine
          : true;
      if (isMountedRef.current) {
        setIsConnected(fallbackOnline);
        setIsInternetReachable(fallbackOnline);
        setIsChecking(false);
      }
      return fallbackOnline;
    }
  }, [evaluateState]);

  useEffect(() => {
    let isMounted = true;

    // Initial async network check
    Network.getNetworkStateAsync()
      .then((state) => {
        if (isMounted) {
          evaluateState(state);
        }
      })
      .catch(() => {
        if (isMounted && Platform.OS === 'web' && typeof navigator !== 'undefined') {
          setIsConnected(navigator.onLine);
          setIsInternetReachable(navigator.onLine);
        }
      });

    // Subscribe to Network changes if available
    let subscription: { remove: () => void } | null = null;
    let releaseNet: (() => void) | null = null;
    try {
      if (typeof Network.addNetworkStateListener === 'function') {
        releaseNet = trackResource('subscription', 'useNetwork:networkState');
        subscription = Network.addNetworkStateListener((state) => {
          if (isMounted) {
            evaluateState(state);
          }
        });
      }
    } catch (e) {
      releaseNet?.();
      releaseNet = null;
      console.warn('Network listener error:', e);
    }

    // Web event listeners
    const handleWebOnline = () => {
      if (isMounted) {
        setIsConnected(true);
        setIsInternetReachable(true);
      }
    };
    const handleWebOffline = () => {
      if (isMounted) {
        setIsConnected(false);
        setIsInternetReachable(false);
      }
    };

    let releaseWebOnline: (() => void) | null = null;
    let releaseWebOffline: (() => void) | null = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      releaseWebOnline = trackResource('listener', 'useNetwork:webOnline');
      releaseWebOffline = trackResource('listener', 'useNetwork:webOffline');
      window.addEventListener('online', handleWebOnline);
      window.addEventListener('offline', handleWebOffline);
    }

    return () => {
      isMounted = false;
      subscription?.remove();
      releaseNet?.();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('online', handleWebOnline);
        window.removeEventListener('offline', handleWebOffline);
      }
      releaseWebOnline?.();
      releaseWebOffline?.();
    };
  }, [evaluateState]);

  const isOnline = isConnected && isInternetReachable;

  return {
    isOnline,
    isConnected,
    isInternetReachable,
    type: networkType,
    isChecking,
    checkConnection,
  };
}
