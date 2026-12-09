import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Badge, BadgeType } from '@/components/Badge';
import { Button } from '@/components/Button';
import { KoiArt } from '@/components/KoiArt';
import { Skeleton } from '@/components/Skeleton';
import { FontNames } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useStore } from '@/context/StoreContext';
import { useTheme } from '@/hooks/useTheme';
import { db, forceFirestoreReconnect } from '@/lib/firebase';
import { useAutoReconnect, checkIsDeviceOnline } from '@/hooks/useAutoReconnect';
import { rp } from '@/lib/format';
import { trackResource } from '@/lib/resourceTracker';
import { MarketplaceProduct } from '@/lib/types';
import { formatDistance, getCachedSessionCoords, haversineMeters } from '@/lib/location';
import {
  collection,
  getDocsFromServer,
  limit,
  orderBy,
  query as firestoreQuery,
  QueryDocumentSnapshot,
  startAfter,
} from 'firebase/firestore';

type SortOption = 'newest' | 'price_asc' | 'price_desc' | 'size_desc';

const PAGE_SIZE = 10;
const FETCH_TIMEOUT_MS = 10000;
const MAX_SILENT_RETRIES = 5;
const SILENT_RETRY_INTERVAL_MS = 3000;

const SORT_OPTIONS: { key: SortOption; label: string }[] = [
  { key: 'newest', label: 'Terbaru' },
  { key: 'price_asc', label: 'Harga Terendah' },
  { key: 'price_desc', label: 'Harga Tertinggi' },
  { key: 'size_desc', label: 'Ukuran Terbesar' },
];

function getConditionBadgeType(kondisi: string): BadgeType {
  if (kondisi === 'Sehat') return 'ok';
  if (kondisi === 'Sakit') return 'bad';
  return 'warn';
}

interface MarketplaceProductCardProps {
  product: MarketplaceProduct;
  isOwner: boolean;
  distanceBadge: string | null;
  onOpenDetail: (product: MarketplaceProduct) => void;
  onToggleDisplay: (id: string) => void;
}

