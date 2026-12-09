# Week 13 · Sprint 11 — Prevent Memory Leak & Data/Image Optimization (Bagian B)

- **Branch**: `perf/memory-data`
- **Package ID**: `com.djekkoifarm.app`
- **Versi SDK aktual (`package.json` / `package-lock.json`)**: Expo `58.0.23` (`^58.0.0`), React Native `0.88.1`, React `19.3.0`, `expo-image` `58.0.18`, `expo-file-system` `58.0.13`, `expo-image-manipulator` `58.0.16`, `expo-location` `58.0.22`, `expo-network` `58.0.4`, `expo-notifications` `58.1.8`
  *(Catatan: `AGENTS.md` mereferensikan `v57.0.0`, sedangkan proyek pada `package.json` dan `package-lock.json` menggunakan SDK `58.0.23`. Direktori `node_modules` tidak ada di workspace saat kode ini disusun.)*

---

## 1. Implementasi `src/lib/resourceTracker.ts`

Dibuat utilitas pure JS/TS tanpa dependency eksternal dan **no-op di luar `__DEV__`**:

- `trackResource(kind: 'listener' | 'subscription' | 'timer' | 'request', label: string): () => void`
  - Mengembalikan fungsi `release()` yang **idempotent** (aman dipanggil dari callback timer/request sekaligus cleanup `useEffect` tanpa double-decrement).
  - Setiap akuisisi/pelepasan mencetak `console.log("[resource] +/- kind:label active=N")`.
  - Menghapus key di `byKind` / `byLabel` saat hitungan mencapai `0` agar objek snapshot tidak membengkak di memori.
- `getResourceSnapshot(): { total: number; byKind: Record<string, number>; byLabel: Record<string, number> }`
- `subscribeResourceSnapshot(cb: (s: ResourceSnapshot) => void): () => void`

---

## 2. Tabel Audit Resource

### A. File Milik Bagian B (Diaudit & Diperbaiki / Diinstrumentasi)

