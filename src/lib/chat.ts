import type { RealtimeChannel } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { auth } from './firebase';
import { chatConfigured, chatRequest, chatSignals } from './supabase';
import type { Conversation, ChatMessage } from './types';

// Shared by the inbox and active room. Invalidation is a hint only.
// Reconcile after joining, on foreground and periodically if events were missed.
const listeners = new Set<() => void>();
function refreshChat() {
  for (const refresh of listeners) refresh();
}

export async function getOrCreateConversation(params: {
  currentUserId: string;
  sellerId: string;
  productId: string;
}): Promise<Conversation> {
  const { currentUserId, sellerId, productId } = params;
  if (!productId || !sellerId || currentUserId === sellerId) throw new Error('Produk atau penjual tidak valid.');
  return chatRequest(currentUserId, 'open', { product: productId, seller: sellerId });
}

export async function getConversationById(id: string, uid: string): Promise<Conversation | null> {
  if (!id || !uid) return null;
  const rooms = await chatRequest<Conversation[]>(uid, 'rooms', { p_room: id });
  return rooms[0] ?? null;
}

export async function sendMessage(room: string, text: string, senderId: string): Promise<ChatMessage> {
  const body = text.trim();
  if (!body || body.length > 1000 || !room) throw new Error('Pesan harus berisi 1–1000 karakter.');
  const message = await chatRequest<ChatMessage>(senderId, 'send', { p_room: room, p_text: body });
  refreshChat();
  return message;
}

type OnError = (error: Error) => void;
let feed: { uid: string; close: () => void } | undefined;

function connect(uid: string) {
  let closed = false;
  let connected = false;
  let channel: RealtimeChannel | undefined;
  let joining = false;
  async function join() {
    if (closed || joining || channel || !chatConfigured) return;
    joining = true;
    try {
      const topic = await chatRequest<string>(uid, 'feed');
      if (closed) return;
      channel = chatSignals().channel('farm:' + topic)
        .on('broadcast', { event: 'refresh' }, refreshChat)
        .subscribe(status => {
          if (closed) return;
          connected = status === 'SUBSCRIBED';
          if (connected) refreshChat();
          if (status === 'CLOSED') channel = undefined;
        });
    } catch {
      // A failed join must not block REST reads or local sends.
    } finally {
      joining = false;
    }
  }
  void join();
  const state = AppState.addEventListener('change', next => {
    if (next === 'active') {
      void join();
      refreshChat();
    }
  });
  let ticks = 0;
  const interval = setInterval(() => {
    if (AppState.currentState !== 'active') return;
    void join();
    ticks += 1;
    if (!connected || ticks % 6 === 0) refreshChat();
  }, 15000);
  return { uid, close() {
    closed = true;
    clearInterval(interval);
    state.remove();
    if (channel) void chatSignals().removeChannel(channel);
  }};
}

function watch(uid: string, read: (active: () => boolean) => Promise<void>, onError?: OnError) {
  if (feed && feed.uid !== uid) {
    feed.close();
    feed = undefined;
    listeners.clear();
  }
  feed ??= connect(uid);
  let busy = false;
  let pending = false;
  let active = true;
  const refresh = async () => {
    if (!active || auth.currentUser?.uid !== uid) return;
    if (busy) { pending = true; return; }
    busy = true;
    try {
      await read(() => active);
    } catch (error) {
      if (active) onError?.(error as Error);
    } finally {
      busy = false;
      if (pending) { pending = false; void refresh(); }
    }
  };
  listeners.add(refresh);
  void refresh();
  return () => {
    active = false;
    listeners.delete(refresh);
    if (!listeners.size) {
      feed?.close();
      feed = undefined;
    }
  };
}

export function subscribeConversations(uid: string, onChange: (rooms: Conversation[]) => void, onError?: OnError) {
  return watch(uid, async active => {
    const rooms = await chatRequest<Conversation[]>(uid, 'rooms');
    if (active()) onChange(rooms);
  }, onError);
}

export function subscribeMessages(room: string, onChange: (messages: ChatMessage[]) => void, onError?: OnError) {
  const uid = auth.currentUser?.uid;
  if (!uid || !room) { onChange([]); return () => {}; }
  let messages: ChatMessage[] = [];
  return watch(uid, async active => {
    let batch: ChatMessage[];
    do {
      batch = await chatRequest<ChatMessage[]>(uid, 'messages', {
        p_room: room, p_after: messages[messages.length - 1]?.id ?? '0',
      });
      if (!active()) return;
      if (batch.length) messages = messages.concat(batch);
    } while (batch.length === 200);
    onChange(messages);
  }, onError);
}
