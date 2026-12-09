import { useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { ensureForegroundPermission, haversineMeters } from '@/lib/location';
import { trackResource } from '@/lib/resourceTracker';

/**
 * Notifikasi lokal saat pembeli tiba di toko (event ENTER). Hanya dijadwalkan bila izin notifikasi
 * sudah diberikan (tidak memunculkan dialog) dan tidak boleh melempar error ke alur geofence.
 * Saat diketuk, handler di usePushNotifications hanya mengizinkan screen 'marketplace' (whitelist).
 */
async function notifyArrival(storeName: string): Promise<void> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Anda sudah tiba di toko',
        body: storeName,
        data: { screen: 'marketplace' },
      },
      trigger: null, // tampil segera
    });
  } catch (err) {
    console.warn('Gagal menjadwalkan notifikasi kedatangan:', err);
  }
}

export type GeofenceStatus = 'inside' | 'outside' | 'unknown';

interface UseGeofenceOptions {
  center: { lat: number; lng: number } | null;
  radiusMeters?: number; // Default 100 meter
  storeName?: string;
  enabled?: boolean;
  onEnter?: () => void;
  onExit?: () => void;
}

/**
 * useGeofence
 *
 * Menerapkan monitoring geofencing hemat baterai di foreground sesuai materi Week 10:
 *
 * MENGAPA TIDAK MENGGUNAKAN Location.startGeofencingAsync?
 * 1. Location.startGeofencingAsync memerlukan izin lokasi latar belakang (ACCESS_BACKGROUND_LOCATION)
 *    yang ketat di Google Play Store dan Apple App Store serta memerlukan TaskManager di root file.
 * 2. Fitur "Pantau Kedatangan" di Djekkoi Farm diperuntukkan bagi pembeli yang sedang dalam perjalanan
 *    dan membuka aplikasi/halaman detail toko.
 * 3. Oleh karena itu, kita menggunakan Location.watchPositionAsync foreground dengan akurasi Balanced,
 *    distanceInterval 25 meter, dan timeInterval 10 detik.
 *
 * OPTIMASI BATERAI:
 * 1. Hanya aktif ketika opsi `enabled === true`.
 * 2. Unsubscribe secara otomatis saat komponen unmount atau `enabled` false.
 * 3. Terintegrasi dengan AppState: jika aplikasi beralih ke background/inactive, pemantauan
 *    dihentikan sementara dan disambung kembali saat aplikasi aktif kembali.
 * 4. Menerapkan Histeresis:
 *    - Masuk radius: jarak <= radius (contoh: 100 m)
 *    - Keluar radius: jarak > radius * 1.2 (contoh: 120 m)
 *    Histeresis mencegah alert berulang akibat fluktuasi/noise sinyal GPS di perbatasan radius.
 */
