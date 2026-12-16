# Chat Djekkoi Farm di Supabase Free

## 1. Buat project tanpa billing

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) dan pilih organisasi **Free**. Periksa plan organisasi sebelum membuat project. Jangan gunakan organisasi Pro, trial berbayar, add-on, atau kartu pembayaran. Jika slot Free habis atau diminta memasukkan kartu, berhenti. Tidak ada langkah upgrade di panduan ini.
2. Buat project baru, misalnya `djekkoi-chat`, di region Singapore jika tersedia. Simpan password database di pengelola kata sandi. Jangan masukkan password itu ke aplikasi.
3. Buka **Connect** atau **Project Settings → API Keys**. Salin Project URL dan **Publishable key** yang diawali `sb_publishable_`. Biarkan Data API aktif untuk skema `public`. Jangan tambahkan `farm_chat` ke skema yang diekspos.
4. Di **Authentication → Third-Party Auth**, tambahkan **Firebase** dengan Project ID `djekkoi-farm`. Ini ID Firebase yang dipakai aplikasi, bukan ID Supabase atau EAS. Tidak perlu Firebase Functions, upgrade Blaze, atau mengunggah service account.
5. Di pengaturan Realtime, izinkan channel publik untuk Broadcast. Tidak perlu mengaktifkan Postgres Changes pada tabel chat.

