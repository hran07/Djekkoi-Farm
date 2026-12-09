import * as Location from 'expo-location';
import { Alert, Linking, Platform } from 'react-native';
import { trackResource } from './resourceTracker';

export interface LocationCoords {
  lat: number;
  lng: number;
  accuracy: number | null;
}

/**
 * Memastikan izin lokasi foreground (saat aplikasi digunakan).
 * Tidak meminta izin background.
 * Jika ditolak permanen, menampilkan dialog untuk membuka pengaturan aplikasi.
 */
export async function ensureForegroundPermission(): Promise<boolean> {
  try {
    const { status, canAskAgain } = await Location.getForegroundPermissionsAsync();
    if (status === Location.PermissionStatus.GRANTED) {
      return true;
    }

    const requested = await Location.requestForegroundPermissionsAsync();
    if (requested.status === Location.PermissionStatus.GRANTED) {
      return true;
    }

    if (!requested.canAskAgain || !canAskAgain) {
      Alert.alert(
        'Izin Lokasi Dibutuhkan',
        'Djekkoi Farm membutuhkan izin lokasi untuk menandai lokasi toko dan petunjuk arah. Silakan aktifkan izin lokasi di Pengaturan.',
        [
          { text: 'Batal', style: 'cancel' },
          {
            text: 'Buka Pengaturan',
            onPress: () => {
              if (Platform.OS === 'ios') {
                Linking.openURL('app-settings:');
              } else {
                Linking.openSettings();
              }
            },
          },
        ]
      );
    }
    return false;
  } catch (err) {
    console.warn('Gagal memeriksa izin lokasi:', err);
    return false;
  }
}

// Cache in-memory koordinat sesi saat ini (tidak disimpan ke storage/Firestore demi privasi)
let cachedSessionCoords: LocationCoords | null = null;

export function getCachedSessionCoords(): LocationCoords | null {
  return cachedSessionCoords;
}

export function setCachedSessionCoords(coords: LocationCoords | null): void {
  cachedSessionCoords = coords;
}

/**
 * Mengambil koordinat perangkat saat ini.
 * Default menggunakan akurasi Balanced untuk menghemat baterai.
 * Mode penjual dapat mengaktifkan highAccuracy = true untuk presisi penandaan toko.
 */
export async function getCurrentCoords(highAccuracy: boolean = false): Promise<LocationCoords> {
  const hasPermission = await ensureForegroundPermission();
  if (!hasPermission) {
    throw new Error('Izin lokasi tidak diberikan oleh pengguna.');
  }

  try {
    const pos = await Location.getCurrentPositionAsync({
      accuracy: highAccuracy ? Location.Accuracy.High : Location.Accuracy.Balanced,
    });

    const result: LocationCoords = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? null,
    };
    cachedSessionCoords = result;
    return result;
  } catch (err: any) {
    console.warn('Gagal mendapatkan posisi saat ini:', err);
    throw new Error('Gagal mengambil koordinat lokasi perangkat. Pastikan GPS aktif.');
  }
}

const GEOCODE_TIMEOUT_MS = 8000;
const NOMINATIM_HEADERS = {
  'User-Agent': 'DjekkoiFarm/1.0 gibranassagaf07@gmail.com',
};

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs: number = GEOCODE_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  const controller = new AbortController();
  const releaseRequest = trackResource('request', 'location:geocodeFetch');
  const releaseTimer = trackResource('timer', 'location:geocodeTimeout');

  const onExternalAbort = () => {
    controller.abort();
  };
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = setTimeout(() => {
    releaseTimer();
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    releaseTimer();
    externalSignal?.removeEventListener('abort', onExternalAbort);
    releaseRequest();
  }
}

function formatIndonesianAddress(parts: (string | undefined | null)[]): string {
  const clean = parts.map((p) => (p ? p.trim() : '')).filter((p) => p.length > 0);
  return clean.length > 0 ? clean.join(', ') : 'Alamat tidak ditemukan';
}

/**
 * Reverse geocoding: mengubah koordinat (lat, lng) menjadi alamat teks terbaca.
 * Mencoba Expo reverseGeocodeAsync terlebih dahulu, lalu fallback ke Nominatim.
 */