export function useGeofence({
  center,
  radiusMeters = 100,
  storeName = 'Toko',
  enabled = false,
  onEnter,
  onExit,
}: UseGeofenceOptions) {
  const [status, setStatus] = useState<GeofenceStatus>('unknown');
  const [distance, setDistance] = useState<number | null>(null);
  const [isWatching, setIsWatching] = useState(false);

  const subscriptionRef = useRef<Location.LocationSubscription | null>(null);
  const watchReleaseRef = useRef<(() => void) | null>(null);
  const watchSessionRef = useRef(0);
  const isMountedRef = useRef(true);
  const statusRef = useRef<GeofenceStatus>('unknown');
  const appStateRef = useRef<AppStateStatus>((AppState.currentState as AppStateStatus) || 'active');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Keep callback refs updated to avoid re-subscribing on function identity changes
  const onEnterRef = useRef(onEnter);
  const onExitRef = useRef(onExit);
  useEffect(() => {
    onEnterRef.current = onEnter;
    onExitRef.current = onExit;
  }, [onEnter, onExit]);

  const centerLat = center?.lat ?? null;
  const centerLng = center?.lng ?? null;

  useEffect(() => {
    let isCancelled = false;
    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    const targetCenter =
      centerLat !== null && centerLng !== null
        ? { lat: centerLat, lng: centerLng }
        : null;

    const stopWatching = () => {
      watchSessionRef.current += 1;
      if (subscriptionRef.current) {
        subscriptionRef.current.remove();
        subscriptionRef.current = null;
      }
      if (watchReleaseRef.current) {
        watchReleaseRef.current();
        watchReleaseRef.current = null;
      }
      if (isMountedRef.current) {
        setIsWatching(false);
      }
    };

    const startWatching = async () => {
      if (!enabled || !targetCenter || !targetCenter.lat || !targetCenter.lng) {
        stopWatching();
        return;
      }

      // Stop previous subscription and invalidate any in-flight watchPositionAsync
      stopWatching();
      const sessionId = watchSessionRef.current;

      const hasPerm = await ensureForegroundPermission();
      if (!hasPerm || isCancelled || !isMountedRef.current || sessionId !== watchSessionRef.current) {
        return;
      }

      try {
        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced, // Hemat baterai
            distanceInterval: 25, // Update hanya saat berpindah minimal 25 meter
            timeInterval: 10000, // Minimal 10 detik per interval
          },
          (loc) => {
            if (isCancelled || !isMountedRef.current || !targetCenter) return;

            const currentCoord = {
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
            };

            const dist = haversineMeters(currentCoord, targetCenter);
            setDistance(dist);

            const prevStatus = statusRef.current;
            const exitThreshold = radiusMeters * 1.2; // Histeresis buffer 20%

            if (dist <= radiusMeters) {
              if (prevStatus !== 'inside') {
                statusRef.current = 'inside';
                setStatus('inside');
                onEnterRef.current?.();
                notifyArrival(storeName);
              }
            } else if (dist > exitThreshold) {
              if (prevStatus === 'inside') {
                statusRef.current = 'outside';
                setStatus('outside');
                onExitRef.current?.();
              } else if (prevStatus === 'unknown') {
                statusRef.current = 'outside';
                setStatus('outside');
              }
            }
          }
        );

        if (
          isCancelled ||
          !isMountedRef.current ||
          sessionId !== watchSessionRef.current ||
          appStateRef.current !== 'active'
        ) {
          sub.remove();
        } else {
          subscriptionRef.current = sub;
          watchReleaseRef.current = trackResource('subscription', 'useGeofence:locationWatch');
          setIsWatching(true);
        }
      } catch (err) {
        console.warn('Gagal memulai watchPosition geofence:', err);
        if (sessionId === watchSessionRef.current) {
          stopWatching();
        }
      }
    };

    let resetTimerRelease: (() => void) | null = null;
    if (enabled && targetCenter) {
      startWatching();
    } else {
      stopWatching();
      resetTimerRelease = trackResource('timer', 'useGeofence:resetState');
      resetTimer = setTimeout(() => {
        resetTimerRelease?.();
        resetTimerRelease = null;
        if (!isCancelled && isMountedRef.current) {
          setStatus('unknown');
          setDistance(null);
        }
      }, 0);
    }

    // Handle AppState: jeda pemantauan saat app background
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextAppState;
      if (
        prevState.match(/active/) &&
        (nextAppState === 'background' || nextAppState === 'inactive')
      ) {
        // App beralih ke background -> hentikan GPS untuk hemat baterai
        stopWatching();
      } else if (
        prevState.match(/inactive|background/) &&
        nextAppState === 'active' &&
        enabled &&
        targetCenter
      ) {
        // App kembali aktif -> lanjutkan pemantauan
        startWatching();
      }
    };

    const releaseAppState = trackResource('subscription', 'useGeofence:appState');
    const appStateSub = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      isCancelled = true;
      if (resetTimer) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
      resetTimerRelease?.();
      resetTimerRelease = null;
      stopWatching();
      appStateSub.remove();
      releaseAppState();
    };
  }, [enabled, centerLat, centerLng, radiusMeters, storeName]);

  return {
    status,
    distance,
    isWatching,
  };
}