| File | Resource | Dibersihkan saat Unmount? (Sebelum) | Risiko | Status Perbaikan |
| :--- | :--- | :--- | :--- | :--- |
| `src/app/chat/[conversationId].tsx` | `setTimeout` (`scrollToEnd` 50ms di `handleSend`) | **Tidak** | Timer berjalan setelah unmount dan mengakses `flatListRef.current`; `sendMessage` async bisa memanggil `setState` setelah unmount | **Diperbaiki**: simpan ke `scrollTimerRef`, clear saat unmount, tambah `isMountedRef`, instrument `trackResource('timer', ...)` |
| `src/app/chat/[conversationId].tsx` | `subscribeMessages` (`onSnapshot`) & `getOrCreateConversation` / `getConversationById` | **Sebagian** (unsubscribe ada, request awal tidak ditrack) | Callback snapshot/promise bisa memanggil `setState` jika layar keluar cepat | **Diperbaiki**: guard `active` + `isMountedRef`, instrument `trackResource('request', 'chat:resolveConversation')` |
| `src/app/chat/index.tsx` | `subscribeConversations` (`onSnapshot`) | **Ya** | Callback snapshot tepat di batas unmount | **Diperbaiki**: tambah guard `active` di effect; `chat.ts` membungkus unsubscribe dengan `trackResource('listener', ...)` |
| `src/lib/chat.ts` | `onSnapshot` (`subscribeMessages`, `subscribeConversations`), `getDocFromServer` / `getDocsFromServer` | **Ya** (mengembalikan `Unsubscribe`) | Pemanggil ganda pada `unsubscribe` atau request tidak terpantau | **Diperbaiki**: bungkus `unsubscribe` idempotent + `trackResource('listener', ...)` dan `trackResource('request', ...)` |
| `src/app/store-location.tsx` | `debounceTimerRef` (`setTimeout` 600ms), `reverseGeocode`, `geocodeAddress`, `getCurrentCoords` | **Tidak** (hanya di-clear saat re-trigger, tidak saat unmount) | Timer debounce atau fetch Nominatim/Photon memanggil `setAddress` / `setIsGeocoding` setelah unmount; race antar request | **Diperbaiki**: clear timer + `AbortController.abort()` saat unmount, `isMountedRef` & `geocodeReqIdRef`, instrument `trackResource('timer', ...)` |
| `src/lib/location.ts` | `AbortController` + `setTimeout` + `fetch` (`fetchWithTimeout`, `reverseGeocode`, `geocodeAddress`) | **Sebagian** (punya timeout internal 8s, belum terima `signal` eksternal) | Request HTTP Nominatim/Photon tidak batal saat layar ditutup atau marker digeser ulang | **Diperbaiki**: dukung parameter `externalSignal?: AbortSignal` + `trackResource('request', ...)` & `trackResource('timer', ...)` |
| `src/components/sheets/FishDetailSheet.tsx` | `silentRetryTimerRef` (`setInterval` + `async checkIsDeviceOnline`), `timerRef` (timeout 10s), `syncTimer`, `initTimer`, `getDocFromServer` | **Sebagian** (`clearInterval`/`clearTimeout` ada, tetapi async callback & `getDocFromServer` tidak cek unmount) | `checkIsDeviceOnline()` atau `getDocFromServer()` resolve setelah sheet ditutup lalu memanggil `setFetchState` / `setFish` | **Diperbaiki**: tambah `isMountedRef`, flag `isEffectActive`, invalidasi `fetchIdRef.current` saat unmount, dan `trackResource` untuk timer + request |
| `src/app/(tabs)/marketplace.tsx` | `silentRetryTimerRef` (`setInterval` + `async checkIsDeviceOnline`), `activeTimerRef` (timeout 10s), `initTimer`, `getDocsFromServer` | **Sebagian** (interval di-clear, tetapi hasil async & `fetchNextPage` tidak dijaga terhadap unmount / fetch ganda) | `setState` setelah unmount; `onEndReached` memicu `fetchNextPage` ganda sebelum state `loading-more` ter-commit | **Diperbaiki**: `isMountedRef`, `fetchEpochRef`, mutex `isFetchingMoreRef`, `isEffectActive` di interval, serta `trackResource` |
| `src/hooks/useGeofence.ts` | `Location.watchPositionAsync` (async), `AppState.addEventListener`, `resetTimer` (`setTimeout`) | **Sebagian** (cleanup `isCancelled` ada untuk unmount, tetapi belum untuk transisi AppState `active -> background` saat promise masih pending) | Jika app masuk background atau effect re-run sebelum `watchPositionAsync` selesai, GPS listener aktif bocor di background | **Diperbaiki**: tambah `watchSessionRef` + cek `appStateRef.current === 'active'` & `isMountedRef` setelah resolve, instrument `trackResource` |
| `src/hooks/usePushNotifications.ts` | `Notifications.addPushTokenListener`, `Notifications.addNotificationResponseReceivedListener`, `AppState.addEventListener`, `Network.addNetworkStateListener`, `retryTimerRef` (`setTimeout`) | **Ya** (semua di-remove pada cleanup) | Retry backoff timer bisa dijadwalkan jika unmount terjadi tepat saat `registerForPushNotifications` / `getNotificationPermissionStatus` pending | **Diperbaiki**: tambah `isMountedRef`, guard sebelum menjadwalkan `retryTimerRef`, instrument `trackResource` untuk semua listener, subscription, dan timer |
| `src/hooks/useAutoReconnect.ts` | `Network.addNetworkStateListener`, `AppState.addEventListener`, `window` `'online'` | **Ya**, tetapi dependency `[onReconnect, isEnabled]` | Jika `onReconnect` tidak stabil, semua listener di-teardown & dipasang ulang tiap render | **Diperbaiki**: simpan `onReconnect` di `onReconnectRef` agar dependency cukup `[isEnabled]`; instrument `trackResource` |
| `src/hooks/useNetwork.ts` | `Network.addNetworkStateListener`, `window` `'online'`/`'offline'` | **Ya** | `checkConnection()` manual yang selesai setelah unmount tetap memanggil `setState` | **Diperbaiki**: tambah `isMountedRef` di `checkConnection()` + instrument `trackResource` |
| `src/hooks/useAppLifecycle.ts` | `AppState.addEventListener` | **Ya** | `refreshRef.current()` async selesai setelah unmount lalu memanggil `showToastRef` | **Diperbaiki**: tambah flag `isMounted` + instrument `trackResource('subscription', ...)` |
| `src/hooks/useKeyboardHeight.ts` | `Keyboard.addListener` (2 listener per platform) | **Ya** | — (sudah bersih) | **Diinstrumentasi** `trackResource('listener', ...)` |
| `src/hooks/useTodos.ts` | `AbortController`, `todoApi.*` | **Sebagian** (`reload` & `remove` tidak cek unmount; `deleteTodo` tidak terima `signal`) | `setTodos`/`setStatus` setelah unmount atau aksi `deleteTodo` tidak ikut dibatalkan | **Diperbaiki**: tambah `isMountedRef`, `todosRef`, teruskan `signal` ke `deleteTodo`, abort di unmount |
| `src/lib/todoApi.ts` | `AsyncStorage` async ops (`_signal` diabaikan) | **Tidak** (`_signal` tidak dipakai) | Operasi setelah abort tetap menulis/mengembalikan hasil | **Diperbaiki**: cek `signal?.aborted` (`throwIfAborted`) + terima `signal` di `deleteTodo` + `trackResource('request', ...)` |
| `src/lib/notifications.ts` | `setTimeout` (`REMOVE_TOKEN_TIMEOUT_MS` 3000ms di `Promise.race`) | **Sebagian** (timer tidak pernah di-`clearTimeout` bila `removePushToken` selesai lebih cepat) | Timer 3 detik menggantung di event loop setelah logout selesai | **Diperbaiki**: `clearTimeout(timeoutId)` di blok `finally` + `trackResource('timer', ...)` |
| `src/app/todo.tsx` | `setTimeout` (180ms focus input) | **Ya** | — | **Diinstrumentasi** `trackResource('timer', 'TodoScreen:focusInput')` |
| `src/app/register.tsx` | `setInterval` (1000ms cooldown) | **Ya** | — | **Diinstrumentasi** `trackResource('timer', 'RegisterScreen:resendCooldown')` |
| `src/components/BottomSheet.tsx` | `setTimeout` (80ms scroll keyboard) | **Ya** | — | **Diinstrumentasi** `trackResource('timer', 'BottomSheet:keyboardScroll')` |
| `src/components/sheets/AddPondSheet.tsx` | `setTimeout` (180ms focus input) | **Ya** | — | **Diinstrumentasi** `trackResource('timer', 'AddPondSheet:focusInput')` |

