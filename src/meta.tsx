import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2 } from './theme';
import { loadJSON, saveJSON } from './ui';
import { onXP, peekLevel } from './progress';
import type { IconName } from './icons';

/* Daily challenge: one featured game per day (deterministic), earn 40 XP
   in it today to complete. Completion builds daily streak. */
export type DailyState = { day: string; gameId: string; xp: number; done: boolean; streak: number; lastDone: string; totalDone: number };
export const DAILY_GOAL_XP = 40;
export function dailyGameFor(ids: string[], date = new Date()) {
  const seed = date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate();
  return ids[seed % ids.length];
}
let dailyCache: DailyState | null = null;
const dailyListeners = new Set<(d: DailyState) => void>();
const todayStr = () => new Date().toDateString();

export async function loadDaily(ids: string[]): Promise<DailyState> {
  const saved = await loadJSON<any>('daily', null);
  const today = todayStr();
  if (saved && saved.day === today) { dailyCache = saved; return saved; }
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  const d: DailyState = {
    day: today, gameId: dailyGameFor(ids), xp: 0, done: false,
    streak: saved?.lastDone === yesterday || saved?.lastDone === today ? (saved.streak || 0) : 0,
    lastDone: saved?.lastDone || '', totalDone: saved?.totalDone || 0,
  };
  dailyCache = d; await saveJSON('daily', d); return d;
}
export function useDaily(ids: string[], onComplete: () => void) {
  const [daily, setDaily] = useState<DailyState | null>(dailyCache);
  useEffect(() => {
    let live = true;
    loadDaily(ids).then((d) => { if (live) setDaily({ ...d }); });
    const fn = (d: DailyState) => setDaily({ ...d });
    dailyListeners.add(fn);
    const off = onXP((gameId, amount) => {
      const d = dailyCache; if (!d || d.done || gameId !== d.gameId || d.day !== todayStr()) return;
      d.xp += amount;
      if (d.xp >= DAILY_GOAL_XP) {
        d.done = true; d.lastDone = d.day; d.streak += 1; d.totalDone += 1;
        onComplete();
      }
      saveJSON('daily', d); dailyListeners.forEach((f) => f(d));
    });
    return () => { live = false; dailyListeners.delete(fn); off(); };
  }, []);
  return daily;
}

/* Themes unlock by total levels/badges, never coins. */
export const THEMES = [
  { id: 'teal', name: 'Treasure Teal', unlockLevel: 0, colors: ['#FFF6E3', '#DFF4FB', '#CDEFF8'] as const },
  { id: 'sunset', name: 'Sunset Reef', unlockLevel: 5, colors: ['#FFF0E0', '#FFD9C2', '#FFC4D6'] as const },
  { id: 'grape', name: 'Grape Soda', unlockLevel: 15, colors: ['#F3EFFF', '#E4DCFF', '#D8CCFF'] as const },
  { id: 'gold', name: 'Golden Chest', unlockLevel: 30, colors: ['#FFF8DC', '#FFEFC2', '#FFE29A'] as const },
  { id: 'mint', name: 'Mint Fresh', unlockLevel: 10, colors: ['#EAFBF2', '#D2F4E2', '#B8EAD2'] as const },
];

/* Achievements — real local badges only, no fake leaderboard. */
export type Achievement = { id: string; icon: IconName; name: string; desc: string; test: (s: Stats) => boolean };
export type Stats = { maxLevel: number; totalLevels: number; plays: number; streak: number; dailyDone: number; themes: number; noAds: boolean };
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', icon: 'play', name: 'First Play', desc: 'Play any game', test: (s) => s.plays >= 1 },
  { id: 'level5', icon: 'star', name: 'Rising Star', desc: 'Reach Level 5 in any game', test: (s) => s.maxLevel >= 5 },
  { id: 'level10', icon: 'medal', name: 'Arcade Pro', desc: 'Reach Level 10 in any game', test: (s) => s.maxLevel >= 10 },
  { id: 'level20', icon: 'trophy', name: 'Chest Master', desc: 'Reach Level 20 in any game', test: (s) => s.maxLevel >= 20 },
  { id: 'explorer', icon: 'compass', name: 'Explorer', desc: 'Earn levels in 5 different games', test: (s) => s.totalLevels >= 5 },
  { id: 'daily1', icon: 'calendar', name: 'Daily Player', desc: 'Complete a daily challenge', test: (s) => s.dailyDone >= 1 },
  { id: 'daily7', icon: 'flame', name: 'On Fire', desc: 'Complete 7 daily challenges', test: (s) => s.dailyDone >= 7 },
  { id: 'streak3', icon: 'flame', name: 'Regular', desc: '3-day play streak', test: (s) => s.streak >= 3 },
  { id: 'theme', icon: 'palette', name: 'Stylist', desc: 'Unlock a theme by levelling up', test: (s) => s.themes >= 2 },
  { id: 'noads', icon: 'crown', name: 'Ad Free', desc: 'Remove Ads', test: (s) => s.noAds },
];
export async function computeStats(gameIds: string[], plays: number, streak: number, noAds: boolean): Promise<Stats> {
  const levels = await Promise.all(gameIds.map(async (id) => (await peekLevel(id)).level));
  const daily = await loadJSON<any>('daily', null);
  const themes = await loadJSON<string[]>('themes-owned', ['teal']);
  return {
    maxLevel: Math.max(1, ...levels), totalLevels: levels.filter((l) => l > 1).length,
    plays, streak, dailyDone: daily?.totalDone || 0, themes: themes.length, noAds,
  };
}

export function HubModal({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>{children}</ScrollView>
          <Pressable onPress={onClose} style={styles.close}><Text style={styles.closeText}>Close</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}
export const metaStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 16, padding: 12, marginVertical: 5, borderWidth: 1.5, borderColor: C.line },
  rowIcon: { fontSize: 28 },
  rowName: { fontFamily: FONT, color: C.cream, fontSize: 16 },
  rowDesc: { fontFamily: FONT, color: C.muted, fontSize: 13 },
  rowBtn: { backgroundColor: C.gold, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 14 },
  rowBtnText: { fontFamily: FONT, color: C.ink, fontSize: 14 },
});
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFF9EC', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 32, borderWidth: 2, borderColor: C.line },
  title: { fontFamily: FONT2, color: C.cream, fontSize: 28, textAlign: 'center', marginBottom: 14 },
  close: { alignItems: 'center', paddingVertical: 12 },
  closeText: { fontFamily: FONT, color: C.cream, fontSize: 16 },
});
export { AsyncStorage };
