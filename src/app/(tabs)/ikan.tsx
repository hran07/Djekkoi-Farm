import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  FlatList,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { FontNames } from '@/constants/theme';
import { useStoreData, useStoreActions, useStoreUI } from '@/context/StoreContext';
import { Chip } from '@/components/Chip';
import { FishCard } from '@/components/FishCard';
import { EmptyState } from '@/components/EmptyState';
import { RenderProbe } from '@/lib/renderProfiler';
import { getStressMultiplier, subscribePerf } from '@/lib/perfMonitor';
import { Fish } from '@/lib/types';

export default function IkanScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state } = useStoreData();
  const { setPondFilter, openSheet, refresh } = useStoreActions();
  const { pondFilter } = useStoreUI();
  const [localSearch, setLocalSearch] = useState('');
  const deferredSearch = useDeferredValue(localSearch);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [stress, setStress] = useState(() => (__DEV__ ? getStressMultiplier() : 1));

  useEffect(() => {
    if (!__DEV__) return;
    return subscribePerf(() => {
      setStress(getStressMultiplier());
    });
  }, []);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const filteredFish = useMemo(() => {
    const q = deferredSearch.toLowerCase().trim();
    const base = state.fish.filter((f) => {
      const matchesPond = pondFilter === 'all' || f.kolamId === pondFilter;
      const matchesQuery =
        !q ||
        `${f.varietas} ${f.asal} ${f.catatan} ${f.grade}`
          .toLowerCase()
          .includes(q);
      return matchesPond && matchesQuery;
    });
    if (!__DEV__ || stress <= 1 || base.length === 0) return base;
    const expanded: Fish[] = [];
    for (let i = 0; i < stress; i++) {
      for (const item of base) {
        expanded.push(i === 0 ? item : { ...item, id: `${item.id}__stress_${i}` });
      }
    }
    return expanded;
  }, [state.fish, pondFilter, deferredSearch, stress]);

  const isTotalEmpty = state.fish.length === 0;

  const keyExtractor = useCallback((item: Fish) => item.id, []);
  const renderItem = useCallback(({ item }: { item: Fish }) => <FishCard fish={item} />, []);

  const listHeader = useMemo(
    () => (
      <View>
        <Text style={[styles.title, { color: theme.ink }]}>Data ikan</Text>
        <Text style={[styles.sub, { color: theme.muted }]}>
          Semua ikan yang ada di kolam kamu.
        </Text>

        {/* Search Input */}
        <View
          style={[
            styles.searchWrap,
            { backgroundColor: theme.surface, borderColor: theme.line },
          ]}
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={theme.muted} strokeWidth={2} strokeLinecap="round">
            <Path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </Svg>
          <TextInput
            style={[styles.searchInput, { color: theme.ink }]}
            value={localSearch}
            onChangeText={setLocalSearch}
            placeholder="Cari jenis, asal, atau catatan"
            placeholderTextColor={theme.muted}
          />
          {Boolean(localSearch) && (
            <TouchableOpacity onPress={() => setLocalSearch('')} hitSlop={10}>
              <Text style={{ color: theme.muted, fontSize: 16 }}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Pond Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
          <Chip
            label="Semua kolam"
            active={pondFilter === 'all'}
            onPress={() => setPondFilter('all')}
          />
          {state.ponds.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              active={pondFilter === p.id}
              onPress={() => setPondFilter(p.id)}
            />
          ))}
        </ScrollView>
      </View>
    ),
    [theme.ink, theme.muted, theme.surface, theme.line, localSearch, pondFilter, setPondFilter, state.ponds],
  );

  return (
    <RenderProbe id="IkanScreen">
      <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <FlatList
        data={filteredFish}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          isTotalEmpty ? (
            <EmptyState
              title="Belum ada ikan"
              description="Tambah kolam dulu, lalu tambah ikan pertama kamu."
            />
          ) : (
            <EmptyState
              title="Tidak ada ikan yang cocok"
              description="Tambah ikan baru atau ubah filter."
            />
          )
        }
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 110 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
      />

      {/* FAB Button */}
      <TouchableOpacity
        style={[
          styles.fab,
          {
            backgroundColor: theme.accent,
            bottom: 72 + Math.max(insets.bottom, 12),
          },
        ]}
        onPress={() => openSheet('addFish')}
        accessibilityRole="button"
        accessibilityLabel="Tambah ikan"
      >
        <Text style={[styles.fabPlus, { color: theme.onAccent }]}>+</Text>
        <Text style={[styles.fabText, { color: theme.onAccent }]}>Tambah ikan</Text>
      </TouchableOpacity>
    </View>
    </RenderProbe>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  title: {
    fontFamily: FontNames.sansBold,
    fontSize: 26,
    lineHeight: 30,
    marginTop: 6,
    marginBottom: 4,
  },
  sub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 14,
    marginBottom: 14,
  },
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
  list: {
    gap: 4,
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