### B. File di Luar Area Edit Bagian B (Hanya Observasi Audit, Tidak Diubah)

| File | Resource | Dibersihkan saat Unmount? | Catatan Kepemilikan |
| :--- | :--- | :--- | :--- |
| `src/context/StoreContext.tsx` | `onSnapshot`, `getDocsFromServer`, `setTimeout` | Ya (`unsubscribe` + clear timers) | Milik Orang A — tidak disentuh |
| `src/context/AuthContext.tsx` | `onAuthStateChanged` | Ya (`unsubscribe`) | Di luar daftar edit Bagian B |
| `src/components/PondHero.tsx` | `AccessibilityInfo.addEventListener('reduceMotionChanged')` | Ya (`sub.remove()`; `isReduceMotionEnabled().then` belum cek mounted) | Di luar daftar edit Bagian B |
| `src/app/(tabs)/account.tsx` | `setTimeout` (180ms focus modal username) | Ya (`clearTimeout`) | Di luar daftar edit Bagian B |
| `src/lib/perfMonitor.ts` | `requestAnimationFrame`, `setInterval` (250ms & 1000ms) | Ya (`stopLoops()` saat subscriber = 0) | Milik Orang A — tidak disentuh |

---

## 3. Daftar Perubahan Optimasi Data & Gambar (Langkah 5)

