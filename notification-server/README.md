# Djekkoi Farm — Notification Server

Program Node.js terpisah (bukan bagian dari app Expo) yang:

1. **Otomatis** mengirim push notification saat ada pesan chat baru. Server mendengarkan koleksi Firestore
   `conversations` dengan Firebase Admin SDK, mencari penerima, membaca token dari `push_tokens/{uid}`,
   lalu mengirim lewat **Expo Push Service**.
2. Menyediakan endpoint manual **`POST /send`** (untuk demo/Postman) dan **`GET /health`**.

Tidak memakai Cloud Functions / paket Blaze. Server dijalankan manual di laptop (gratis di paket Spark).

## 1. Persiapan

Butuh Node.js 18+.

```bash
cd notification-server
npm install
```

### Membuat kunci service account Firebase

1. Buka **Firebase Console** → pilih project `djekkoi-farm`.
2. **Project settings** (ikon roda gigi) → tab **Service accounts**.
3. Klik **Generate new private key** → **Generate key**. Sebuah file `.json` terunduh.
4. Simpan file itu sebagai `notification-server/serviceAccountKey.json`.

### Mengisi `.env`

```bash
cp .env.example .env
```

| Variabel | Keterangan |
| --- | --- |
| `SERVICE_ACCOUNT_PATH` | Lokasi file kunci service account (default `./serviceAccountKey.json`) |
| `SERVER_API_KEY` | Rahasia untuk endpoint `/send` (string acak panjang, minimal 8 karakter) |
| `PORT` | Port server (default `3001`) |
| `HOST` | Alamat listen (default `127.0.0.1`, hanya bisa diakses dari laptop sendiri) |

## 2. Menjalankan

```bash
node index.js
```

Keluaran yang diharapkan:

```
[server] berjalan di http://127.0.0.1:3001 (GET /health, POST /send)
[listener] baseline selesai: N percakapan dicatat, tidak ada notifikasi lama dikirim
```

Cek: `curl http://127.0.0.1:3001/health` → `{"ok":true}`

## 3. Cara kerja pemicu otomatis

- Snapshot pertama saat server menyala hanya dipakai sebagai **baseline** (mencatat `lastMessageAt`
  tiap percakapan). Tidak ada notifikasi lama yang dikirim.
- Setelah itu, bila `lastMessageAt` sebuah percakapan lebih baru dan `lastMessage` tidak kosong, server
  mengirim notifikasi ke peserta yang **bukan** `lastSenderId`.
- Judul notifikasi = nama pengirim, isi = `lastMessage` dipotong maks. 100 karakter.
  Payload `data` hanya `{ screen: 'chat', conversationId }` (isi pesan tidak dimasukkan ke `data`).
- Bila Expo melaporkan `DeviceNotRegistered` (baik di ticket maupun saat pengecekan receipt ~15 detik setelah kirim), token tersebut dihapus dari `push_tokens/{uid}`.
- Setelah mengirim, server menjadwalkan pengecekan **Expo Push Receipt** secara non-blocking (~15 detik kemudian) untuk memastikan status pengiriman sebenarnya ke FCM/APNs.
- Bila listener Firestore error, server mencoba memasangnya ulang setelah 5 detik.
- Log hanya berisi metadata (conversationId, jumlah token, status ticket/receipt) — **bukan** isi pesan atau token lengkap.

> **Penting:** pesan yang dikirim saat server **mati** TIDAK dinotifikasi ulang setelah server menyala
> kembali (baseline mengabaikan semua data yang sudah ada). Pastikan server menyala selama demo/pengujian.

## 4. Troubleshooting

| Log di server | Penyebab & Langkah Perbaikan |
| --- | --- |
| `[push] conv=... token=0 (dilewati)` | Token belum tersimpan di `push_tokens/{uid}`. Pastikan `google-services.json` terpasang (root project atau `GOOGLE_SERVICES_JSON` di EAS), development build sudah dibangun ulang, dan app dijalankan di **HP fisik** memakai **development build** (bukan Expo Go). Cek log `[notifications]` di app. |
| `[push] ... ok=1` tapi HP tidak bunyi | Ticket `ok` hanya berarti diterima Expo, bukan sampai ke HP. Cek log `[push] receipt error` (~15 detik setelah kirim) untuk error seperti `InvalidCredentials` / `MismatchSenderId` (cek kredensial FCM V1 di EAS), lalu cek izin notifikasi & optimasi baterai di HP. |

> **Catatan Rebuild App:** Development build (`eas build --profile development --platform android`) hanya perlu diulang saat ada perubahan native (package native, plugin/permission di `app.json`, atau `google-services.json`). Perubahan JS/TS cukup lewat `npx expo start --dev-client`.

## 5. Endpoint manual `POST /send`

Header wajib `x-api-key` sama dengan `SERVER_API_KEY`; jika tidak cocok → **401**.

Body JSON: `{ "token"?: string, "uid"?: string, "title": string, "body": string, "data"?: object }`
(isi `token` atau `uid`; jika `uid`, semua token di `push_tokens/{uid}` dipakai).

Kirim ke satu token:

```bash
curl -X POST http://127.0.0.1:3001/send \
  -H "Content-Type: application/json" \
  -H "x-api-key: ISI_SERVER_API_KEY" \
  -d '{"token":"ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]","title":"Tes dari server","body":"Halo dari Notification Server","data":{"screen":"chat","conversationId":"ID_PERCAKAPAN"}}'
```

Kirim ke semua perangkat milik satu user:

```bash
curl -X POST http://127.0.0.1:3001/send \
  -H "Content-Type: application/json" \
  -H "x-api-key: ISI_SERVER_API_KEY" \
  -d '{"uid":"UID_PENERIMA","title":"Tes dari server","body":"Halo!"}'
```

Tanpa header `x-api-key` (atau salah) → `401 {"ok":false,"error":"API key tidak valid"}`.
Respons sukses: `{"ok":true,"tickets":[{"status":"ok","id":"..."}]}`.

## 6. Catatan keamanan

- File service account memberi akses **penuh** ke project Firebase. **Jangan** di-commit, dibagikan,
  atau dikirim lewat chat. `.gitignore` di root sudah mengecualikan `notification-server/.env` dan
  `notification-server/*.json` (kecuali `package*.json`). Cek dengan `git status` sebelum commit.
- Jika kunci pernah bocor: Firebase Console → Service accounts → hapus kunci lama dan buat yang baru.
- `SERVER_API_KEY` harus acak dan rahasia. Server hanya listen di `127.0.0.1` secara default; jangan
  ubah `HOST` ke `0.0.0.0` / membuka port ke internet kecuali benar-benar perlu.
