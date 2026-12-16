import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { auth } from './firebase';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, '');
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
export const chatConfigured = Boolean(url && key);
let signals: SupabaseClient | undefined;

// Firebase tokens need no custom role. This socket only receives empty
// invalidations on a random topic, never chat rows or device tokens.
export function chatSignals() {
  if (!url || !key) throw new Error('Supabase belum dikonfigurasi.');
  return signals ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function chatRequest<T>(uid: string, operation: string, params: object = {}): Promise<T> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw new Error('Sesi pengguna berubah.');
  if (!url || !key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key.startsWith('sb_publishable_')) {
    throw new Error('Periksa URL dan publishable key Supabase.');
  }
  const token = await user.getIdToken();
  const path = operation === 'open' ? '/functions/v1/chat' : '/rest/v1/rpc/farm_' + operation;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url + path, {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(operation === 'open' ? { ...params, action: 'open' } : params),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw Object.assign(new Error('Chat ' + operation + ' HTTP ' + res.status), {
        code: res.status === 403 ? 'permission-denied' : 'unavailable',
      });
    }
    const body = await res.text();
    if (auth.currentUser?.uid !== uid) throw new Error('Sesi pengguna berubah.');
    return (body ? JSON.parse(body) : null) as T;
  } finally {
    clearTimeout(timer);
  }
}
