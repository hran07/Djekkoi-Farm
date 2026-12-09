import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  SectionList,
  TouchableOpacity,
  RefreshControl,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { FontNames } from '@/constants/theme';
import { useStore } from '@/context/StoreContext';
import { Chip } from '@/components/Chip';
import { HistoryItem } from '@/components/HistoryItem';
import { EmptyState } from '@/components/EmptyState';
import { fdate } from '@/lib/format';
import { HistoryEntry } from '@/lib/types';

const FILTER_OPTIONS: [string, string][] = [
  ['all', 'Semua'],
  ['masuk', 'Masuk'],
  ['keluar', 'Keluar'],
  ['edit', 'Perubahan'],
];

interface HistorySection {
  title: string;
  data: HistoryEntry[];
}

const MemoHistoryRow = memo(({ item }: { item: HistoryEntry }) => (
  <HistoryItem item={item} />
));
MemoHistoryRow.displayName = 'MemoHistoryRow';

export default function RiwayatScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, historyFilter, setHistoryFilter, refresh } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const mountStartRef = useRef(__DEV__ ? Date.now() : 0);
  const hasLoggedRef = useRef(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const filteredHistory = useMemo(
    () =>
      state.history.filter((h) => {
        if (historyFilter === 'all') return true;
        if (historyFilter === 'masuk') return h.tipe === 'masuk';
        if (historyFilter === 'keluar') {
          return h.tipe === 'keluar' && h.tujuan === 'terjual';
        }
        if (historyFilter === 'edit') {
          return (
            h.tipe === 'edit_ikan' ||
            h.tipe === 'edit_kolam' ||
            (h.tipe === 'keluar' && h.tujuan === 'pindah')
          );
        }
        return true;
      }),
    [state.history, historyFilter]
  );

  const sections = useMemo<HistorySection[]>(() => {
    const groupedEntries: HistorySection[] = [];
    let currentDate = '';
    let currentGroup: HistoryEntry[] = [];

    filteredHistory.forEach((h) => {
      const dateStr = fdate(h.ts);
      if (dateStr !== currentDate) {
        if (currentGroup.length > 0) {
          groupedEntries.push({ title: currentDate, data: currentGroup });
        }
        currentDate = dateStr;
        currentGroup = [h];
      } else {
        currentGroup.push(h);
      }
    });

    if (currentGroup.length > 0) {
      groupedEntries.push({ title: currentDate, data: currentGroup });
    }

    return groupedEntries;
  }, [filteredHistory]);

  useEffect(() => {
    if (__DEV__ && !hasLoggedRef.current) {
      hasLoggedRef.current = true;
      console.log(
        `[PerfMeasure] Riwayat initialRenderMs=${Date.now() - mountStartRef.current} items=${filteredHistory.length} sections=${sections.length}`
      );
    }
  }, [filteredHistory.length, sections.length]);

  const keyExtractor = useCallback((item: HistoryEntry) => item.id, []);

  const renderItem = useCallback(
    ({ item }: { item: HistoryEntry }) => <MemoHistoryRow item={item} />,
    []
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: HistorySection }) => (
      <Text style={[styles.dayTitle, { color: theme.muted }]}>
        {section.title}
      </Text>
    ),
    [theme.muted]
  );

  const listHeader = useMemo(
    () => (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsRow}
        contentContainerStyle={styles.chipsContent}
      >
        {FILTER_OPTIONS.map(([key, label]) => (
          <Chip
            key={key}
            label={label}
            active={historyFilter === key}
            onPress={() => setHistoryFilter(key)}
          />
        ))}
      </ScrollView>
    ),
    [historyFilter, setHistoryFilter]
  );

  const listEmpty = useMemo(
    () => (
      <EmptyState
        title="Belum ada catatan"
        description="Riwayat terisi otomatis saat kamu mengubah data."
      />
    ),
    []
  );

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.bg,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {/* Header */}
      <View
        style={[
          styles.header,
          { backgroundColor: theme.surface, borderBottomColor: theme.line },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.backBtn,
            { backgroundColor: theme.surface2, borderColor: theme.line },
          ]}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Kembali"
        >
          <Svg
            width={20}
            height={20}
            viewBox="0 0 24 24"
            fill="none"
            stroke={theme.ink}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <Path d="M15 18l-6-6 6-6" />
          </Svg>
        </TouchableOpacity>

        <View style={styles.headerTitleBox}>
          <Text style={[styles.headerTitle, { color: theme.ink }]}>Riwayat</Text>
          <Text style={[styles.headerSubtitle, { color: theme.muted }]}>
            Catatan ikan masuk, keluar, dan perubahan data
          </Text>
        </View>
      </View>

      <SectionList
        style={styles.flexOne}
        sections={sections}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 32 + Math.max(insets.bottom, 12) },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.accent}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 18,
  },
  headerSubtitle: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12.5,
    marginTop: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  chipsRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  chipsContent: {
    paddingRight: 8,
  },
  dayTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 13.5,
    marginTop: 10,
    marginBottom: 6,
  },
});