export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  try {
    const results = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (results && results.length > 0) {
      const first = results[0];
      const street = [first.street, first.streetNumber].filter(Boolean).join(' ');
      const formatted = formatIndonesianAddress([
        street || (first.name && first.name !== street ? first.name : ''),
        first.district ? `Kec. ${first.district}` : '',
        first.city || first.subregion || '',
        first.region || '',
        first.postalCode || '',
      ]);
      if (formatted !== 'Alamat tidak ditemukan') {
        return formatted;
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[location] Expo reverseGeocodeAsync gagal, mencoba Nominatim:', err);
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=id&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`;
    const res = await fetchWithTimeout(url, { headers: NOMINATIM_HEADERS }, GEOCODE_TIMEOUT_MS, signal);
    if (!res.ok) {
      console.warn(`[location] Nominatim reverseGeocode HTTP ${res.status}`);
      return 'Alamat tidak ditemukan';
    }
    const data = await res.json();
    const addr = data?.address;
    if (addr && typeof addr === 'object') {
      const street = [addr.road || addr.pedestrian || addr.footway, addr.house_number]
        .filter(Boolean)
        .join(' ');
      const district = addr.city_district || addr.suburb || addr.district || '';
      const city = addr.city || addr.town || addr.municipality || addr.county || addr.regency || '';
      const formatted = formatIndonesianAddress([
        street,
        district ? `Kec. ${district}` : '',
        city,
        addr.state || '',
        addr.postcode || '',
      ]);
      if (formatted !== 'Alamat tidak ditemukan') {
        return formatted;
      }
    }
    if (typeof data?.display_name === 'string' && data.display_name.trim()) {
      return data.display_name.trim();
    }
    return 'Alamat tidak ditemukan';
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[location] Gagal reverse geocoding via Nominatim:', err);
    return 'Alamat tidak ditemukan';
  }
}

/**
 * Geocoding: mencari koordinat dari teks alamat/nama lokasi.
 * Urutan: Expo geocodeAsync -> Nominatim -> Photon.
 * Mengembalikan null bila lokasi tidak ditemukan; melempar Error bila semua layanan tidak dapat dijangkau.
 */
export async function geocodeAddress(
  text: string,
  signal?: AbortSignal
): Promise<{ lat: number; lng: number } | null> {
  if (signal?.aborted) {
    throw createAbortError();
  }
  const query = text.trim();
  if (!query) return null;

  try {
    const results = await Location.geocodeAsync(query);
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (results && results.length > 0) {
      return {
        lat: results[0].latitude,
        lng: results[0].longitude,
      };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[location] Expo geocodeAsync gagal, mencoba Nominatim:', err);
  }

  // Fallback 1: Nominatim OpenStreetMap
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=id&accept-language=id&q=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url, { headers: NOMINATIM_HEADERS }, GEOCODE_TIMEOUT_MS, signal);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const lat = Number(data[0].lat);
        const lng = Number(data[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return { lat, lng };
        }
      }
      return null;
    }
    console.warn(`[location] Nominatim search HTTP ${res.status}, mencoba Photon`);
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[location] Nominatim search gagal, mencoba Photon:', err);
  }

  // Fallback 2: Photon Komoot
  try {
    const url = `https://photon.komoot.io/api/?limit=1&lang=en&q=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url, {}, GEOCODE_TIMEOUT_MS, signal);
    if (!res.ok) {
      console.warn(`[location] Photon search HTTP ${res.status}`);
      throw new Error(
        'Layanan pencarian lokasi tidak bisa dijangkau. Periksa koneksi internet lalu coba lagi.'
      );
    }
    const data = await res.json();
    const coords = data?.features?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
    return null;
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    console.warn('[location] Photon search gagal:', err);
    throw new Error(
      'Layanan pencarian lokasi tidak bisa dijangkau. Periksa koneksi internet lalu coba lagi.'
    );
  }
}

/**
 * Rumus Haversine: menghitung jarak spherical lingkaran besar antara 2 koordinat (dalam meter).
 */
export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371e3; // Radius bumi dalam meter
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const phi1 = toRad(a.lat);
  const phi2 = toRad(b.lat);
  const deltaPhi = toRad(b.lat - a.lat);
  const deltaLambda = toRad(b.lng - a.lng);

  const sinDPhi = Math.sin(deltaPhi / 2);
  const sinDLambda = Math.sin(deltaLambda / 2);

  const aCalc =
    sinDPhi * sinDPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinDLambda * sinDLambda;

  const c = 2 * Math.atan2(Math.sqrt(aCalc), Math.sqrt(1 - aCalc));
  return Math.round(R * c);
}

/**
 * Format jarak numerik (meter) ke string ramah pengguna (contoh: "350 m" atau "2,4 km").
 */
export function formatDistance(meters: number): string {
  if (meters < 0) return '0 m';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = (meters / 1000).toFixed(1).replace('.', ',');
  return `${km} km`;
}

/**
 * Membuat tautan petunjuk arah Google Maps.
 */
export function buildDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

/**
 * Membuka aplikasi Google Maps atau browser ke koordinat tujuan.
 */
export async function openDirectionsInMaps(lat: number, lng: number): Promise<void> {
  const url = buildDirectionsUrl(lat, lng);
  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    } else {
      Alert.alert('Gagal Membuka Peta', 'Tidak dapat membuka tautan petunjuk arah.');
    }
  } catch (err) {
    console.warn('Gagal membuka url Google Maps:', err);
    Alert.alert('Gagal Membuka Peta', 'Terjadi kesalahan saat membuka petunjuk arah.');
  }
}
