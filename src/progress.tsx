import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2 } from './theme';
import { playSound } from './ui';
import { showInterstitialAdAsync } from './ads';

/**
 * Level progression: every game has its own persistent level.
 * XP fills the bar; each level needs a little more XP than the last,
 * and `tier` (0..9, +1 every 3 levels) is the slow difficulty ramp
 * games use to get harder gradually — never a sudden jump.
 */
export type LevelState = { level: number; xp: number };
export const xpNeed = (level: number) => 80 + (level - 1) * 35;
export const tierForLevel = (level: number) => Math.min(9, Math.floor((level - 1) / 3));

const cache: Record<string, LevelState> = {};
const listeners: Record<string, Set<(s: LevelState) => void>> = {};
const key = (id: string) => 'ac-level-' + id;

async function loadLevel(id: string): Promise<LevelState> {
  if (cache[id]) return cache[id];
  try {
    const v = await AsyncStorage.getItem(key(id));
    const s = v ? JSON.parse(v) : { level: 1, xp: 0 };
    cache[id] = { level: Math.max(1, s.level | 0), xp: Math.max(0, s.xp | 0) };
  } catch { cache[id] = { level: 1, xp: 0 }; }
  return cache[id];
}
export async function peekLevel(id: string): Promise<LevelState> { return loadLevel(id); }

function emit(id: string) { listeners[id]?.forEach((fn) => fn({ ...cache[id] })); }
const xpListeners = new Set<(gameId: string, amount: number) => void>();
export const onXP = (fn: (gameId: string, amount: number) => void) => { xpListeners.add(fn); return () => { xpListeners.delete(fn); }; };

/** Award XP; returns levels gained. Persists immediately. */
export async function awardXP(id: string, amount: number): Promise<number> {
  if (amount <= 0) return 0;
  const s = await loadLevel(id);
  let gained = 0;
  s.xp += Math.round(amount);
  while (s.xp >= xpNeed(s.level)) { s.xp -= xpNeed(s.level); s.level += 1; gained += 1; }
  cache[id] = s;
  try { await AsyncStorage.setItem(key(id), JSON.stringify(s)); } catch {}
  emit(id); xpListeners.forEach((f) => { try { f(id, Math.round(amount)); } catch {} });
  if (gained > 0) {
    playSound('win'); try { require('expo-haptics').notificationAsync(require('expo-haptics').NotificationFeedbackType.Success); } catch {}
    // Next-level interstitial, delayed so it never interrupts the level-up
    // celebration. Remote switch + Remove Ads + shared cap still apply;
    // no-fill simply shows nothing.
    setTimeout(() => { void showInterstitialAdAsync('interstitialNextLevel'); }, 1200);
  }
  return gained;
}

export function useLevel(gameId: string) {
  const [state, setState] = useState<LevelState>(cache[gameId] || { level: 1, xp: 0 });
  const [leveledUp, setLeveledUp] = useState(0);
  useEffect(() => {
    let live = true;
    loadLevel(gameId).then((s) => { if (live) setState({ ...s }); });
    const fn = (s: LevelState) => setState(s);
    (listeners[gameId] ||= new Set()).add(fn);
    return () => { live = false; listeners[gameId]?.delete(fn); };
  }, [gameId]);
  const award = useCallback((amount: number) => {
    awardXP(gameId, amount).then((g) => { if (g > 0) setLeveledUp((n) => n + g); });
  }, [gameId]);
  const need = xpNeed(state.level);
  return {
    level: state.level, xp: state.xp, need,
    progress: Math.min(1, state.xp / need),
    tier: tierForLevel(state.level),
    award, leveledUp,
  };
}

/** Compact LEVEL n + XP bar shown at the top of every game. */
export function LevelBar({ gameId }: { gameId: string }) {
  const { level, xp, need, progress, leveledUp } = useLevel(gameId);
  const pop = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    pop.setValue(1.25);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 12 }).start();
  }, [leveledUp]);
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.badge, { transform: [{ scale: pop }] }]}>
        <Text style={styles.badgeText}>LEVEL {level}</Text>
      </Animated.View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
      <Text style={styles.xp}>{xp}/{need} XP</Text>
    </View>
  );
}

const PHRASES = ['Well spotted!', 'Nice one!', 'Wow!', 'Sharp eyes!', 'Brilliant!', 'You got it!', 'Smooth!', 'Great catch!', 'Yes! Keep going!', 'Beautiful!'];

/**
 * Motivational splash: call noteSolve() on every correct solve.
 * Only splashes when the player thought for >4.5s since the last solve
 * (the "finally got it" moment), max once per 9s, never blocks touches.
 */
export function useMotivation() {
  const lastSolve = useRef(Date.now());
  const lastSplash = useRef(0);
  const [phrase, setPhrase] = useState<string | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<any>(null);

  const show = useCallback((text: string) => {
    setPhrase(text);
    anim.setValue(0);
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 14 }),
      Animated.delay(750),
      Animated.timing(anim, { toValue: 0, duration: 280, useNativeDriver: true }),
    ]).start(() => setPhrase(null));
  }, [anim]);

  const noteSolve = useCallback(() => {
    const now = Date.now();
    const gap = now - lastSolve.current;
    lastSolve.current = now;
    if (gap > 4500 && now - lastSplash.current > 9000) {
      lastSplash.current = now;
      show(PHRASES[Math.floor(Math.random() * PHRASES.length)]);
    }
  }, [show]);

  const celebrate = useCallback((text?: string) => {
    lastSplash.current = Date.now();
    show(text || PHRASES[Math.floor(Math.random() * PHRASES.length)]);
  }, [show]);

  const splash = phrase ? (
    <Animated.View pointerEvents="none" style={[styles.splash, {
      opacity: anim,
      transform: [
        { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
        { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, -6] }) },
        { rotate: '-3deg' },
      ],
    }]}>
      <Text style={styles.splashText}>{phrase}</Text>
    </Animated.View>
  ) : null;

  return { noteSolve, celebrate, splash };
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%', maxWidth: 432, alignSelf: 'center', paddingVertical: 2 },
  badge: { backgroundColor: C.gold, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10, borderWidth: 1.5, borderColor: '#FFE9A8' },
  badgeText: { fontFamily: FONT, color: C.ink, fontSize: 12, letterSpacing: 0.5 },
  track: { flex: 1, height: 10, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: '#2FE6A8' },
  xp: { fontFamily: FONT, color: C.muted, fontSize: 11.5, minWidth: 62, textAlign: 'right' },
  splash: { position: 'absolute', top: '34%', alignSelf: 'center', zIndex: 50, backgroundColor: C.gold, borderRadius: 20, paddingVertical: 12, paddingHorizontal: 26, borderWidth: 3, borderColor: '#FFF3C4', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  splashText: { fontFamily: FONT2, color: C.ink, fontSize: 34, textAlign: 'center' },
});
