import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { arrayRemove, arrayUnion, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Platform } from 'react-native';
import { db } from './firebase';
import { trackResource } from './resourceTracker';

/**
 * Push notification (Week 11 / Sprint 09).
 *
 * Alur: izin → Expo Push Token → disimpan di Firestore `push_tokens/{uid}` →
 * server (notification-server/) mengirim lewat Expo Push Service → app menangani
 * notifikasi (foreground) dan ketukan notifikasi (deep link).
 */

// ──────────────────────────────────────────────
// State modul
// ──────────────────────────────────────────────

/** ID channel Android untuk pesan chat (harus sama dengan `channelId` di server). */
export const CHAT_CHANNEL_ID = 'chat';

/** Token push yang sedang aktif di perangkat ini (dipakai untuk dihapus saat logout). */
let currentPushToken: string | null = null;

/** ID percakapan yang sedang dibuka user (untuk menyembunyikan banner di foreground). */
let activeConversationId: string | null = null;

/** Batas waktu penghapusan token saat logout agar logout tidak tertahan (mis. saat offline). */
const REMOVE_TOKEN_TIMEOUT_MS = 3000;

/**
 * Expo Go (SDK 53+) tidak mendukung push remote di Android: memanggil API token akan melempar error.
 * Di Expo Go semua fitur push remote dilewati; gunakan development build.
 */
export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export function getCurrentPushToken(): string | null {
  return currentPushToken;
}

export function setActiveConversation(id: string | null): void {
  activeConversationId = id;
}

export function getActiveConversation(): string | null {
  return activeConversationId;
}

// ──────────────────────────────────────────────
// Handler notifikasi saat app terbuka (foreground)
// ──────────────────────────────────────────────

/**
 * expo-notifications versi baru memakai shouldShowBanner + shouldShowList
 * (shouldShowAlert sudah deprecated). Aturan:
 * - Jika user sedang membuka percakapan yang SAMA dengan data.conversationId → tanpa banner/suara
 *   (pesan sudah tampil realtime lewat listener Firestore).
 * - Selain itu → tampilkan banner.
 */
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      const cid = typeof data?.conversationId === 'string' ? data.conversationId : null;
      const sedangDibuka = cid !== null && cid === activeConversationId;
      return {
        shouldShowBanner: !sedangDibuka,
        shouldShowList: !sedangDibuka,
        shouldPlaySound: !sedangDibuka,
        shouldSetBadge: false,
      };
    },
  });
}

// ──────────────────────────────────────────────
// Channel, izin, dan token
// ──────────────────────────────────────────────

/**
 * Membuat channel Android "chat". WAJIB dipanggil sebelum meminta izin/token:
 * di Android 13+ dialog izin baru muncul setelah ada minimal satu channel.
 */
export async function setupAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(CHAT_CHANNEL_ID, {
      name: 'Pesan Chat',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      enableVibrate: true,
    });
  } catch (err: any) {
    console.warn('[notifications] Gagal membuat channel notifikasi:', err?.message || err);
  }
}

export type NotificationPermissionStatus = 'granted' | 'denied' | 'undetermined';

/** Membaca status izin notifikasi TANPA memunculkan dialog. */
export async function getNotificationPermissionStatus(): Promise<NotificationPermissionStatus> {
  if (Platform.OS === 'web') return 'undetermined';
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status;
  } catch {
    return 'undetermined';
  }
}

function getProjectId(): string | undefined {
  const fromExtra = Constants.expoConfig?.extra?.eas?.projectId;
  return (fromExtra as string | undefined) ?? Constants.easConfig?.projectId ?? undefined;
}

const NETWORK_ERROR_PATTERN =
  /unknownhost|unable to resolve host|network request failed|timeout|enotfound|econnrefused|eai_again|network error/i;
const FIREBASE_CONFIG_ERROR_PATTERN = /firebaseapp|fcm|google-services/i;

/** Mengambil Expo Push Token (izin harus sudah diberikan). Mengembalikan null bila gagal. */
async function fetchExpoPushToken(): Promise<string | null> {
  const projectId = getProjectId();
  if (!projectId) {
    console.warn(
      '[notifications] projectId EAS tidak ditemukan. Jalankan `eas init` agar `extra.eas.projectId` ' +
        'terisi di app.json, lalu bangun ulang development build.',
    );
    return null;
  }
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return data;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (NETWORK_ERROR_PATTERN.test(message)) {
      console.log(
        `[notifications] Gagal mengambil Expo Push Token (jaringan/DNS belum siap): ${message}`,
      );
    } else if (Platform.OS === 'android' && FIREBASE_CONFIG_ERROR_PATTERN.test(message)) {
      console.warn(
        `[notifications] Gagal mengambil Expo Push Token: ${message}. ` +
          'Kemungkinan penyebab: Firebase belum diinisialisasi pada build Android ' +
          '(google-services.json belum terpasang di build; pastikan file tersedia dan rebuild development build).',
      );
    } else {
      console.warn(`[notifications] Gagal mengambil Expo Push Token: ${message}`);
    }
    return null;
  }
}

export type PushRegistrationResult = { status: 'granted'; token: string } | { status: 'denied' };

interface RegisterOptions {
  /** false = hanya cek izin yang sudah ada, tidak memunculkan dialog. Default: true. */
  prompt?: boolean;
}

