import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  FlatList,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { FontNames } from '@/constants/theme';
import { useStore } from '@/context/StoreContext';
import { FishCard } from '@/components/FishCard';
import { PondCard } from '@/components/PondCard';
import { EmptyState } from '@/components/EmptyState';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { sum } from '@/lib/format';
import { RenderProbe } from '@/lib/renderProfiler';

type SubTab = 'display' | 'kolam' | 'ikan';

// ──────────────────────────────────────────────
// Sub-komponen: Konten "Display"
// Menampilkan ikan yang di-toggle display=true
// ──────────────────────────────────────────────
function DisplayContent() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, refresh } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const displayFish = state.fish.filter((f) => f.display === true);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={displayFish}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
        ListEmptyComponent={
          <EmptyState
            title="Belum ada ikan yang ditampilkan"
            description="Buka detail ikan dan aktifkan 'Tampilkan di Display' untuk menampilkannya di sini."
          />
        }
        renderItem={({ item }) => <FishCard fish={item} />}
      />
    </View>
  );
}

// ──────────────────────────────────────────────
// Sub-komponen: Konten "Kolam Saya"
// ──────────────────────────────────────────────
function KolamContent() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, activePondDetailId, setActivePondDetailId, openSheet, refresh } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const selectedPond = state.ponds.find((p) => p.id === activePondDetailId);

  if (selectedPond) {
    const pondFishList = state.fish.filter((f) => f.kolamId === selectedPond.id);
    const totalEkor = sum(pondFishList, (f) => f.jumlah);

    return (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
      >
        <Button
          variant="ghost"
          size="sm"
          style={styles.backBtn}
          onPress={() => setActivePondDetailId(null)}
        >
          ← Semua kolam
        </Button>

        <Text style={[styles.sectionTitle, { color: theme.ink }]}>
          {selectedPond.name}
        </Text>
        <Text style={[styles.sectionSub, { color: theme.muted }]}>
          {selectedPond.lokasi || 'Lokasi belum diisi'}. Berisi {totalEkor} ekor
          dari {pondFishList.length} kelompok.
        </Text>

        <View style={styles.actionRow}>
          <Button
            variant="default"
            style={styles.actionBtn}
            onPress={() => openSheet('editPond', selectedPond)}
          >
            Edit kolam
          </Button>
          <Button
            variant="pri"
            style={styles.actionBtn}
            onPress={() => openSheet('addFish', { pondId: selectedPond.id })}
          >
            Tambah ikan
          </Button>
          <Button
            variant="ghost"
            style={styles.actionBtn}
            onPress={() => openSheet('deletePond', selectedPond)}
          >
            Hapus
          </Button>
        </View>

        {pondFishList.length > 0 ? (
          <View style={styles.list}>
            {pondFishList.map((f) => (
              <FishCard key={f.id} fish={f} />
            ))}
          </View>
        ) : (
          <EmptyState
            title="Kolam ini kosong"
            description="Tambah ikan baru atau pindahkan dari kolam lain."
          />
        )}
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
      >
        {state.ponds.length > 0 ? (
          <View style={styles.list}>
            {state.ponds.map((p) => (
              <PondCard
                key={p.id}
                pond={p}
                onPress={() => setActivePondDetailId(p.id)}
              />
            ))}
          </View>
        ) : (
          <EmptyState
            title="Belum ada kolam"
            description="Tambah kolam pertama kamu."
          />
        )}
      </ScrollView>

      <TouchableOpacity
        style={[
          styles.fab,
          { backgroundColor: theme.accent, bottom: 72 + Math.max(insets.bottom, 12) },
        ]}
        onPress={() => openSheet('addPond')}
        accessibilityRole="button"
        accessibilityLabel="Tambah kolam"
      >
        <Text style={[styles.fabPlus, { color: theme.onAccent }]}>+</Text>
        <Text style={[styles.fabText, { color: theme.onAccent }]}>Tambah kolam</Text>
      </TouchableOpacity>
    </View>
  );
}

