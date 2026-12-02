'use strict';

/**
 * Djekkoi Farm — Notification Server
 *
 * Program Node.js yang dijalankan manual (`node index.js`) di laptop:
 * 1. Mendengarkan koleksi Firestore `conversations` (Admin SDK, onSnapshot).
 *    Saat ada pesan chat baru, server mengirim push notification ke penerima lewat Expo Push Service.
 * 2. Menyediakan endpoint HTTP manual `POST /send` (juga untuk demo/Postman) dan `GET /health`.
 *
 * Privasi log: hanya metadata (conversationId, jumlah token, status ticket).
 * Isi pesan dan token lengkap TIDAK pernah dicatat.
 */

const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const express = require('express');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { Expo } = require('expo-server-sdk');

// ──────────────────────────────────────────────
// Konfigurasi
// ──────────────────────────────────────────────
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const SERVER_API_KEY = process.env.SERVER_API_KEY || '';
const SERVICE_ACCOUNT_PATH = process.env.SERVICE_ACCOUNT_PATH || '';

const MAX_BODY_PREVIEW = 100; // panjang maksimum isi notifikasi
const MAX_TITLE_LENGTH = 100;
const MAX_BODY_LENGTH = 500;
const MAX_DATA_BYTES = 2000;
const LISTENER_RETRY_MS = 5000;
const RECEIPT_CHECK_DELAY_MS = 15000;

function fail(message) {
  console.error(`[server] ${message}`);
  process.exit(1);
}

if (!SERVICE_ACCOUNT_PATH) {
  fail('SERVICE_ACCOUNT_PATH belum diisi di .env (lokasi file kunci service account Firebase).');
}
if (!SERVER_API_KEY || SERVER_API_KEY.length < 8) {
  fail('SERVER_API_KEY belum diisi di .env (minimal 8 karakter, gunakan string acak yang panjang).');
}

const serviceAccountFile = path.resolve(__dirname, SERVICE_ACCOUNT_PATH);
if (!fs.existsSync(serviceAccountFile)) {
  fail(`File service account tidak ditemukan: ${serviceAccountFile}`);
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(fs.readFileSync(serviceAccountFile, 'utf8'));
} catch (err) {
  fail(`File service account bukan JSON yang valid: ${err.message}`);
}

// ──────────────────────────────────────────────
// Inisialisasi Firebase Admin & Expo
// ──────────────────────────────────────────────
try {
  initializeApp({ credential: cert(serviceAccount) });
} catch (err) {
  fail(`Gagal menginisialisasi Firebase Admin: ${err.message}`);
}
const db = getFirestore();
const expo = new Expo();

// Proses tidak boleh mati karena error yang tidak tertangani
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection:', reason instanceof Error ? reason.message : reason);
});
process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err && err.message ? err.message : err);
});

// ──────────────────────────────────────────────
// Helper
// ──────────────────────────────────────────────

/** Mengonversi Timestamp Firestore / Date / string ISO menjadi milidetik (0 bila tidak valid). */
function toMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

