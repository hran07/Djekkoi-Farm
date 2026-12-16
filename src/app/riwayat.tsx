import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { readingColumn, FontNames } from '@/constants/theme';
import { useStore } from '@/context/StoreContext';
import { Chip } from '@/components/Chip';
import { HistoryItem } from '@/components/HistoryItem';
import { EmptyState } from '@/components/EmptyState';
import { fdate } from '@/lib/format';
import { HistoryEntry } from '@/lib/types';

export default function RiwayatScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, historyFilter, setHistoryFilter, refresh } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const filteredHistory = state.history.filter((h) => {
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
  });

  const groupedEntries: { dateStr: string; items: HistoryEntry[] }[] = [];
  let currentDate = '';
  let currentGroup: HistoryEntry[] = [];

  filteredHistory.forEach((h) => {
    const dateStr = fdate(h.ts);
    if (dateStr !== currentDate) {
      if (currentGroup.length > 0) {
        groupedEntries.push({ dateStr: currentDate, items: currentGroup });
      }
      currentDate = dateStr;
      currentGroup = [h];
    } else {
      currentGroup.push(h);
    }
  });

  if (currentGroup.length > 0) {
    groupedEntries.push({ dateStr: currentDate, items: currentGroup });
  }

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

      <ScrollView
        style={styles.flexOne}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 32 + Math.max(insets.bottom, 12) },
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
        {/* Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsRow}
          contentContainerStyle={styles.chipsContent}
        >
          {[
            ['all', 'Semua'],
            ['masuk', 'Masuk'],
            ['keluar', 'Keluar'],
            ['edit', 'Perubahan'],
          ].map(([key, label]) => (
            <Chip
              key={key}
              label={label}
              active={historyFilter === key}
              onPress={() => setHistoryFilter(key)}
            />
          ))}
        </ScrollView>

        {/* Grouped History List / Empty State */}
        {groupedEntries.length > 0 ? (
          groupedEntries.map((group) => (
            <View key={group.dateStr} style={styles.groupContainer}>
              <Text style={[styles.dayTitle, { color: theme.ink }]}>
                {group.dateStr}
              </Text>
              {group.items.map((item) => (
                <HistoryItem key={item.id} item={item} />
              ))}
            </View>
          ))
        ) : (
          <EmptyState
            title="Belum ada catatan"
            description="Riwayat terisi otomatis saat kamu mengubah data."
          />
        )}
      </ScrollView>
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
    ...readingColumn,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleBox: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: FontNames.serifExtraBold,
    fontSize: 21,
    lineHeight: 29,
  },
  headerSubtitle: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12.5,
    marginTop: 1,
  },
  content: {
    ...readingColumn,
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
  groupContainer: {
    marginBottom: 12,
  },
  dayTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 16,
    marginTop: 14,
    marginBottom: 8,
  },
});