1. **`src/components/PhotoField.tsx`**
   - Memastikan jalur kamera (`handleCamera`) dan galeri (`handleGallery`) keduanya melewati `processAndSaveImage()` (resize max 720px, JPEG compress `0.72`).
   - Memperbaiki fallback saat `origWidth`/`origHeight` tidak tersedia agar memakai `[{ resize: { width: 720 } }]` sehingga rasio aspek tidak terdistorsi menjadi 1:1.
   - Menambahkan pengukuran ukuran file sebelum dan sesudah kompresi via `expo-file-system` (`File.size`) dalam blok `__DEV__` dan mencetak `[PhotoField] source=... WxH (... KB) -> WxH (... KB), saved=...%`.
   - Menambahkan `isMountedRef` untuk mencegah callback setelah unmount, dan mengganti `<Image>` preview ke `expo-image`.
2. **Migrasi `expo-image`**
   - Mengganti `Image` bawaan React Native ke `Image` dari `expo-image` (`contentFit="cover"` / `"contain"` pada `ProofImageSheet`, `cachePolicy="memory-disk"`, `transition={150}`, dan `recyclingKey` untuk item list) di:
     - `src/app/(tabs)/marketplace.tsx`
     - `src/app/(tabs)/penjualan.tsx` (daftar "Belum ditampilkan")
     - `src/components/PhotoField.tsx`
     - `src/components/sheets/FishDetailSheet.tsx`
     - `src/components/sheets/ProofImageSheet.tsx`
   - *Catatan Safety*: `FishCard.tsx` (Orang A) sudah memakai `expo-image`, sehingga modul native `ExpoImage` sudah ada di dev client APK. Jika perangkat uji memunculkan error `"Cannot find native module ExpoImage"`, kembalikan `<Image>` dari `react-native` dengan `resizeMethod="resize"`.
   - *Catatan Kepemilikan*: `SaleCard.tsx` dan `HistoryItem.tsx` berada di luar daftar file Bagian B sehingga tidak dimodifikasi.
3. **`src/app/(tabs)/marketplace.tsx`**
   - Mengekstrak kartu produk menjadi `MarketplaceProductCard` yang dibungkus `React.memo` dengan `displayName`.
   - Menstabilkan `keyExtractor`, `renderItem`, `renderEmptyOrError`, `handleOpenDetail`, `handleToggleDisplay`, `handleEndReached`, `ListHeader`, `ListFooter`, `ItemSeparator`, dan konstanta `SORT_OPTIONS`.
   - Menambahkan mutex `isFetchingMoreRef` + `fetchEpochRef` agar `onEndReached` tidak pernah memicu fetch halaman berikutnya ganda.
   - Tuning `FlatList`: `initialNumToRender={5}`, `maxToRenderPerBatch={5}`, `windowSize={5}`, `removeClippedSubviews={Platform.OS === 'android'}`.
   - *Catatan `getItemLayout`*: Tidak dipasang karena tinggi kartu tidak tetap (gambar memakai `aspectRatio: 16/9` mengikuti lebar layar, ditambah teks spesifikasi/badge opsional).
   - Menambahkan log `__DEV__` `[PerfMeasure] Marketplace initialRenderMs=... items=...`.
4. **`src/app/(tabs)/penjualan.tsx`**
   - Mengganti `<ScrollView>` + `.map()` menjadi `<SectionList>` (`stickySectionHeadersEnabled={false}`) dengan bagian `display` (`MemoSaleRow`) dan `hidden` (`HiddenFishCard` dengan `React.memo` + `expo-image`) tanpa mengubah tampilan UI.
   - Tuning `initialNumToRender={6}`, `maxToRenderPerBatch={6}`, `windowSize={5}`, `removeClippedSubviews={Platform.OS === 'android'}` + log `__DEV__` `[PerfMeasure] Penjualan initialRenderMs=...`.