const MarketplaceProductCard: React.FC<MarketplaceProductCardProps> = memo(
  ({ product, isOwner, distanceBadge, onOpenDetail, onToggleDisplay }) => {
    const theme = useTheme();

    const handleDetailPress = useCallback(() => {
      onOpenDetail(product);
    }, [onOpenDetail, product]);

    const handleTogglePress = useCallback(() => {
      onToggleDisplay(product.id);
    }, [onToggleDisplay, product.id]);

    return (
      <View
        style={[
          styles.productCard,
          { backgroundColor: theme.surface, borderColor: theme.line },
        ]}
      >
        {/* Gambar Produk */}
        <View
          style={[styles.productImageWrap, { backgroundColor: theme.surface2 }]}
        >
          {product.foto ? (
            <Image
              source={{ uri: product.foto }}
              style={styles.productImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
              recyclingKey={product.id}
            />
          ) : (
            <KoiArt varietas={product.varietas} style={styles.productImage} />
          )}

          {/* Overlays */}
          <View style={styles.imgTagRow}>
            <View
              style={[
                styles.gradeTag,
                { backgroundColor: 'rgba(0, 0, 0, 0.72)' },
              ]}
            >
              <Text style={styles.gradeTagText}>Grade {product.grade}</Text>
            </View>
          </View>
        </View>

        {/* Card Body */}
        <View style={styles.productBody}>
          {/* Title & Condition */}
          <View style={styles.productTitleRow}>
            <Text
              style={[styles.productTitle, { color: theme.ink }]}
              numberOfLines={1}
            >
              {product.varietas}
            </Text>
            <Badge
              label={product.kondisi}
              type={getConditionBadgeType(product.kondisi)}
            />
          </View>

          {/* Specs */}
          <Text style={[styles.productSpecs, { color: theme.muted }]}>
            {product.ukuran} cm • {product.kelamin} • {product.asal || 'Lokal'}
          </Text>

          {/* Kolam & Stok */}
          <View style={styles.metaRow}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[styles.metaPond, { color: theme.ink }]} numberOfLines={1}>
                📍 {product.storeName || product.kolamName || '-'}
              </Text>
              {distanceBadge && (
                <Text style={{ fontSize: 11, color: theme.accent, fontFamily: FontNames.sansSemiBold }}>
                  ({distanceBadge})
                </Text>
              )}
            </View>
            <Text style={[styles.metaStock, { color: theme.accent }]}>
              {product.jumlah} ekor tersedia
            </Text>
          </View>

          {/* Price Box */}
          <View
            style={[
              styles.priceBox,
              { backgroundColor: theme.surface2, borderColor: theme.line },
            ]}
          >
            <View>
              <Text style={[styles.priceSub, { color: theme.muted }]}>
                Harga Penjualan
              </Text>
              <Text style={[styles.priceMain, { color: theme.red }]}>
                {rp(product.hargaJual)}
                <Text style={[styles.pricePer, { color: theme.muted }]}>
                  {' '}
                  / ekor
                </Text>
              </Text>
            </View>
            {product.jumlah > 1 && (
              <Text style={[styles.priceTotal, { color: theme.muted }]}>
                Total: {rp(product.hargaJual * product.jumlah)}
              </Text>
            )}
          </View>

          {/* Peternak */}
          <View style={styles.sellerRow}>
            <Text style={[styles.sellerLabel, { color: theme.muted }]}>
              Peternak:
            </Text>
            <Text
              style={[styles.sellerName, { color: theme.ink }]}
              numberOfLines={1}
            >
              {product.sellerName || 'Djekkoi Farm'}
              {isOwner ? ' (Anda)' : ''}
            </Text>
          </View>

          {/* Action Buttons */}
          <View style={styles.cardActions}>
            <Button
              variant="pri"
              style={styles.detailBtn}
              onPress={handleDetailPress}
            >
              Lihat Detail
            </Button>
            {isOwner && (
              <Button
                variant="ghost"
                style={styles.disconnectBtn}
                onPress={handleTogglePress}
              >
                Batal Jual
              </Button>
            )}
          </View>
        </View>
      </View>
    );
  }
);
MarketplaceProductCard.displayName = 'MarketplaceProductCard';

const ItemSeparator = () => <View style={{ height: 12 }} />;

function parseProduct(docSnap: QueryDocumentSnapshot): MarketplaceProduct {
  const d = docSnap.data();
  return {
    id: docSnap.id,
    userId: d.userId,
    sellerName: d.sellerName || 'Peternak Djekkoi',
    varietas: d.varietas || '',
    asal: d.asal || '',
    jumlah: Number(d.jumlah) || 1,
    ukuran: Number(d.ukuran) || 0,
    grade: d.grade || 'A',
    kelamin: d.kelamin || 'Belum diketahui',
    kondisi: d.kondisi || 'Sehat',
    hargaJual: Number(d.hargaJual) || 0,
    kolamId: d.kolamId || '',
    kolamName: d.kolamName || '',
    catatan: d.catatan || '',
    display: true,
    foto: d.foto || null,
    tgl: d.tgl || new Date().toISOString(),
    updatedAt: d.updatedAt || new Date().toISOString(),
    storeName: d.storeName || undefined,
    storeLat: typeof d.storeLat === 'number' ? d.storeLat : undefined,
    storeLng: typeof d.storeLng === 'number' ? d.storeLng : undefined,
    storeAddress: d.storeAddress || undefined,
  };
}

function getSortConstraint(sort: SortOption) {
  switch (sort) {
    case 'price_asc':
      return orderBy('hargaJual', 'asc');
    case 'price_desc':
      return orderBy('hargaJual', 'desc');
    case 'size_desc':
      return orderBy('ukuran', 'desc');
    case 'newest':
    default:
      return orderBy('tgl', 'desc');
  }
}