function truncate(text, max) {
  const s = String(text || '');
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Mengambil daftar token valid dari push_tokens/{uid}. */
async function getTokensForUid(uid) {
  const snap = await db.collection('push_tokens').doc(uid).get();
  if (!snap.exists) return [];
  const tokens = snap.data().tokens;
  if (!Array.isArray(tokens)) return [];
  return [...new Set(tokens)].filter((t) => typeof t === 'string' && Expo.isExpoPushToken(t));
}

async function removeToken(uid, token) {
  try {
    await db.collection('push_tokens').doc(uid).update({ tokens: FieldValue.arrayRemove(token) });
    console.log(`[push] token tidak valid dihapus (uid=${uid.slice(0, 6)}…, token=${token.slice(0, 18)}…)`);
  } catch (err) {
    console.error('[push] gagal menghapus token tidak valid:', err.message);
  }
}

/**
 * Menjadwalkan pengecekan Expo Push Receipt secara asinkron (~15 detik)
 * agar tidak memblokir listener Firestore atau respons HTTP.
 * Hanya mencatat metadata (tanpa isi pesan atau token lengkap).
 */
function scheduleReceiptCheck(entryByReceiptId, contextLabel) {
  const receiptIds = [...entryByReceiptId.keys()];
  if (receiptIds.length === 0) return;

  setTimeout(async () => {
    try {
      const chunks = expo.chunkPushNotificationReceiptIds(receiptIds);
      let okCount = 0;
      let errorCount = 0;

      for (const chunk of chunks) {
        let receipts = {};
        try {
          receipts = await expo.getPushNotificationReceiptsAsync(chunk);
        } catch (err) {
          console.error(`[push] gagal mengambil receipt (${contextLabel}):`, err.message);
          continue;
        }

        for (const [receiptId, receipt] of Object.entries(receipts || {})) {
          if (!receipt) continue;
          if (receipt.status === 'ok') {
            okCount += 1;
            continue;
          }
          if (receipt.status === 'error') {
            errorCount += 1;
            const code = receipt.details && receipt.details.error;
            console.error(
              `[push] receipt error (${contextLabel}): id=${receiptId.slice(0, 8)}… error=${code || 'tidak_diketahui'} message=${receipt.message || '-'}`,
            );
            if (code === 'DeviceNotRegistered') {
              const entry = entryByReceiptId.get(receiptId);
              if (entry && entry.uid) {
                await removeToken(entry.uid, entry.token);
              }
            }
          }
        }
      }

      console.log(
        `[push] receipt (${contextLabel}): total=${receiptIds.length} ok=${okCount} error=${errorCount}`,
      );
    } catch (err) {
      console.error(`[push] error saat cek receipt (${contextLabel}):`, err.message);
    }
  }, RECEIPT_CHECK_DELAY_MS);
}

/**
 * Mengirim daftar pesan Expo. `entries` = [{ uid, token, message }].
 * Mengembalikan semua ticket dan menjadwalkan pengecekan receipt di latar belakang.
 * Token dengan error DeviceNotRegistered dihapus dari Firestore.
 */
async function sendEntries(entries, contextLabel = 'push') {
  const allTickets = [];
  const entryByReceiptId = new Map();
  const chunks = expo.chunkPushNotifications(entries.map((e) => e.message));
  let offset = 0;

  for (const chunk of chunks) {
    let tickets = [];
    try {
      tickets = await expo.sendPushNotificationsAsync(chunk);
    } catch (err) {
      console.error('[push] gagal mengirim ke Expo Push Service:', err.message);
      tickets = chunk.map(() => ({ status: 'error', message: 'Pengiriman ke Expo gagal' }));
    }

    for (let i = 0; i < tickets.length; i += 1) {
      const ticket = tickets[i];
      const entry = entries[offset + i];
      allTickets.push(ticket);
      if (ticket.status === 'ok' && ticket.id && entry) {
        entryByReceiptId.set(ticket.id, entry);
      } else if (ticket.status === 'error') {
        const code = ticket.details && ticket.details.error;
        if (code === 'DeviceNotRegistered' && entry && entry.uid) {
          await removeToken(entry.uid, entry.token);
        } else {
          console.error(`[push] ticket error: ${code || ticket.message || 'tidak diketahui'}`);
        }
      }
    }
    offset += chunk.length;
  }

  scheduleReceiptCheck(entryByReceiptId, contextLabel);
  return allTickets;
}

function summarize(tickets) {
  const ok = tickets.filter((t) => t.status === 'ok').length;
  return { ok, error: tickets.length - ok };
}

// ──────────────────────────────────────────────
// Pemicu otomatis: pesan chat baru
// ──────────────────────────────────────────────

/** cid → lastMessageAt (milidetik) terakhir yang sudah diketahui/diproses. */
const lastSeen = new Map();
let baselineDone = false;

async function notifyNewMessage(conversationId, data) {
  const participants = Array.isArray(data.participants) ? data.participants : [];
  const senderId = typeof data.lastSenderId === 'string' ? data.lastSenderId : '';
  if (!senderId) return;

  const recipients = participants.filter((uid) => typeof uid === 'string' && uid !== senderId);
  const names = data.participantNames && typeof data.participantNames === 'object' ? data.participantNames : {};
  const senderName = (typeof names[senderId] === 'string' && names[senderId].trim()) || 'Pesan baru';
  const preview = truncate(data.lastMessage, MAX_BODY_PREVIEW);

  const entries = [];
  for (const uid of recipients) {
    const tokens = await getTokensForUid(uid);
    for (const token of tokens) {
      entries.push({
        uid,
        token,
        message: {
          to: token,
          title: senderName,
          body: preview,
          data: { screen: 'chat', conversationId },
          sound: 'default',
          channelId: 'chat',
          priority: 'high',
        },
      });
    }
  }

  if (entries.length === 0) {
    console.log(`[push] conv=${conversationId} penerima=${recipients.length} token=0 (dilewati)`);
    return;
  }

  const tickets = await sendEntries(entries, `conv=${conversationId}`);
  const { ok, error } = summarize(tickets);
  console.log(
    `[push] conv=${conversationId} penerima=${recipients.length} token=${entries.length} ok=${ok} error=${error}`,
  );
}

function handleSnapshot(snapshot) {
  // Snapshot pertama saat server menyala = BASELINE: catat saja, jangan kirim notifikasi apa pun.
  if (!baselineDone) {
    snapshot.docs.forEach((d) => lastSeen.set(d.id, toMillis(d.data().lastMessageAt)));
    baselineDone = true;
    console.log(`[listener] baseline selesai: ${snapshot.size} percakapan dicatat, tidak ada notifikasi lama dikirim`);
    return;
  }

  snapshot.docChanges().forEach((change) => {
    const id = change.doc.id;
    if (change.type === 'removed') {
      lastSeen.delete(id);
      return;
    }

    const data = change.doc.data();
    const millis = toMillis(data.lastMessageAt);
    const previous = lastSeen.get(id) || 0;
    const hasMessage = typeof data.lastMessage === 'string' && data.lastMessage.trim().length > 0;

    if (millis > previous) lastSeen.set(id, millis);
    if (millis <= previous || !hasMessage) return;

    notifyNewMessage(id, data).catch((err) => {
      console.error(`[push] gagal memproses conv=${id}:`, err.message);
    });
  });
}

let unsubscribe = null;
let retryTimer = null;

function startListener() {
  if (unsubscribe) {
    try {
      unsubscribe();
    } catch (_) {
      /* diabaikan */
    }
    unsubscribe = null;
  }

  unsubscribe = db.collection('conversations').onSnapshot(
    (snapshot) => {
      try {
        handleSnapshot(snapshot);
      } catch (err) {
        console.error('[listener] error saat memproses snapshot:', err.message);
      }
    },
    (err) => {
      console.error(`[listener] error: ${err.message}. Mencoba lagi dalam ${LISTENER_RETRY_MS / 1000} detik...`);
      if (unsubscribe) {
        try {
          unsubscribe();
        } catch (_) {
          /* diabaikan */
        }
        unsubscribe = null;
      }
      clearTimeout(retryTimer);
      retryTimer = setTimeout(startListener, LISTENER_RETRY_MS);
    },
  );
}

// ──────────────────────────────────────────────
// Endpoint HTTP
// ──────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

function apiKeyMatches(provided) {
  if (typeof provided !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(SERVER_API_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/send', async (req, res) => {
  if (!apiKeyMatches(req.get('x-api-key'))) {
    return res.status(401).json({ ok: false, error: 'API key tidak valid' });
  }

  const { token, uid, title, body, data } = req.body || {};

  if (typeof title !== 'string' || title.trim().length === 0 || title.length > MAX_TITLE_LENGTH) {
    return res.status(400).json({ ok: false, error: `title wajib string 1-${MAX_TITLE_LENGTH} karakter` });
  }
  if (typeof body !== 'string' || body.trim().length === 0 || body.length > MAX_BODY_LENGTH) {
    return res.status(400).json({ ok: false, error: `body wajib string 1-${MAX_BODY_LENGTH} karakter` });
  }
  if (token === undefined && uid === undefined) {
    return res.status(400).json({ ok: false, error: 'Isi salah satu: token atau uid' });
  }
  if (token !== undefined && (typeof token !== 'string' || !Expo.isExpoPushToken(token))) {
    return res.status(400).json({ ok: false, error: 'token bukan Expo Push Token yang valid' });
  }
  if (uid !== undefined && (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid))) {
    return res.status(400).json({ ok: false, error: 'uid tidak valid' });
  }
  if (data !== undefined) {
    const isPlainObject = data !== null && typeof data === 'object' && !Array.isArray(data);
    if (!isPlainObject || Buffer.byteLength(JSON.stringify(data)) > MAX_DATA_BYTES) {
      return res.status(400).json({ ok: false, error: `data harus object dengan ukuran maksimal ${MAX_DATA_BYTES} byte` });
    }
  }

  try {
    const entries = [];
    const seen = new Set();
    const add = (ownerUid, tkn) => {
      if (seen.has(tkn)) return;
      seen.add(tkn);
      entries.push({
        uid: ownerUid,
        token: tkn,
        message: {
          to: tkn,
          title,
          body,
          data: data || {},
          sound: 'default',
          channelId: 'chat',
          priority: 'high',
        },
      });
    };

    if (token) add(null, token);
    if (uid) (await getTokensForUid(uid)).forEach((t) => add(uid, t));

    if (entries.length === 0) {
      return res.status(404).json({ ok: false, error: 'Tidak ada token tujuan yang valid' });
    }

    const tickets = await sendEntries(entries, 'send');
    const { ok, error } = summarize(tickets);
    console.log(`[send] token=${entries.length} ok=${ok} error=${error}`);
    return res.json({ ok: true, tickets });
  } catch (err) {
    console.error('[send] error:', err.message);
    return res.status(500).json({ ok: false, error: 'Terjadi kesalahan di server' });
  }
});

// Penangan error terakhir (mis. JSON rusak) — tanpa membocorkan detail internal
app.use((err, _req, res, _next) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(400).json({ ok: false, error: 'Body JSON tidak valid atau terlalu besar' });
  }
  console.error('[http] error:', err && err.message ? err.message : err);
  return res.status(500).json({ ok: false, error: 'Terjadi kesalahan di server' });
});

app.listen(PORT, HOST, () => {
  console.log(`[server] berjalan di http://${HOST}:${PORT} (GET /health, POST /send)`);
  startListener();
});