5. **`src/app/riwayat.tsx`**
   - Mengganti `<ScrollView>` + `.map()` menjadi `<SectionList>` (`stickySectionHeadersEnabled={false}`) memanfaatkan `groupedEntries` yang dimemoize dengan `useMemo`.
   - Filter chips diletakkan di `ListHeaderComponent` (horizontal `ScrollView`), baris dibungkus `MemoHistoryRow` (`React.memo`), tuning `initialNumToRender={12}`, `maxToRenderPerBatch={10}`, `windowSize={7}`, `removeClippedSubviews={Platform.OS === 'android'}` + log `__DEV__` `[PerfMeasure] Riwayat initialRenderMs=...`.

---

## 4. Hasil Verifikasi & Baseline vs Sesudah

### A. Verifikasi yang Sudah Dijalankan di Lingkungan Kerja

1. **Unit check `src/lib/resourceTracker.ts` via Node (`node --experimental-strip-types`)**:
   - Akuisisi 2 resource (`listener:chat:messages`, `timer:chat:scroll`) mencetak:
     - `[resource] + listener:chat:messages active=1`
     - `[resource] + timer:chat:scroll active=2`
     - Snapshot: `{"total":2,"byKind":{"listener":1,"timer":1},"byLabel":{"chat:messages":1,"chat:scroll":1}}`
   - Pemanggilan `release()` ganda (uji idempotensi): hanya mengurangi `active` sekali menjadi `1`.
   - Setelah seluruh resource dilepas: `active=0`, snapshot `{"total":0,"byKind":{},"byLabel":{}}`, total event subscriber `4`.
   - Saat `__DEV__ = false`: no-op (`{"total":0,"byKind":{},"byLabel":{}}`), tidak ada log maupun notifikasi subscriber.
2. **Audit kepemilikan file (`git diff --stat`)**:
   - Hanya file dalam daftar kepemilikan Bagian B yang diubah/dibuat. File terlarang milik Orang A (`StoreContext.tsx`, `ThemeContext.tsx`, `_layout.tsx`, `FishCard.tsx`, `(tabs)/index.tsx`, `ikan.tsx`, `stock.tsx`, `kolam.tsx`, `kelola.tsx`, `perfMonitor.ts`, `PerfOverlay.tsx`) bersih tanpa perubahan.

### B. Pengukuran Perangkat Fisik (Membutuhkan HP Android + Metro + ADB)

> **Status**: `[BELUM DIUKUR]` — Lingkungan kerja ini tidak memiliki `node_modules`, `adb`, emulator, maupun perangkat fisik Android yang terhubung ke Metro. Jalankan skenario di bawah ini di mesin lokal Anda dengan HP Android terhubung ADB lalu isikan kolom hasil aktual.

#### Tabel 1 — Skenario Resource Tracker (`active=N`) & Meminfo (L1–L4)

| Skenario | Fase | `active=N` Awal | `active=N` Akhir (Setelah Skenario) | `TOTAL PSS` (KB) | `Java Heap` (KB) | `Native Heap` (KB) | `Views` | `Activities` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **L1** Buka/tutup `chat/[conversationId]` 20x | Sebelum (stash fix) | _isi_ | _isi (naik tiap buka jika timer tidak di-clear)_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L1** Buka/tutup `chat/[conversationId]` 20x | Sesudah (+ GC) | _isi_ | _harus kembali ke angka awal_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L2** Buka/tutup `FishDetailSheet` 20x | Sebelum | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L2** Buka/tutup `FishDetailSheet` 20x | Sesudah (+ GC) | _isi_ | _harus kembali ke angka awal_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L3** Pindah tab (`marketplace`, `penjualan`, `riwayat`) 20x | Sebelum | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L3** Pindah tab (`marketplace`, `penjualan`, `riwayat`) 20x | Sesudah (+ GC) | _isi_ | _harus kembali ke angka awal_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L4** Background / foreground 10x | Sebelum | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |
| **L4** Background / foreground 10x | Sesudah (+ GC) | _isi_ | _harus kembali ke angka awal_ | _isi_ | _isi_ | _isi_ | _isi_ | _isi_ |

#### Tabel 2 — Optimasi Data, List Rendering, Scroll Jank (`gfxinfo`), & Kompresi Foto