// ── Skeleton Kartu Produk ───────────────────────────────────────────
function ProductCardSkeleton() {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.productCard,
        { backgroundColor: theme.surface, borderColor: theme.line },
      ]}
    >
      {/* Gambar 16:9 */}
      <Skeleton width="100%" height={190} borderRadius={0} />

      {/* Card Body */}
      <View style={styles.productBody}>
        {/* Title Row */}
        <View style={styles.productTitleRow}>
          <Skeleton width="55%" height={22} borderRadius={6} />
          <Skeleton width={60} height={20} borderRadius={10} />
        </View>

        {/* Specs */}
        <Skeleton width="75%" height={14} borderRadius={4} />

        {/* Kolam & Stok */}
        <View style={styles.metaRow}>
          <Skeleton width="40%" height={14} borderRadius={4} />
          <Skeleton width="30%" height={14} borderRadius={4} />
        </View>

        {/* Price Box */}
        <View
          style={[
            styles.priceBox,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
        >
          <View style={{ gap: 4 }}>
            <Skeleton width={80} height={11} borderRadius={4} />
            <Skeleton width={120} height={18} borderRadius={4} />
          </View>
        </View>

        {/* Seller Row */}
        <View style={styles.sellerRow}>
          <Skeleton width={50} height={12} borderRadius={4} />
          <Skeleton width={100} height={12} borderRadius={4} />
        </View>

        {/* Action Button */}
        <View style={styles.cardActions}>
          <Skeleton width="100%" height={40} borderRadius={10} />
        </View>
      </View>
    </View>
  );
}

