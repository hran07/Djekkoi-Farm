import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, SectionList, RefreshControl, Platform } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';
import { FontNames } from '@/constants/theme';
import { useStore } from '@/context/StoreContext';
import { SaleCard } from '@/components/SaleCard';
import { Button } from '@/components/Button';
import { Badge, BadgeType } from '@/components/Badge';
import { KoiArt } from '@/components/KoiArt';
import { EmptyState } from '@/components/EmptyState';
import { Fish } from '@/lib/types';

function getConditionBadgeType(kondisi: string): BadgeType {
  if (kondisi === 'Sehat') return 'ok';
  if (kondisi === 'Sakit') return 'bad';
  return 'warn';
}

type PenjualanListItem =
  | { kind: 'sale'; fish: Fish }
  | { kind: 'emptyDisplay'; id: string }
  | { kind: 'hidden'; fish: Fish };

interface PenjualanSection {
  key: 'display' | 'hidden';
  title?: string;
  data: PenjualanListItem[];
}

const MemoSaleRow = memo(({ fish }: { fish: Fish }) => <SaleCard fish={fish} />);
MemoSaleRow.displayName = 'MemoSaleRow';

const HiddenFishCard = memo(
  ({ fish, onToggleDisplay }: { fish: Fish; onToggleDisplay: (id: string) => void }) => {
    const theme = useTheme();
    const handlePress = useCallback(() => {
      onToggleDisplay(fish.id);
    }, [onToggleDisplay, fish.id]);

    return (
      <View
        style={[
          styles.hiddenCard,
          {
            backgroundColor: theme.surface,
            borderColor: theme.line,
          },
        ]}
      >
        <View style={[styles.photoWrap, { backgroundColor: theme.surface2 }]}>
          {fish.foto ? (
            <Image
              source={{ uri: fish.foto }}
              style={styles.photo}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
              recyclingKey={fish.id}
            />
          ) : (
            <KoiArt varietas={fish.varietas} style={styles.photo} />
          )}
        </View>

        <View style={styles.hiddenBody}>
          <View style={styles.topRow}>
            <Text style={[styles.varietas, { color: theme.ink }]}>
              {fish.varietas}
            </Text>
            <Badge
              label={fish.kondisi}
              type={getConditionBadgeType(fish.kondisi)}
            />
          </View>

          <Text style={[styles.meta, { color: theme.muted }]}>
            {fish.jumlah} ekor, {fish.ukuran} cm
          </Text>

          <Button
            variant="default"
            size="sm"
            style={styles.showBtn}
            onPress={handlePress}
          >
            Tampilkan di penjualan
          </Button>
        </View>
      </View>
    );
  }
);
HiddenFishCard.displayName = 'HiddenFishCard';

export default function PenjualanScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { state, toggleDisplay, refresh } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const mountStartRef = useRef(__DEV__ ? Date.now() : 0);
  const hasLoggedRef = useRef(false);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const onDisplayFish = useMemo(
    () => state.fish.filter((f) => f.display),
    [state.fish]
  );
  const hiddenDisplayFish = useMemo(
    () => state.fish.filter((f) => !f.display),
    [state.fish]
  );

  useEffect(() => {
    if (__DEV__ && !hasLoggedRef.current) {
      hasLoggedRef.current = true;
      console.log(
        `[PerfMeasure] Penjualan initialRenderMs=${Date.now() - mountStartRef.current} display=${onDisplayFish.length} hidden=${hiddenDisplayFish.length}`
      );
    }
  }, [onDisplayFish.length, hiddenDisplayFish.length]);

  const sections = useMemo<PenjualanSection[]>(() => {
    const result: PenjualanSection[] = [
      {
        key: 'display',
        data:
          onDisplayFish.length > 0
            ? onDisplayFish.map((fish) => ({ kind: 'sale', fish }))
            : [{ kind: 'emptyDisplay', id: 'empty-display' }],
      },
    ];

    if (hiddenDisplayFish.length > 0) {
      result.push({
        key: 'hidden',
        title: 'Belum ditampilkan',
        data: hiddenDisplayFish.map((fish) => ({ kind: 'hidden', fish })),
      });
    }

    return result;
  }, [onDisplayFish, hiddenDisplayFish]);

  const keyExtractor = useCallback((item: PenjualanListItem) => {
    if (item.kind === 'emptyDisplay') return item.id;
    return `${item.kind}:${item.fish.id}`;
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: PenjualanListItem }) => {
      if (item.kind === 'emptyDisplay') {
        return (
          <EmptyState
            title="Belum ada ikan yang ditampilkan"
            description="Tampilkan ikan dari daftar di bawah."
          />
        );
      }
      if (item.kind === 'sale') {
        return <MemoSaleRow fish={item.fish} />;
      }
      return <HiddenFishCard fish={item.fish} onToggleDisplay={toggleDisplay} />;
    },
    [toggleDisplay]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: PenjualanSection }) => {
      if (!section.title) return null;
      return (
        <View style={styles.hiddenSection}>
          <Text style={[styles.secTitle, { color: theme.ink }]}>
            {section.title}
          </Text>
        </View>
      );
    },
    [theme.ink]
  );

  const listHeader = useMemo(
    () => (
      <View>
        <Text style={[styles.title, { color: theme.ink }]}>Display penjualan</Text>
        <Text style={[styles.sub, { color: theme.muted }]}>
          Data di sini otomatis dari data ikan. Ubah harga atau ukuran di tab Ikan dan
          tampilan ini ikut berubah.
        </Text>
      </View>
    ),
    [theme.ink, theme.muted]
  );

  return (
    <SectionList
      style={[styles.container, { backgroundColor: theme.bg }]}
      sections={sections}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      renderSectionHeader={renderSectionHeader}
      ListHeaderComponent={listHeader}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 110 + Math.max(insets.bottom, 12) },
      ]}
      showsVerticalScrollIndicator={false}
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={5}
      removeClippedSubviews={Platform.OS === 'android'}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          tintColor={theme.accent}
        />
      }
    />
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
    lineHeight: 20,
  },
  hiddenSection: {
    marginTop: 22,
  },
  secTitle: {
    fontFamily: FontNames.sansBold,
    fontSize: 19,
    marginBottom: 10,
  },
  hiddenCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 16,
    padding: 10,
    gap: 12,
    marginBottom: 10,
  },
  photoWrap: {
    width: 80,
    height: 80,
    borderRadius: 12,
    overflow: 'hidden',
  },
  photo: {
    width: 80,
    height: 80,
  },
  hiddenBody: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  varietas: {
    fontFamily: FontNames.sansSemiBold,
    fontSize: 16,
  },
  meta: {
    fontFamily: FontNames.sansMedium,
    fontSize: 13,
  },
  showBtn: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
});
