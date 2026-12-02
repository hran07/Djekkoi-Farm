# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Push Notification (Week 11 / Sprint 09)

Chat baru dari user lain dikirim sebagai push notification; mengetuknya langsung membuka layar chat.

**Komponen**
- App: `src/lib/notifications.ts`, `src/hooks/usePushNotifications.ts` (dipasang di `src/app/_layout.tsx`).
- Konfigurasi native: `app.config.js` (`android.googleServicesFile` membaca `process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json"`).
- Server pengirim: folder `notification-server/` (Node.js + Firebase Admin SDK + Expo Push Service). Lihat `notification-server/README.md`.
- Token disimpan di Firestore `push_tokens/{uid}`; aturannya ada di `firestore.rules`.

**Wajib development build.** Sejak Expo SDK 53, push notification remote tidak berjalan di Expo Go (Android).
Project ini memakai SDK 58, jadi gunakan development build (`expo-dev-client` sudah terpasang) dan uji di **HP fisik** (emulator tidak mendapat token push).

### Urutan Setup

1. Install dependensi: `npm install`
2. Siapkan EAS CLI: `npm install -g eas-cli` lalu `eas login`
3. Pastikan `extra.eas.projectId` terisi di `app.json` (jalankan `eas init` bila belum ada).
4. Siapkan konfigurasi Android Firebase:
   - Firebase Console → Project settings → tambahkan app **Android** dengan package `com.djekkoifarm.app` (sama dengan `android.package` di `app.json`).
   - Unduh `google-services.json` ke root project (file ini sengaja tidak di-gitignore agar ikut terunggah ke EAS Build), **atau** unggah sebagai EAS file environment variable `GOOGLE_SERVICES_JSON`.
5. Unggah kredensial **FCM V1** ke Expo: `eas credentials` (Android → Google Service Account Key for FCM V1) atau lewat expo.dev → Project → Credentials (kunci dibuat di Firebase Console → Service accounts).
6. Bangun development build & pasang di **HP fisik**:
   `eas build --profile development --platform android`
   Lalu jalankan server Metro: `npx expo start --dev-client`
7. Deploy Firestore rules: `firebase deploy --only firestore:rules` (atau salin isi `firestore.rules` ke Firebase Console → Firestore → Rules).
8. Jalankan `notification-server/` di laptop (lihat `notification-server/README.md`).

> **Catatan Rebuild:** Development build (`eas build --profile development --platform android`) **hanya perlu diulang** saat ada perubahan **native** (menambah/mengubah package native, plugin atau permission di `app.json` / `app.config.js`, atau `google-services.json`). Perubahan kode JS/TS cukup dijalankan ulang lewat `npx expo start --dev-client`.

### Troubleshooting

- **`token=0 (dilewati)` di log `notification-server`:**
  Token perangkat belum tersimpan di Firestore `push_tokens/{uid}`.
  - Pastikan `google-services.json` sudah ada saat build (di root project atau `GOOGLE_SERVICES_JSON` di EAS) dan APK development build sudah **dibangun ulang**.
  - Pastikan menguji di **HP fisik** menggunakan **development build**, bukan Expo Go atau emulator.
  - Periksa log aplikasi dengan prefix `[notifications]` untuk melihat error `getExpoPushTokenAsync`.
- **`ok=1` di log `notification-server`, tapi HP tidak bunyi / notifikasi tidak muncul:**
  Ticket `ok` hanya berarti pesan diterima Expo Push Service, belum tentu terkirim ke HP.
  - Tunggu ~15 detik dan cek log `[push] receipt error` di `notification-server` (mis. `InvalidCredentials` / `MismatchSenderId` → periksa kredensial FCM V1 di EAS; `DeviceNotRegistered` → token lama otomatis dihapus).
  - Cek izin notifikasi aplikasi di pengaturan HP Android.
  - Cek pengaturan baterai / optimasi baterai di HP (pastikan aplikasi tidak dibatasi di background).

*Jangan pernah meng-commit kunci service account (`notification-server/serviceAccountKey.json`, `notification-server/.env`).*
