import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';
import { pageHeading, readingColumn, FontNames, LOW } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useStoreData, useStoreActions, useStoreUI } from '@/context/StoreContext';
import { PondHero } from '@/components/PondHero';
import { Chip } from '@/components/Chip';
import { EmptyState } from '@/components/EmptyState';
import { fdate, rp, sum } from '@/lib/format';

export default function DashboardScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { state } = useStoreData();
  const { setPeriodFilter, getPondName, refresh } = useStoreActions();
  const { periodFilter } = useStoreUI();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setNowMs(Date.now());
    setIsRefreshing(false);
  }, [refresh]);

  const DAY_MS = 86400000;

  const {
    masukCount,
    keluarCount,
    soldCount,
    movedCount,
    omzet,
    laba,
    soldList,
  } = useMemo(() => {
    const inPeriod = (ts: string) => {
      if (periodFilter === 0) return true;
      const diff = nowMs - new Date(ts).getTime();
      return diff <= periodFilter * DAY_MS;
    };

    const periodHistory = state.history.filter((h) => inPeriod(h.ts));
    const masuk = sum(
      periodHistory.filter((h) => h.tipe === 'masuk'),
      (h) => h.jumlah || 0
    );

    const keluarList = periodHistory.filter((h) => h.tipe === 'keluar');
    const soldList = keluarList.filter((h) => h.tujuan === 'terjual');
    const keluar = sum(keluarList, (h) => h.jumlah || 0);
    const sold = sum(soldList, (h) => h.jumlah || 0);
    const moved = keluar - sold;

    const totalOmzet = sum(soldList, (h) => (h.sale?.harga || 0) * (h.jumlah || 0));
    const totalLaba = sum(
      soldList,
      (h) => ((h.sale?.harga || 0) - (h.sale?.beli || 0)) * (h.jumlah || 0)
    );

    return {
      masukCount: masuk,
      keluarCount: keluar,
      soldCount: sold,
      movedCount: moved,
      omzet: totalOmzet,
      laba: totalLaba,
      soldList,
    };
  }, [state.history, periodFilter, nowMs]);

  const { totalFish, totalStockValue, uniqueVarieties, occupiedPondsCount } = useMemo(() => {
    return {
      totalFish: sum(state.fish, (f) => f.jumlah),
      totalStockValue: sum(state.fish, (f) => f.jumlah * f.hargaJual),
      uniqueVarieties: new Set(state.fish.map((f) => f.varietas)).size,
      occupiedPondsCount: state.ponds.filter((p) =>
        state.fish.some((f) => f.kolamId === p.id)
      ).length,
    };
  }, [state.fish, state.ponds]);

  const periodLabelMap: Record<number, string> = {
    1: 'hari ini',
    7: '7 hari terakhir',
    30: '30 hari terakhir',
    0: 'seluruh waktu',
  };
  const periodLabel = periodLabelMap[periodFilter] || '30 hari terakhir';

  // Stock alerts
  const alerts: { type: 'warn' | 'bad' | 'ok'; text: string }[] = [];

  const byVariety: Record<string, number> = {};
  state.fish.forEach((f) => {
    byVariety[f.varietas] = (byVariety[f.varietas] || 0) + f.jumlah;
  });

  Object.keys(byVariety).forEach((v) => {
    if (byVariety[v] <= LOW) {
      alerts.push({
        type: 'warn',
        text: `Stok ${v} menipis, tersisa ${byVariety[v]} ekor.`,
      });
    }
  });

  state.fish.forEach((f) => {
    const pondName = getPondName(f.kolamId);
    if (f.kondisi === 'Sakit') {
      alerts.push({
        type: 'bad',
        text: `${f.jumlah} ekor ${f.varietas} berstatus sakit di ${pondName}.`,
      });
    } else if (f.kondisi === 'Karantina') {
      alerts.push({
        type: 'warn',
        text: `${f.jumlah} ekor ${f.varietas} masih karantina di ${pondName}.`,
      });
    }
  });

  state.ponds.forEach((p) => {
    const hasFishInPond = state.fish.some((f) => f.kolamId === p.id);
    if (!hasFishInPond) {
      alerts.push({
        type: 'warn',
        text: `${p.name} sedang kosong.`,
      });
    }
  });

  // Recent 5 sales
  const recentSales = state.history.filter((h) => h.tujuan === 'terjual').slice(0, 5);

  // Pond fish distribution max for bar chart
  const maxPondFishCount = Math.max(
    1,
    ...state.ponds.map((p) =>
      sum(
        state.fish.filter((f) => f.kolamId === p.id),
        (f) => f.jumlah
      )
    )
  );

  return (
      <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 130 + Math.max(insets.bottom, 12) },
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
      {/* Sapaan User (Global State dari AuthContext) */}
      <View style={styles.greetingBox}>
        <Text style={[styles.greetingText, { color: theme.ink }]} numberOfLines={1}>
          Halo, {profile?.name || 'Peternak'}
        </Text>
        <Text style={[styles.greetingSub, { color: theme.muted }]}>
          Ringkasan kolam dan stok koi
        </Text>
      </View>

      {/* Hero Banner */}
      <PondHero
        totalFish={totalFish}
        totalVarieties={uniqueVarieties}
        totalPonds={state.ponds.length}
        totalStockValue={totalStockValue}
      />

      {/* Period Selector Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
        {[
          [1, 'Hari ini'],
          [7, '7 hari'],
          [30, '30 hari'],
          [0, 'Semua'],
        ].map(([val, label]) => (
          <Chip
            key={val}
            label={label as string}
            active={periodFilter === val}
            onPress={() => setPeriodFilter(val as number)}
          />
        ))}
      </ScrollView>

      <View style={[styles.summary, { backgroundColor: theme.surface, borderColor: theme.line }]}>
        <View style={styles.flow}>
          <View style={styles.metric}>
            <Text style={[styles.caption, { color: theme.muted }]}>Ikan masuk</Text>
            <Text style={[styles.count, { color: theme.accent }]}>{masukCount}</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <View style={styles.metric}>
            <Text style={[styles.caption, { color: theme.muted }]}>Ikan keluar</Text>
            <Text style={[styles.count, { color: theme.ink }]}>{keluarCount}</Text>
            <Text style={[styles.caption, { color: theme.muted }]}>{soldCount} terjual, {movedCount} pindah</Text>
          </View>
        </View>
        <View style={[styles.revenue, { borderTopColor: theme.line }]}>
          <Text style={[styles.caption, { color: theme.muted }]}>Penjualan {periodLabel}</Text>
          <Text style={[styles.amount, { color: theme.accent }]}>{rp(omzet)}</Text>
        </View>
        <Text style={[styles.caption, { color: theme.muted }]}>
          {soldList.length} transaksi, {soldCount} ekor terjual
        </Text>
        <View style={styles.profit}>
          <Text style={[styles.caption, { color: theme.muted }]}>Est. laba kotor dari harga beli</Text>
          <Text style={[styles.value, { color: theme.ink }]}>{rp(laba)}</Text>
        </View>
      </View>

      {/* Stock Information Section */}
      <View style={styles.secTitleRow}>
        <Text style={[styles.secTitle, { color: theme.ink }]}>Informasi stok</Text>
        <View style={[styles.secBadge, { backgroundColor: theme.goldSoft }]}>
          <Text style={[styles.secBadgeText, { color: theme.gold }]}>{alerts.length} peringatan</Text>
        </View>
      </View>
      <View style={styles.alertsContainer}>
        {alerts.length > 0 ? (
          alerts.map((a, i) => (
            <View
              key={i}
              style={[
                styles.alertCard,
                a.type === 'bad'
                  ? { backgroundColor: theme.badSoft, borderLeftColor: theme.bad }
                  : a.type === 'warn'
                  ? { backgroundColor: theme.goldSoft, borderLeftColor: theme.gold }
                  : { backgroundColor: theme.okSoft, borderLeftColor: theme.ok },
              ]}
            >
              <Text style={[styles.alertText, { color: theme.ink }]}>{a.text}</Text>
            </View>
          ))
        ) : (
          <View style={[styles.alertCard, { backgroundColor: theme.okSoft, borderLeftColor: theme.ok }]}>
            <Text style={[styles.alertText, { color: theme.ink }]}>Semua stok aman.</Text>
          </View>
        )}
      </View>

      {/* Recent Transactions Summary */}
      <View style={styles.secTitleRow}>
        <Text style={[styles.secTitle, { color: theme.ink }]}>Ringkasan transaksi</Text>
        <Text style={[styles.secSubtitle, { color: theme.muted }]}>5 terbaru</Text>
      </View>
      {recentSales.length > 0 ? (
        <View style={[styles.trxBox, { backgroundColor: theme.surface, borderColor: theme.line }]}>
          {recentSales.map((h, idx) => (
            <View
              key={h.id}
              style={[
                styles.trxItem,
                {
                  borderBottomColor: theme.line,
                  borderBottomWidth: idx === recentSales.length - 1 ? 0 : 1,
                },
              ]}
            >
              <View style={styles.trxLeft}>
                <Text style={[styles.trxBuyer, { color: theme.ink }]}>
                  {h.sale?.pembeli || 'Tanpa nama'}
                </Text>
                <Text style={[styles.trxSub, { color: theme.muted }]}>
                  {h.jumlah} ekor {h.ikan}
                </Text>
                <Text style={[styles.trxSub, { color: theme.muted }]}>
                  {fdate(h.ts)}, {h.sale?.metode}
                </Text>
              </View>
              <Text style={[styles.trxPrice, { color: theme.accent }]}>
                {rp((h.sale?.harga || 0) * (h.jumlah || 1))}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <EmptyState
          title="Belum ada penjualan"
          description="Penjualan yang kamu catat akan muncul di sini."
        />
      )}

      {/* Pond Distribution Bar Chart */}
      <View style={styles.secTitleRow}>
        <Text style={[styles.secTitle, { color: theme.ink }]}>Sebaran per kolam</Text>
        <Text style={[styles.secSubtitle, { color: theme.muted }]}>{occupiedPondsCount} dari {state.ponds.length} terisi</Text>
      </View>
      <View style={styles.barsContainer}>
        {state.ponds.map((p) => {
          const count = sum(
            state.fish.filter((f) => f.kolamId === p.id),
            (f) => f.jumlah
          );
          const percent = Math.round((count / maxPondFishCount) * 100);

          return (
            <View key={p.id} style={styles.barRow}>
              <Text style={[styles.barName, { color: theme.ink }]} numberOfLines={1}>
                {p.name}
              </Text>
              <View style={[styles.barTrack, { backgroundColor: theme.surface2 }]}>
                <View
                  style={[
                    styles.barFill,
                    { backgroundColor: theme.accent, width: `${percent}%` },
                  ]}
                />
              </View>
              <Text style={[styles.barCount, { color: theme.ink }]}>{count}</Text>
            </View>
          );
        })}
      </View>
    </ScrollView>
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
  greetingBox: {
    marginBottom: 12,
  },
  greetingText: {
    ...pageHeading,
  },
  greetingSub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13,
    marginTop: 2,
  },
  chipsRow: {
    flexDirection: 'row',
    marginBottom: 14,
  },
  summary: { padding: 18, borderWidth: 1, borderRadius: 16 },
  flow: { flexDirection: 'row', gap: 16, paddingBottom: 16 },
  metric: { flex: 1, gap: 3 },
  divider: { width: 1 },
  count: { fontFamily: FontNames.sansBold, fontSize: 30, letterSpacing: -1 },
  caption: { fontFamily: FontNames.sansMedium, fontSize: 13, lineHeight: 19 },
  revenue: {
    borderTopWidth: 1,
    paddingTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  amount: { fontFamily: FontNames.sansBold, fontSize: 22, letterSpacing: -0.5 },
  profit: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  value: { fontFamily: FontNames.sansBold, fontSize: 15 },
  secTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 22,
    marginBottom: 10,
  },
  secTitle: {
    flexShrink: 1,
    fontFamily: FontNames.sansBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  secSubtitle: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12.5,
  },
  secBadge: {
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  secBadgeText: {
    fontFamily: FontNames.sansSemiBold,
    fontSize: 11.5,
  },
  alertsContainer: {
    gap: 8,
  },
  alertCard: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderLeftWidth: 3,
  },
  alertText: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13.5,
    flex: 1,
    lineHeight: 20,
  },
  trxBox: {
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  trxItem: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  trxLeft: {
    flex: 1,
  },
  trxBuyer: {
    fontFamily: FontNames.sansBold,
    fontSize: 14.5,
    letterSpacing: 0.1,
  },
  trxSub: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12.5,
    marginTop: 2,
  },
  trxPrice: {
    maxWidth: '53%',
    textAlign: 'right',
    fontFamily: FontNames.sansBold,
    fontSize: 15.5,
  },
  barsContainer: {
    gap: 10,
    marginVertical: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  barName: {
    width: 110,
    fontFamily: FontNames.sansMedium,
    fontSize: 13,
  },
  barTrack: {
    flex: 1,
    height: 10,
    borderRadius: 99,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 99,
  },
  barCount: {
    width: 34,
    fontFamily: FontNames.sansBold,
    fontSize: 13,
    textAlign: 'right',
  },
});