// ──────────────────────────────────────────────
// Sub-komponen: Konten "Ikan Saya"
// ──────────────────────────────────────────────
function IkanContent() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const {
    state,
    searchQuery,
    setSearchQuery,
    pondFilter,
    setPondFilter,
    openSheet,
    refresh,
  } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const q = searchQuery.toLowerCase().trim();
  const filteredFish = state.fish.filter((f) => {
    const matchesPond = pondFilter === 'all' || f.kolamId === pondFilter;
    const matchesQuery =
      !q ||
      `${f.varietas} ${f.asal} ${f.catatan} ${f.grade}`.toLowerCase().includes(q);
    return matchesPond && matchesQuery;
  });

  const isTotalEmpty = state.fish.length === 0;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
      >
        <View
          style={[
            styles.searchWrap,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
            stroke={theme.muted} strokeWidth={2} strokeLinecap="round">
            <Path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </Svg>
          <TextInput
            style={[styles.searchInput, { color: theme.ink }]}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cari jenis, asal, atau catatan"
            placeholderTextColor={theme.muted}
          />
          {Boolean(searchQuery) && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={10}>
              <Text style={{ color: theme.muted, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
          <Chip label="Semua kolam" active={pondFilter === 'all'} onPress={() => setPondFilter('all')} />
          {state.ponds.map((p) => (
            <Chip key={p.id} label={p.name} active={pondFilter === p.id} onPress={() => setPondFilter(p.id)} />
          ))}
        </ScrollView>

        {filteredFish.length > 0 ? (
          <View style={styles.list}>
            {filteredFish.map((f) => <FishCard key={f.id} fish={f} />)}
          </View>
        ) : isTotalEmpty ? (
          <EmptyState title="Belum ada ikan" description="Tambah kolam dulu, lalu tambah ikan pertama kamu." />
        ) : (
          <EmptyState title="Tidak ada ikan yang cocok" description="Tambah ikan baru atau ubah filter." />
        )}
      </ScrollView>

      <TouchableOpacity
        style={[
          styles.fab,
          { backgroundColor: theme.accent, bottom: 72 + Math.max(insets.bottom, 12) },
        ]}
        onPress={() => openSheet('addFish')}
        accessibilityRole="button"
        accessibilityLabel="Tambah ikan"
      >
        <Text style={[styles.fabPlus, { color: theme.onAccent }]}>+</Text>
        <Text style={[styles.fabText, { color: theme.onAccent }]}>Tambah ikan</Text>
      </TouchableOpacity>
    </View>
  );
}

// ──────────────────────────────────────────────
// Main: Halaman Stock
// ──────────────────────────────────────────────
const SUB_TABS: { key: SubTab; label: string }[] = [
  { key: 'display', label: 'Display' },
  { key: 'kolam', label: 'Kolam Saya' },
  { key: 'ikan', label: 'Ikan Saya' },
];

export default function StockScreen() {
  const theme = useTheme();
  const [activeTab, setActiveTab] = useState<SubTab>('display');

  return (
    <RenderProbe id="StockScreen">
      <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* ── Page Header & Sub-navbar ─── */}
      <View style={[styles.pageHeader, { borderBottomColor: theme.line }]}>
        <Text style={[styles.pageTitle, { color: theme.ink }]}>Stock</Text>

        {/* 3-Tab Pill Navbar */}
        <View style={[styles.tabWrap, { backgroundColor: theme.surface2 }]}>
          {SUB_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key)}
                style={[
                  styles.tabBtn,
                  isActive && {
                    backgroundColor: theme.accent,
                    shadowColor: theme.accent,
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.3,
                    shadowRadius: 6,
                    elevation: 3,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: isActive ? theme.onAccent : theme.muted },
                  ]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ── Content ─── */}
      <View style={{ flex: 1 }}>
        {activeTab === 'display' && <DisplayContent />}
        {activeTab === 'kolam' && <KolamContent />}
        {activeTab === 'ikan' && <IkanContent />}
      </View>
    </View>
    </RenderProbe>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pageHeader: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  pageTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 26,
    lineHeight: 30,
  },
  tabWrap: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontFamily: FontNames.sansSemiBold,
    fontSize: 13,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  sectionTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 22,
    lineHeight: 28,
    marginBottom: 4,
  },
  sectionSub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 14,
    marginBottom: 14,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  actionBtn: { flex: 1 },
  backBtn: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  list: { gap: 4 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
    gap: 10,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: FontNames.sansMedium,
    fontSize: 14.5,
  },
  chipsRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  fab: {
    position: 'absolute',
    right: 16,
    zIndex: 25,
    borderRadius: 16,
    paddingHorizontal: 20,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#0a1e3c',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 8,
  },
  fabPlus: {
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '700',
  },
  fabText: {
    fontFamily: FontNames.sansBold,
    fontSize: 14.5,
  },
});
