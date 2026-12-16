import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  Alert,
  Linking,
  RefreshControl,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { useAppTheme } from '@/context/ThemeContext';
import { pageHeading, readingColumn, FontNames } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useStore } from '@/context/StoreContext';
import { useTodos } from '@/hooks/useTodos';
import { useNotificationPermissionStatus } from '@/hooks/usePushNotifications';
import { isTodoDone } from '@/lib/todoPeriod';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';

// ──────────────────────────────────────────────
// Sub-komponen helpers
// ──────────────────────────────────────────────
function SectionCard({ children, style }: { children: React.ReactNode; style?: object }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.line }, style]}>
      {children}
    </View>
  );
}

function Divider() {
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.line }]} />;
}

// ──────────────────────────────────────────────
// Main: Halaman Account
// ──────────────────────────────────────────────
export default function AccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isDark, setDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { user, profile, logout, updateUsername } = useAuth();
  const { state, refresh, showToast } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { todos, status: todoStatus, reload: reloadTodos } = useTodos(user?.uid);
  const notifStatus = useNotificationPermissionStatus();

  useFocusEffect(
    useCallback(() => {
      reloadTodos();
    }, [reloadTodos])
  );

  const totalTodos = todos.length;
  const completedTodos = todos.filter((t) => isTodoDone(t)).length;
  const todoSummary =
    todoStatus === 'loading' && totalTodos === 0
      ? 'Memuat...'
      : totalTodos > 0
      ? `${completedTodos} dari ${totalTodos} selesai`
      : 'Belum ada aktivitas';

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await Promise.all([refresh(), reloadTodos()]);
    setIsRefreshing(false);
  }, [refresh, reloadTodos]);

  const [isNameModalOpen, setIsNameModalOpen] = useState(false);
  const [nameInput, setNameInput] = useState(profile?.name ?? '');
  const [isSavingName, setIsSavingName] = useState(false);
  const nameInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!isNameModalOpen) return;
    const timer = setTimeout(() => {
      nameInputRef.current?.focus();
    }, 180);
    return () => clearTimeout(timer);
  }, [isNameModalOpen]);

  const handleOpenNameModal = () => {
    setNameInput(profile?.name ?? '');
    setIsNameModalOpen(true);
  };

  // ── Edit username ─────────────────────────────
  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (trimmed.length < 3 || trimmed.length > 30) {
      Alert.alert('Username tidak valid', 'Username harus terdiri dari 3–30 karakter.');
      return;
    }
    if (trimmed === profile?.name) {
      setIsNameModalOpen(false);
      return;
    }
    if (!user) return;
    try {
      setIsSavingName(true);
      await updateUsername(trimmed);
      setIsNameModalOpen(false);
      showToast('Username diperbarui');
    } catch (e: any) {
      Alert.alert('Gagal memperbarui nama', e?.message ?? 'Coba lagi.');
    } finally {
      setIsSavingName(false);
    }
  };

  // ── Logout ────────────────────────────────────
  // Setelah logout(), AuthContext set user=null → root _layout redirect ke /login otomatis
  const handleLogout = () => {
    Alert.alert(
      'Keluar',
      'Kamu yakin ingin keluar dari akun ini?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Keluar',
          style: 'destructive',
          onPress: async () => {
            try {
              await logout();
              // Redirect ke /login ditangani otomatis oleh RootNavigator
              // karena user akan menjadi null setelah logout()
            } catch (e: any) {
              Alert.alert('Gagal logout', e?.message ?? 'Coba lagi.');
            }
          },
        },
      ],
      { cancelable: true }
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: 100 + Math.max(insets.bottom, 12) },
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
        {/* ── Page Title ─── */}
        <Text style={[styles.pageTitle, { color: theme.ink }]}>Akun</Text>
        <Text style={[styles.pageSub, { color: theme.muted }]}>
          Kelola profil dan preferensi kamu.
        </Text>

        {/* ── Avatar & Identitas ─── */}
        <View style={[styles.avatarSection, { backgroundColor: theme.accentSoft }]}>
          <View style={[styles.avatarCircle, { backgroundColor: theme.accent }]}>
            <Text style={[styles.avatarLetter, { color: theme.onAccent }]}>
              {(profile?.name ?? user?.email ?? 'U').charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.profileName, { color: theme.ink }]} numberOfLines={1}>
              {profile?.name ?? '—'}
            </Text>
            <Text style={[styles.profileEmail, { color: theme.muted }]}>
              {profile?.email ?? user?.email ?? '—'}
            </Text>
          </View>
        </View>

        {/* ── PROFIL ─── */}
        <Text style={[styles.sectionLabel, { color: theme.ink }]}>Profil</Text>
        <SectionCard>
          {/* Edit Username */}
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
                stroke={theme.accent} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Circle cx={12} cy={8} r={4} />
                <Path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
              </Svg>
              <Text style={[styles.rowLabel, { color: theme.ink }]}>Username</Text>
            </View>
            <TouchableOpacity
              onPress={handleOpenNameModal}
              style={[styles.editPill, { backgroundColor: theme.accentSoft }]}
              accessibilityRole="button"
              accessibilityLabel="Ubah username"
            >
              <Text style={[styles.editPillText, { color: theme.accent }]} numberOfLines={1}>
                {profile?.name ?? '—'}
              </Text>
              <Svg width={13} height={13} viewBox="0 0 24 24" fill="none"
                stroke={theme.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
                <Path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
              </Svg>
            </TouchableOpacity>
          </View>

          <Divider />

          {/* Email (readonly) */}
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
                stroke={theme.accent} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2z" />
                <Path d="M22 6l-10 7L2 6" />
              </Svg>
              <Text style={[styles.rowLabel, { color: theme.ink }]}>Email</Text>
            </View>
            <Text style={[styles.rowValue, { color: theme.muted }]} numberOfLines={1}>
              {profile?.email ?? user?.email ?? '—'}
            </Text>
          </View>

          <Divider />

          {/* Todo List Perawatan */}
          <TouchableOpacity
            style={styles.row}
            onPress={() => router.push('/todo' as any)}
            accessibilityRole="button"
            accessibilityLabel={`Todo List, ${todoSummary}`}
          >
            <View style={styles.rowLeft}>
              <Svg
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke={theme.accent}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Path d="M9 11l3 3L22 4" />
                <Path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
              </Svg>
              <View>
                <Text style={[styles.rowLabel, { color: theme.ink }]}>Todo List</Text>
                <Text style={[styles.rowSub, { color: theme.muted }]}>
                  {todoSummary}
                </Text>
              </View>
            </View>
            <Svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke={theme.muted}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d="M9 18l6-6-6-6" />
            </Svg>
          </TouchableOpacity>

          <Divider />

          {/* Lokasi Toko */}
          <TouchableOpacity
            style={styles.row}
            onPress={() => router.push('/store-location' as any)}
            accessibilityRole="button"
            accessibilityLabel={`Lokasi Toko, ${profile?.store?.name ? profile.store.name : 'Belum diatur'}`}
          >
            <View style={styles.rowLeft}>
              <Svg
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke={theme.accent}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                <Circle cx={12} cy={10} r={3} />
              </Svg>
              <View>
                <Text style={[styles.rowLabel, { color: theme.ink }]}>Lokasi Toko</Text>
                <Text style={[styles.rowSub, { color: theme.muted }]}>
                  {profile?.store?.name ? profile.store.name : 'Belum diatur'}
                </Text>
              </View>
            </View>
            <Svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke={theme.muted}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d="M9 18l6-6-6-6" />
            </Svg>
          </TouchableOpacity>

          <Divider />

          {/* Riwayat */}
          <TouchableOpacity
            style={styles.row}
            onPress={() => router.push('/riwayat' as any)}
            accessibilityRole="button"
            accessibilityLabel={`Riwayat, ${state.history.length} catatan`}
          >
            <View style={styles.rowLeft}>
              <Svg
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke={theme.accent}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <Circle cx={12} cy={12} r={9} />
                <Path d="M12 7v5l3 2" />
              </Svg>
              <View>
                <Text style={[styles.rowLabel, { color: theme.ink }]}>Riwayat</Text>
                <Text style={[styles.rowSub, { color: theme.muted }]}>
                  {state.history.length > 0 ? `${state.history.length} catatan` : 'Belum ada catatan'}
                </Text>
              </View>
            </View>
            <Svg
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke={theme.muted}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <Path d="M9 18l6-6-6-6" />
            </Svg>
          </TouchableOpacity>

          {/* Notifikasi nonaktif (izin ditolak) → arahkan ke Pengaturan HP */}
          {notifStatus === 'denied' && (
            <>
              <Divider />
              <View style={styles.row}>
                <View style={styles.rowLeft}>
                  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
                    stroke={theme.muted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <Path d="M13.73 21a2 2 0 01-3.46 0" />
                  </Svg>
                  <Text style={[styles.rowLabel, { color: theme.ink }]}>Notifikasi nonaktif</Text>
                </View>
                <TouchableOpacity
                  onPress={() => Linking.openSettings()}
                  style={[styles.editPill, { backgroundColor: theme.accentSoft }]}
                  accessibilityRole="button"
                  accessibilityLabel="Buka pengaturan untuk mengaktifkan notifikasi"
                >
                  <Text style={[styles.editPillText, { color: theme.accent }]}>Aktifkan</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </SectionCard>

        {/* ── TAMPILAN ─── */}
        <Text style={[styles.sectionLabel, { color: theme.ink }]}>Tampilan</Text>
        <SectionCard>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
                stroke={isDark ? theme.gold : theme.accent}
                strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                {isDark ? (
                  <Path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                ) : (
                  <>
                    <Circle cx={12} cy={12} r={5} />
                    <Path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                  </>
                )}
              </Svg>
              <View>
                <Text style={[styles.rowLabel, { color: theme.ink }]}>Tema Gelap</Text>
                <Text style={[styles.rowSub, { color: theme.muted }]}>
                  {isDark ? 'Mode malam aktif' : 'Mode terang aktif'}
                </Text>
              </View>
            </View>
            {/* Switch menggunakan useAppTheme().setDark — benar-benar mengubah tema */}
            <Switch
              value={isDark}
              onValueChange={(val) => setDark(val)}
              trackColor={{ false: theme.line, true: theme.accent }}
              thumbColor={theme.onAccent}
              ios_backgroundColor={theme.line}
            />
          </View>
        </SectionCard>

        {/* ── TENTANG ─── */}
        <Text style={[styles.sectionLabel, { color: theme.ink }]}>Tentang</Text>
        <SectionCard>
          <View style={styles.row}>
            <View style={styles.rowLeft}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
                stroke={theme.accent} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Circle cx={12} cy={12} r={10} />
                <Path d="M12 8v4M12 16h.01" />
              </Svg>
              <Text style={[styles.rowLabel, { color: theme.ink }]}>Versi Aplikasi</Text>
            </View>
            <Text style={[styles.rowValue, { color: theme.muted }]}>1.0.0</Text>
          </View>
        </SectionCard>

        {/* ── Logout Button ─── */}
        <TouchableOpacity
          style={[styles.logoutBtn, { backgroundColor: theme.redSoft, borderColor: theme.red }]}
          onPress={handleLogout}
          accessibilityRole="button"
          accessibilityLabel="Keluar dari akun"
        >
          <Svg width={18} height={18} viewBox="0 0 24 24" fill="none"
            stroke={theme.red} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
            <Path d="M16 17l5-5-5-5" />
            <Path d="M21 12H9" />
          </Svg>
          <Text style={[styles.logoutText, { color: theme.red }]}>Keluar dari Akun</Text>
        </TouchableOpacity>

        {profile?.createdAt && (
          <Text style={[styles.memberSince, { color: theme.muted }]}>
            Bergabung sejak{' '}
            {new Date(profile.createdAt).toLocaleDateString('id-ID', {
              year: 'numeric', month: 'long', day: 'numeric',
            })}
          </Text>
        )}
      </ScrollView>

      {/* ── Popup Ganti Username ─── */}
      <BottomSheet
        visible={isNameModalOpen}
        title="Ganti Username"
        onClose={() => {
          if (!isSavingName) setIsNameModalOpen(false);
        }}
      >
        <View style={styles.modalBody}>
          <TextInput
            ref={nameInputRef}
            value={nameInput}
            onChangeText={setNameInput}
            style={[
              styles.modalNameInput,
              {
                color: theme.ink,
                backgroundColor: theme.surface,
                borderColor: theme.accent,
              },
            ]}
            placeholder="Masukkan username (3–30 karakter)"
            placeholderTextColor={theme.muted}
            selectTextOnFocus
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={handleSaveName}
            editable={!isSavingName}
            maxLength={30}
          />
          <Text style={[styles.charCounter, { color: theme.muted }]}>
            {nameInput.trim().length}/30 karakter (minimal 3)
          </Text>
          <View style={styles.modalBtnRow}>
            <Button
              variant="default"
              onPress={() => setIsNameModalOpen(false)}
              disabled={isSavingName}
              style={styles.modalBtn}
            >
              Batal
            </Button>
            <Button
              variant="pri"
              onPress={handleSaveName}
              loading={isSavingName}
              disabled={nameInput.trim().length < 3 || isSavingName}
              style={styles.modalBtn}
            >
              Simpan
            </Button>
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { ...readingColumn, paddingHorizontal: 16, paddingTop: 16 },
  pageTitle: {
    ...pageHeading,
    marginBottom: 4,
  },
  pageSub: { fontFamily: FontNames.sansMedium, fontSize: 14, marginBottom: 20 },
  avatarSection: { padding: 16, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 24 },
  avatarCircle: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { fontFamily: FontNames.sansBold, fontSize: 28, lineHeight: 32 },
  profileName: { fontFamily: FontNames.sansBold, fontSize: 18, lineHeight: 22 },
  profileEmail: { fontFamily: FontNames.sansMedium, fontSize: 13, marginTop: 2 },
  sectionLabel: {
    fontFamily: FontNames.sansBold,
    fontSize: 16,
    marginBottom: 10,
    marginTop: 6,
  },
  card: { borderRadius: 16, borderWidth: 1, marginBottom: 16, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  rowLabel: { fontFamily: FontNames.sansSemiBold, fontSize: 15 },
  rowSub: { fontFamily: FontNames.sansMedium, fontSize: 12, marginTop: 1 },
  rowValue: { fontFamily: FontNames.sansMedium, fontSize: 14, maxWidth: 180 },
  divider: { height: 1, marginHorizontal: 16 },
  editPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, maxWidth: '52%' },
  editPillText: { fontFamily: FontNames.sansSemiBold, fontSize: 14, flexShrink: 1 },
  modalBody: { gap: 10 },
  modalNameInput: {
    width: '100%',
    fontFamily: FontNames.sansMedium,
    fontSize: 15,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 46,
  },
  charCounter: {
    fontFamily: FontNames.sansMedium,
    fontSize: 12,
    textAlign: 'right',
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 15,
    marginBottom: 16,
  },
  logoutText: { fontFamily: FontNames.sansBold, fontSize: 15.5 },
  memberSince: { fontFamily: FontNames.sansMedium, fontSize: 12.5, textAlign: 'center', marginBottom: 8 },
});
