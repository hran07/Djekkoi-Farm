import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { fLabel, uid } from "@/lib/format";
import {
  AppState,
  Fish,
  HistoryEntry,
  Pond,
  SaleInfo,
  StoreLocation,
} from "@/lib/types";
import { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useMemo,
} from "react";

export type SheetType =
  | "addFish"
  | "fishDetail"
  | "editFish"
  | "sellFish"
  | "moveFish"
  | "deleteFish"
  | "addPond"
  | "editPond"
  | "deletePond"
  | "settings"
  | "confirm"
  | "proofImage";

export interface SheetState {
  type: SheetType;
  data?: any;
}

interface StoreContextType {
  // Data State
  state: AppState;
  isLoaded: boolean;

  // UI State
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  pondFilter: string;
  setPondFilter: (p: string) => void;
  activePondDetailId: string | null;
  setActivePondDetailId: (id: string | null) => void;
  historyFilter: string;
  setHistoryFilter: (h: string) => void;
  periodFilter: number;
  setPeriodFilter: (p: number) => void;
  filtersHydrated: boolean;
  persistFilters: () => Promise<void>;

  // Toast State
  toastMessage: string | null;
  showToast: (msg: string) => void;

  // Sheet State
  activeSheet: SheetState | null;
  openSheet: (type: SheetType, data?: any) => void;
  closeSheet: () => void;

  // Clear / Reset State on Logout
  clearStore: () => void;

  // Refresh data dari server
  refresh: () => Promise<void>;

  // Data Actions
  addFish: (fishData: Omit<Fish, "id" | "tgl">) => void;
  editFish: (
    id: string,
    updates: Partial<Fish>,
    logEntries: { judul: string; detail: string }[],
  ) => void;
  sellFish: (id: string, count: number, saleInfo: SaleInfo) => void;
  moveFish: (id: string, targetPondId: string, count: number) => void;
  deleteFish: (id: string) => void;
  toggleDisplay: (id: string) => void;

  addPond: (name: string, lokasi: string) => void;
  editPond: (id: string, name: string, lokasi: string) => void;
  deletePond: (id: string) => void;

  deleteVarietyHistory: (name: string) => void;
  getPondName: (id: string) => string;
}

const StoreDataContext = createContext<Pick<
  StoreContextType,
  "state" | "isLoaded"
> | null>(null);
const StoreActionsContext = createContext<Pick<
  StoreContextType,
  | "setSearchQuery"
  | "setPondFilter"
  | "setActivePondDetailId"
  | "setHistoryFilter"
  | "setPeriodFilter"
  | "persistFilters"
  | "showToast"
  | "openSheet"
  | "closeSheet"
  | "clearStore"
  | "refresh"
  | "addFish"
  | "editFish"
  | "sellFish"
  | "moveFish"
  | "deleteFish"
  | "toggleDisplay"
  | "addPond"
  | "editPond"
  | "deletePond"
  | "deleteVarietyHistory"
  | "getPondName"
> | null>(null);
const StoreUIContext = createContext<Pick<
  StoreContextType,
  | "searchQuery"
  | "pondFilter"
  | "activePondDetailId"
  | "historyFilter"
  | "periodFilter"
  | "filtersHydrated"
  | "toastMessage"
  | "activeSheet"
> | null>(null);

const initialAppState: AppState = {
  ponds: [],
  fish: [],
  history: [],
  varietyHistory: [],
};

const CACHE_ONLY_LOAD_TIMEOUT_MS = 8000;
const FILTER_PERIOD_KEY = "djekkoi.filter.period";
const FILTER_HISTORY_KEY = "djekkoi.filter.history";
const FILTER_POND_KEY = "djekkoi.filter.pond";
const VALID_PERIOD_FILTERS = new Set([0, 1, 7, 30]);
const VALID_HISTORY_FILTERS = new Set(["all", "masuk", "keluar", "edit"]);

/**
 * Menghapus key bernilai `undefined` secara rekursif dari plain object dan mengubah `undefined`
 * di dalam array menjadi `null`. Class instance (Date, Timestamp, FieldValue seperti deleteField)
 * tidak disentuh.
 */
function stripUndefined<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item === undefined ? null : stripUndefined(item),
    ) as unknown as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val !== undefined) {
      result[key] = stripUndefined(val);
    }
  }
  return result as T;
}