/**
 * Mendaftarkan perangkat untuk push notification.
 * - `null`            → tidak bisa mendapat token (web/emulator, belum `eas init`, atau error).
 * - `{status:'denied'}` → user menolak izin (bukan error).
 * - `{status:'granted', token}` → token Expo Push siap disimpan.
 */
export async function registerForPushNotifications(
  options: RegisterOptions = {},
): Promise<PushRegistrationResult | null> {
  const { prompt = true } = options;
  try {
    if (Platform.OS === 'web') {
      console.log('[notifications] Push notification tidak didukung di web.');
      return null;
    }
    if (isExpoGo) {
      console.log('[notifications] Expo Go tidak mendukung push remote (SDK 53+). Gunakan development build.');
      return null;
    }
    if (!Device.isDevice) {
      console.log(
        '[notifications] Perangkat ini bukan perangkat fisik (emulator/simulator tidak mendapat token push). ' +
          'Gunakan HP asli untuk menguji push notification.',
      );
      return null;
    }

    await setupAndroidChannel();

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && prompt) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') {
      console.log('[notifications] Izin notifikasi belum diberikan / ditolak.');
      return { status: 'denied' };
    }

    const token = await fetchExpoPushToken();
    if (!token) return null;
    return { status: 'granted', token };
  } catch (err: any) {
    console.warn('[notifications] Gagal mendaftarkan push notification:', err?.message || err);
    return null;
  }
}

// ──────────────────────────────────────────────
// Penyimpanan token di Firestore (push_tokens/{uid})
// ──────────────────────────────────────────────

/** Menyimpan token ke `push_tokens/{uid}`. Satu user boleh punya beberapa perangkat (arrayUnion). */
export async function savePushToken(uid: string, token: string): Promise<void> {
  try {
    await setDoc(
      doc(db, 'push_tokens', uid),
      {
        tokens: arrayUnion(token),
        updatedAt: serverTimestamp(),
        platform: Platform.OS,
      },
      { merge: true },
    );
    currentPushToken = token;
  } catch (err: any) {
    console.warn('[notifications] Gagal menyimpan token push:', err?.message || err);
  }
}

/** Menghapus satu token dari `push_tokens/{uid}` (arrayRemove). */
export async function removePushToken(uid: string, token: string): Promise<void> {
  try {
    await setDoc(doc(db, 'push_tokens', uid), { tokens: arrayRemove(token) }, { merge: true });
    if (currentPushToken === token) currentPushToken = null;
  } catch (err: any) {
    console.warn('[notifications] Gagal menghapus token push:', err?.message || err);
  }
}

/**
 * Dipanggil AuthContext.logout SEBELUM signOut. Tidak pernah melempar error dan dibatasi waktu
 * (Firestore menahan penulisan saat offline), sehingga logout tidak pernah terhalang.
 */
export async function removeActivePushTokenSafely(uid: string | null | undefined): Promise<void> {
  const token = currentPushToken;
  if (!uid || !token) return;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const releaseTimer = trackResource('timer', 'notifications:removeTokenTimeout');
  try {
    await Promise.race([
      removePushToken(uid, token),
      new Promise<void>((resolve) => {
        timeoutId = setTimeout(() => {
          releaseTimer();
          resolve();
        }, REMOVE_TOKEN_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // diabaikan: logout harus tetap berjalan
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    releaseTimer();
    currentPushToken = null;
  }
}

/**
 * Dipanggil saat token perangkat berubah (addPushTokenListener): ambil Expo Push Token baru,
 * simpan, lalu hapus token lama dari Firestore.
 */
export async function refreshPushToken(uid: string): Promise<void> {
  if (isExpoGo) return;
  const status = await getNotificationPermissionStatus();
  if (status !== 'granted') return;
  const oldToken = currentPushToken;
  const newToken = await fetchExpoPushToken();
  if (!newToken || newToken === oldToken) return;
  await savePushToken(uid, newToken);
  if (oldToken) await removePushToken(uid, oldToken);
  currentPushToken = newToken;
}

// ──────────────────────────────────────────────
// Validasi payload notifikasi (whitelist tujuan)
// ──────────────────────────────────────────────

export type NotificationTarget =
  | { screen: 'chat'; conversationId: string }
  | { screen: 'marketplace' };

/** Hanya karakter aman untuk ID dokumen Firestore (UID + productId memakai huruf/angka/_/-). */
const SAFE_ID = /^[A-Za-z0-9_\-.]{1,300}$/;

/**
 * Memvalidasi `data` notifikasi. Payload tidak valid → null (diabaikan tanpa crash).
 * Whitelist eksplisit: 'chat' (butuh conversationId aman) dan 'marketplace' (notifikasi lokal geofence).
 */
export function parseNotificationTarget(data: unknown): NotificationTarget | null {
  if (!data || typeof data !== 'object') return null;
  const { screen, conversationId } = data as Record<string, unknown>;
  if (screen === 'chat') {
    if (typeof conversationId === 'string' && SAFE_ID.test(conversationId)) {
      return { screen: 'chat', conversationId };
    }
    return null;
  }
  if (screen === 'marketplace') return { screen: 'marketplace' };
  return null;
}
