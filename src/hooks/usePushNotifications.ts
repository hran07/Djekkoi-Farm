import { useAuth } from '@/context/AuthContext';
import {
  NotificationPermissionStatus,
  NotificationTarget,
  getCurrentPushToken,
  isExpoGo,
  getNotificationPermissionStatus,
  parseNotificationTarget,
  refreshPushToken,
  registerForPushNotifications,
  savePushToken,
} from '@/lib/notifications';
import * as Notifications from 'expo-notifications';
import { usePathname, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

/** Tujuan yang belum sempat dibuka (mis. user belum login) kedaluwarsa setelah 10 menit. */
const PENDING_TTL_MS = 10 * 60 * 1000;

interface PendingTarget {
  target: NotificationTarget;
  at: number;
}

/**
 * Hook sekali-pasang di layout root (di dalam AuthProvider):
 * 1. Registrasi otomatis setelah login: izin → token → simpan ke Firestore.
 * 2. Memperbarui token bila token perangkat berubah.
 * 3. Menangani ketukan notifikasi (foreground/background/terminated) → deep link.
 */
export function usePushNotifications(): void {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const segments = useSegments();
  const rootNavigationState = useRootNavigationState();

  const uid = user?.uid ?? null;
  const uidRef = useRef<string | null>(uid);
  useEffect(() => {
    uidRef.current = uid; // dideklarasikan lebih dulu agar ref sudah mutakhir untuk efek di bawah
  }, [uid]);

  // Izin hanya diminta sekali per sesi login (per UID).
  const registeredUidRef = useRef<string | null>(null);
  // ID notifikasi yang sudah diproses agar tidak diproses ulang.
  const handledIdsRef = useRef<Set<string>>(new Set());
  // Tujuan yang menunggu router & auth siap (ref: tidak memicu render ulang).
  const pendingRef = useRef<PendingTarget | null>(null);
  const flushRef = useRef<() => void>(() => {});

  // ── 1. Registrasi setelah login ────────────────
  useEffect(() => {
    if (Platform.OS === 'web' || isExpoGo) return;
    if (!uid) {
      registeredUidRef.current = null; // logout → sesi berikutnya boleh mendaftar lagi
      return;
    }
    if (registeredUidRef.current === uid) return;
    registeredUidRef.current = uid;

    (async () => {
      const result = await registerForPushNotifications();
      if (!result || result.status !== 'granted') return;
      if (uidRef.current !== uid) return; // user sudah berganti/logout saat menunggu
      await savePushToken(uid, result.token);
    })();
  }, [uid]);

  // ── 2. Token perangkat berubah → perbarui Firestore ──
  useEffect(() => {
    if (Platform.OS === 'web' || isExpoGo || !uid) return;
    const sub = Notifications.addPushTokenListener(() => {
      const currentUid = uidRef.current;
      if (currentUid) refreshPushToken(currentUid).catch(() => {});
    });
    return () => sub.remove();
  }, [uid]);

  // ── 2b. Izin diaktifkan lewat Pengaturan HP → simpan token (tanpa dialog) ──
  useEffect(() => {
    if (Platform.OS === 'web' || isExpoGo || !uid) return;
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active' || getCurrentPushToken()) return;
      const result = await registerForPushNotifications({ prompt: false });
      if (result?.status === 'granted' && uidRef.current === uid) {
        await savePushToken(uid, result.token);
      }
    });
    return () => sub.remove();
  }, [uid]);

  // ── 3. Menerima ketukan notifikasi ─────────────
  const handleResponse = useCallback((response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    // Hanya ketukan pada badan notifikasi (bukan aksi lain / dismiss)
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;

    const id = response.notification.request.identifier;
    if (handledIdsRef.current.has(id)) return;
    handledIdsRef.current.add(id);

    const target = parseNotificationTarget(response.notification.request.content.data);
    if (!target) return; // payload tidak valid → abaikan
    pendingRef.current = { target, at: Date.now() };
    Notifications.clearLastNotificationResponse();
    flushRef.current(); // langsung diproses bila router & auth sudah siap
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    // App tertutup total (terminated) lalu dibuka dari notifikasi
    handleResponse(Notifications.getLastNotificationResponse());
    // App foreground / background
    const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => sub.remove();
  }, [handleResponse]);

  // ── 4. Navigasi hanya bila router & auth siap ──
  const navReady = Boolean(rootNavigationState?.key);
  const inAuthScreen = segments[0] === 'login' || segments[0] === 'register';

  const flushPending = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    // Belum siap: tunggu. Jika belum login, tujuan disimpan di `pendingRef` sampai login selesai
    // (dan RootNavigator selesai mengalihkan keluar dari layar login).
    if (isLoading || !navReady || !user || inAuthScreen) return;

    pendingRef.current = null; // hapus setelah dipakai
    if (Date.now() - pending.at > PENDING_TTL_MS) return;

    const { target } = pending;
    if (target.screen === 'chat') {
      if (pathname === `/chat/${target.conversationId}`) return; // sudah di layar itu
      router.push({
        pathname: '/chat/[conversationId]',
        params: { conversationId: target.conversationId },
      });
    } else if (target.screen === 'marketplace') {
      router.navigate('/(tabs)/marketplace');
    }
  }, [isLoading, navReady, user, inAuthScreen, pathname, router]);

  useEffect(() => {
    flushRef.current = flushPending;
    flushPending();
  }, [flushPending]);
}

/**
 * Status izin notifikasi untuk UI (tab Akun). Diperbarui saat app kembali aktif,
 * mis. setelah user kembali dari Pengaturan HP.
 */
export function useNotificationPermissionStatus(): NotificationPermissionStatus {
  const [status, setStatus] = useState<NotificationPermissionStatus>('undetermined');

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      getNotificationPermissionStatus().then((s) => {
        if (mounted) setStatus(s);
      });
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return status;
}