/**
 * Membangun payload dokumen publik `marketplace_products/{fish.id}` tanpa data sensitif
 * (menghapus `sellerEmail` dan `hargaBeli` lewat deleteField agar dokumen lama ikut bersih).
 */
function buildMarketplaceDoc(
  fish: Fish,
  pondName: string,
  authUser: User,
  store?: StoreLocation,
) {
  const sellerName =
    authUser.displayName ||
    authUser.email?.split("@")[0] ||
    "Peternak Djekkoi";
  const storeFields = store
    ? {
      storeName: store.name,
      storeLat: store.lat,
      storeLng: store.lng,
      storeAddress: store.address,
    }
    : {};

  return {
    id: fish.id,
    userId: authUser.uid,
    sellerName,
    sellerEmail: deleteField(),
    varietas: fish.varietas,
    asal: fish.asal,
    jumlah: fish.jumlah,
    ukuran: fish.ukuran,
    grade: fish.grade,
    kelamin: fish.kelamin,
    kondisi: fish.kondisi,
    hargaBeli: deleteField(),
    hargaJual: fish.hargaJual,
    kolamId: fish.kolamId,
    kolamName: pondName,
    catatan: fish.catatan,
    display: true,
    foto: fish.foto,
    tgl: fish.tgl,
    updatedAt: new Date().toISOString(),
    ...storeFields,
  };
}

/**
 * Menghapus dokumen dari `marketplace_products` dengan 1 kali retry jika gagal.
 */