export default function MarketplaceScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { openSheet, toggleDisplay } = useStore();

  const [searchText, setSearchText] = useState('');
  const [sortOption, setSortOption] = useState<SortOption>('newest');

  // Pagination & Loading States (Tidak disimpan di context global atau variabel modul)
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [fetchStatus, setFetchStatus] = useState<
    'idle' | 'loading-first' | 'loading-more' | 'done' | 'error-first'
  >('loading-first');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const lastDocRef = useRef<QueryDocumentSnapshot | null>(null);
  const hasMoreRef = useRef(true);
  const fetchIdRef = useRef(0);
  const fetchEpochRef = useRef(0);
  const isFetchingMoreRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTimerReleaseRef = useRef<(() => void) | null>(null);
  const silentRetryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silentRetryReleaseRef = useRef<(() => void) | null>(null);
  const firstReqReleaseRef = useRef<(() => void) | null>(null);
  const nextReqReleaseRef = useRef<(() => void) | null>(null);
  const silentRetryCountRef = useRef(0);

  const clearActiveTimer = useCallback(() => {
    if (activeTimerRef.current) {
      clearTimeout(activeTimerRef.current);
      activeTimerRef.current = null;
    }
    if (activeTimerReleaseRef.current) {
      activeTimerReleaseRef.current();
      activeTimerReleaseRef.current = null;
    }
  }, []);

  const clearSilentRetryTimer = useCallback(() => {
    if (silentRetryTimerRef.current) {
      clearInterval(silentRetryTimerRef.current);
      silentRetryTimerRef.current = null;
    }
    if (silentRetryReleaseRef.current) {
      silentRetryReleaseRef.current();
      silentRetryReleaseRef.current = null;
    }
  }, []);

  // ─── Fetch First Page dengan Timeout & Silent Option ───────────────
  const fetchFirstPage = useCallback(
    async (
      sortTarget: SortOption = sortOption,
      {
        silent = false,
        isRetry = false,
      }: { silent?: boolean; isRetry?: boolean } = {}
    ) => {
      if (!user || !isMountedRef.current) return;

      const currentFetchId = ++fetchIdRef.current;
      fetchEpochRef.current += 1;
      isFetchingMoreRef.current = false;
      console.log(
        `[Marketplace] attempt #${currentFetchId} (silent: ${silent}, isRetry: ${isRetry}): loading (sort: ${sortTarget})`
      );

      if (!silent) {
        setFetchStatus('loading-first');
        lastDocRef.current = null;
        hasMoreRef.current = true;
      }

      // Bersihkan timer timeout sebelumnya jika ada
      clearActiveTimer();

      // Timeout 10 detik eksplisit
      const releaseTimeout = trackResource('timer', 'Marketplace:fetchFirstTimeout');
      activeTimerReleaseRef.current = releaseTimeout;
      activeTimerRef.current = setTimeout(() => {
        activeTimerRef.current = null;
        activeTimerReleaseRef.current = null;
        releaseTimeout();
        if (isMountedRef.current && fetchIdRef.current === currentFetchId) {
          console.log(
            `[Marketplace] attempt #${currentFetchId}: timeout 10s triggered -> error`
          );
          setFetchStatus('error-first');
        }
      }, FETCH_TIMEOUT_MS);

      firstReqReleaseRef.current?.();
      const releaseRequest = trackResource('request', 'Marketplace:fetchFirstPage');
      firstReqReleaseRef.current = releaseRequest;
      try {
        // Reset koneksi & backoff Firestore HANYA jika diminta (retry/pull-to-refresh/auto-reconnect)
        if (isRetry) {
          await forceFirestoreReconnect();
          if (!isMountedRef.current || fetchIdRef.current !== currentFetchId) return;
        }

        const col = collection(db, 'marketplace_products');
        const q = firestoreQuery(
          col,
          getSortConstraint(sortTarget),
          limit(PAGE_SIZE)
        );

        // getDocsFromServer: TIDAK membaca cache, langsung ke server
        const snap = await getDocsFromServer(q);

        // Jika request berhasil (bahkan jika sebelumnya sudah berstatus error)
        if (isMountedRef.current && fetchIdRef.current === currentFetchId) {
          clearActiveTimer();

          console.log(
            `[Marketplace] attempt #${currentFetchId}: success, docs: ${snap.docs.length}, fromCache: ${snap.metadata.fromCache}`
          );

          const items: MarketplaceProduct[] = [];
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d.display !== false) items.push(parseProduct(docSnap));
          });

          lastDocRef.current = snap.docs[snap.docs.length - 1] ?? null;
          hasMoreRef.current = snap.docs.length === PAGE_SIZE;
          setProducts(items);
          setFetchStatus('done');
        }
      } catch (err) {
        if (isMountedRef.current && fetchIdRef.current === currentFetchId) {
          clearActiveTimer();
          console.log(
            `[Marketplace] attempt #${currentFetchId}: error (code: ${
              (err as any)?.code || 'unknown'
            })`,
            err
          );
          if (!silent) {
            setFetchStatus('error-first');
          }
        }
      } finally {
        if (firstReqReleaseRef.current === releaseRequest) {
          firstReqReleaseRef.current = null;
        }
        releaseRequest();
      }
    },
    [user, sortOption, clearActiveTimer]
  );

  // ─── Fetch Next Page (Load More, Gagal Diam-diam) ──────────────────
  const fetchNextPage = useCallback(async () => {
    if (!user || !isMountedRef.current) return;
    if (!hasMoreRef.current) return;
    if (isFetchingMoreRef.current) return;
    if (fetchStatus === 'loading-more' || fetchStatus === 'loading-first') return;
    if (!lastDocRef.current) return;

    const currentEpoch = fetchEpochRef.current;
    isFetchingMoreRef.current = true;
    setFetchStatus('loading-more');

    nextReqReleaseRef.current?.();
    const releaseRequest = trackResource('request', 'Marketplace:fetchNextPage');
    nextReqReleaseRef.current = releaseRequest;
    try {
      const col = collection(db, 'marketplace_products');
      const q = firestoreQuery(
        col,
        getSortConstraint(sortOption),
        startAfter(lastDocRef.current),
        limit(PAGE_SIZE)
      );
      const snap = await getDocsFromServer(q);
      if (!isMountedRef.current || fetchEpochRef.current !== currentEpoch) {
        return;
      }
      console.log(
        `[Marketplace LoadMore] success, docs: ${snap.docs.length}, fromCache: ${snap.metadata.fromCache}`
      );

      const items: MarketplaceProduct[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.display !== false) items.push(parseProduct(docSnap));
      });

      lastDocRef.current = snap.docs[snap.docs.length - 1] ?? lastDocRef.current;
      hasMoreRef.current = snap.docs.length === PAGE_SIZE;
      setProducts((prev) => [...prev, ...items]);
      setFetchStatus('done');
    } catch {
      // Gagal diam-diam, tanpa pesan offline, tanpa loop retry
      if (isMountedRef.current && fetchEpochRef.current === currentEpoch) {
        setFetchStatus('done');
      }
    } finally {
      isFetchingMoreRef.current = false;
      if (nextReqReleaseRef.current === releaseRequest) {
        nextReqReleaseRef.current = null;
      }
      releaseRequest();
    }
  }, [user, fetchStatus, sortOption]);

  // ─── Tombol Coba Lagi (Non-silent: Skeleton + Reset Timer) ─────────
  const handleRetry = useCallback(async () => {
    silentRetryCountRef.current = 0;
    await fetchFirstPage(sortOption, { silent: false, isRetry: true });
  }, [fetchFirstPage, sortOption]);

  // ─── Percobaan Ulang Diam-diam (Silent Retry Interval saat Error) ──
  useEffect(() => {
    if (fetchStatus !== 'error-first') {
      clearSilentRetryTimer();
      silentRetryCountRef.current = 0;
      return;
    }

    let isEffectActive = true;
    silentRetryCountRef.current = 0;
    const releaseRetry = trackResource('timer', 'Marketplace:silentRetryInterval');
    silentRetryReleaseRef.current = releaseRetry;

    silentRetryTimerRef.current = setInterval(async () => {
      if (!isEffectActive || !isMountedRef.current) {
        clearSilentRetryTimer();
        return;
      }

      if (silentRetryCountRef.current >= MAX_SILENT_RETRIES) {
        console.log(
          `[Marketplace] Max silent retries (${MAX_SILENT_RETRIES}) reached. Stopping retry interval.`
        );
        clearSilentRetryTimer();
        return;
      }

      const isOnline = await checkIsDeviceOnline();
      if (!isEffectActive || !isMountedRef.current) return;

      if (isOnline) {
        silentRetryCountRef.current += 1;
        console.log(
          `[Marketplace] Silent retry #${silentRetryCountRef.current}/${MAX_SILENT_RETRIES} triggered (online detected)`
        );
        fetchFirstPage(sortOption, { silent: true, isRetry: true });
      } else {
        console.log('[Marketplace] Silent retry skipped (device is offline)');
      }
    }, SILENT_RETRY_INTERVAL_MS);

    return () => {
      isEffectActive = false;
      clearSilentRetryTimer();
    };
  }, [fetchStatus, fetchFirstPage, sortOption, clearSilentRetryTimer]);

  // ─── Pemulihan otomatis saat event 'online' terdeteksi ─────────────
  const handleAutoReconnect = useCallback(() => {
    if (!isMountedRef.current) return;
    console.log('[Marketplace] AutoReconnect event triggered: starting silent retry cycle');
    silentRetryCountRef.current = 0;
    fetchFirstPage(sortOption, { silent: true, isRetry: true });
  }, [fetchFirstPage, sortOption]);

  useAutoReconnect(
    handleAutoReconnect,
    fetchStatus === 'loading-first' || fetchStatus === 'error-first'
  );

  // ─── Pull-to-refresh ──────────────────────────────────────────────
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    // Kosongkan segera agar tidak menampilkan data lama saat offline
    setProducts([]);
    lastDocRef.current = null;
    setFetchStatus('loading-first');
    await fetchFirstPage(sortOption, { silent: false, isRetry: true });
    if (isMountedRef.current) {
      setIsRefreshing(false);
    }
  }, [fetchFirstPage, sortOption]);

  // ─── Ganti Urutan (Server-Side Ordering) ──────────────────────────
  const handleSelectSort = useCallback(
    (newSort: SortOption) => {
      if (newSort === sortOption) return;
      setSortOption(newSort);
      setProducts([]); // Kosongkan data agar skeleton tampil
      fetchFirstPage(newSort, { silent: false });
    },
    [sortOption, fetchFirstPage]
  );

  // ─── Inisialisasi awal (Hanya fetch saat layar aktif) ──────────────
  useEffect(() => {
    isMountedRef.current = true;
    const releaseInit = trackResource('timer', 'Marketplace:initFetch');
    const initTimer = setTimeout(() => {
      releaseInit();
      if (isMountedRef.current) {
        fetchFirstPage(sortOption, { silent: false });
      }
    }, 0);

    return () => {
      isMountedRef.current = false;
      fetchIdRef.current += 1;
      fetchEpochRef.current += 1;
      isFetchingMoreRef.current = false;
      clearTimeout(initTimer);
      releaseInit();
      firstReqReleaseRef.current?.();
      firstReqReleaseRef.current = null;
      nextReqReleaseRef.current?.();
      nextReqReleaseRef.current = null;
      clearActiveTimer();
      clearSilentRetryTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // ─── Filter Search di Sisi Klien ─────────────────────────────────
  const filteredProducts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return products;

    return products.filter((p) => {
      return (
        `${p.varietas} ${p.asal} ${p.catatan} ${p.grade} ${p.kolamName} ${p.sellerName}`
          .toLowerCase()
          .includes(q)
      );
    });
  }, [products, searchText]);

  // Jika hasil filter search kosong tapi masih ada halaman berikutnya di server,
  // otomatis muat halaman berikutnya agar hasil pencarian dapat ditemukan
  useEffect(() => {
    if (
      searchText.trim() &&
      filteredProducts.length === 0 &&
      hasMoreRef.current &&
      fetchStatus === 'done'
    ) {
      fetchNextPage();
    }
  }, [searchText, filteredProducts.length, fetchStatus, fetchNextPage]);

  const mountStartRef = useRef(__DEV__ ? Date.now() : 0);
  const hasLoggedInitialRenderRef = useRef(false);

  useEffect(() => {
    if (__DEV__ && !hasLoggedInitialRenderRef.current && fetchStatus === 'done') {
      hasLoggedInitialRenderRef.current = true;
      console.log(
        `[PerfMeasure] Marketplace initialRenderMs=${Date.now() - mountStartRef.current} items=${filteredProducts.length}`
      );
    }
  }, [fetchStatus, filteredProducts.length]);

  const handleOpenDetail = useCallback(
    (product: MarketplaceProduct) => {
      openSheet('fishDetail', product);
    },
    [openSheet]
  );

  const handleToggleDisplay = useCallback(
    (id: string) => {
      toggleDisplay(id);
    },
    [toggleDisplay]
  );

  // ─── Header FlatList ──────────────────────────────────────────────
  const ListHeader = useMemo(
    () => (
      <View>
        {/* Top Header */}
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: theme.ink }]}>Marketplace</Text>
            <Text style={[styles.sub, { color: theme.muted }]}>
              Semua ikan yang sedang dijual oleh para peternak.
            </Text>
          </View>
        </View>

        {/* Search Bar */}
        <View
          style={[
            styles.searchWrap,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <Svg
            width={18}
            height={18}
            viewBox="0 0 24 24"
            fill="none"
            stroke={theme.muted}
            strokeWidth={2}
            strokeLinecap="round"
          >
            <Path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </Svg>
          <TextInput
            style={[styles.searchInput, { color: theme.ink }]}
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Cari varietas, peternak, asal..."
            placeholderTextColor={theme.muted}
          />
          {Boolean(searchText) && (
            <TouchableOpacity onPress={() => setSearchText('')} hitSlop={10}>
              <Text style={{ color: theme.muted, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Chip Urutan (Tanpa teks "Urutkan") */}
        <View style={styles.sortRow}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sortContent}
            data={SORT_OPTIONS}
            keyExtractor={(item) => item.key}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[
                  styles.sortChip,
                  sortOption === item.key && {
                    backgroundColor: theme.accentSoft,
                    borderColor: theme.accent,
                  },
                  { borderColor: theme.line },
                ]}
                onPress={() => handleSelectSort(item.key)}
              >
                <Text
                  style={[
                    styles.sortChipText,
                    {
                      color:
                        sortOption === item.key ? theme.accent : theme.muted,
                    },
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </View>
    ),
    [theme.ink, theme.muted, theme.surface, theme.line, theme.accentSoft, theme.accent, searchText, sortOption, handleSelectSort]
  );

  // ─── KeyExtractor & Render Item Produk (Stabil) ───────────────────
  const keyExtractor = useCallback((item: MarketplaceProduct) => item.id, []);

  const renderItem = useCallback(
    ({ item: product }: { item: MarketplaceProduct }) => {
      const isOwner = product.userId === user?.uid;
      const sessionCoords = getCachedSessionCoords();
      const distanceBadge =
        sessionCoords &&
        typeof product.storeLat === 'number' &&
        typeof product.storeLng === 'number'
          ? formatDistance(
              haversineMeters(sessionCoords, { lat: product.storeLat, lng: product.storeLng })
            )
          : null;

      return (
        <MarketplaceProductCard
          product={product}
          isOwner={isOwner}
          distanceBadge={distanceBadge}
          onOpenDetail={handleOpenDetail}
          onToggleDisplay={handleToggleDisplay}
        />
      );
    },
    [user?.uid, handleOpenDetail, handleToggleDisplay]
  );

  // ─── Empty & Error State ──────────────────────────────────────────
  const renderEmptyOrError = useCallback(() => {
    // 1. Loading first page: Tampilkan 3 kartu Skeleton
    if (fetchStatus === 'loading-first') {
      return (
        <View style={styles.skeletonContainer}>
          <ProductCardSkeleton />
          <ProductCardSkeleton />
          <ProductCardSkeleton />
        </View>
      );
    }

    // 2. Error setelah 10 detik atau offline
    if (fetchStatus === 'error-first') {
      return (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <View
            style={[styles.emptyIconWrap, { backgroundColor: theme.surface2 }]}
          >
            <Svg
              width={36}
              height={36}
              viewBox="0 0 24 24"
              fill="none"
              stroke={theme.muted}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
              <Path d="M12 8v4M12 16h.01" />
            </Svg>
          </View>
          <Text style={[styles.emptyTitle, { color: theme.ink }]}>
            Koneksi bermasalah
          </Text>
          <Text style={[styles.emptyDesc, { color: theme.muted }]}>
            Tidak dapat mengambil data marketplace. Periksa koneksi Anda, lalu
            coba lagi.
          </Text>
          <View style={styles.emptyActions}>
            <Button variant="pri" wide onPress={handleRetry}>
              Coba Lagi
            </Button>
          </View>
        </View>
      );
    }

    // 3. Query berhasil tapi koleksi memang kosong
    if (products.length === 0) {
      return (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <View
            style={[styles.emptyIconWrap, { backgroundColor: theme.accentSoft }]}
          >
            <Svg
              width={36}
              height={36}
              viewBox="0 0 24 24"
              fill="none"
              stroke={theme.accent}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
              <Path d="M3 6h18" />
              <Path d="M16 10a4 4 0 01-8 0" />
            </Svg>
          </View>
          <Text style={[styles.emptyTitle, { color: theme.ink }]}>
            Belum Ada Ikan di Marketplace
          </Text>
          <Text style={[styles.emptyDesc, { color: theme.muted }]}>
            Belum ada peternak yang menampilkan ikan untuk dijual saat ini.
          </Text>
        </View>
      );
    }

    // 4. Filter search tidak ada yang cocok (hanya jika sudah tidak ada halaman lagi untuk dicoba)
    if (!hasMoreRef.current && searchText.trim() !== '') {
      return (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <Text style={[styles.emptyTitle, { color: theme.ink }]}>
            Tidak ada ikan yang cocok
          </Text>
          <Text style={[styles.emptyDesc, { color: theme.muted }]}>
            Tidak ditemukan ikan dengan kata kunci &quot;{searchText}&quot;.
          </Text>
          <Button variant="default" onPress={() => setSearchText('')}>
            Reset Filter
          </Button>
        </View>
      );
    }

    return null;
  }, [fetchStatus, theme.surface, theme.line, theme.surface2, theme.muted, theme.ink, theme.accentSoft, theme.accent, handleRetry, products.length, searchText]);

  // ─── Footer FlatList ──────────────────────────────────────────────
  const ListFooter = useMemo(
    () =>
      fetchStatus === 'loading-more' ? (
        <View style={styles.loadMoreSpinner}>
          <ActivityIndicator size="small" color={theme.muted} />
        </View>
      ) : undefined,
    [fetchStatus, theme.muted]
  );

  const handleEndReached = useCallback(() => {
    if (
      !isRefreshing &&
      !isFetchingMoreRef.current &&
      fetchStatus === 'done' &&
      hasMoreRef.current
    ) {
      fetchNextPage();
    }
  }, [isRefreshing, fetchStatus, fetchNextPage]);

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <FlatList
        data={fetchStatus === 'loading-first' ? [] : filteredProducts}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={renderEmptyOrError}
        ListFooterComponent={ListFooter}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
        ItemSeparatorComponent={ItemSeparator}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16 },

  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 12,
  },
  title: {
    fontFamily: FontNames.sansBold,
    fontSize: 26,
    lineHeight: 30,
    marginTop: 4,
    marginBottom: 4,
  },
  sub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13.5,
    lineHeight: 18,
  },

  // Search
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: FontNames.sansRegular,
    fontSize: 14,
    padding: 0,
  },

  // Sort
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  sortContent: { gap: 8 },
  sortChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  sortChipText: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12.5,
  },

  // Product Card
  productCard: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  productImageWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    position: 'relative',
  },
  productImage: {
    width: '100%',
    height: '100%',
  },
  imgTagRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gradeTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  gradeTagText: {
    fontFamily: FontNames.sansBold,
    fontSize: 11,
    color: '#ffffff',
  },
  mktLiveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ffffff',
  },
  mktLiveText: {
    fontFamily: FontNames.sansBold,
    fontSize: 11,
    color: '#ffffff',
  },

  // Card Body
  productBody: {
    padding: 14,
    gap: 8,
  },
  productTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  productTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 19,
    flex: 1,
  },
  productSpecs: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  metaPond: {
    fontFamily: FontNames.sansSemiBold,
    fontSize: 12.5,
  },
  metaStock: {
    fontFamily: FontNames.sansBold,
    fontSize: 12.5,
  },
  priceBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 4,
  },
  priceSub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 11,
  },
  priceMain: {
    fontFamily: FontNames.sansBold,
    fontSize: 16.5,
  },
  pricePer: {
    fontFamily: FontNames.sansRegular,
    fontSize: 12,
  },
  priceTotal: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12,
  },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sellerLabel: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12,
  },
  sellerName: {
    fontFamily: FontNames.sansSemiBold,
    fontSize: 12,
    flex: 1,
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  detailBtn: {
    flex: 2,
  },
  disconnectBtn: {
    flex: 1,
  },

  // Empty & Error Card
  emptyCard: {
    borderWidth: 1,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 19,
    textAlign: 'center',
  },
  emptyDesc: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyActions: {
    width: '100%',
    gap: 8,
    marginTop: 8,
  },

  // Load More Footer
  loadMoreSpinner: {
    paddingVertical: 20,
    alignItems: 'center',
  },

  // Skeleton
  skeletonContainer: {
    gap: 12,
    marginTop: 4,
  },
});