[Kuota paket Free](https://supabase.com/pricing) mencakup 500 MB database per project dan 500.000 pemanggilan Edge Functions per bulan. Pembukaan chat, pengiriman, percobaan ulang, dan pengecekan receipt dapat menggunakan kuota. Project Free dapat dijeda setelah satu minggu tidak aktif. Pulihkan lewat Dashboard jika dijeda. Tetap gunakan Firebase Spark dan kredensial FCM yang sudah ada.

## 2. Siapkan webhook dan rahasia

Buat satu string acak minimal 32 karakter dengan pengelola kata sandi atau jalankan perintah ini sekali di terminal lokal.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Simpan tiga entri berikut lewat Dashboard. Jangan kirim rahasia ke chat atau menuliskannya ke SQL Editor, Git, maupun variabel publik Expo.

| Menu | Nama | Isi |
| --- | --- | --- |
| Edge Functions → Secrets | `CHAT_HOOK_SECRET` | String acak tadi |
| Vault → Secrets | `farm_chat_hook` | String acak yang **sama persis** |
| Vault → Secrets | `farm_chat_url` | `https://PROJECT_REF.supabase.co/functions/v1/chat` dengan host project asli, tanpa garis miring tambahan |

Jika fitur Enhanced Security untuk push Expo aktif, tambahkan `EXPO_ACCESS_TOKEN` di **Edge Functions → Secrets** saja. Kunci API internal Supabase sudah disediakan oleh runtime. Gunakan key default project. Jangan mengisi service key ke aplikasi.

## 3. Pasang database dan fungsi

1. Di **SQL Editor → New query**, jalankan seluruh [migrasi SQL](../supabase/migrations/202612160001_chat.sql) **sekali** sebagai postgres pada project baru. Skrip membuat skema privat, RPC, trigger, antrean push, dan job Cron. Jika pembuatan ekstensi ditolak, aktifkan `pg_net` dan `pg_cron` dari Database → Extensions lalu jalankan ulang transaksi yang gagal. Vault harus tersedia.
2. Sebelum ada pengguna aktif, jalankan [uji transaksi](../supabase/smoke.sql) di SQL Editor. Semua data tes dibatalkan dengan ROLLBACK. Hasil yang diharapkan adalah sukses tanpa error. Jangan menjalankan tes pada antrean produksi aktif.
3. Di **Edge Functions → Deploy a new function → Via Editor**, beri nama tepat `chat`. Ganti isi `index.ts` dengan [kode ini](../supabase/functions/chat/index.ts) lalu deploy.
4. Di pengaturan fungsi `chat`, matikan **Verify JWT with legacy secret** dan simpan. Pengaturan ini khusus fungsi tersebut. Permintaan membuka chat diverifikasi lewat JWT Firebase di Data API. Permintaan pengiriman antrean harus menyertakan rahasia Vault. Untuk deployment CLI, pengaturan ada di [config.toml](../supabase/config.toml).
5. Jangan buat Database Webhook tambahan. SQL sudah memicu pengiriman lewat `pg_net` sesudah pesan masuk. Cron memeriksa antrean setiap dua menit dan hanya memanggil fungsi jika ada pekerjaan jatuh tempo. Receipt Expo diperiksa setelah sekitar 15 menit. Pekerjaan yang tidak berhasil dibatasi lima upaya per tahap. Pengiriman ulang setelah respons terputus bisa menyebabkan notifikasi ganda.

## 4. Hubungkan Expo

Tambahkan dua baris dari [.env.example](../.env.example) ke `.env.local` di root. Pertahankan GOOGLE_MAPS_API_KEY yang sudah ada. Isi kedua nilai dengan data dari langkah 1.

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

Untuk build EAS berikutnya, set kedua variabel publik tersebut juga di environment EAS yang digunakan saat bundling. Untuk development build yang kompatibel cukup restart Metro dari root.

```powershell
npx expo start --dev-client --clear
```

Uji di dua HP dengan development build, bukan Expo Go. Pertahankan `google-services.json`, package Android, EAS projectId dan konfigurasi FCM V1 di EAS Credentials. Tidak perlu menjalankan server Node.js pengirim push. Metro hanya diperlukan untuk memuat JavaScript development build.

## 5. Verifikasi sebelum menutup akses lama

- Masuk dengan dua akun Firebase yang emailnya sudah terverifikasi dan izinkan notifikasi. Akun A menampilkan satu koi di Marketplace. B membuka detail ikan A dan memilih chat.
- Kirim pesan dua arah. Pastikan inbox diurutkan berdasarkan pesan terbaru. Membuka ikan kedua dari penjual yang sama harus memakai percakapan yang sama. Saat ruang chat sedang dibuka, banner untuk ruang itu disembunyikan.
- Pindahkan HP A ke latar belakang dan kirim pesan dari B. Ketuk notifikasi di A untuk membuka chat. Ulangi saat aplikasi A ditutup biasa, bukan Force Stop dari pengaturan Android.
- Logout di A. Periksa token untuk perangkat itu sudah terhapus saat online. Uji login akun lain di perangkat yang sama. Logout offline hanya dapat menghapus token secara best effort sampai perangkat mendaftar lagi.
- Setelah aplikasi baru siap, bandingkan [firestore.rules](../firestore.rules) dengan aturan aktif Firebase, pertahankan aturan lain yang belum ada di repo, lalu terbitkan perubahan aturan chat dan token lewat Firestore → Rules. Aplikasi lama yang masih bergantung pada chat Firestore akan kehilangan akses. Chat dan token dummy lama tidak disalin ataupun dihapus dari cloud.
- Hentikan proses pengirim lama jika masih berjalan. File lokal `notification-server/.env` dan `notification-server/serviceAccountKey.json` diabaikan Git. Cabut kunci lama hanya jika dipastikan tidak dipakai layanan lain, khususnya EAS FCM.

### Diagnostik tanpa membuka isi chat atau token

```sql
select (select count(*) from farm_chat.rooms) as rooms,
       (select count(*) from farm_chat.messages) as messages,
       (select count(*) from farm_chat.devices) as devices,
       (select count(*) from farm_chat.jobs where ticket is null) as pending,
       (select count(*) from farm_chat.jobs where ticket is not null) as waiting_receipts;
select status_code, timed_out, created from net._http_response order by created desc limit 5;
```

| Gejala | Pemeriksaan |
| --- | --- |
| 401 atau 403 saat chat | Integrasi Firebase, ID project, email terverifikasi, sesi login baru, pengaturan JWT fungsi dan kepemilikan produk |
| Pesan terlambat muncul | Periksa Broadcast publik. Jika socket gagal, aplikasi membaca ulang saat aktif. |
| Antrean bertambah tetapi push tidak muncul | Periksa URL Vault, dua nilai rahasia yang sama, Cron, log Edge Function, kredensial FCM dan izin HP |
| Tidak ada perangkat | Pastikan menggunakan HP fisik, projectId EAS benar, lalu login ulang setelah konfigurasi |

### Cara kerja akses

Supabase memverifikasi JWT dari [Firebase Auth](https://supabase.com/docs/guides/auth/third-party/firebase-auth). Token Firebase tanpa klaim role memakai peran database anon. Karena itu, hanya RPC terbatas yang bisa dipanggil oleh anon dan authenticated. RPC memeriksa issuer, audience, email_verified dan sub sebelum membaca data. Pengguna tanpa JWT Firebase yang sesuai tetap ditolak. Tabel privat memakai RLS. Pembukaan percakapan memeriksa produk dan profil melalui [Firestore REST](https://firebase.google.com/docs/firestore/use-rest-api) menggunakan izin pengguna. Hanya fungsi server yang dapat membuat ruang dan mengambil antrean.

[Realtime Broadcast](https://supabase.com/docs/guides/realtime/broadcast) memakai topik UUID acak per akun dengan payload kosong. Semua isi pesan diambil lewat RPC terotorisasi. Push memakai [Expo Push Service](https://docs.expo.dev/push-notifications/sending-notifications/) dan memuat nama pengirim serta cuplikan pesan yang bisa terlihat di layar kunci. Notifikasi lokal kedatangan toko tetap berjalan terpisah.

Tes lokal tanpa koneksi cloud bisa dijalankan dari root dengan `node --test supabase/edge.test.mjs` memakai Node 24.