async function removeFromMarketplace(id: string): Promise<void> {
  const mktRef = doc(db, "marketplace_products", id);
  try {
    await deleteDoc(mktRef);
  } catch (firstErr) {
    try {
      await deleteDoc(mktRef);
    } catch (retryErr) {
      console.warn(
        `[StoreContext] Gagal menghapus dokumen marketplace_products/${id} setelah retry:`,
        retryErr ?? firstErr,
      );
    }
  }
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, profile } = useAuth();
  const profileRef = useRef(profile);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  const [state, setState] = useState<AppState>(initialAppState);
  const stateRef = useRef<AppState>(initialAppState);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const hasServerDataRef = useRef(false);
  const lastReconciledUpdatedAtRef = useRef<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  // UI filters (dipersist ke AsyncStorage dengan validasi & flag hydrated)
  const [searchQuery, setSearchQuery] = useState("");
  const [pondFilter, setPondFilterState] = useState("all");
  const [activePondDetailId, setActivePondDetailId] = useState<string | null>(
    null,
  );
  const [historyFilter, setHistoryFilterState] = useState("all");
  const [periodFilter, setPeriodFilterState] = useState(30);
  const [filtersHydrated, setFiltersHydrated] = useState(false);

  const pondFilterRef = useRef("all");
  const historyFilterRef = useRef("all");
  const periodFilterRef = useRef(30);

  // Hydrate filter UI dari AsyncStorage saat mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const entries = await AsyncStorage.multiGet([
          FILTER_PERIOD_KEY,
          FILTER_HISTORY_KEY,
          FILTER_POND_KEY,
        ]);
        if (!mounted) return;
        const map = new Map(entries);

        const rawPeriod = map.get(FILTER_PERIOD_KEY);
        if (rawPeriod !== null && rawPeriod !== undefined) {
          const parsedPeriod = Number(rawPeriod);
          if (!Number.isNaN(parsedPeriod) && VALID_PERIOD_FILTERS.has(parsedPeriod)) {
            periodFilterRef.current = parsedPeriod;
            setPeriodFilterState(parsedPeriod);
          }
        }

        const rawHistory = map.get(FILTER_HISTORY_KEY);
        if (rawHistory && VALID_HISTORY_FILTERS.has(rawHistory)) {
          historyFilterRef.current = rawHistory;
          setHistoryFilterState(rawHistory);
        }

        const rawPond = map.get(FILTER_POND_KEY);
        if (rawPond && rawPond.trim().length > 0) {
          pondFilterRef.current = rawPond;
          setPondFilterState(rawPond);
        }
      } catch {
        // pakai nilai default jika AsyncStorage gagal dibaca
      } finally {
        if (mounted) setFiltersHydrated(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const setPondFilter = useCallback((p: string) => {
    const valid = p && p.trim().length > 0 ? p : "all";
    pondFilterRef.current = valid;
    setPondFilterState(valid);
    AsyncStorage.setItem(FILTER_POND_KEY, valid).catch(() => { });
  }, []);

  const setHistoryFilter = useCallback((h: string) => {
    const valid = VALID_HISTORY_FILTERS.has(h) ? h : "all";
    historyFilterRef.current = valid;
    setHistoryFilterState(valid);
    AsyncStorage.setItem(FILTER_HISTORY_KEY, valid).catch(() => { });
  }, []);

  const setPeriodFilter = useCallback((p: number) => {
    const valid = VALID_PERIOD_FILTERS.has(p) ? p : 30;
    periodFilterRef.current = valid;
    setPeriodFilterState(valid);
    AsyncStorage.setItem(FILTER_PERIOD_KEY, String(valid)).catch(() => { });
  }, []);

  const persistFilters = useCallback(async () => {
    try {
      await AsyncStorage.multiSet([
        [FILTER_PERIOD_KEY, String(periodFilterRef.current)],
        [FILTER_HISTORY_KEY, historyFilterRef.current],
        [FILTER_POND_KEY, pondFilterRef.current],
      ]);
    } catch {
      // diabaikan
    }
  }, []);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Sheet
  const [activeSheet, setActiveSheet] = useState<SheetState | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const clearStore = useCallback(() => {
    stateRef.current = initialAppState;
    hasServerDataRef.current = false;
    lastReconciledUpdatedAtRef.current = null;
    setState(initialAppState);
    setIsLoaded(false);
    setSearchQuery("");
    setActivePondDetailId(null);
    setActiveSheet(null);
    setToastMessage(null);
  }, []);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => {
        setToastMessage(null);
      }, 2600);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Listen to Cloud Firestore in real-time, strictly isolated per user UID
  useEffect(() => {
    if (!user) {
      const timer = setTimeout(() => {
        clearStore();
        setIsLoaded(true);
      }, 0);
      return () => clearTimeout(timer);
    }

    const resetTimer = setTimeout(() => {
      setIsLoaded(false);
      setSearchQuery("");
      setActivePondDetailId(null);
      setActiveSheet(null);
    }, 0);

    let cacheTimeout: ReturnType<typeof setTimeout> | null = null;
    const clearCacheTimeout = () => {
      if (cacheTimeout) {
        clearTimeout(cacheTimeout);
        cacheTimeout = null;
      }
    };

    const reconcileMarketplace = async (
      authUid: string,
      userFish: Fish[],
      snapshotUpdatedAt: string,
    ) => {
      if (!hasServerDataRef.current) return;
      if (lastReconciledUpdatedAtRef.current === snapshotUpdatedAt) return;
      lastReconciledUpdatedAtRef.current = snapshotUpdatedAt;

      try {
        const q = query(
          collection(db, "marketplace_products"),
          where("userId", "==", authUid),
        );
        const snap = await getDocsFromServer(q);
        const displayableIds = new Set(
          userFish.filter((f) => f.display === true).map((f) => f.id),
        );
        const deletions: Promise<void>[] = [];
        snap.forEach((d) => {
          if (!displayableIds.has(d.id)) {
            deletions.push(removeFromMarketplace(d.id));
          }
        });
        if (deletions.length > 0) {
          await Promise.all(deletions);
        }
      } catch (err) {
        console.warn("[StoreContext] Gagal rekonsiliasi marketplace:", err);
      }
    };

    const docRef = doc(db, "user_stores", user.uid);
    const unsubscribe = onSnapshot(
      docRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        const isFromCache = docSnap.metadata.fromCache;
        const hasPendingWrites = docSnap.metadata.hasPendingWrites;

        if (docSnap.exists()) {
          clearCacheTimeout();
          const data = docSnap.data();
          if (
            data &&
            Array.isArray(data.ponds) &&
            Array.isArray(data.fish) &&
            Array.isArray(data.history)
          ) {
            // Isolasi data: pastikan hanya data yang terikat ke UID user ini yang dimuat
            const userPonds: Pond[] = data.ponds
              .filter((p: Pond) => !p.userId || p.userId === user.uid)
              .map((p: Pond) => ({ ...p, userId: user.uid }));
            const userFish: Fish[] = data.fish
              .filter((f: Fish) => !f.userId || f.userId === user.uid)
              .map((f: Fish) => ({ ...f, userId: user.uid }));
            const userHistory: HistoryEntry[] = data.history
              .filter((h: HistoryEntry) => !h.userId || h.userId === user.uid)
              .map((h: HistoryEntry) => ({ ...h, userId: user.uid }));

            const snapshotUpdatedAt =
              data.updatedAt || new Date().toISOString();
            const nextState: AppState = {
              userId: user.uid,
              updatedAt: snapshotUpdatedAt,
              ponds: userPonds,
              fish: userFish,
              history: userHistory,
              varietyHistory: Array.isArray(data.varietyHistory)
                ? data.varietyHistory
                : [],
            };

            stateRef.current = nextState;
            setState(nextState);

            // Sinkronkan & rekonsiliasi marketplace HANYA pada snapshot server yang bersih
            if (!isFromCache && !hasPendingWrites) {
              hasServerDataRef.current = true;
              userFish.forEach((f) => {
                const pondName =
                  userPonds.find((p) => p.id === f.kolamId)?.name || "-";
                const mktRef = doc(db, "marketplace_products", f.id);
                if (f.display) {
                  setDoc(
                    mktRef,
                    stripUndefined(
                      buildMarketplaceDoc(
                        f,
                        pondName,
                        user,
                        profileRef.current?.store,
                      ),
                    ),
                    { merge: true },
                  ).catch((err) => {
                    console.warn(
                      `[StoreContext] Gagal sinkronisasi marketplace_products/${f.id}:`,
                      err,
                    );
                  });
                } else {
                  removeFromMarketplace(f.id);
                }
              });

              reconcileMarketplace(user.uid, userFish, snapshotUpdatedAt);
            }
          }
          setIsLoaded(true);
        } else if (!isFromCache) {
          clearCacheTimeout();
          hasServerDataRef.current = true;
          // Inisialisasi farm baru yang bersih dan terisolasi khusus untuk akun ini
          const defaultInitialState: AppState = {
            userId: user.uid,
            updatedAt: new Date().toISOString(),
            ponds: [
              {
                id: `pond-1-${user.uid.slice(0, 6)}`,
                userId: user.uid,
                name: "Kolam Utama",
                lokasi: "Area Depan",
              },
              {
                id: `pond-2-${user.uid.slice(0, 6)}`,
                userId: user.uid,
                name: "Kolam Karantina",
                lokasi: "Area Karantina",
              },
            ],
            fish: [],
            history: [],
            varietyHistory: [
              "Kohaku",
              "Taisho Sanke",
              "Showa Sanshoku",
              "Asagi",
              "Shiro Utsuri",
            ],
          };
          stateRef.current = defaultInitialState;
          setDoc(docRef, defaultInitialState).catch(console.error);
          setState(defaultInitialState);
          setIsLoaded(true);
        } else {
          // Dokumen tidak ada di cache (kemungkinan offline / koneksi terputus):
          // JANGAN menulis farm kosong ke Firestore; tunggu snapshot server dengan timeout 8 detik.
          if (!cacheTimeout) {
            cacheTimeout = setTimeout(() => {
              cacheTimeout = null;
              setIsLoaded(true);
            }, CACHE_ONLY_LOAD_TIMEOUT_MS);
          }
        }
      },
      (error) => {
        clearCacheTimeout();
        console.error(
          "Failed to listen to Firestore user store changes:",
          error,
        );
        setIsLoaded(true);
      },
    );

    return () => {
      clearTimeout(resetTimer);
      clearCacheTimeout();
      unsubscribe();
    };
  }, [user, clearStore]);

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const docRef = doc(db, "user_stores", user.uid);
      const docSnap = await getDocFromServer(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (
          data &&
          Array.isArray(data.ponds) &&
          Array.isArray(data.fish) &&
          Array.isArray(data.history)
        ) {
          const userPonds: Pond[] = data.ponds
            .filter((p: Pond) => !p.userId || p.userId === user.uid)
            .map((p: Pond) => ({ ...p, userId: user.uid }));
          const userFish: Fish[] = data.fish
            .filter((f: Fish) => !f.userId || f.userId === user.uid)
            .map((f: Fish) => ({ ...f, userId: user.uid }));
          const userHistory: HistoryEntry[] = data.history
            .filter((h: HistoryEntry) => !h.userId || h.userId === user.uid)
            .map((h: HistoryEntry) => ({ ...h, userId: user.uid }));

          const nextState: AppState = {
            userId: user.uid,
            updatedAt: data.updatedAt || new Date().toISOString(),
            ponds: userPonds,
            fish: userFish,
            history: userHistory,
            varietyHistory: Array.isArray(data.varietyHistory)
              ? data.varietyHistory
              : [],
          };
          hasServerDataRef.current = true;
          stateRef.current = nextState;
          setState(nextState);
        }
      }
    } catch {
      // berhenti diam-diam tanpa toast atau pesan koneksi
    }
  }, [user]);

  // Save to Cloud Firestore, bound strictly to user UID (diserialkan via antrean promise)
  const saveState = useCallback(
    async (newState: AppState) => {
      if (!user) return;
      const stateWithUser: AppState = {
        ...newState,
        userId: user.uid,
        updatedAt: new Date().toISOString(),
      };
      stateRef.current = stateWithUser;
      setState(stateWithUser);

      writeQueueRef.current = writeQueueRef.current
        .catch(() => { })
        .then(async () => {
          try {
            const docRef = doc(db, "user_stores", user.uid);
            await setDoc(docRef, stripUndefined(stateWithUser));
          } catch (e) {
            console.error("Failed to save data to Firestore:", e);
            showToast("Gagal menyimpan, memuat ulang data");
            await refresh();
          }
        });

      await writeQueueRef.current;
    },
    [user, showToast, refresh],
  );

  const openSheet = useCallback((type: SheetType, data?: any) => {
    setActiveSheet({ type, data });
  }, []);

  const closeSheet = useCallback(() => {
    setActiveSheet(null);
  }, []);

  const getPondName = useCallback(
    (id: string): string => {
      const p = state.ponds.find((x) => x.id === id);
      return p ? p.name : "-";
    },
    [state.ponds],
  );

  // Helper untuk sinkronisasi produk ke koleksi publik marketplace_products
  const syncToMarketplace = useCallback(
    async (fish: Fish, isDisplay: boolean) => {
      if (!user) return;
      try {
        if (isDisplay) {
          const mktDocRef = doc(db, "marketplace_products", fish.id);
          const pondName =
            stateRef.current.ponds.find((p) => p.id === fish.kolamId)?.name ||
            "-";
          await setDoc(
            mktDocRef,
            stripUndefined(
              buildMarketplaceDoc(
                fish,
                pondName,
                user,
                profileRef.current?.store,
              ),
            ),
            { merge: true },
          );
        } else {
          await removeFromMarketplace(fish.id);
        }
      } catch (err) {
        console.warn("Sync to marketplace error:", err);
      }
    },
    [user],
  );

  // Perbarui field lokasi toko di semua produk marketplace milik user saat profile.store berubah
  const prevStoreKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user) {
      prevStoreKeyRef.current = null;
      return;
    }
    const store = profile?.store;
    const currentKey = store
      ? `${store.name}|${store.lat}|${store.lng}|${store.address}`
      : "";
    if (prevStoreKeyRef.current === null) {
      prevStoreKeyRef.current = currentKey;
      return;
    }
    if (prevStoreKeyRef.current === currentKey) return;
    prevStoreKeyRef.current = currentKey;

    if (!store) return;
    const displayFish = stateRef.current.fish.filter((f) => f.display);
    displayFish.forEach((f) => {
      setDoc(
        doc(db, "marketplace_products", f.id),
        stripUndefined({
          storeName: store.name,
          storeLat: store.lat,
          storeLng: store.lng,
          storeAddress: store.address,
          updatedAt: new Date().toISOString(),
        }),
        { merge: true },
      ).catch((err) => {
        console.warn(
          `[StoreContext] Gagal memperbarui lokasi toko pada marketplace_products/${f.id}:`,
          err,
        );
      });
    });
  }, [user, profile?.store]);

  // Data Actions (Semua menyertakan userId pengguna yang login dan membaca stateRef.current)
  const addFish = useCallback(
    (fishData: Omit<Fish, "id" | "tgl">) => {
      if (!user) return;
      const current = stateRef.current;
      const newFish: Fish = {
        ...fishData,
        id: uid(),
        userId: user.uid,
        tgl: new Date().toISOString(),
      };
      const pondName =
        current.ponds.find((p) => p.id === newFish.kolamId)?.name || "-";
      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "masuk",
        judul: "Ikan masuk",
        ikan: fLabel(newFish),
        jumlah: newFish.jumlah,
        ke: pondName,
      };

      const trimmedVarietas = fishData.varietas.trim();
      let newVarietyHistory = current.varietyHistory || [];
      if (
        trimmedVarietas &&
        !newVarietyHistory.some(
          (v) => v.toLowerCase() === trimmedVarietas.toLowerCase(),
        )
      ) {
        newVarietyHistory = [...newVarietyHistory, trimmedVarietas];
      }

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: [newFish, ...current.fish],
        history: [historyItem, ...current.history],
        varietyHistory: newVarietyHistory,
      };

      saveState(newState);

      // Sinkronkan ke marketplace_products publik jika dipilih untuk dijual
      if (newFish.display) {
        syncToMarketplace(newFish, true);
      }

      closeSheet();
      showToast("Ikan ditambahkan");
    },
    [user, saveState, syncToMarketplace, closeSheet, showToast],
  );

  const editFish = useCallback(
    (
      id: string,
      updates: Partial<Fish>,
      logEntries: { judul: string; detail: string }[],
    ) => {
      if (!user) return;
      const current = stateRef.current;
      const fishItem = current.fish.find((f) => f.id === id);
      if (!fishItem) return;

      const updatedFishList = current.fish.map((f) =>
        f.id === id ? { ...f, ...updates, userId: user.uid } : f,
      );
      const newLogs: HistoryEntry[] = logEntries.map((log) => ({
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "edit_ikan",
        judul: log.judul,
        ikan: fishItem.varietas,
        detail: log.detail,
      }));

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: updatedFishList,
        history: [...newLogs, ...current.history],
      };

      saveState(newState);

      // Sinkronkan pembaruan ikan ke marketplace_products
      const updatedFish = { ...fishItem, ...updates, userId: user.uid };
      const willDisplay =
        updates.display !== undefined ? updates.display : fishItem.display;
      syncToMarketplace(updatedFish, willDisplay);

      closeSheet();
      showToast("Perubahan disimpan");
    },
    [user, saveState, syncToMarketplace, closeSheet, showToast],
  );

  const sellFish = useCallback(
    (id: string, count: number, saleInfo: SaleInfo) => {
      if (!user) return;
      const current = stateRef.current;
      const fishItem = current.fish.find((f) => f.id === id);
      if (!fishItem) return;

      const pondName =
        current.ponds.find((p) => p.id === fishItem.kolamId)?.name || "-";

      let updatedFishList: Fish[];
      if (fishItem.jumlah - count <= 0) {
        updatedFishList = current.fish.filter((f) => f.id !== id);
        // Hapus dari marketplace karena stok habis
        removeFromMarketplace(id);
      } else {
        const remainingCount = fishItem.jumlah - count;
        updatedFishList = current.fish.map((f) =>
          f.id === id ? { ...f, jumlah: remainingCount, userId: user.uid } : f,
        );
        // Perbarui jumlah stok di marketplace jika aktif
        if (fishItem.display) {
          syncToMarketplace({ ...fishItem, jumlah: remainingCount }, true);
        }
      }

      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "keluar",
        judul: "Ikan keluar",
        tujuan: "terjual",
        ikan: fLabel(fishItem),
        jumlah: count,
        dari: pondName,
        sale: saleInfo,
      };

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: updatedFishList,
        history: [historyItem, ...current.history],
      };

      saveState(newState);
      closeSheet();
      showToast("Penjualan dicatat");
    },
    [user, saveState, syncToMarketplace, closeSheet, showToast],
  );

  const moveFish = useCallback(
    (id: string, targetPondId: string, count: number) => {
      if (!user) return;
      const current = stateRef.current;
      const fishItem = current.fish.find((f) => f.id === id);
      if (!fishItem) return;

      const sourcePondName =
        current.ponds.find((p) => p.id === fishItem.kolamId)?.name || "-";
      const targetPondName =
        current.ponds.find((p) => p.id === targetPondId)?.name || "-";

      let updatedFishList: Fish[];
      if (count === fishItem.jumlah) {
        updatedFishList = current.fish.map((f) =>
          f.id === id ? { ...f, kolamId: targetPondId, userId: user.uid } : f,
        );
      } else {
        const remainingCount = fishItem.jumlah - count;
        const clonedFish: Fish = {
          ...fishItem,
          id: uid(),
          userId: user.uid,
          jumlah: count,
          kolamId: targetPondId,
        };
        updatedFishList = current.fish.map((f) =>
          f.id === id ? { ...f, jumlah: remainingCount, userId: user.uid } : f,
        );
        updatedFishList.push(clonedFish);
      }

      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "keluar",
        judul: "Ikan keluar",
        tujuan: "pindah",
        ikan: fLabel(fishItem),
        jumlah: count,
        dari: sourcePondName,
        ke: targetPondName,
      };

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: updatedFishList,
        history: [historyItem, ...current.history],
      };

      saveState(newState);
      closeSheet();
      showToast("Ikan dipindahkan");
    },
    [user, saveState, closeSheet, showToast],
  );

  const deleteFish = useCallback(
    (id: string) => {
      if (!user) return;
      const current = stateRef.current;
      const fishItem = current.fish.find((f) => f.id === id);
      if (!fishItem) return;

      const pondName =
        current.ponds.find((p) => p.id === fishItem.kolamId)?.name || "-";
      const updatedFishList = current.fish.filter((f) => f.id !== id);

      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "edit_ikan",
        judul: "Hapus data ikan",
        ikan: fLabel(fishItem),
        jumlah: fishItem.jumlah,
        detail: `Data dihapus dari ${pondName}`,
      };

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: updatedFishList,
        history: [historyItem, ...current.history],
      };

      saveState(newState);

      // Hapus juga dari marketplace publik jika ada
      removeFromMarketplace(id);

      closeSheet();
      showToast("Data ikan dihapus");
    },
    [user, saveState, closeSheet, showToast],
  );

  const toggleDisplay = useCallback(
    (id: string) => {
      if (!user) return;
      const current = stateRef.current;
      const fishItem = current.fish.find((f) => f.id === id);
      if (!fishItem) return;

      const newDisplay = !fishItem.display;
      const updatedFishList = current.fish.map((f) =>
        f.id === id ? { ...f, display: newDisplay, userId: user.uid } : f,
      );

      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "edit_ikan",
        judul: newDisplay
          ? "Ditampilkan di Marketplace"
          : "Ditarik dari Marketplace",
        ikan: fLabel(fishItem),
        detail: fLabel(fishItem),
      };

      const newState: AppState = {
        ...current,
        userId: user.uid,
        fish: updatedFishList,
        history: [historyItem, ...current.history],
      };

      saveState(newState);

      // Sinkronkan langsung ke marketplace_products publik
      syncToMarketplace({ ...fishItem, display: newDisplay }, newDisplay);

      closeSheet();
      showToast(
        newDisplay
          ? "Produk terhubung ke Marketplace"
          : "Produk ditarik dari Marketplace",
      );
    },
    [user, saveState, syncToMarketplace, closeSheet, showToast],
  );

  const addPond = useCallback(
    (name: string, lokasi: string) => {
      if (!user) return;
      const current = stateRef.current;
      const newPond: Pond = {
        id: uid(),
        userId: user.uid,
        name,
        lokasi,
      };

      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "edit_kolam",
        judul: "Tambah kolam",
        ikan: "",
        detail: `${name} ditambahkan${lokasi ? " di " + lokasi : ""}`,
      };

      const newState: AppState = {
        ...current,
        userId: user.uid,
        ponds: [...current.ponds, newPond],
        history: [historyItem, ...current.history],
      };

      saveState(newState);
      closeSheet();
      showToast("Kolam ditambahkan");
    },
    [user, saveState, closeSheet, showToast],
  );

  const editPond = useCallback(
    (id: string, name: string, lokasi: string) => {
      if (!user) return;
      const current = stateRef.current;
      const pondItem = current.ponds.find((p) => p.id === id);
      if (!pondItem) return;

      const updatedPonds = current.ponds.map((p) =>
        p.id === id ? { ...p, name, lokasi, userId: user.uid } : p,
      );
      const logs: HistoryEntry[] = [];

      if (name !== pondItem.name) {
        logs.push({
          id: uid(),
          userId: user.uid,
          ts: new Date().toISOString(),
          tipe: "edit_kolam",
          judul: "Ubah nama kolam",
          ikan: "",
          detail: `${pondItem.name} menjadi ${name}`,
        });
      }

      if (lokasi !== pondItem.lokasi) {
        logs.push({
          id: uid(),
          userId: user.uid,
          ts: new Date().toISOString(),
          tipe: "edit_kolam",
          judul: "Ubah lokasi kolam",
          ikan: "",
          detail: `${name} pindah ke ${lokasi || "(kosong)"}`,
        });
      }

      const newState: AppState = {
        ...current,
        userId: user.uid,
        ponds: updatedPonds,
        history: [...logs, ...current.history],
      };

      saveState(newState);
      closeSheet();
      showToast("Kolam diperbarui");
    },
    [user, saveState, closeSheet, showToast],
  );

  const deletePond = useCallback(
    (id: string) => {
      if (!user) return;
      const current = stateRef.current;
      const pondItem = current.ponds.find((p) => p.id === id);
      if (!pondItem) return;

      const updatedPonds = current.ponds.filter((p) => p.id !== id);
      const historyItem: HistoryEntry = {
        id: uid(),
        userId: user.uid,
        ts: new Date().toISOString(),
        tipe: "edit_kolam",
        judul: "Hapus kolam",
        ikan: "",
        detail: `${pondItem.name} dihapus`,
      };

      if (pondFilter === id) setPondFilter("all");
      if (activePondDetailId === id) setActivePondDetailId(null);

      const newState: AppState = {
        ...current,
        userId: user.uid,
        ponds: updatedPonds,
        history: [historyItem, ...current.history],
      };

      saveState(newState);
      closeSheet();
      showToast("Kolam dihapus");
    },
    [
      user,
      pondFilter,
      setPondFilter,
      activePondDetailId,
      saveState,
      closeSheet,
      showToast,
    ],
  );

  const deleteVarietyHistory = useCallback(
    (name: string) => {
      if (!user) return;
      const current = stateRef.current;
      const trimmed = name.trim().toLowerCase();
      const updatedHistory = (current.varietyHistory || []).filter(
        (v) => v.trim().toLowerCase() !== trimmed,
      );
      const newState: AppState = {
        ...current,
        userId: user.uid,
        varietyHistory: updatedHistory,
      };
      saveState(newState);
      closeSheet();
      showToast("Rekomendasi dihapus");
    },
    [user, saveState, closeSheet, showToast],
  );

  const dataValue = useMemo(
    () => ({
      state,
      isLoaded,
    }),
    [state, isLoaded],
  );

  const actionsValue = useMemo(
    () => ({
      setSearchQuery,
      setPondFilter,
      setActivePondDetailId,
      setHistoryFilter,
      setPeriodFilter,
      persistFilters,
      showToast,
      openSheet,
      closeSheet,
      clearStore,
      refresh,
      addFish,
      editFish,
      sellFish,
      moveFish,
      deleteFish,
      toggleDisplay,
      addPond,
      editPond,
      deletePond,
      deleteVarietyHistory,
      getPondName,
    }),
    [
      setSearchQuery,
      setPondFilter,
      setActivePondDetailId,
      setHistoryFilter,
      setPeriodFilter,
      persistFilters,
      showToast,
      openSheet,
      closeSheet,
      clearStore,
      refresh,
      addFish,
      editFish,
      sellFish,
      moveFish,
      deleteFish,
      toggleDisplay,
      addPond,
      editPond,
      deletePond,
      deleteVarietyHistory,
      getPondName,
    ],
  );

  const uiValue = useMemo(
    () => ({
      searchQuery,
      pondFilter,
      activePondDetailId,
      historyFilter,
      periodFilter,
      filtersHydrated,
      toastMessage,
      activeSheet,
    }),
    [
      searchQuery,
      pondFilter,
      activePondDetailId,
      historyFilter,
      periodFilter,
      filtersHydrated,
      toastMessage,
      activeSheet,
    ],
  );

  return (
    <StoreDataContext.Provider value={dataValue}>
      <StoreActionsContext.Provider value={actionsValue}>
        <StoreUIContext.Provider value={uiValue}>
          {children}
        </StoreUIContext.Provider>
      </StoreActionsContext.Provider>
    </StoreDataContext.Provider>
  );
};

export const useStoreData = () => {
  const ctx = useContext(StoreDataContext);
  if (!ctx) throw new Error("useStoreData must be used within a StoreProvider");
  return ctx;
};

export const useStoreActions = () => {
  const ctx = useContext(StoreActionsContext);
  if (!ctx) throw new Error("useStoreActions must be used within a StoreProvider");
  return ctx;
};

export const useStoreUI = () => {
  const ctx = useContext(StoreUIContext);
  if (!ctx) throw new Error("useStoreUI must be used within a StoreProvider");
  return ctx;
};

export const useStore = (): StoreContextType => {
  const data = useStoreData();
  const actions = useStoreActions();
  const ui = useStoreUI();
  return useMemo(
    () => ({
      ...data,
      ...actions,
      ...ui,
    }),
    [data, actions, ui],
  );
};