| Pengukuran | Sebelum | Sesudah | Target Referensi / Catatan |
| :--- | :--- | :--- | :--- |
| `PhotoField` Kamera (ukuran sebelum -> sesudah) | _isi (KB & resolusi)_ | _isi (KB & resolusi)_ | Target pembanding materi: 1920x1080 (~1.8 MB) -> 720x405 (~230 KB) |
| `PhotoField` Galeri (ukuran sebelum -> sesudah) | _isi (KB & resolusi)_ | _isi (KB & resolusi)_ | Log `[PhotoField]` otomatis tampil di Metro console (`__DEV__`) |
| `Marketplace` initial render (`initialRenderMs`) & mounted items | _isi_ | _isi_ | Log `[PerfMeasure] Marketplace` |
| `Marketplace` `gfxinfo` Janky frames % | _isi_ | _isi_ | `adb shell dumpsys gfxinfo com.djekkoifarm.app` |
| `Penjualan` initial render (`initialRenderMs`) & `gfxinfo` Janky % | _isi_ | _isi_ | `ScrollView+.map` -> `SectionList` + `expo-image` |
| `Riwayat` initial render (`initialRenderMs`) & `gfxinfo` Janky % | _isi_ | _isi_ | `ScrollView+.map` -> `SectionList` + `MemoHistoryRow` |

---

## 5. Skrip Demo (Resource Cleanup & Hasil Sebelum/Sesudah)

### Demo 1 — Resource Cleanup Didemonstrasikan (`active=N`)
1. Pastikan Metro berjalan dan buka terminal log Metro agar baris `[resource] +/- kind:label active=N` terlihat jelas.
2. Catat nilai awal `active=N` di dashboard/tab awal.
3. **Skenario Demonstrasi Utama (L1 — Chat Screen)**:
   - Buka salah satu percakapan di `/chat/[conversationId]`, kirim pesan (memicu `scrollToEnd` 50ms timer), lalu langsung tekan Back. Ulangi 5–20x.
   - *(Opsional pembanding "Sebelum")*: dengan `git stash` sementara pada perbaikan, `active=N` bertambah tiap kali timer/request tidak dilepas saat unmount atau error retry berjalan setelah keluar.
   - *(Kondisi "Sesudah")*: setiap keluar layar langsung mencetak `[resource] - listener:chat:subscribeMessages active=...`, dan `active=N` selalu kembali persis ke baseline awal.
4. Jalankan juga **L2** (`FishDetailSheet` buka-tutup 20x), **L3** (pindah tab `marketplace` ↔ `penjualan` ↔ `riwayat` 20x), dan **L4** (home/recent apps lalu kembali ke app 10x).

### Demo 2 — Hasil Sebelum/Sesudah Dibandingkan (`adb meminfo`, `gfxinfo`, `PhotoField`)
1. Reset frame stats sebelum mulai scroll:
   ```bash
   adb shell dumpsys gfxinfo com.djekkoifarm.app reset
   ```
2. Ambil snapshot memori sebelum skenario:
   ```bash
   adb shell dumpsys meminfo com.djekkoifarm.app | grep -E "TOTAL PSS|Java Heap|Native Heap|Views:|Activities:"
   ```
3. Jalankan skenario L1–L4 dan scroll cepat Marketplace, Penjualan, dan Riwayat.
4. Tunggu beberapa detik di tab lain agar GC berjalan, lalu ambil ulang `meminfo` dan `gfxinfo`:
   ```bash
   adb shell dumpsys meminfo com.djekkoifarm.app | grep -E "TOTAL PSS|Java Heap|Native Heap|Views:|Activities:"
   adb shell dumpsys gfxinfo com.djekkoifarm.app | grep -E "Total frames|Janky frames"
   ```
5. Uji kompresi gambar di form Tambah Ikan / Jual Ikan (`PhotoField`):
   - Ambil 1 foto lewat **Kamera** dan pilih 1 foto resolusi besar lewat **Galeri**.
   - Periksa log `[PhotoField] source=camera ... -> ... KB, saved=...%` dan `[PhotoField] source=gallery ... -> ... KB, saved=...%` di Metro console.
