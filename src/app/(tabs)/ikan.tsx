import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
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
import { pageHeading, readingColumn, FontNames } from '@/constants/theme';
import type { Fish } from '@/lib/types';
import { useStoreActions, useStoreData, useStoreUI } from '@/context/StoreContext';
import { Chip } from '@/components/Chip';
import { FishCard } from '@/components/FishCard';
import { EmptyState } from '@/components/EmptyState';

function FishSeparator() {
  return <View style={styles.separator} />;
}

export default function IkanScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state } = useStoreData();
  const { searchQuery, pondFilter } = useStoreUI();
  const { setSearchQuery, setPondFilter, openSheet, refresh } = useStoreActions();
  const deferredSearch = useDeferredValue(searchQuery);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const filteredFish = useMemo(() => {
    const q = deferredSearch.toLowerCase().trim();
    return state.fish.filter((f) => {
      const matchesPond = pondFilter === 'all' || f.kolamId === pondFilter;
      const matchesQuery =
        !q ||
        `${f.varietas} ${f.asal} ${f.catatan} ${f.grade}`
          .toLowerCase()
          .includes(q);
      return matchesPond && matchesQuery;
    });
  }, [state.fish, pondFilter, deferredSearch]);

  const isTotalEmpty = state.fish.length === 0;
  const keyExtractor = useCallback((item: Fish) => item.id, []);
  const renderItem = useCallback(({ item }: { item: Fish }) => <FishCard fish={item} />, []);
  const listHeader = useMemo(() => (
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
  ), [theme.ink, theme.muted, theme.surface, theme.line, searchQuery, setSearchQuery, pondFilter, setPondFilter, state.ponds]);

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <FlatList
        data={filteredFish}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={FishSeparator}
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
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    ...readingColumn,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  title: {
    ...pageHeading,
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
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    gap: 10,
    marginBottom: 12,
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
  separator: {
    height: 4,
  },
  fab: {
    position: 'absolute',
    right: 16,
    zIndex: 25,
    borderRadius: 26,
    paddingHorizontal: 18,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#083E49',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 4,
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
