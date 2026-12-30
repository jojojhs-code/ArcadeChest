import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, Pressable, StyleSheet, Text, View, ViewStyle, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, FONT2, GRAD, gloss, shadow } from '../theme';
import { Banner, Btn, buzz, interstitialPlacementForLabel, loadBest, playGameSound, rnd, saveBest, shuffle } from '../ui';
import { showInterstitialAdAsync } from '../ads';
import AdBanner from '../AdBanner';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { Icon, RotateMark } from '../icons';
import { BoardTexture, burst } from '../fx';

/** Independent sprites: glossy wood-grain blocks per Wood colour and the
 *  hit-explosion / miss-splash markers (assets/sprites/board, PIL), plus
 *  illustrated warships (assets/sprites/gen-board: image-generated on a
 *  magenta sheet, chroma-keyed/sliced with PIL to transparent PNGs).
 *  No baked text in any sprite, no flattened render backgrounds. */
const WOOD_SPRITES: Record<string, any> = {
  '#FF5A4E': require('../../assets/sprites/board/wood-red.png'),
  '#12B5A5': require('../../assets/sprites/board/wood-teal.png'),
  '#FFC93C': require('../../assets/sprites/board/wood-yellow.png'),
  '#9B6BFF': require('../../assets/sprites/board/wood-purple.png'),
  '#FF8A2A': require('../../assets/sprites/board/wood-orange.png'),
  '#62C93C': require('../../assets/sprites/board/wood-green.png'),
  '#FF7EB6': require('../../assets/sprites/board/wood-pink.png'),
  '#2E9BFF': require('../../assets/sprites/board/wood-blue.png'),
};
// Illustrated glossy top-down warships per hull colour and length
// (gen-board), each canvas pre-fitted to its on-board box aspect so the
// hull is never stretched: horizontal canvases are cells : beamCells,
// the `v` variants cells*1.24 : beamCells (vertical ships span taller
// cells), beamCells = 0.92 / 1.12 / 1.28 for lengths 2 / 3 / 4 (see
// shipOverlay) — close to the render's beam, not round3's flat 1.6.
// A soft water shadow is baked under each hull. `side` is the matching
// side-profile ship for the fleet strip, like the render's bottom bar.
const SHIP_SPRITES: Record<string, Record<string, any>> = {
  '#F2762E': { 2: require('../../assets/sprites/gen-board/ship-orange-2.png'), '2v': require('../../assets/sprites/gen-board/ship-orange-2v.png'), 3: require('../../assets/sprites/gen-board/ship-orange-3.png'), '3v': require('../../assets/sprites/gen-board/ship-orange-3v.png'), 4: require('../../assets/sprites/gen-board/ship-orange-4.png'), '4v': require('../../assets/sprites/gen-board/ship-orange-4v.png'), side: require('../../assets/sprites/gen-board/ship-side-orange.png') },
  '#0FA3A3': { 2: require('../../assets/sprites/gen-board/ship-teal-2.png'), '2v': require('../../assets/sprites/gen-board/ship-teal-2v.png'), 3: require('../../assets/sprites/gen-board/ship-teal-3.png'), '3v': require('../../assets/sprites/gen-board/ship-teal-3v.png'), 4: require('../../assets/sprites/gen-board/ship-teal-4.png'), '4v': require('../../assets/sprites/gen-board/ship-teal-4v.png'), side: require('../../assets/sprites/gen-board/ship-side-teal.png') },
  '#1499C9': { 2: require('../../assets/sprites/gen-board/ship-blue-2.png'), '2v': require('../../assets/sprites/gen-board/ship-blue-2v.png'), 3: require('../../assets/sprites/gen-board/ship-blue-3.png'), '3v': require('../../assets/sprites/gen-board/ship-blue-3v.png'), 4: require('../../assets/sprites/gen-board/ship-blue-4.png'), '4v': require('../../assets/sprites/gen-board/ship-blue-4v.png'), side: require('../../assets/sprites/gen-board/ship-side-blue.png') },
  '#F2B705': { 2: require('../../assets/sprites/gen-board/ship-yellow-2.png'), '2v': require('../../assets/sprites/gen-board/ship-yellow-2v.png'), 3: require('../../assets/sprites/gen-board/ship-yellow-3.png'), '3v': require('../../assets/sprites/gen-board/ship-yellow-3v.png'), 4: require('../../assets/sprites/gen-board/ship-yellow-4.png'), '4v': require('../../assets/sprites/gen-board/ship-yellow-4v.png'), side: require('../../assets/sprites/gen-board/ship-side-yellow.png') },
};
const EXPLOSION_SPRITE = require('../../assets/sprites/board/explosion.png');
/** Proof seed (web only): ?proof=1 starts Wood Blocks / Warship in a real
 *  playable mid-game state matching the bright renders, for screenshots.
 *  Normal starts (no param, native) are completely unchanged. */
function readProofSeed(): boolean {
  try {
    const loc = (globalThis as any).location;
    const q = new URLSearchParams(loc?.search || '');
    if (q.get('proof') === '1') return true;
    return new URLSearchParams((loc?.hash || '').replace(/^#/, '')).get('proof') === '1';
  } catch { return false; }
}
// Latched once at module load: a later URL rewrite or remount must not
// drop the seed mid-session (round1 proof boards came up empty /
// unshot). While proof is on, every resume /
// AsyncStorage load+save and tier re-deal below is guarded off, so a
// saved game can never overwrite the seeded board and the seed is never
// persisted over a real save.
const PROOF_SEED = readProofSeed();
function isProofSeed(): boolean { return PROOF_SEED || readProofSeed(); }

/**
 * Height-aware one-screen fit. `chrome` = vertical space this game needs for
 * everything except its main board (app header, pills, message, buttons,
 * hint text, gaps). The board then takes whatever height is left, capped by
 * width, so nothing needs an inner scroll view on a normal phone. On very
 * short screens the board bottoms out at a still-tappable size and the
 * app-level scroll takes over instead of cells becoming unusable.
 */
function useFit(chrome: number, minBoard = 210) {
  const { width, height } = useWindowDimensions();
  // Render hero scale: boards fill ~94% of the phone width. `chrome` budgets
  // include the shell scenery header (~190) + bottom scenery (~58).
  const W = Math.min(Math.round(width * 0.96), 560);
  // Height budget only (no width cap): Wood/Checkers boards are taller
  // than square, Warship caps its own cell size by width.
  const board = Math.max(minBoard, height - chrome);
  return { W, board, height, width };
}

/**
 * Spring pop wrapper: re-pops whenever `tick` changes. Skips the first
 * render (a whole board popping on mount reads as a jump, not an
 * entrance) and starts from 0.72 rather than 0.5 so the motion is a
 * smooth settle instead of a snap. Optional `delay` staggers groups
 * (e.g. revealed water rippling out from a sunk ship).
 */
function Pop({ children, tick = 0, style, delay = 0 }: { children: React.ReactNode; tick?: number; style?: ViewStyle; delay?: number }) {
  const a = useRef(new Animated.Value(1)).current; const prev = useRef(tick); const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; prev.current = tick; return; }
    if (tick === prev.current) return;
    const decreased = tick < prev.current; prev.current = tick;
    if (decreased) return;
    a.setValue(0.72);
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 9, delay }).start();
  }, [tick, a, delay]);
  return <Animated.View style={[style, { transform: [{ scale: a }] }]}>{children}</Animated.View>;
}

/** Looping ease-in-out pulse (1 -> peak -> 1) for aim/hint/destination
 *  markers, so they breathe instead of blinking on and off. */
function usePulse(active: boolean, peak = 1.18, duration = 620) {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active) { a.stopAnimation(); Animated.timing(a, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: peak, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(a, { toValue: 1, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, a, peak, duration]);
  return a;
}

/** Entrance wrapper: fades + rises + settles with a spring on mount.
 *  Key it by content identity so replaced content (shuffled fleet,
 *  refilled tray piece) animates in instead of teleporting. */
function RiseIn({ children, style, delay = 0, rise = 14 }: { children: React.ReactNode; style?: ViewStyle; delay?: number; rise?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 7, delay }).start();
  }, [a, delay]);
  return (
    <Animated.View style={[style, {
      opacity: a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] }) },
        { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
      ],
    }]}>{children}</Animated.View>
  );
}

function ModeToggle({ twoPlayer, onChange, disabled, gameId }: { twoPlayer: boolean; onChange: (v: boolean) => void; disabled?: boolean; gameId?: string }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: 999, borderWidth: 1.5, borderColor: '#E9B949', borderTopColor: '#FFF3C4', borderBottomWidth: 3, borderBottomColor: '#C98A1B', padding: 2, gap: 2, ...shadow }}>
      {[{ v: false, label: 'vs AI' }, { v: true, label: '2 Players' }].map((o) => (
        <Pressable key={o.label} disabled={disabled} onPress={() => { buzz('light'); if (gameId) playGameSound(gameId, 'flip'); onChange(o.v); }}
          accessibilityRole="button" accessibilityState={{ selected: twoPlayer === o.v }}
          style={{ paddingVertical: 4, paddingHorizontal: 11, borderRadius: 999, minHeight: 26, justifyContent: 'center', overflow: 'hidden',
            backgroundColor: twoPlayer === o.v ? C.gold : 'transparent', opacity: disabled ? 0.5 : 1 }}>
          {twoPlayer === o.v ? <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
          {twoPlayer === o.v ? <View pointerEvents="none" style={gloss} /> : null}
          <Text style={{ fontFamily: FONT, fontSize: 12.5, color: twoPlayer === o.v ? C.ink : C.cream }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'space-between', alignItems: 'center', gap: 6, paddingVertical: 0, alignSelf: 'stretch', width: '100%' },
  hint: { fontFamily: FONT, color: C.muted, fontSize: 12, textAlign: 'center' },
  board: { backgroundColor: '#FFFBF0', borderWidth: 3.5, borderColor: '#E9B949', borderTopColor: '#FFF3C4', borderBottomWidth: 6, borderBottomColor: '#C98A1B', borderRadius: 26, padding: 6, ...shadow },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 13.5, textAlign: 'center', minHeight: 17 },
});

/**
 * One compact chip for the single quiet row that replaces the old stacked
 * stat / mode / difficulty rows (render fidelity: the board is the hero).
 * Pressable chips replicate Btn's label-based interstitial hook exactly, so
 * shrinking a Btn into a chip never drops an ad placement.
 */
function TinyChip({ label, onPress, selected, gold, disabled, flex, small }: {
  label: string; onPress?: () => void; selected?: boolean; gold?: boolean; disabled?: boolean; flex?: boolean; small?: boolean;
}) {
  const body = (
    <>
      {(selected || gold) && <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 999 }} />}
      <View pointerEvents="none" style={gloss} />
      <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: small ? 11.5 : 12.5, color: selected || gold ? C.ink : '#0B5A66' }}>{label}</Text>
    </>
  );
  const style: ViewStyle = {
    minHeight: 30, paddingVertical: 5, paddingHorizontal: small ? 7 : 10, borderRadius: 999, overflow: 'hidden', flexShrink: 1,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1.5,
    borderColor: selected || gold ? '#E9B949' : 'rgba(18,181,165,0.55)', borderTopColor: '#FFFFFF',
    borderBottomWidth: 3, borderBottomColor: selected || gold ? '#C98A1B' : 'rgba(11,124,134,0.55)',
    opacity: disabled ? 0.45 : 1, ...(flex ? { flex: 1 } : null), ...shadow,
  };
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }} style={style}
      onPress={() => {
        buzz(); onPress();
        const placement = interstitialPlacementForLabel(label);
        if (placement) setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
      }}>{body}</Pressable>
  );
}

/**
 * Render bottom pill: big glossy capsule — white with teal text (Hint)
 * or filled teal with a gold rim and white text (Next / Place / Undo),
 * drawn icon on the left, optional count badge. Same label-based
 * interstitial hook as TinyChip/Btn, so ads are preserved exactly.
 */
function RenderPill({ label, onPress, disabled, primary, icon, badge, big, adLabel }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean;
  icon?: 'hint' | 'undo' | 'play' | 'add'; badge?: number; big?: boolean;
  /** Label the interstitial hook keys off, when the display label differs
      (Warship's render "Next" pill is a fresh battle, so it must keep the
      New Game retry placement, not the next-level one). */
  adLabel?: string;
}) {
  return (
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      onPress={() => {
        buzz(); onPress();
        const placement = interstitialPlacementForLabel(adLabel ?? label);
        if (placement) setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
      }}
      style={{ flex: 1, height: big ? 62 : 54, borderRadius: 999, overflow: 'hidden', opacity: disabled ? 0.45 : 1,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: primary ? '#0FA3A3' : '#FFFFFF',
        borderWidth: 2.5, borderColor: primary ? '#E9B949' : '#12B5A5',
        borderTopColor: primary ? '#FFE9A8' : '#BFF3EC',
        borderBottomWidth: 5, borderBottomColor: primary ? '#B97F06' : '#0B7C86', ...shadow }}>
      <LinearGradient pointerEvents="none"
        colors={primary ? ['#2ED3C6', '#0FA3A3', '#0B7C86'] : ['#FFFFFF', '#F2FBFC', '#DFF3F8']}
        start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 14, top: 5, width: 54, height: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-10deg' }] }} />
      {icon && <Icon name={icon} size={big ? 28 : 24} color={primary ? '#FFFFFF' : '#0B7C86'} />}
      <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: big ? 21 : 18, color: primary ? '#FFFFFF' : '#0B5A66' }}>{label}</Text>
      {badge != null && (
        <View style={{ minWidth: 23, height: 23, borderRadius: 12, backgroundColor: C.gold, borderWidth: 1.5, borderColor: '#B97F06', borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ fontFamily: FONT2, fontSize: 13, color: C.ink }}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Quiet text action under the render pills (difficulty / shuffle / new):
 *  keeps every secondary control reachable without competing with the
 *  hero board or the big pills. Same interstitial hook as the chips. */
function QuietAction({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      onPress={() => {
        buzz(); onPress();
        const placement = interstitialPlacementForLabel(label);
        if (placement) setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
      }}
      style={{ paddingVertical: 2, paddingHorizontal: 6, opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ fontFamily: FONT, fontSize: 12, color: '#0B7C86' }}>{label}</Text>
    </Pressable>
  );
}

/** Feedback toast floating over the board's quiet edge — keeps the message
 *  without spending a layout row the hero board needs. */
function MsgToast({ text, bottom }: { text: string; bottom?: boolean }) {
  if (!text) return null;
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: 14, right: 14, ...(bottom ? { bottom: 10 } : { top: 10 }), zIndex: 20,
      alignItems: 'center',
    }}>
      <View style={{ backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(18,181,165,0.6)', borderBottomWidth: 3, borderBottomColor: 'rgba(11,124,134,0.5)', paddingVertical: 4, paddingHorizontal: 13, ...shadow }}>
        <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 12.5, color: '#0B5A66' }}>{text}</Text>
      </View>
    </View>
  );
}

/**
 * Approximate window-fraction origin for a board cell (burst x/y). Boards
 * are horizontally centred, so column maps across most of the width; row
 * maps around each game's typical board centre. Deliberately not measured:
 * a few percent of drift is invisible in a particle burst, and measuring
 * would put layout callbacks on fragile drag/touch containers.
 * NOTE on ordering: playGameSound centrally fires a generic sparkle/stars
 * for merge/eat/success, and burst() throttles small kinds for 650ms — so
 * every local burst below fires BEFORE its playGameSound call, which
 * pre-empts (throttles away) the generic one. Net effect is one burst,
 * themed and positioned, never a duplicate.
 */
const fxAt = (col: number, row: number, cols: number, rows: number, yMid = 0.45, ySpan = 0.36, xSpan = 0.82) => ({
  x: 0.5 + ((col + 0.5) / cols - 0.5) * xSpan,
  y: yMid + ((row + 0.5) / rows - 0.5) * ySpan,
});

/* ================================================================
   Matching Numbers — 9-column full-width board (Jad video 2026-12-26).
   Pair equal or sum-to-10 horizontally, vertically or diagonally.
   A line may pass through cleared (ghost) cells; consecutive numbers
   in reading order (end of row -> start of next) also pair.
   Cleared numbers stay as faint ghosts. Blue line + points popup.
   ================================================================ */
const MCOLS = 9;
type MCell = { v: number; cleared: boolean; added?: boolean };
type MDifficulty = 'easy' | 'normal' | 'hard';
const MCONFIG: Record<MDifficulty, { rows: number; adds: number; hints: number; undos: number; label: string }> = {
  easy: { rows: 5, adds: 6, hints: 5, undos: 5, label: 'EASY' },
  normal: { rows: 7, adds: 4, hints: 3, undos: 3, label: 'MEDIUM' },
  hard: { rows: 9, adds: 3, hints: 2, undos: 2, label: 'HARD' },
};
const M_MAX_ROWS = 14;
/** Level tier (0..9) slowly hardens the board: +1 row every 2 tiers,
 *  one fewer Add/Hint every 3 tiers (never below 1 of each). */
function mConfig(diff: MDifficulty, tier: number) {
  const base = MCONFIG[diff];
  return {
    rows: Math.min(12, base.rows + Math.floor(tier / 2)),
    adds: Math.max(1, base.adds - Math.floor(tier / 3)),
    hints: Math.max(1, base.hints - Math.floor(tier / 3)),
    undos: base.undos,
    label: base.label,
  };
}

function mPairOk(cells: MCell[], a: number, b: number): boolean {
  const ca = cells[a], cb = cells[b];
  if (!ca || !cb || ca.cleared || cb.cleared || a === b) return false;
  if (ca.v !== cb.v && ca.v + cb.v !== 10) return false;
  const ra = Math.floor(a / MCOLS), ka = a % MCOLS;
  const rb = Math.floor(b / MCOLS), kb = b % MCOLS;
  const dr = rb - ra, dc = kb - ka;
  // Straight line: horizontal, vertical or diagonal, every cell between
  // must already be cleared (ghost) — this is the long blue diagonal.
  if (dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc)) {
    const steps = Math.max(Math.abs(dr), Math.abs(dc));
    const sr = Math.sign(dr), sc = Math.sign(dc);
    for (let s = 1; s < steps; s++) {
      const mid = cells[(ra + sr * s) * MCOLS + (ka + sc * s)];
      if (mid && !mid.cleared) return false;
    }
    return true;
  }
  // Reading-order neighbours skipping cleared cells (row wrap).
  const lo = Math.min(a, b), hi = Math.max(a, b);
  for (let i = lo + 1; i < hi; i++) if (cells[i] && !cells[i].cleared) return false;
  return true;
}

function mFindPair(cells: MCell[]): [number, number] | null {
  const alive: number[] = [];
  cells.forEach((c, i) => { if (!c.cleared) alive.push(i); });
  for (const a of alive) for (const b of alive) if (b > a && mPairOk(cells, a, b)) return [a, b];
  return null;
}
function mPairCount(cells: MCell[], cap = 12): number {
  let n = 0;
  for (let i = 0; i < cells.length && n < cap; i++)
    for (let j = i + 1; j < cells.length && n < cap; j++)
      if (mPairOk(cells, i, j)) n++;
  return n;
}
function mNewBoard(rows: number): MCell[] {
  let best: MCell[] | null = null; let bestN = -1;
  for (let t = 0; t < 80; t++) {
    const cells: MCell[] = Array.from({ length: MCOLS * rows }, () => ({ v: 1 + rnd(9), cleared: false }));
    const n = mPairCount(cells);
    if (n >= 10) return cells;
    if (n > bestN) { bestN = n; best = cells; }
  }
  return best!;
}
/** Points: +1 base, +1 diagonal, +1 long line through ghosts, +1 sum-to-10. */
function mPoints(cells: MCell[], a: number, b: number): number {
  const ra = Math.floor(a / MCOLS), ka = a % MCOLS, rb = Math.floor(b / MCOLS), kb = b % MCOLS;
  const diag = ra !== rb && ka !== kb && Math.abs(rb - ra) === Math.abs(kb - ka);
  const dist = Math.max(Math.abs(rb - ra), Math.abs(kb - ka));
  return 1 + (diag ? 1 : 0) + (dist > 1 ? 1 : 0) + (cells[a].v + cells[b].v === 10 && cells[a].v !== cells[b].v ? 1 : 0);
}

type MSnap = { cells: MCell[]; score: number; adds: number; hints: number; stage: number };
const mClone = (cells: MCell[]) => cells.map((c) => ({ ...c }));

/* Resume-an-unfinished-game persistence + coin hint tokens (hub shop). */
const M_SAVE_KEY = 'ac-matching-game';
const HINT_TOKENS_KEY = 'ac-hint-tokens';
const mIsInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
function mValidCells(v: unknown): v is MCell[] {
  if (!Array.isArray(v) || v.length < MCOLS || v.length > MCOLS * M_MAX_ROWS || v.length % MCOLS !== 0) return false;
  return v.every((c) => !!c && typeof c === 'object'
    && mIsInt((c as MCell).v, 0, 9) && typeof (c as MCell).cleared === 'boolean'
    && ((c as MCell).added === undefined || typeof (c as MCell).added === 'boolean')
    && ((c as MCell).v > 0 || (c as MCell).cleared)); // 0 is only row padding
}
function mValidSnap(v: unknown): v is MSnap {
  if (!v || typeof v !== 'object') return false;
  const s = v as MSnap;
  return mValidCells(s.cells) && mIsInt(s.score, 0, 100000) && mIsInt(s.adds, 0, 99)
    && mIsInt(s.hints, 0, 99) && mIsInt(s.stage, 1, 100000);
}
type MSave = MSnap & {
  difficulty: MDifficulty; undos: number; undoStack: MSnap[];
  awardedScore: number; awardedStages: number[];
};
function mParseSave(raw: string | null): MSave | null {
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as Partial<MSave>;
    if (!g || typeof g !== 'object' || !mValidSnap(g as unknown)) return null;
    if (g.difficulty !== 'easy' && g.difficulty !== 'normal' && g.difficulty !== 'hard') return null;
    if (!mIsInt(g.undos, 0, 99) || !mIsInt(g.awardedScore, 0, 100000)) return null;
    if (!Array.isArray(g.undoStack) || g.undoStack.length > 20 || !g.undoStack.every(mValidSnap)) return null;
    if (!Array.isArray(g.awardedStages) || !g.awardedStages.every((n) => mIsInt(n, 1, 100000))) return null;
    // Only unfinished games resume: some numbers left and a way to move.
    if (!g.cells!.some((c) => !c.cleared)) return null;
    if (!mFindPair(g.cells!) && g.adds === 0) return null; // stuck = game over
    return g as MSave;
  } catch { return null; }
}
/** Token balance is stored as a plain number; tolerate a JSON-encoded one. */
async function loadHintTokens(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(HINT_TOKENS_KEY);
    if (raw == null) return 0;
    let v: unknown = raw;
    try { v = JSON.parse(raw); } catch {}
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { return 0; }
}

/**
 * One Matching number disc, fully animated on the native driver:
 *  - mount: staggered fade/rise deal-in (new Add rows cascade in too)
 *  - selected / in the pair line: spring lift; hint: breathing pulse
 *  - cleared: swells then settles back as a faint ghost (no snap)
 *  - value changes under it (a collapsed row shifted this cell up,
 *    undo, redeal): slides up from one row below while fading in, so
 *    rows glide into the gap instead of teleporting.
 */
function MCellDisc({ c, cs, h, index, isSel, isHint, inLine }: {
  c: MCell; cs: number; h?: number; index: number; isSel: boolean; isHint: boolean; inLine: boolean;
}) {
  const th = h ?? cs;
  const enter = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(1)).current;
  const clear = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const pulse = usePulse(isHint && !isSel && !inLine, 1.14, 560);
  const prev = useRef({ v: c.v, cleared: c.cleared });
  useEffect(() => {
    Animated.spring(enter, {
      toValue: 1, useNativeDriver: true, speed: 18, bounciness: 6,
      delay: Math.min(Math.floor(index / MCOLS), 6) * 45 + (index % MCOLS) * 22,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    Animated.spring(lift, { toValue: isSel || inLine ? 1.16 : 1, useNativeDriver: true, speed: 24, bounciness: 10 }).start();
  }, [isSel, inLine, lift]);
  useEffect(() => {
    const p = prev.current;
    if (c.cleared && !p.cleared) {
      // Pair just cleared: swell, then ease down to ghost size/opacity.
      Animated.sequence([
        Animated.timing(clear, { toValue: 1.28, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(clear, { toValue: 1, useNativeDriver: true, speed: 13, bounciness: 8 }),
      ]).start();
      Animated.timing(fade, { toValue: 0.5, duration: 540, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (!c.cleared && p.cleared) {
      Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
      Animated.sequence([
        Animated.timing(clear, { toValue: 0.78, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(clear, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 9 }),
      ]).start();
    } else if (c.v !== p.v) {
      // A different number slid into this slot (row collapse / undo):
      // start one row low and transparent-ish, glide up into place.
      shift.setValue(cs);
      Animated.timing(shift, { toValue: 0, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      clear.setValue(0.55);
      Animated.timing(clear, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }
    prev.current = { v: c.v, cleared: c.cleared };
  }, [c.v, c.cleared, cs, clear, shift, fade]);
  const highlighted = isSel || inLine || isHint;
  // Pastel tile per digit (render: coral / sky / mint / peach / lavender
  // cycling), dark teal number, gold ring when selected / hinted / paired.
  // Saturated candy tiles like the render (coral / sky / mint / peach /
  // lavender), each with a darker candy edge underneath.
  const TILE: [string, string][] = [
    ['#8FE3B0', '#3FA46A'], ['#C9A8F5', '#8A5FD6'], ['#FF9A8A', '#E05244'],
    ['#8ACBF5', '#3D8BD6'], ['#FFC078', '#E07F2E'], ['#8FE3B0', '#3FA46A'],
    ['#FFAB91', '#E06A44'], ['#93DDF0', '#3799BC'], ['#D3B3F7', '#9668D8'],
  ];
  const [tileBg, tileEdge] = TILE[(Math.max(1, c.v) - 1) % TILE.length];
  return (
    <Animated.View style={{
      width: cs * 0.97, height: th * 0.965, borderRadius: cs * 0.27, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      backgroundColor: c.cleared && !inLine ? 'rgba(255,255,255,0.4)' : tileBg,
      borderWidth: highlighted ? 3 : 1.5, borderColor: highlighted ? '#FFB800' : 'rgba(255,255,255,0.85)',
      borderBottomWidth: highlighted ? 5 : 4.5, borderBottomColor: highlighted ? '#C98A1B' : tileEdge,
      ...(highlighted ? { shadowColor: '#FFB800', shadowOpacity: 0.55, shadowRadius: 9, shadowOffset: { width: 0, height: 3 }, elevation: 7 } : shadow),
      opacity: Animated.multiply(fade, Animated.multiply(
        enter.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
        clear.interpolate({ inputRange: [0.55, 1], outputRange: [0.25, 1], extrapolate: 'clamp' }),
      )),
      transform: [
        { translateY: Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [cs * 0.45, 0] }), shift) },
        { scale: Animated.multiply(Animated.multiply(lift, pulse), Animated.multiply(clear, enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }))) },
      ],
    }}>
      {!c.cleared && <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.62)', 'rgba(255,255,255,0.08)', 'rgba(11,74,87,0.14)']}
        locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: cs * 0.26 }} />}
      {!c.cleared ? <View pointerEvents="none" style={{ position: 'absolute', left: cs * 0.1, top: cs * 0.05, width: cs * 0.54, height: cs * 0.24, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.72)', transform: [{ rotate: '-14deg' }] }} /> : null}
      {!c.cleared ? <View pointerEvents="none" style={{ position: 'absolute', left: cs * 0.08, right: cs * 0.08, bottom: cs * 0.07, height: cs * 0.1, borderRadius: 999, backgroundColor: 'rgba(11,74,87,0.14)' }} /> : null}
      {c.added && !c.cleared ? <View pointerEvents="none" style={{ position: 'absolute', right: cs * 0.09, top: cs * 0.09, width: Math.max(5, cs * 0.14), height: Math.max(5, cs * 0.14), borderRadius: 999, backgroundColor: '#00A9B5', borderWidth: 1, borderColor: '#FFFFFF' }} /> : null}
      <Text style={{ fontFamily: FONT2, fontSize: Math.round(Math.min(cs, th) * 0.71), lineHeight: Math.round(Math.min(cs, th) * 0.78),
        color: c.cleared ? 'rgba(11,74,87,0.3)' : '#0B4A57' }}>{c.v}</Text>
    </Animated.View>
  );
}

export function MatchingNumbersGame() {
  const prog = useLevel('matching');
  const { noteSolve, splash } = useMotivation();
  const { width, height } = useWindowDimensions();
  const [difficulty, setDifficulty] = useState<MDifficulty>('normal');
  const [cells, setCells] = useState<MCell[]>(() => mNewBoard(mConfig('normal', prog.tier).rows));
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [stage, setStage] = useState(1);
  const [adds, setAdds] = useState(mConfig('normal', prog.tier).adds);
  const [hints, setHints] = useState(mConfig('normal', prog.tier).hints);
  const [undos, setUndos] = useState(mConfig('normal', prog.tier).undos);
  const [hintPair, setHintPair] = useState<[number, number] | null>(null);
  const [line, setLine] = useState<{ a: number; b: number; pts: number } | null>(null);
  const [msg, setMsg] = useState('Pair equal or sum-to-10 — diagonals count!');
  const [undoStack, setUndoStack] = useState<MSnap[]>([]);
  const [hintTokens, setHintTokens] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const dirtyRef = useRef(false);     // player acted before the save loaded
  const restoredRef = useRef(false);  // resumed game: tier re-deal must not wipe it
  const winPendingRef = useRef(false); // stage cleared, next board not dealt yet
  const hintBusyRef = useRef(false);
  const lineAnim = useRef(new Animated.Value(0)).current;
  const popAnim = useRef(new Animated.Value(0)).current;
  const timers = useRef<any[]>([]);
  const busy = useRef(false);
  // XP guards: score high-water mark (undo + re-pair earns nothing twice)
  // and one stage-clear bonus per stage per run.
  const awardedScore = useRef(0);
  const awardedStages = useRef<Set<number>>(new Set());
  const appliedTier = useRef(prog.tier);
  const [stageCleared, setStageCleared] = useState(false);
  const pendingStage = useRef<{ fromStage: number; tier: number; advancePromise: Promise<number> } | null>(null);
  // Generation guards: a hint/line expiry timer must only clear the
  // hint/line it was scheduled for, never a newer one shown meanwhile.
  const hintGen = useRef(0);
  const lineGen = useRef(0);
  const advancing = useRef(false);

  useEffect(() => { if (!isProofSeed()) loadBest('matching').then(setBest); return () => timers.current.forEach(clearTimeout); }, []);
  // Restore an unfinished game (and the hint-token balance) on mount.
  useEffect(() => {
    let alive = true;
    if (isProofSeed()) { setHydrated(true); return () => { alive = false; }; } // proof: no resume load
    loadHintTokens().then((n) => { if (alive) setHintTokens(n); });
    AsyncStorage.getItem(M_SAVE_KEY)
      .then((raw) => {
        if (!alive || dirtyRef.current) return;
        const g = mParseSave(raw);
        if (!g) { if (raw) AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); return; }
        restoredRef.current = true;
        awardedScore.current = g.awardedScore;
        awardedStages.current = new Set(g.awardedStages);
        setDifficulty(g.difficulty); setCells(mClone(g.cells)); setScore(g.score);
        setStage(g.stage); setAdds(g.adds); setHints(g.hints); setUndos(g.undos);
        setUndoStack(g.undoStack.map((s) => ({ ...s, cells: mClone(s.cells) })));
        setSel(null); setHintPair(null); setLine(null);
        setMsg('Welcome back — game resumed!');
      })
      .catch(() => {})
      .finally(() => { if (alive) setHydrated(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (score > best) { setBest(score); if (!isProofSeed()) saveBest('matching', score); } }, [score, best]);

  const alive = cells.filter((c) => !c.cleared).length;
  const won = alive === 0;
  const pair = useMemo(() => (won ? null : mFindPair(cells)), [cells, won]);
  const stuck = !won && !pair && adds === 0;
  useEffect(() => { setTension(stuck ? 0.9 : !pair && adds<=1 && !won ? 0.65 : 0); return () => setTension(0); }, [stuck, pair, adds, won]);

  // Persist the full game on every change; a won/stuck game clears the save
  // instead, so only unfinished games ever resume.
  useEffect(() => {
    if (!hydrated || isProofSeed()) return; // proof: never save over a real resume
    if (won || stuck || winPendingRef.current) {
      AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {});
      return;
    }
    const save: MSave = {
      difficulty, cells, score, stage, adds, hints, undos, undoStack,
      awardedScore: awardedScore.current, awardedStages: [...awardedStages.current],
    };
    AsyncStorage.setItem(M_SAVE_KEY, JSON.stringify(save)).catch(() => {});
  }, [hydrated, won, stuck, difficulty, cells, score, stage, adds, hints, undos, undoStack]);

  // Hero board: ~95% of the width, 10 tall rows of big candy tiles (render
  // shows 8; 10 keeps Add-rows room). Height budget reserves the shell
  // scenery header/bottom (~248), XP line, one chip row, the render pill
  // buttons and the in-flow ad banner (~70) so nothing clips.
  const boardW = Math.min(Math.round(width * 0.96), 560);
  const dataRows = Math.max(1, Math.ceil(cells.length / MCOLS));
  // Render board is the hero: 9 tall rows of chunky rectangular candy
  // tiles (no stat/instruction rows above it any more), shrinking back
  // toward square only when Add-rows push the data past 9 rows.
  const displayRows = Math.max(8, dataRows);
  const cs = Math.max(26, Math.floor((boardW + 6) / MCOLS));
  // Fill the vertical space the render board occupies: chunky tall tiles
  // (up to ~1.42x width) instead of square tiles over empty pale rows.
  const csH = Math.max(30, Math.min(Math.round(cs * 1.68), Math.floor((height - 262) / displayRows)));
  const gridW = cs * MCOLS, gridH = csH * displayRows;
  const center = (i: number) => ({ x: (i % MCOLS) * cs + cs / 2, y: Math.floor(i / MCOLS) * csH + csH / 2 });

  const reset = (diff: MDifficulty = difficulty, keepScore = false, tierOverride?: number) => {
    if (hintBusyRef.current) return; // token spend in flight
    dirtyRef.current = true; restoredRef.current = false; winPendingRef.current = false;
    pendingStage.current = null; setStageCleared(false); advancing.current = false;
    AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); // clear old save; effect saves the fresh game
    timers.current.forEach(clearTimeout); busy.current = false;
    appliedTier.current = tierOverride ?? prog.tier;
    const cfg = mConfig(diff, tierOverride ?? prog.tier);
    setDifficulty(diff); setCells(mNewBoard(cfg.rows)); setSel(null);
    if (!keepScore) { setScore(0); setStage(1); awardedScore.current = 0; awardedStages.current = new Set(); }
    setAdds(cfg.adds); setHints(cfg.hints); setUndos(cfg.undos);
    setHintPair(null); setLine(null); setUndoStack([]);
    setMsg('Pair equal or sum-to-10 — diagonals count!');
  };
  useEffect(() => {
    if (!restoredRef.current && prog.tier !== appliedTier.current && score === 0 && undoStack.length === 0) reset(difficulty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.tier]);
  const cycleMode = () => {
    const order: MDifficulty[] = ['easy', 'normal', 'hard'];
    reset(order[(order.indexOf(difficulty) + 1) % 3]);
  };
  const snap = (): MSnap => ({ cells: mClone(cells), score, adds, hints, stage });

  /** Deal the next stage at the advanced level's tier (once only). */
  const goNextStage = async () => {
    const pending = pendingStage.current;
    if (!pending || advancing.current) return;
    advancing.current = true;
    // Wait for the level advance so the new stage deals at the harder tier
    // even on a fast Next Level tap (bounded: never hang the button).
    try {
      const level = await Promise.race([
        pending.advancePromise,
        new Promise<number>((res) => setTimeout(() => res(-1), 900)),
      ]);
      if (level > 0) pending.tier = tierForLevel(level);
    } catch {}
    if (pendingStage.current !== pending) { advancing.current = false; return; }
    pendingStage.current = null;
    advancing.current = false;
    timers.current.forEach(clearTimeout);
    winPendingRef.current = false;
    setStageCleared(false);
    setStage(pending.fromStage + 1);
    appliedTier.current = pending.tier;
    const cfg = mConfig(difficulty, pending.tier);
    setCells(mNewBoard(cfg.rows));
    setAdds(cfg.adds); setHints((h) => Math.min(cfg.hints + 1, h + 1)); setUndos((u) => u + 1);
    setUndoStack([]); setLine(null); setSel(null); setHintPair(null); busy.current = false;
    setMsg(`Stage ${pending.fromStage + 1} — pair equal or sum-to-10!`);
  };

  const tap = (i: number) => {
    if (busy.current || hintBusyRef.current || won || stuck || cells[i]?.cleared) return;
    dirtyRef.current = true;
    hintGen.current += 1; setHintPair(null);
    if (sel == null || sel === i) { setSel(sel === i ? null : i); buzz('light'); playGameSound('matching', 'tap'); return; }
    if (!mPairOk(cells, sel, i)) {
      const hasPartner = cells.some((c, j) => !c.cleared && mPairOk(cells, i, j));
      if (hasPartner) setSel(i);
      else { buzz('error'); playGameSound('matching', 'error'); setMsg('No partner for that one yet — try Add.'); }
      return;
    }
    const a = sel, b = i, pts = mPoints(cells, a, b);
    setUndoStack((s) => [...s.slice(-19), snap()]);
    busy.current = true; setLine({ a, b, pts }); setSel(null);
    const myLineGen = ++lineGen.current;
    noteSolve();
    lineAnim.setValue(0); popAnim.setValue(0);
    // Line draws A->B with an ease-out (fast launch, gentle landing),
    // holds while the pair clears, then fades — see renderLine's
    // interpolations. Points popup floats up on the same clock.
    Animated.parallel([
      Animated.timing(lineAnim, { toValue: 1, duration: 720, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(popAnim, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
    // Pair cleared: sparkle at the line's midpoint; a diagonal or long
    // through-ghosts line earns the bigger stars burst.
    const diag = Math.floor(a / MCOLS) !== Math.floor(b / MCOLS) && a % MCOLS !== b % MCOLS;
    const longLine = Math.max(Math.abs(Math.floor(b / MCOLS) - Math.floor(a / MCOLS)), Math.abs((b % MCOLS) - (a % MCOLS))) > 1;
    const mid = fxAt(((a % MCOLS) + (b % MCOLS)) / 2, (Math.floor(a / MCOLS) + Math.floor(b / MCOLS)) / 2, MCOLS, displayRows, 0.48, 0.5, 0.9);
    if (diag || longLine) burst('stars', { ...mid, count: 26, power: 1.1 });
    else burst('sparkle', { ...mid, count: 16, power: 0.7 });
    buzz('success'); playGameSound('matching', 'merge');
    timers.current.push(setTimeout(() => {
      const next = mClone(cells);
      next[a].cleared = true; next[b].cleared = true;
      // Fully cleared rows collapse away (ghosts above stay for diagonals).
      const kept: MCell[] = []; let collapsed = 0;
      for (let r = 0; r < next.length / MCOLS; r++) {
        const row = next.slice(r * MCOLS, (r + 1) * MCOLS);
        if (row.every((c) => c.cleared)) collapsed++; else kept.push(...row);
      }
      const clearedAll = kept.every((c) => c.cleared);
      const gained = pts + collapsed * 2;
      // Award only score beyond the high-water mark, so undo/re-pair
      // (or replaying a collapsed row) cannot farm XP.
      const newScore = score + gained;
      if (newScore > awardedScore.current) { prog.award(newScore - awardedScore.current); awardedScore.current = newScore; }
      setScore(newScore);
      setMsg(collapsed > 0 ? `Row cleared! +${pts + collapsed * 2}` : `+${pts}`);
      if (clearedAll) {
        winPendingRef.current = true;
        AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); // won: nothing to resume
        playGameSound('matching', 'win');
        if (!awardedStages.current.has(stage)) { awardedStages.current.add(stage); prog.award(15 + stage * 5); }
        setMsg(`Stage ${stage} cleared!`);
        setStageCleared(true);
        // Stage clear advances the actual level too; the next stage is
        // dealt at the new level's (harder) tier. Auto-advances after a
        // beat, or immediately via the Next Level button.
        const advancePromise = prog.advance();
        pendingStage.current = { fromStage: stage, tier: prog.tier, advancePromise };
        void advancePromise.then((level) => {
          if (pendingStage.current?.fromStage === stage) pendingStage.current.tier = tierForLevel(level);
        }).catch(() => {});
        timers.current.push(setTimeout(() => goNextStage(), 1400));
      } else { setCells(kept); busy.current = false; }
      timers.current.push(setTimeout(() => { if (lineGen.current === myLineGen) setLine(null); }, 420));
    }, 340));
  };

  const undo = () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current || undos === 0 || undoStack.length === 0) { if (undos === 0) setMsg('No undos left.'); return; }
    const s = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setCells(mClone(s.cells)); setScore(s.score); setAdds(s.adds); setHints(s.hints); setStage(s.stage);
    setUndos(undos - 1); setSel(null); hintGen.current += 1; setHintPair(null); lineGen.current += 1; setLine(null); playGameSound('matching', 'move');
    setMsg('Undone.');
  };

  const addNumbers = () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current || adds === 0 || won) return;
    const rest = cells.filter((c) => !c.cleared);
    if (!rest.length) return;
    const room = MCOLS * M_MAX_ROWS - cells.length;
    if (room < MCOLS) { buzz('error'); playGameSound('matching', 'error'); setMsg('Board full — clear pairs before adding.'); return; }
    setUndoStack((s) => [...s.slice(-19), snap()]);
    const addCount = Math.min(rest.length, room);
    const added = rest.slice(rest.length - addCount).map((c) => ({ v: c.v, cleared: false, added: true }));
    const next = [...mClone(cells), ...added];
    while (next.length % MCOLS !== 0) next.push({ v: 0, cleared: true });
    if (!mFindPair(next) && addCount >= 2) {
      // Two equal neighbours in reading order always pair; merely copying
      // the last number once did not guarantee a legal pair.
      next[cells.length] = { v: rest[rest.length - 1].v, cleared: false, added: true };
      next[cells.length + 1] = { v: rest[rest.length - 1].v, cleared: false, added: true };
    }
    setCells(next); setAdds(adds - 1); setSel(null); hintGen.current += 1; setHintPair(null); playGameSound('matching', 'drop');
    setMsg('Numbers added below (blue).');
  };

  const useHint = async () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current) return;
    if (hintPair) { setMsg('Hint already showing.'); return; }
    if (!pair) { setMsg(adds > 0 ? 'No pairs left — tap Add!' : 'No pairs left.'); return; }
    if (hints > 0) {
      setHints(hints - 1);
    } else {
      // Free hints exhausted: spend 1 coin hint token (fresh read, so a
      // hub-shop purchase is honoured), else point at the shop.
      hintBusyRef.current = true;
      const tokens = await loadHintTokens();
      setHintTokens(tokens);
      if (tokens <= 0) {
        hintBusyRef.current = false;
        buzz('error'); playGameSound('matching', 'error');
        setMsg('No hints left — buy hint tokens in the hub shop.');
        return;
      }
      await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
      setHintTokens(tokens - 1);
      hintBusyRef.current = false;
    }
    setHintPair(pair); setSel(null); playGameSound('matching', 'tap');
    setMsg('Hint: pair the two gold numbers.');
    const myHintGen = ++hintGen.current;
    timers.current.push(setTimeout(() => { if (hintGen.current === myHintGen) setHintPair(null); }, 3000));
  };

  const lineGeom = (a: number, b: number) => {
    const p = center(a), q = center(b);
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    return { p, q, len, ang, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
  };
  const renderLine = (a: number, b: number, color: string, animated: boolean) => {
    const g = lineGeom(a, b);
    const inner = (
      <>
        <Animated.View style={{
          position: 'absolute', left: g.p.x, top: g.p.y - 3.5, width: g.len, height: 7, borderRadius: 4,
          backgroundColor: color,
          // Draw on in the first ~45% of the clock, hold, then fade out
          // as the cleared pair settles into ghosts.
          opacity: animated
            ? lineAnim.interpolate({ inputRange: [0, 0.12, 0.68, 1], outputRange: [0, 1, 1, 0] })
            : 0.85,
          transform: [{ translateX: -g.len / 2 }, { rotate: `${g.ang}rad` }, { translateX: g.len / 2 },
            ...(animated ? [{ scaleX: lineAnim.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 1, 1] }) }] : [])],
        }} />
        {[g.p, g.q].map((pt, k) => (
          <Animated.View key={k} style={{
            position: 'absolute', left: pt.x - 7, top: pt.y - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: color,
            opacity: animated ? lineAnim.interpolate({ inputRange: [0, 0.12, 0.68, 1], outputRange: [0, 1, 1, 0] }) : 0.85,
            transform: animated
              ? [{ scale: lineAnim.interpolate({ inputRange: [0, k === 0 ? 0.18 : 0.45, 0.68, 1], outputRange: [0.2, 1.25, 1, 0.6] }) }]
              : [{ scale: 1 }],
          }} />
        ))}
      </>
    );
    // Hint line fades/rises in; the pair line runs its own clock.
    return animated ? (
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: gridW, height: gridH }}>{inner}</View>
    ) : (
      <RiseIn rise={0} style={{ position: 'absolute', left: 0, top: 0, width: gridW, height: gridH }}>{inner}</RiseIn>
    );
  };

  // Render pill buttons: white glossy pill, teal icon disc, label, count badge.
  const bigBtn = (label: string, count: number | null, onPress: () => void, disabled: boolean) => (
    <Pressable onPress={() => {
        onPress();
        const placement = interstitialPlacementForLabel(label);
        if (placement) setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
      }} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={{ flex: 1, height: 52, borderRadius: 999, backgroundColor: '#FFFFFF', opacity: disabled ? 0.45 : 1,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, overflow: 'hidden',
        borderWidth: 2, borderColor: '#12B5A5', borderTopColor: '#BFF3EC', borderBottomWidth: 4.5, borderBottomColor: '#0B7C86', ...shadow }}>
      <LinearGradient pointerEvents="none" colors={GRAD.panel} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View pointerEvents="none" style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#12B5A5', borderBottomWidth: 3, borderBottomColor: '#0B7C86' }}>
        <LinearGradient pointerEvents="none" colors={GRAD.teal} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 18 }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 6, top: 3, width: 16, height: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-14deg' }] }} />
        <Icon name={label.startsWith('Undo') ? 'undo' : label.startsWith('Hint') ? 'hint' : 'add'} size={21} color="#FFFFFF" />
      </View>
      <Text style={{ fontFamily: FONT, fontSize: 16, color: '#0B5A66' }}>{label}</Text>
      {count != null && (
        <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.gold, borderWidth: 1.5, borderColor: '#B97F06', borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ fontFamily: FONT2, fontSize: 13, color: C.ink }}>{count}</Text>
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={{ flex: 1, justifyContent: 'space-between', alignItems: 'center', gap: 6, width: boardW, alignSelf: 'center' }}>
      {/* Tall full-width board */}
      <View style={{ width: gridW, height: gridH, backgroundColor: '#FFFFFF', borderRadius: 26, borderWidth: 3.5, borderColor: '#7FD8DC', borderTopColor: '#E0F7F8', borderBottomWidth: 6, borderBottomColor: '#2AA5B5', overflow: 'hidden', ...shadow }}>
        <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#F2FBFC', '#DFF3F8']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        {/* After the opaque cream gradient (it would hide the texture),
            still behind every cell. Parent already clips (overflow hidden). */}
        <BoardTexture tint="rgba(0,150,170,0.07)" radius={22} />
        {Array.from({ length: displayRows * MCOLS }, (_, i) => {
          const c = cells[i];
          const isSel = sel === i;
          const isHint = hintPair != null && (hintPair[0] === i || hintPair[1] === i);
          const inLine = line != null && (line.a === i || line.b === i);
          return (
            <Pressable key={i} disabled={!c || c.cleared} onPress={() => tap(i)}
              accessibilityRole="button" accessibilityLabel={!c ? 'empty' : c.cleared ? `cleared ${c.v}` : `number ${c.v}`}
              style={{ position: 'absolute', left: (i % MCOLS) * cs, top: Math.floor(i / MCOLS) * csH, width: cs, height: csH,
                borderRightWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(0,150,170,0.07)',
                alignItems: 'center', justifyContent: 'center' }}>
              {c && c.v > 0 && (
                <MCellDisc c={c} cs={cs} h={csH} index={i} isSel={isSel} isHint={isHint} inLine={inLine} />
              )}
            </Pressable>
          );
        })}
        {hintPair && renderLine(hintPair[0], hintPair[1], '#E8A33D', false)}
        {line && renderLine(line.a, line.b, '#00A9B5', true)}
        {line && (() => { const g = lineGeom(line.a, line.b); return (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: g.mx - 24, top: g.my - 16, width: 48, alignItems: 'center',
            opacity: popAnim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateY: popAnim.interpolate({ inputRange: [0, 1], outputRange: [6, -26] }) }] }}>
            <View style={{ backgroundColor: '#00A9B5', borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)', borderBottomWidth: 3, borderBottomColor: '#0B7C86', paddingHorizontal: 9, paddingVertical: 2, ...shadow }}>
              <Text style={{ fontFamily: FONT2, fontSize: 16, color: '#FFF' }}>+{line.pts}</Text>
            </View>
          </Animated.View> ); })()}
        {(stageCleared || won || stuck) ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: gridH * 0.36, zIndex: 20, alignItems: 'center' }}>
            <Banner text={stuck ? 'No moves left — game over' : `Stage ${stage} cleared!`} tone={stuck ? 'red' : 'teal'} />
          </View>
        ) : (!msg.startsWith('Pair equal') && !msg.includes('pair equal or sum-to-10') ? <MsgToast text={msg} bottom /> : null)}
      </View>

      {/* Render Undo / Hint / Add pills (end-state actions take their place) */}
      {(stageCleared || won) ? (
        <View style={{ flexDirection: 'row', width: gridW, gap: 8 }}>
          <TinyChip label="Next Level" gold flex onPress={goNextStage} />
        </View>
      ) : stuck ? (
        <View style={{ flexDirection: 'row', width: gridW, gap: 8 }}>
          <TinyChip label="Retry" gold flex onPress={() => reset(difficulty, true)} />
          <TinyChip label="New Game" flex onPress={() => reset()} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', width: gridW, gap: 8 }}>
          {bigBtn('Undo', undos, undo, undos === 0 || undoStack.length === 0)}
          {bigBtn(hints > 0 ? 'Hint' : `Hint·${hintTokens}`, hints > 0 ? hints : hintTokens, useHint, false)}
          {bigBtn('Add', adds, addNumbers, adds === 0 || won)}
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', width: gridW, paddingHorizontal: 4 }}>
        <Pressable onPress={cycleMode} accessibilityRole="button" accessibilityLabel="Change difficulty" hitSlop={8}>
          <Text style={{ fontFamily: FONT, fontSize: 10.5, letterSpacing: 0.4, color: C.muted, opacity: 0.72 }}>{MCONFIG[difficulty].label} · Score {score} · Stage {stage} · {alive} left · Best {best}</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => reset()} accessibilityRole="button" accessibilityLabel="Restart" hitSlop={8}>
          <Text style={{ fontFamily: FONT, fontSize: 10.5, color: '#0B7C86', opacity: 0.8 }}>Restart</Text>
        </Pressable>
      </View>
      <View style={{ width: gridW }}><AdBanner placement="bannerBottom" /></View>
      {splash}
    </View>
  );
}

/* ================================================================
   Warship — 8x8 naval battle vs a hunt/target AI.
   ================================================================ */
const WS = 8;
const FLEET = [4, 3, 3, 2];

function placeFleet(): number[][] {
  for (;;) {
    const blocked = new Set<number>();
    const ships: number[][] = [];
    let ok = true;
    for (const len of FLEET) {
      let placed: number[] | null = null;
      for (let attempt = 0; attempt < 200 && !placed; attempt++) {
        const horiz = rnd(2) === 0;
        const r = rnd(horiz ? WS : WS - len + 1);
        const c = rnd(horiz ? WS - len + 1 : WS);
        const cells = Array.from({ length: len }, (_, k) => (horiz ? r * WS + c + k : (r + k) * WS + c));
        if (cells.every((x) => !blocked.has(x))) placed = cells;
      }
      if (!placed) { ok = false; break; }
      ships.push(placed);
      placed.forEach((x) => {
        const r = Math.floor(x / WS), c = x % WS;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < WS && nc >= 0 && nc < WS) blocked.add(nr * WS + nc);
        }
      });
    }
    if (ok) return ships;
  }
}

const shipAt = (ships: number[][], idx: number) => ships.findIndex((s) => s.includes(idx));
const shipSunk = (ship: number[], shots: boolean[]) => ship.every((x) => shots[x]);
const halo=(ship:number[])=>{const s=new Set<number>(); ship.forEach(x=>{const r=Math.floor(x/WS),c=x%WS; for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const nr=r+dr,nc=c+dc; if(nr>=0&&nr<WS&&nc>=0&&nc<WS)s.add(nr*WS+nc);}}); return [...s];};
const fleetSunk = (ships: number[][], shots: boolean[]) => ships.every((s) => shipSunk(s, shots));

type WDifficulty = 'easy' | 'normal' | 'hard';

/**
 * Probability-density target. Only uses information the shooter legitimately
 * knows (their shots, revealed water around sunk ships, and which of their
 * shots hit / sank) — never the hidden positions of unsunk ships.
 */
function densityTarget(ships: number[][], shots: boolean[], revealed: boolean[]): number | null {
  const hits: number[] = [];
  const remaining: number[] = [];
  ships.forEach((ship) => {
    if (shipSunk(ship, shots)) return;
    remaining.push(ship.length);
    ship.forEach((x) => { if (shots[x]) hits.push(x); });
  });
  const hitSet = new Set(hits);
  const blocked = new Set<number>();
  for (let i = 0; i < WS * WS; i++) if ((shots[i] || revealed[i]) && !hitSet.has(i)) blocked.add(i);
  // Ships never touch, so diagonals of a hit are guaranteed water.
  hits.forEach((x) => {
    const r = Math.floor(x / WS), c = x % WS;
    [[r - 1, c - 1], [r - 1, c + 1], [r + 1, c - 1], [r + 1, c + 1]].forEach(([nr, nc]) => {
      if (nr >= 0 && nr < WS && nc >= 0 && nc < WS) blocked.add(nr * WS + nc);
    });
  });
  const scores = Array(WS * WS).fill(0);
  remaining.forEach((len) => {
    for (let r = 0; r < WS; r++) for (let c = 0; c < WS; c++) {
      [true, false].forEach((horiz) => {
        if (horiz ? c + len > WS : r + len > WS) return;
        const cells = Array.from({ length: len }, (_, k) => (horiz ? r * WS + c + k : (r + k) * WS + c));
        if (cells.some((x) => blocked.has(x))) return;
        // All current hits belong to one ship (ships cannot touch), so a
        // candidate placement must cover every hit.
        if (hits.length > 0 && !hits.every((h) => cells.includes(h))) return;
        cells.forEach((x) => { if (!shots[x] && !revealed[x]) scores[x] += 1; });
      });
    }
  });
  let best = 0;
  const top: number[] = [];
  scores.forEach((v, i) => {
    if (shots[i] || revealed[i]) return;
    if (v > best) { best = v; top.length = 0; top.push(i); }
    else if (v === best && v > 0) top.push(i);
  });
  return top.length > 0 ? top[rnd(top.length)] : null;
}

function aiChooseTarget(myShips: number[][], aiShots: boolean[], aiRevealed: boolean[], difficulty: WDifficulty, tier = 0): number {
  const free = (i: number) => i >= 0 && i < WS * WS && !aiShots[i] && !aiRevealed[i];
  // Tier 0..9 slowly sharpens shot selection: Normal/Easy lean on the
  // probability-density target more often, Easy's random shots fade out.
  const densityChance = difficulty === 'hard' ? 100 : difficulty === 'normal' ? tier * 9 : Math.max(0, (tier - 3) * 7);
  if (rnd(100) < densityChance) {
    const t = densityTarget(myShips, aiShots, aiRevealed);
    if (t != null) return t;
  }
  if (difficulty === 'easy' && rnd(100) < Math.max(5, 35 - tier * 4)) {
    const pool: number[] = [];
    for (let i = 0; i < WS * WS; i++) if (free(i)) pool.push(i);
    return pool[rnd(pool.length)];
  }
  const unsunkHits: number[] = [];
  myShips.forEach((s) => {
    if (!shipSunk(s, aiShots)) s.forEach((x) => { if (aiShots[x]) unsunkHits.push(x); });
  });
  if (unsunkHits.length > 0) {
    // Extend a known line first.
    const rows = unsunkHits.map((x) => Math.floor(x / WS));
    const cols = unsunkHits.map((x) => x % WS);
    const ends: number[] = [];
    if (unsunkHits.length >= 2 && rows.every((r) => r === rows[0])) {
      if (Math.min(...cols) > 0) ends.push(rows[0] * WS + Math.min(...cols) - 1);
      if (Math.max(...cols) < WS - 1) ends.push(rows[0] * WS + Math.max(...cols) + 1);
    } else if (unsunkHits.length >= 2 && cols.every((c) => c === cols[0])) {
      if (Math.min(...rows) > 0) ends.push((Math.min(...rows) - 1) * WS + cols[0]);
      if (Math.max(...rows) < WS - 1) ends.push((Math.max(...rows) + 1) * WS + cols[0]);
    }
    const validEnds = ends.filter((i) => free(i));
    if (validEnds.length > 0) return validEnds[rnd(validEnds.length)];
    const around: number[] = [];
    unsunkHits.forEach((x) => {
      const r = Math.floor(x / WS), c = x % WS;
      [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].forEach(([nr, nc]) => {
        if (nr >= 0 && nr < WS && nc >= 0 && nc < WS && free(nr * WS + nc)) around.push(nr * WS + nc);
      });
    });
    if (around.length > 0) return around[rnd(around.length)];
  }
  // Hunt on a checkerboard pattern.
  const parity: number[] = [];
  const rest: number[] = [];
  for (let i = 0; i < WS * WS; i++) {
    if (!free(i)) continue;
    if ((Math.floor(i / WS) + (i % WS)) % 2 === 0) parity.push(i); else rest.push(i);
  }
  const pool = difficulty === 'easy' && tier < 4 ? [...parity, ...rest] : parity.length > 0 ? parity : rest;
  return pool[rnd(pool.length)];
}


/**
 * Illustrated ship silhouette spanning its cells (drawn with Views, no
 * emoji): pointed bow, flat stern with wake, deck, bridge, mast and
 * turrets with barrels. Drawn once in canonical horizontal form (bow to
 * the right) and rotated 90 degrees for vertical ships. Hit cells get a
 * drawn burst; sunk ships go dark red/grey, tilt, and smoke.
 * Only ever rendered for ships the viewer may see whole: their own fleet,
 * or enemy ships already sunk (an unsunk enemy hull would leak position).
 */
function HitBurst({ size }: { size: number }) {
  const d = size * 0.92;
  // Starburst explosion: orange spikes, yellow inner star, white-hot core.
  const spikes = (len: number, w: number, color: string, rot: number) =>
    [0, 45, 90, 135].map((deg) => (
      <View key={`${color}-${deg}`} style={{
        position: 'absolute', width: len, height: w, borderRadius: w / 2,
        backgroundColor: color, transform: [{ rotate: `${deg + rot}deg` }],
      }} />
    ));
  return (
    <View pointerEvents="none" style={{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }}>
      {spikes(d, d * 0.3, '#F2600C', 0)}
      {spikes(d * 0.78, d * 0.26, '#F97316', 22)}
      {spikes(d * 0.58, d * 0.24, '#FACC15', 0)}
      <View style={{ position: 'absolute', width: d * 0.34, height: d * 0.34, borderRadius: d * 0.17, backgroundColor: '#FFF7E0' }} />
      <View style={{ position: 'absolute', width: d * 0.18, height: d * 0.18, borderRadius: d * 0.09, backgroundColor: '#FFFFFF' }} />
    </View>
  );
}

/** Render fleet colours: orange / teal / blue / yellow hulls, tan decks. */
const WARSHIP_PALETTE = [
  { hull: '#F2762E', deck: '#FFE0B8', shade: '#C24E12' },
  { hull: '#0FA3A3', deck: '#F0DCA8', shade: '#0B7C86' },
  { hull: '#1499C9', deck: '#F0DCA8', shade: '#0B6E96' },
  { hull: '#F2B705', deck: '#FFF0C2', shade: '#C98A06' },
];

/**
 * One-shot impact effect for the most recent Warship shot: an expanding
 * shockwave ring, splash droplets arcing up and out (miss) or a burst
 * flash (hit/sunk), and rising smoke for a sinking. Keyed by shot
 * sequence at the call site so each shot replays it; runs entirely on
 * the native driver and leaves nothing behind.
 */
function ShotFx({ size, result }: { size: number; result: 'miss' | 'hit' | 'sunk' }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 780, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a]);
  const ringColor = result === 'miss' ? 'rgba(224,242,254,0.95)' : result === 'sunk' ? '#FCA5A5' : '#FDE68A';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center', zIndex: 8 }}>
      {/* Shockwave ring */}
      <Animated.View style={{
        position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36,
        borderWidth: Math.max(2, size * 0.07), borderColor: ringColor,
        opacity: a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.95, 0.7, 0] }),
        transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1.55] }) }],
      }} />
      {/* Second, slower ripple */}
      <Animated.View style={{
        position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36,
        borderWidth: Math.max(1.5, size * 0.045), borderColor: ringColor,
        opacity: a.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.55, 0] }),
        transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.25] }) }],
      }} />
      {/* Splash / spark droplets arcing out and falling back */}
      {[-0.42, -0.18, 0.05, 0.28, 0.46].map((fx, k) => (
        <Animated.View key={k} style={{
          position: 'absolute', left: size / 2 - size * 0.045, top: size / 2 - size * 0.045,
          width: size * 0.09, height: size * 0.09, borderRadius: size * 0.045,
          backgroundColor: result === 'miss' ? '#E0F2FE' : k % 2 ? '#FACC15' : '#F97316',
          opacity: a.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 0.9, 0] }),
          transform: [
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, fx * size] }) },
            { translateY: a.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, -size * (0.34 + (k % 3) * 0.09), size * 0.16] }) },
            { scale: a.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.6, 1.15, 0.5] }) },
          ],
        }} />
      ))}
      {result !== 'miss' && (
        <Animated.View style={{
          opacity: a.interpolate({ inputRange: [0, 0.3, 0.75, 1], outputRange: [1, 1, 0.85, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 0.35, 0.6, 1], outputRange: [0.3, 1.35, 1.05, 1] }) }],
        }}>
          <HitBurst size={size} />
        </Animated.View>
      )}
      {result === 'sunk' && [0, 1, 2].map((k) => (
        <Animated.View key={`smoke-${k}`} style={{
          position: 'absolute', left: size * (0.3 + k * 0.16), top: size * 0.34,
          width: size * 0.3, height: size * 0.3, borderRadius: size * 0.15,
          backgroundColor: 'rgba(148,163,184,0.7)',
          opacity: a.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.75, 0] }),
          transform: [
            { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -size * (0.55 + k * 0.14)] }) },
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, (k - 1) * size * 0.12] }) },
            { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.5] }) },
          ],
        }} />
      ))}
    </View>
  );
}

/** Pulsing aim reticle / hint marker (breathes instead of sitting static). */
function AimMark({ size, hint }: { size: number; hint?: boolean }) {
  const pulse = usePulse(true, 1.18, 540);
  const color = hint ? '#8A5FD6' : '#E09A06';
  const d = size * 0.78;
  return (
    <Animated.View pointerEvents="none" style={{ width: d, height: d, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pulse }] }}>
      <View style={{ position: 'absolute', width: d, height: d, borderRadius: d / 2, borderWidth: Math.max(2.5, size * 0.07), borderColor: color, backgroundColor: hint ? 'rgba(196,165,255,0.25)' : 'rgba(255,201,60,0.25)' }} />
      {hint
        ? <Text style={{ fontFamily: FONT2, fontSize: Math.round(size * 0.5), color }}>?</Text>
        : <>
            <View style={{ position: 'absolute', width: d * 0.62, height: Math.max(2.5, size * 0.07), borderRadius: 2, backgroundColor: color }} />
            <View style={{ position: 'absolute', width: Math.max(2.5, size * 0.07), height: d * 0.62, borderRadius: 2, backgroundColor: color }} />
            <View style={{ position: 'absolute', width: size * 0.16, height: size * 0.16, borderRadius: size * 0.08, backgroundColor: '#F2600C', borderWidth: 1.5, borderColor: '#FFFFFF' }} />
          </>}
    </Animated.View>
  );
}

/** Miss marker: concentric splash rings + foam droplets (drawn, no
 *  centre dot — the old splash sprite read as an eye on the board). */
function SplashMark({ size }: { size: number }) {
  const w = size * 1.5, h = size * 0.92;
  return (
    <View pointerEvents="none" style={{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }}>
      {[1, 0.68, 0.4].map((k, i) => (
        <View key={i} style={{
          position: 'absolute', width: w * k, height: h * k, borderRadius: 999,
          borderWidth: Math.max(2, size * (i === 0 ? 0.055 : 0.045)),
          borderColor: i === 1 ? 'rgba(224,242,254,0.95)' : 'rgba(255,255,255,0.9)',
          backgroundColor: i === 2 ? 'rgba(186,240,253,0.35)' : 'transparent',
        }} />
      ))}
      {[-0.3, -0.12, 0.08, 0.28].map((fx, i) => (
        <View key={`d-${i}`} style={{
          position: 'absolute', left: w / 2 + fx * w - size * 0.045,
          top: h * (0.08 + (i % 2) * 0.14),
          width: size * 0.09, height: size * 0.13, borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.95)',
          transform: [{ rotate: `${fx * 70}deg` }],
        }} />
      ))}
    </View>
  );
}

/**
 * Deterministic per-cell water detail (wave crest / bubble / sparkle) so
 * the unshot enemy board reads as ocean, not pale empty tiles. Purely
 * decorative and keyed by cell index only — it must never encode ship
 * position, so the pattern is identical whatever the hidden fleet is.
 */
function WaterDetail({ i, size }: { i: number; size: number }) {
  const kind = (i * 7 + Math.floor(i / WS) * 3) % 5;
  if (kind === 0) {
    return (
      <View pointerEvents="none" style={{
        position: 'absolute', left: size * 0.16, bottom: size * 0.14,
        width: size * 0.68, height: size * 0.3, borderRadius: size * 0.34,
        borderWidth: Math.max(1.5, size * 0.045), borderColor: 'rgba(255,255,255,0.85)',
        borderBottomColor: 'transparent', borderLeftColor: 'transparent', borderRightColor: 'transparent',
      }} />
    );
  }
  if (kind === 2) {
    return (
      <>
        <View pointerEvents="none" style={{
          position: 'absolute', right: size * 0.14, top: size * 0.12,
          width: size * 0.17, height: size * 0.17, borderRadius: size * 0.09,
          borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.65)', backgroundColor: 'rgba(255,255,255,0.28)',
        }} />
        <View pointerEvents="none" style={{
          position: 'absolute', right: size * 0.34, top: size * 0.34,
          width: size * 0.09, height: size * 0.09, borderRadius: size * 0.05,
          backgroundColor: 'rgba(255,255,255,0.6)',
        }} />
      </>
    );
  }
  if (kind === 3) {
    return (
      <View pointerEvents="none" style={{
        position: 'absolute', left: size * 0.2, top: size * 0.58,
        width: size * 0.5, height: Math.max(2, size * 0.055), borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-8deg' }],
      }} />
    );
  }
  if (kind === 1) {
    // Small crest low in the cell + a sparkle dot above it.
    return (
      <>
        <View pointerEvents="none" style={{
          position: 'absolute', left: size * 0.24, bottom: size * 0.1,
          width: size * 0.52, height: size * 0.24, borderRadius: size * 0.26,
          borderWidth: Math.max(1.5, size * 0.045), borderColor: 'rgba(255,255,255,0.65)',
          borderBottomColor: 'transparent', borderLeftColor: 'transparent', borderRightColor: 'transparent',
        }} />
        <View pointerEvents="none" style={{
          position: 'absolute', left: size * 0.18, top: size * 0.16,
          width: size * 0.09, height: size * 0.09, borderRadius: size * 0.05,
          backgroundColor: 'rgba(255,255,255,0.75)',
        }} />
      </>
    );
  }
  // kind 4: twin offset crests — every cell now carries wave detail, so
  // the unshot board reads as open ocean (render), not blank tiles.
  return (
    <>
      {[0.3, 0.62].map((fy, k) => (
        <View key={k} pointerEvents="none" style={{
          position: 'absolute', left: size * (k === 0 ? 0.1 : 0.34), top: size * fy,
          width: size * 0.56, height: Math.max(2, size * 0.06), borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.58)', transform: [{ rotate: `${k === 0 ? -7 : 6}deg` }],
        }} />
      ))}
    </>
  );
}

/** Large foam arcs + bubbles behind the pale-aqua ocean cells (render
    water is light aqua, not saturated blue — round-3). */
function OceanFoam({ w }: { w: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      {/* Deep-water bands so the ocean has gradient depth, not pale tiles */}
      {[[0.0, 0.22, 0.72], [0.28, 0.55, 0.72], [0.0, 0.86, 0.66]].map(([fx, fy, fw], k) => (
        <View key={`deep-${k}`} style={{
          position: 'absolute', left: w * fx, top: `${fy * 100}%` as unknown as number,
          width: w * fw, height: 26, borderRadius: 999,
          backgroundColor: 'rgba(0,105,140,0.30)', transform: [{ rotate: `${k % 2 ? 4 : -5}deg` }],
        }} />
      ))}
      {[[0.02, 0.06, 0.38], [0.55, 0.18, 0.44], [0.08, 0.36, 0.34], [0.6, 0.5, 0.4], [0.12, 0.64, 0.36], [0.58, 0.78, 0.42], [0.24, 0.9, 0.32]].map(([fx, fy, fw], k) => (
        <View key={k} style={{
          position: 'absolute', left: w * fx, top: `${fy * 100}%` as unknown as number,
          width: w * fw, height: w * fw * 0.36, borderRadius: w * fw * 0.5,
          borderWidth: 3, borderColor: 'rgba(255,255,255,0.36)',
          borderBottomColor: 'transparent', borderLeftColor: 'transparent', borderRightColor: 'transparent',
        }} />
      ))}
      {/* Long foam streaks rolling across the board (render ocean) */}
      {[[0.06, 0.26, 0.3], [0.62, 0.42, 0.28], [0.1, 0.74, 0.26], [0.66, 0.88, 0.24]].map(([fx, fy, fw], k) => (
        <View key={`s-${k}`} style={{
          position: 'absolute', left: w * fx, top: `${fy * 100}%` as unknown as number,
          width: w * fw, height: 4, borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.32)', transform: [{ rotate: `${k % 2 ? 5 : -6}deg` }],
        }} />
      ))}
      {[[0.88, 0.08], [0.08, 0.38], [0.92, 0.6], [0.2, 0.8], [0.78, 0.92], [0.45, 0.12], [0.35, 0.58]].map(([fx, fy], k) => (
        <View key={`b-${k}`} style={{
          position: 'absolute', left: w * fx, top: `${fy * 100}%` as unknown as number,
          width: 9 + (k % 3) * 4, height: 9 + (k % 3) * 4, borderRadius: 999,
          borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.65)', backgroundColor: 'rgba(255,255,255,0.26)',
        }} />
      ))}
    </View>
  );
}

/**
 * One large illustrated warship, top-down like the render (gen-board
 * sprite: glossy hull, cream deck, bridge amidships, grey triple-barrel
 * turrets fore/aft pointing along the ship's axis, baked water shadow).
 * Drawn horizontally (bow right); `vertical` rotates it bow-up and picks
 * the taller-cell `v` canvas. `w` is length, `beam` the container width.
 */
function DetailedShip({ w, beam, hull, deck, shade, vertical, dmg = 0, sunk, style, cells = 3, side = false }: {
  w: number; beam: number; hull: string; deck: string; shade?: string;
  vertical?: boolean; dmg?: number; sunk?: boolean; style?: ViewStyle;
  cells?: number; side?: boolean;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 13, bounciness: 6 }).start();
  }, [enter]);
  const B = beam, L = w;
  void deck; void shade; // sprite carries deck/shade; props kept for call sites
  const inner = (
    <View pointerEvents="none" style={{
      position: 'absolute', width: L, height: B,
      left: vertical ? (B - L) / 2 : 0, top: vertical ? (L - B) / 2 : 0,
      transform: [{ rotate: `${vertical ? -90 : 0}deg` }, ...(sunk ? [{ rotate: '3deg' }] : [])],
      opacity: sunk ? 0.9 : 1,
    }}>
      {/* Exact fit, no overshoot: sprite aspect matches the box, so the
          hull ends at its last cell and guns stay inside the hull. */}
      <Image source={SHIP_SPRITES[hull][side ? 'side' : `${Math.max(2, Math.min(4, cells))}${vertical ? 'v' : ''}`]} resizeMode="stretch"
        style={{ position: 'absolute', left: 0, top: 0, width: L, height: B }} />
      {Array.from({ length: Math.min(dmg, 4) }, (_, k) => (
        <View key={`dmg-${k}`} style={{
          position: 'absolute', left: L * (0.28 + k * 0.16), top: B * 0.38,
          width: B * 0.24, height: B * 0.24, borderRadius: 999, backgroundColor: '#E63A2A',
          borderWidth: 2, borderColor: '#FFFFFF', borderBottomWidth: 3.5, borderBottomColor: '#A81F14', ...shadow,
        }} />
      ))}
      {sunk && (
        <>
          {[0, 1].map((k) => (
            <View key={`smoke-${k}`} style={{
              position: 'absolute', left: L * (0.38 + k * 0.18), top: -B * 0.1,
              width: B * 0.32, height: B * 0.32, borderRadius: 999,
              backgroundColor: 'rgba(148,163,184,0.65)',
            }} />
          ))}
          <Image source={EXPLOSION_SPRITE} resizeMode="contain"
            style={{ position: 'absolute', left: L / 2 - B * 0.6, top: -B * 0.1, width: B * 1.2, height: B * 1.2 }} />
        </>
      )}
    </View>
  );
  return (
    <Animated.View pointerEvents="none" style={[style, {
      width: vertical ? B : L, height: vertical ? L : B,
      opacity: enter.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
      transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }],
    }]}>{inner}</Animated.View>
  );
}

export function WarshipGame() {
  const prog = useLevel('warship');
  const { noteSolve, splash } = useMotivation();
  // Hero ocean board; chrome = shell (~248) + XP + fleet strip + big
  // pills only — the vs-AI/stats/difficulty controls float as a small
  // overlay on the board (round-2: their extra rows shrank the ocean).
  const { W: fitW, board: boardH, height: winH } = useFit(278, 200);
  const W = Math.min(560, fitW + 10); // reclaim shell side padding, hero width
  const proof = isProofSeed();
  const [twoPlayer, setTwoPlayer] = useState(false);
  // fleets[p] = player p's ships; shotsBy[p] = shots p fired at the opponent.
  // Proof seed: fleets placed like the render (orange 4 across the top,
  // teal 3 down the right, blue 3 down the left, yellow 2 along the
  // bottom) with hit explosions + splash misses already on the board.
  // Enemy fleet mirrors the same squares so markers land on hulls; the
  // state is a normal playable battle (your turn, nothing sunk).
  const proofFleet = [[0, 1, 2, 3], [15, 23, 31], [24, 32, 40], [51, 52]];
  const proofShots = (cells: number[]) => { const a = Array(WS * WS).fill(false); cells.forEach((i) => { a[i] = true; }); return a; };
  const [fleets, setFleets] = useState<number[][][]>(() => proof
    ? [proofFleet.map((x) => x.slice()), proofFleet.map((x) => x.slice())]
    : [placeFleet(), placeFleet()]);
  const [shotsBy, setShotsBy] = useState<boolean[][]>(() => proof
    ? [proofShots([1, 51, 21, 30, 57, 38]), proofShots([32, 10, 45])]
    : [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  // Water auto-revealed around a sunk ship: known, but NOT a shot fired,
  // so it must not inflate SHOTS / dilute ACCURACY.
  const [revealedBy, setRevealedBy] = useState<boolean[][]>(() => [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  const [runTier, setRunTier] = useState(prog.tier);
  const hintAllowance = Math.max(1, 3 - Math.floor(runTier / 3));
  const advancing = useRef(false);
  const [hints, setHints] = useState<[number, number]>(() => [hintAllowance, hintAllowance]);
  const [difficulty, setDifficulty] = useState<WDifficulty>('normal');
  const [hintCell, setHintCell] = useState<number | null>(null);
  const [turn, setTurn] = useState(0);
  const [aim, setAim] = useState<number | null>(null);
  const [msg, setMsg] = useState('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');
  // Pass-and-play privacy: fleets are only ever rendered on their owner's
  // setup screen or as the current player's mini-board. Between turns the
  // pass screen shows nothing, so handing the phone over leaks nothing.
  const [screen, setScreen] = useState<{ kind: 'setup' | 'pass' | 'play'; player: number; then?: 'setup' | 'play'; note?: string }>({ kind: 'play', player: 0 });
  const winAwarded = useRef(false); // one win bonus per battle
  // Most recent shot, for the impact effect (ring/splash/burst/smoke).
  const [lastShot, setLastShot] = useState<{ p: number; i: number; result: 'miss' | 'hit' | 'sunk'; seq: number } | null>(null);
  const shotSeq = useRef(0);
  const smokeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef<Set<string>>(new Set()); // authoritative vs stale-closure double taps
  const advanceGen = useRef(0);
  useEffect(() => () => { if (smokeTimer.current) clearTimeout(smokeTimer.current); }, []);

  const opp = 1 - turn;
  const winner = fleetSunk(fleets[1], shotsBy[0]) ? 0 : fleetSunk(fleets[0], shotsBy[1]) ? 1 : null;
  const over = winner != null;
  const aiTurn = !twoPlayer && turn === 1 && !over && screen.kind === 'play';
  const name = (p: number) => (twoPlayer ? `Player ${p + 1}` : p === 0 ? 'You' : 'Enemy');
  const shotsFired = shotsBy[turn].filter(Boolean).length;
  const hits = shotsBy[turn].filter((sh, i) => sh && shipAt(fleets[opp], i) >= 0).length;
  const accuracy = shotsFired === 0 ? '—' : `${Math.round((hits / shotsFired) * 100)}%`;
  const coord = (i: number) => `${'ABCDEFGH'[i % WS]}${Math.floor(i / WS) + 1}`;

  const reset = (tp: boolean = twoPlayer, tierOverride?: number) => {
    advancing.current = false;
    advanceGen.current += 1;
    firedRef.current = new Set();
    if (smokeTimer.current) { clearTimeout(smokeTimer.current); smokeTimer.current = null; }
    if (tierOverride != null) setRunTier(tierOverride);
    setTwoPlayer(tp);
    setFleets([placeFleet(), placeFleet()]);
    setShotsBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    setRevealedBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    const hintsForTier = Math.max(1, 3 - Math.floor((tierOverride ?? runTier) / 3));
    setHints([hintsForTier, hintsForTier]); setHintCell(null); setTurn(0); setAim(null); winAwarded.current = false; setLastShot(null);
    if (tp) {
      setScreen({ kind: 'setup', player: 0 });
      setMsg('Player 1: shuffle until you like your fleet, then tap Ready. Keep it secret!');
    } else {
      setScreen({ kind: 'play', player: 0 });
      setMsg('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');
    }
  };

  /** Win -> advance the actual level, then a fresh battle at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return; // player already started a new game meanwhile
    reset(twoPlayer, tierForLevel(level));
    if (!twoPlayer) setMsg(`Level ${level} — the enemy aims sharper. Tap a square to aim, tap it again to fire.`);
  };

  const fire = (p: number, i: number) => {
    const o = 1 - p;
    if (over || shotsBy[p][i] || revealedBy[p][i] || firedRef.current.has(`${p}-${i}`)) return;
    firedRef.current.add(`${p}-${i}`);
    setHintCell(null); setAim(null);
    const nextShots = shotsBy.map((a) => a.slice());
    nextShots[p][i] = true;
    const si = shipAt(fleets[o], i);
    if (si >= 0 && shipSunk(fleets[o][si], nextShots[p])) {
      const nextRev = revealedBy.map((a) => a.slice());
      halo(fleets[o][si]).forEach((x) => { if (!nextShots[p][x]) nextRev[p][x] = true; });
      setRevealedBy(nextRev);
    }
    shotSeq.current += 1;
    setLastShot({ p, i, seq: shotSeq.current, result: si < 0 ? 'miss' : shipSunk(fleets[o][si], nextShots[p]) ? 'sunk' : 'hit' });
    setShotsBy(nextShots);
    const fxPos = fxAt(i % WS, Math.floor(i / WS), WS, WS, 0.4, 0.34);
    // Sunk: big splash now, smoke a beat later (burst throttling would
    // swallow a same-tick second small burst; rising smoke reads better
    // delayed anyway).
    const sunkFx = () => {
      burst('splash', { ...fxPos, count: 30, power: 1.25 });
      if (smokeTimer.current) clearTimeout(smokeTimer.current);
      smokeTimer.current = setTimeout(() => burst('smoke', { ...fxPos, count: 14, power: 1 }), 700);
    };
    if (fleetSunk(fleets[o], nextShots[p])) {
      sunkFx(); // final sinking; the win confetti below is a separate kind
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      playGameSound('warship', p === 0 || twoPlayer ? 'win' : 'error');
      if (!twoPlayer && p === 0) {
        noteSolve();
        if (!winAwarded.current) { winAwarded.current = true; if (!proof) prog.award(25 + runTier * 2); }
      }
      setMsg(`${name(p)} sank the whole fleet!`);
      return;
    }
    if (si >= 0) {
      const sunk = shipSunk(fleets[o][si], nextShots[p]);
      // Hit = splash at the impact cell (whoever fired — it is water, not
      // a celebration); sunk = bigger splash + smoke. Fired before the
      // sound so the central generic sparkle/stars is throttled away.
      if (sunk) sunkFx();
      else burst('splash', { ...fxPos, count: 18, power: 0.8 });
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      playGameSound('warship', sunk ? 'merge' : 'eat');
      if (p === 0 || twoPlayer) noteSolve();
      if (!twoPlayer && p === 0 && !proof) prog.award(sunk ? 10 : 3);
      setMsg(twoPlayer
        ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! ${name(p)} fires again.`
        : p === 0
          ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! Aim again.`
          : sunk ? 'Enemy sank one of your ships! It fires again...' : 'Enemy hit your ship! It fires again...');
      return; // a hit earns another shot — turn stays
    }
    buzz('light');
    playGameSound('warship', 'drop');
    if (twoPlayer) {
      setTurn(o);
      setScreen({ kind: 'pass', player: o, then: 'play', note: `${name(p)} fired at ${coord(i)} — miss.` });
      setMsg('');
    } else if (p === 0) {
      setTurn(1);
      setMsg(`${coord(i)} — miss. Enemy is aiming...`);
    } else {
      setTurn(0);
      setMsg('Enemy missed. Your shot, captain.');
    }
  };

  const tapCell = (i: number) => {
    if (over || aiTurn || screen.kind !== 'play' || shotsBy[turn][i] || revealedBy[turn][i]) return;
    if (aim !== i) {
      setAim(i); buzz('light'); playGameSound('warship', 'tap');
      setMsg(`Aiming at ${coord(i)} — tap ${coord(i)} again to fire.`);
      return;
    }
    fire(turn, i);
  };

  const useHint = () => {
    if (over || aiTurn || screen.kind !== 'play' || hints[turn] === 0) return;
    // Density only uses the shooter's own hit/miss knowledge — no peeking,
    // so it is fair in 2-player too (3 each).
    const t = densityTarget(fleets[opp], shotsBy[turn], revealedBy[turn]);
    if (t == null) { setMsg('No hint available.'); return; }
    setHints((h) => (turn === 0 ? [h[0] - 1, h[1]] : [h[0], h[1] - 1]));
    setHintCell(t); setAim(null); playGameSound('warship', 'tap');
    setMsg(`Hint: ${coord(t)} is the most likely ship square. Tap it twice to fire.`);
  };

  useEffect(() => {
    if (!aiTurn) return;
    const t = setTimeout(() => {
      fire(1, aiChooseTarget(fleets[0], shotsBy[1], revealedBy[1], difficulty, Math.max(runTier, prog.tier)));
    }, 520);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiTurn, shotsBy, revealedBy, fleets, difficulty, runTier]);

  // Render fidelity: full-width, taller-than-square ocean board. The
  // player's own three biggest ships sail ON it as a large detailed
  // own-fleet layer (shipOverlay below, beam 0.92–1.28 cells by length, spilling over
  // neighbouring squares like the render) — never the enemy's unsunk
  // ships. Shot/aim markers re-draw above that layer so nothing the
  // player needs to read is ever hidden under a hull.
  const cs = Math.max(26, Math.min(64, Math.floor((W - 20) / WS)));
  const csH = Math.max(30, Math.min(Math.round(cs * 1.36), Math.floor((boardH - 16) / WS)));
  const gridW = cs * WS + (WS - 1) * 2;
  const gridH = csH * WS + (WS - 1) * 2;
  // Position a detailed ship over the ocean grid at its real cells,
  // clamped inside the frame so edge fleets never clip.
  const shipOverlay = (ship: number[], si: number, shots: boolean[], beamScale = 1) => {
    const rows = ship.map((i) => Math.floor(i / WS));
    const cols = ship.map((i) => i % WS);
    const horiz = rows.every((r) => r === rows[0]);
    // Beam grows with length (0.92 / 1.12 / 1.28 cells for 2 / 3 / 4) so
    // every illustrated hull keeps its natural ~3:1 proportions at its
    // real cell span — round3's flat 1.6-cell beam read as a wide flat
    // barge next to the render's sleeker ships. Sprite canvases are
    // pre-fitted to these aspects (SHIP_SPRITES), so nothing stretches.
    // Centred on its cells, allowed to spill 6px past the grid edge
    // (into the frame) instead of shifting off its cells. Bow points
    // right when horizontal, up when vertical — along the ship's axis.
    const beam = Math.round(cs * (ship.length >= 4 ? 1.34 : ship.length === 3 ? 1.2 : 1.0) * beamScale);
    const spanPx = horiz ? ship.length * cs + (ship.length - 1) * 2 : ship.length * csH + (ship.length - 1) * 2;
    const lenPx = Math.round(spanPx * 0.99); // hull stays inside its cells, never clipped at the frame
    const rawLeft = horiz ? Math.min(...cols) * (cs + 2) - (lenPx - spanPx) / 2 : Math.min(...cols) * (cs + 2) + (cs - beam) / 2;
    const rawTop = horiz ? Math.min(...rows) * (csH + 2) + (csH - beam) / 2 : Math.min(...rows) * (csH + 2) - (lenPx - spanPx) / 2;
    const left = Math.max(5, Math.min(rawLeft, gridW - 5 - (horiz ? lenPx : beam)));
    const top = Math.max(5, Math.min(rawTop, gridH - 5 - (horiz ? beam : lenPx)));
    return (
      <DetailedShip key={`${si}-${ship.join('-')}`} w={lenPx} beam={beam} vertical={!horiz} cells={ship.length}
        dmg={ship.filter((x) => shots[x]).length} sunk={shipSunk(ship, shots)}
        hull={WARSHIP_PALETTE[si % 4].hull} deck={WARSHIP_PALETTE[si % 4].deck} shade={WARSHIP_PALETTE[si % 4].shade}
        style={{ position: 'absolute', left, top, zIndex: 6 }} />
    );
  };
  // Render fleet strip: one white bar of slots divided by hairlines,
  // each a big side-on ship over a pale aqua disc, green check badge
  // once sunk (render bottom strip), length / damage caption beneath.
  const fleetChips = (ships: number[][], shots: boolean[], label: string) => (
    <View style={{ gap: 1 }}>
      {!!label && <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 9.5, letterSpacing: 1.2 }}>{label}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
        {ships.map((sh, i) => {
          const sunk = shipSunk(sh, shots);
          const dmg = sh.filter((x) => shots[x]).length;
          const shipW = 58 + sh.length * 11;
          return (
            <Pop key={i} tick={sunk ? 1 : 0} style={{ flex: 1 }}>
              <View accessibilityLabel={`${sh.length}-cell ship${sunk ? ', sunk' : dmg > 0 ? `, ${dmg} hit` : ''}`} style={{ alignItems: 'center', opacity: sunk ? 0.92 : 1, paddingHorizontal: 2,
                borderLeftWidth: i > 0 ? 1 : 0, borderLeftColor: 'rgba(127,216,220,0.55)' }}>
                <View style={{ width: shipW, height: 56, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{
                    position: 'absolute', width: 56, height: 56, borderRadius: 28,
                    backgroundColor: sunk ? 'rgba(34,197,94,0.16)' : 'rgba(178,236,238,0.7)',
                    borderWidth: 1, borderColor: 'rgba(42,165,181,0.35)',
                  }} />
                  {/* Side-on ship icon like the render strip (not top-down). */}
                  <DetailedShip w={shipW} beam={Math.round(shipW * 300 / 720)} side cells={sh.length} dmg={0} sunk={sunk}
                    hull={WARSHIP_PALETTE[i % 4].hull} deck={WARSHIP_PALETTE[i % 4].deck} shade={WARSHIP_PALETTE[i % 4].shade} />
                  <View style={{
                    position: 'absolute', right: 0, bottom: -1, width: 21, height: 21, borderRadius: 11,
                    backgroundColor: '#22C55E', borderWidth: 2, borderColor: '#FFFFFF',
                    alignItems: 'center', justifyContent: 'center', zIndex: 7, ...shadow,
                  }}>
                    <Icon name="check" size={12} color="#FFFFFF" />
                  </View>
                </View>
                {/* Render strip: side ships + green checks only, no caption row.
                    Damage/sunk still read off the hull pegs + explosion. */}
              </View>
            </Pop>
          );
        })}
      </View>
    </View>
  );

  // Own-fleet layer owner: your ships (2P: the player to move). Their
  // damage is whatever the opponent has landed on them.
  const edgeOwner = twoPlayer ? turn : 0;

  const header = null;
  // Compact mode/stats row lives in the bottom area (render: ocean board
  // is the hero, controls cluster under the fleet strip).
  const modeRow = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, width: W, justifyContent: 'center' }}>
      <ModeToggle twoPlayer={twoPlayer} gameId="warship" onChange={(tp) => reset(tp)} />
      <TinyChip small label={`Shots ${shotsFired}`} />
      <TinyChip small label={accuracy === '—' ? `Hits ${hits}` : `Hits ${hits} · ${accuracy}`} />
      <TinyChip label={over ? 'Done' : name(turn)} gold={!over} />
    </View>
  );

  if (screen.kind === 'pass') {
    return (
      <View style={[styles.wrap, { width: W }]}>
        {header}
        <View style={[styles.board, { width: W, padding: 28, alignItems: 'center', gap: 14, backgroundColor: '#E6F7FC', borderColor: '#7FD8DC', borderBottomColor: '#2AA5B5' }]}>
          {!!screen.note && <Text style={[styles.msg, { fontSize: 17 }]}>{screen.note}</Text>}
          <Text style={{ fontFamily: FONT2, fontSize: 30, color: '#0B7C86', textAlign: 'center' }}>
            Pass the phone to{'\n'}{name(screen.player)}
          </Text>
          <Text style={styles.hint}>No peeking — fleets stay hidden until the right player is holding the phone.</Text>
          <Btn label={`I'm ${name(screen.player)} — show my board`} gold onPress={() => {
            if (screen.then === 'setup') {
              setScreen({ kind: 'setup', player: screen.player });
              setMsg(`${name(screen.player)}: shuffle until you like your fleet, then tap Ready. Keep it secret!`);
            } else {
              setScreen({ kind: 'play', player: screen.player });
              setMsg(`${name(screen.player)} to fire. Tap a square to aim, tap it again to fire.`);
            }
          }} />
        </View>
        {modeRow}
        <Btn label="New Game" small onPress={() => reset()} />
      </View>
    );
  }

  if (screen.kind === 'setup') {
    const p = screen.player;
    return (
      <View style={[styles.wrap, { width: W }]}>
        {header}
        <Text style={styles.msg}>{msg}</Text>
        <View style={[styles.board, { width: W, alignItems: 'center', paddingHorizontal: 4, backgroundColor: '#2FB8C4', borderColor: '#FFFFFF', borderTopColor: '#FFFFFF', borderBottomColor: '#2AA5B5', overflow: 'hidden' }]}>
          <LinearGradient pointerEvents="none" colors={['#B8F1EA', '#6FD8D4', '#35B5C9']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <BoardTexture tint="rgba(255,255,255,0.16)" radius={23} />
          <OceanFoam w={W} />
          <View style={{ position: 'relative', width: gridW, height: gridH }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: gridW }}>
              {Array.from({ length: WS * WS }, (_, i) => (
                <View key={i} style={{
                  width: cs, height: csH, borderRadius: 3, overflow: 'hidden',
                  backgroundColor: (Math.floor(i / WS) + (i % WS)) % 2 ? 'rgba(0,118,145,0.34)' : 'rgba(255,255,255,0.20)',
                  borderWidth: 1, borderColor: 'rgba(255,255,255,0.8)',
                }}>
                  <WaterDetail i={i} size={cs} />
                </View>
              ))}
            </View>
            {fleets[p].map((ship, si) => shipOverlay(ship, si, Array(WS * WS).fill(false)))}
          </View>
        </View>
        <View style={{ width: W, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 20, borderWidth: 1.5, borderColor: '#7FD8DC', borderBottomWidth: 4, borderBottomColor: '#2AA5B5', paddingVertical: 7, paddingHorizontal: 12, ...shadow }}>
          {fleetChips(fleets[p], Array(WS * WS).fill(false), '')}
        </View>
        {modeRow}
        <View style={{ flexDirection: 'row', gap: 10, width: W }}>
          <RenderPill label="Shuffle" icon="undo" onPress={() => {
            setFleets((f) => f.map((fl, k) => (k === p ? placeFleet() : fl)));
            buzz('light'); playGameSound('warship', 'flip');
          }} />
          <RenderPill label="Ready" primary icon="play" onPress={() => {
            if (p === 0) setScreen({ kind: 'pass', player: 1, then: 'setup', note: 'Player 1 fleet locked in.' });
            else { setTurn(0); setScreen({ kind: 'pass', player: 0, then: 'play', note: 'Both fleets locked in. Player 1 fires first.' }); }
          }} />
        </View>
      </View>
    );
  }

  const myShots = shotsBy[turn];
  const myRevealed = revealedBy[turn];
  const started = shotsBy[0].some(Boolean) || shotsBy[1].some(Boolean);
  return (
    <View style={[styles.wrap, { width: W }]}>
      {header}
      <View style={[styles.board, { width: W, alignItems: 'center', paddingHorizontal: 4, position: 'relative', backgroundColor: '#2FB8C4', borderColor: '#FFFFFF', borderTopColor: '#FFFFFF', borderBottomColor: '#2AA5B5', overflow: 'hidden' }]}>
        <LinearGradient pointerEvents="none" colors={['#B8F1EA', '#6FD8D4', '#35B5C9']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <BoardTexture tint="rgba(255,255,255,0.16)" radius={23} />
        <OceanFoam w={W} />
        <View style={{ position: 'relative', width: gridW, height: gridH }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: gridW }}>
          {myShots.map((shot, i) => {
            const known = shot || myRevealed[i];
            const si = shipAt(fleets[opp], i);
            const isHit = shot && si >= 0;
            const isSunk = isHit && shipSunk(fleets[opp][si], myShots);
            const isAim = aim === i;
            const isHint = hintCell === i && !known;
            const inAimLine = aim != null && !known && (Math.floor(i / WS) === Math.floor(aim / WS) || i % WS === aim % WS);
            return (
              <Pressable key={i} onPress={() => tapCell(i)} disabled={known || aiTurn || over} hitSlop={2}
                accessibilityRole="button" accessibilityLabel={`${coord(i)}${isHit ? ' hit' : known ? ' miss' : ''}`}>
                <Pop tick={known ? 1 : 0} delay={myRevealed[i] && !shot ? (Math.abs((i % WS) - 3.5) + Math.abs(Math.floor(i / WS) - 3.5)) * 26 : 0}>
                  <View style={{
                    width: cs, height: csH, borderRadius: 3, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                    backgroundColor: isHit ? 'rgba(255,138,61,0.6)' : known ? 'rgba(210,245,250,0.38)' : isAim ? 'rgba(255,201,60,0.85)' : isHint ? 'rgba(196,165,255,0.85)' : inAimLine ? 'rgba(140,225,220,0.55)' : ((Math.floor(i / WS) + (i % WS)) % 2 ? 'rgba(0,118,145,0.34)' : 'rgba(255,255,255,0.20)'),
                    borderWidth: isAim || isSunk || isHint ? 2.5 : inAimLine ? 1.5 : 1,
                    borderColor: isAim ? '#FFB800' : isSunk ? C.gold2 : isHint ? '#9B6BFF' : inAimLine ? '#12B5A5' : 'rgba(255,255,255,0.65)',
                    borderBottomWidth: isAim || isHint ? 3 : 1,
                    borderBottomColor: isAim || isHint ? '#C98A1B' : 'rgba(255,255,255,0.65)',
                  }}>
                    {!known && <WaterDetail i={i} size={cs} />}
                    {known && !isHit && !shot && (
                      <View style={{ width: cs * 0.44, height: cs * 0.3, borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,255,255,0.95)', backgroundColor: 'rgba(0,169,181,0.16)' }} />
                    )}
                    {isAim && !known && <AimMark size={cs} />}
                    {isHint && !isAim && <AimMark size={cs} hint />}
                    {lastShot && lastShot.p === turn && lastShot.i === i && (
                      <ShotFx key={lastShot.seq} size={cs} result={lastShot.result} />
                    )}
                  </View>
                </Pop>
              </Pressable>
            );
          })}
        </View>
        {/* Own-fleet layer: your 3 biggest ships, large and detailed,
            sailing over the ocean at their real cells (damage pegs show
            what the enemy has landed). The 2-cell ship lives in the
            tray/mini-board. Enemy ships only surface once sunk. */}
        {fleets[edgeOwner].map((ship, si) => shipOverlay(ship, si, shotsBy[1 - edgeOwner]))}
        {fleets[opp].map((ship, si) => (shipSunk(ship, myShots)
          ? shipOverlay(ship, si, myShots, 0.94) : null))}
        {/* Marker layer ABOVE the hulls: every known shot, the aim
            reticle and the hint stay readable wherever a ship sails. */}
        {myShots.map((shot, i) => {
          const known = shot || myRevealed[i];
          if (!known && aim !== i && hintCell !== i) return null;
          const isHit = shot && shipAt(fleets[opp], i) >= 0;
          return (
            <View key={`mark-${i}`} pointerEvents="none" style={{
              position: 'absolute', zIndex: 9,
              left: (i % WS) * (cs + 2), top: Math.floor(i / WS) * (csH + 2),
              width: cs, height: csH, alignItems: 'center', justifyContent: 'center',
            }}>
              {known && isHit && (
                <>
                  <Image source={EXPLOSION_SPRITE} resizeMode="contain" style={{ width: cs * 1.9, height: cs * 1.9 }} />
                  <View style={{ position: 'absolute', width: cs * 0.26, height: cs * 0.26, borderRadius: 999, backgroundColor: '#E63A2A', borderWidth: 2.5, borderColor: '#FFFFFF', borderBottomWidth: 4, borderBottomColor: '#A81F14', ...shadow }} />
                </>
              )}
              {known && !isHit && shot && (
                <SplashMark size={cs} />
              )}
              {!known && aim === i && <AimMark size={cs} />}
              {!known && hintCell === i && aim !== i && <AimMark size={cs} hint />}
            </View>
          );
        })}
        </View>
        {over ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: '40%', zIndex: 20, alignItems: 'center' }}>
            <Banner text={twoPlayer ? `${name(winner!)} wins the battle!` : winner === 0 ? 'Victory! Enemy fleet sunk' : 'Defeat — your fleet is sunk'} tone={winner === 0 || twoPlayer ? 'teal' : 'red'} />
          </View>
        ) : (!msg.includes('Tap a square to aim') ? <MsgToast text={msg} /> : null)}
        {/* Quiet small overlay (round-2): vs-AI toggle + shots/hits +
            difficulty/shuffle, floating on the ocean corner instead of
            spending two layout rows under the fleet strip. */}
        <View style={{
          position: 'absolute', left: 6, bottom: 6, zIndex: 21, flexDirection: 'row', alignItems: 'center', gap: 2,
          backgroundColor: 'rgba(255,255,255,0.55)', borderRadius: 999, borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.45)', paddingVertical: 1, paddingHorizontal: 4,
        }}>
          <View style={{ transform: [{ scale: 0.72 }], marginLeft: -22, marginRight: -20, marginVertical: -5 }}>
            <ModeToggle twoPlayer={twoPlayer} gameId="warship" onChange={(tp) => reset(tp)} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 9.5, color: '#074B57' }}>
              {`${shotsFired} shots · ${hits} hits${accuracy === '—' ? '' : ` · ${accuracy}`} · ${over ? 'Done' : name(turn)}`}
            </Text>
            {!twoPlayer && <QuietAction label={difficulty[0].toUpperCase() + difficulty.slice(1)} disabled={aiTurn}
              onPress={() => setDifficulty(difficulty === 'easy' ? 'normal' : difficulty === 'normal' ? 'hard' : 'easy')} />}
            {!twoPlayer && !started && <QuietAction label="Shuffle"
              onPress={() => { setFleets((f) => [placeFleet(), f[1]]); playGameSound('warship', 'flip'); setMsg('Fleet repositioned. Fire when ready.'); }} />}
          </View>
        </View>
      </View>
      <View style={{ width: W, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 24, borderWidth: 2, borderColor: '#7FD8DC', borderTopColor: '#FFFFFF', borderBottomWidth: 5, borderBottomColor: '#2AA5B5', paddingVertical: 4, paddingHorizontal: 10, ...shadow }}>
        {fleetChips(fleets[opp], myShots, '')}
      </View>
      {over ? (
        <View style={{ flexDirection: 'row', gap: 10, width: W }}>
          <RenderPill label="New Game" icon="undo" onPress={() => reset()} />
          {(twoPlayer || winner === 0)
            ? <RenderPill label="Next" primary icon="play" onPress={nextLevel} />
            : <RenderPill label="Retry" primary icon="play" onPress={() => reset()} />}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10, width: W }}>
          {/* Render bottom: big white Hint + big teal Next. Next deals a
              fresh battle; adLabel keeps its retry interstitial. */}
          <RenderPill big label="Hint" icon="hint" badge={hints[turn]} onPress={useHint} disabled={hints[turn] === 0 || aiTurn} />
          <RenderPill big label="Next" adLabel="New Game" primary icon="play" onPress={() => reset()} />
        </View>
      )}
      {splash}
    </View>
  );
}

/* ================================================================
   Wood Blocks — place polyominoes, clear full rows and columns.
   ================================================================ */
const BS = 8;

// __WOOD_PURE_START__
/**
 * Pure Wood Blocks piece logic (no React Native imports in this section, so
 * the generator/solver can be unit-tested in Node by extracting it).
 *
 * Tray guarantee: every dealt tray has at least one full placement sequence
 * (some order of the 3 pieces, in their dealt orientations, simulating line
 * clears between placements) on the board it was dealt for. Candidates are
 * sampled with variety weighting and verified by a bounded solver; if no
 * candidate verifies, a constructive rescue builds the tray piece-by-piece
 * against a simulated board, which is solvable by construction.
 */
type Shape = { cells: [number, number][]; color: string; family?: string };
type WoodDifficulty = 'easy' | 'normal' | 'hard';
const WOOD = ['#FF5A4E', '#12B5A5', '#FFC93C', '#9B6BFF', '#FF8A2A', '#62C93C', '#FF7EB6', '#2E9BFF'];

/** STANDARD shapes only (Jad): single/domino/triomino, the tetrominoes
 *  (line, square, T, L/J, S/Z) and the clean pentominoes (line, L, V, P,
 *  U, T, plus). No W/stair/Y/F oddities, nothing over 5 cells — no 2x3,
 *  2x4, ring or 3x3 blocks. Every rotation + reflection is generated, so
 *  L deals as J and S as Z too. */
const SHAPE_PATTERNS: { name: string; rows: string[]; factor?: number }[] = [
  { name: 'single', rows: ['X'] },
  { name: 'domino', rows: ['XX'] },
  { name: 'tri-line', rows: ['XXX'] },
  { name: 'tri-corner', rows: ['XX', 'X.'] },
  { name: 'tetra-line', rows: ['XXXX'] },
  { name: 'square', rows: ['XX', 'XX'] },
  { name: 'tee-4', rows: ['XXX', '.X.'] },
  { name: 'ell-4', rows: ['XXX', 'X..'] },
  { name: 'ess-4', rows: ['.XX', 'XX.'] },
  { name: 'penta-line', rows: ['XXXXX'] },
  { name: 'ell-5', rows: ['XXXX', 'X...'] },
  { name: 'vee-5', rows: ['XXX', 'X..', 'X..'] },
  { name: 'pee-5', rows: ['XX', 'XX', 'X.'] },
  { name: 'you-5', rows: ['X.X', 'XXX'] },
  { name: 'tee-5', rows: ['XXX', '.X.', '.X.'] },
  { name: 'plus-5', rows: ['.X.', 'XXX', '.X.'] },
];

function woodNormalize(cells: [number, number][]): [number, number][] {
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  return cells.map(([r, c]): [number, number] => [r - minR, c - minC])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const woodKey = (cells: [number, number][]) => cells.map(([r, c]) => r + ',' + c).join(';');

/** All distinct orientations (rotations + reflections) of a pattern. */
function woodOrientations(rows: string[]): [number, number][][] {
  let cells: [number, number][] = [];
  rows.forEach((row, r) => row.split('').forEach((ch, c) => { if (ch === 'X') cells.push([r, c]); }));
  const seen = new Map<string, [number, number][]>();
  for (const mirror of [false, true]) {
    let cur = mirror ? cells.map(([r, c]): [number, number] => [r, -c]) : cells;
    for (let k = 0; k < 4; k++) {
      const norm = woodNormalize(cur);
      seen.set(woodKey(norm), norm);
      cur = cur.map(([r, c]): [number, number] => [c, -r]);
    }
  }
  return [...seen.values()];
}

type WoodFamily = { name: string; size: number; factor: number; orientations: [number, number][][] };
const SHAPE_FAMILIES: WoodFamily[] = SHAPE_PATTERNS.map((p) => {
  const orientations = woodOrientations(p.rows);
  return { name: p.name, size: orientations[0].length, factor: p.factor ?? 1, orientations };
});
/** Flat catalog of every distinct dealt shape (family + orientation). */
const SHAPE_CATALOG: { family: string; cells: [number, number][] }[] =
  SHAPE_FAMILIES.flatMap((f) => f.orientations.map((cells) => ({ family: f.name, cells })));

function woodFamilyWeight(f: WoodFamily, difficulty: WoodDifficulty, tier: number): number {
  const n = f.size;
  const table: Record<WoodDifficulty, Record<number, number>> = {
    easy:   { 1: 2.5, 2: 4, 3: 5, 4: 3.5, 5: 1.2 },
    normal: { 1: 1, 2: 2.5, 3: 3.5, 4: 4.5, 5: 3 },
    hard:   { 1: 0.5, 2: 1.2, 3: 2.5, 4: 4, 5: 4.5 },
  };
  let w = (table[difficulty][n] ?? 0) * f.factor;
  if (w === 0) return 0;
  // Tier 0..9 slowly shifts the tray toward bigger, awkward pieces.
  if (n >= 5) w *= 1 + tier * 0.15;
  else if (n === 4) w *= 1 + tier * 0.1;
  else if (n <= 2) w *= Math.max(0.4, 1 - tier * 0.06);
  return w;
}

function canPlace(grid: (string | null)[], shape: Shape, r: number, c: number): boolean {
  return shape.cells.every(([dr, dc]) => {
    const nr = r + dr, nc = c + dc;
    return nr >= 0 && nr < BS && nc >= 0 && nc < BS && grid[nr * BS + nc] == null;
  });
}
function fitsAnywhere(grid: (string | null)[], shape: Shape): boolean {
  for (let r = 0; r < BS; r++) for (let c = 0; c < BS; c++) if (canPlace(grid, shape, r, c)) return true;
  return false;
}
/** Rotate 90 degrees clockwise and normalise so min row/col are 0. */
function rotateShape(shape: Shape): Shape {
  return { cells: woodNormalize(shape.cells.map(([r, c]): [number, number] => [c, -r])), color: shape.color, family: shape.family };
}
/** A piece is only dead if no rotation of it fits anywhere. */
function fitsAnyRotation(grid: (string | null)[], shape: Shape): boolean {
  let s = shape;
  for (let k = 0; k < 4; k++) {
    if (fitsAnywhere(grid, s)) return true;
    s = rotateShape(s);
  }
  return false;
}

/* --- Solver: bitmask board (64 cells in a BigInt), placements + clears --- */
const WOOD_ROW_MASKS = Array.from({ length: BS }, (_, r) => ((1n << BigInt(BS)) - 1n) << BigInt(r * BS));
const WOOD_COL_MASKS = Array.from({ length: BS }, (_, c) =>
  Array.from({ length: BS }, (_, r) => 1n << BigInt(r * BS + c)).reduce((a, b) => a | b, 0n));

function woodOccupancy(grid: (string | null)[]): bigint {
  let occ = 0n;
  grid.forEach((v, i) => { if (v != null) occ |= 1n << BigInt(i); });
  return occ;
}
/** Place a mask and clear any full rows/columns; returns new occupancy + lines. */
function woodApplyMask(occ: bigint, mask: bigint): { occ: bigint; lines: number } {
  let next = occ | mask;
  let lines = 0;
  for (const m of WOOD_ROW_MASKS) if ((next & m) === m) { next &= ~m; lines++; }
  // Columns are tested against the pre-clear board too, so a row+column
  // cross clears both (matches placeAt, which collects rows and cols first).
  const before = occ | mask;
  for (const m of WOOD_COL_MASKS) if ((before & m) === m) { next &= ~m; lines++; }
  return { occ: next, lines };
}
function woodPlacementMasks(shape: Shape): bigint[] {
  const maxR = Math.max(...shape.cells.map(([r]) => r));
  const maxC = Math.max(...shape.cells.map(([, c]) => c));
  const masks: bigint[] = [];
  for (let r = 0; r + maxR < BS; r++) for (let c = 0; c + maxC < BS; c++) {
    let m = 0n;
    shape.cells.forEach(([dr, dc]) => { m |= 1n << BigInt((r + dr) * BS + (c + dc)); });
    masks.push(m);
  }
  return masks;
}

/**
 * Is there an order of placing all `pieces` (dealt orientations) on `grid`,
 * simulating line clears, that places every piece? Bounded search: returns
 * false if the node budget runs out (treated as "not verified", never as a
 * proof of impossibility — the generator then tries another tray / rescue).
 */
function traySequenceSolvable(grid: (string | null)[], pieces: Shape[], budget = 8000): boolean {
  const occ0 = woodOccupancy(grid);
  const placements = pieces.map(woodPlacementMasks);
  let nodes = 0;
  const failed = new Set<string>();
  const dfs = (occ: bigint, remaining: number[]): boolean => {
    if (remaining.length === 0) return true;
    if (++nodes > budget) return false;
    const memoKey = occ.toString() + '|' + remaining.join(',');
    if (failed.has(memoKey)) return false;
    // Branch over WHICH piece goes next, not just where one fixed piece
    // goes: a piece with no legal placement right now may fit after
    // another piece clears a line, and the piece that fits now may need
    // to wait. (The old search pruned any tray where a piece could not
    // move first, rejecting clear-then-place sequences.) Pieces with the
    // fewest legal placements are tried first to fail fast.
    const options = remaining.map((pi) => ({
      pi,
      legal: placements[pi].filter((m) => (occ & m) === 0n)
        .map((m) => woodApplyMask(occ, m))
        .sort((a, b) => b.lines - a.lines),
    })).filter((o) => o.legal.length > 0)
      .sort((a, b) => a.legal.length - b.legal.length);
    if (options.length === 0) { failed.add(memoKey); return false; }
    // Dedupe identical (resulting board, remaining set) states.
    const seen = new Set<string>();
    for (const { pi, legal } of options) {
      const rest = remaining.filter((x) => x !== pi);
      for (const step of legal) {
        const key = step.occ.toString() + '|' + rest.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        if (dfs(step.occ, rest)) return true;
        if (nodes > budget) return false;
      }
    }
    if (nodes <= budget) failed.add(memoKey);
    return false;
  };
  return dfs(occ0, pieces.map((_, i) => i));
}

type WoodRng = () => number;
function woodPickFamily(
  difficulty: WoodDifficulty, tier: number, rng: WoodRng,
  chosen: { family: string; size: number }[],
): WoodFamily {
  const weights = SHAPE_FAMILIES.map((f) => {
    let w = woodFamilyWeight(f, difficulty, tier);
    if (w === 0) return 0;
    // Variety: strongly avoid repeating a family in one tray, mildly avoid
    // three pieces of the same size.
    if (chosen.some((c) => c.family === f.name)) w *= 0.06;
    if (chosen.some((c) => c.size === f.size)) w *= 0.55;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < SHAPE_FAMILIES.length; i++) {
    roll -= weights[i];
    if (roll < 0) return SHAPE_FAMILIES[i];
  }
  return SHAPE_FAMILIES[1];
}
function woodDealColors(rng: WoodRng): string[] {
  const pool = [...WOOD];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}
function woodSampleTray(difficulty: WoodDifficulty, tier: number, rng: WoodRng): Shape[] {
  const colors = woodDealColors(rng);
  const chosen: { family: string; size: number }[] = [];
  return colors.map((color) => {
    const fam = woodPickFamily(difficulty, tier, rng, chosen);
    chosen.push({ family: fam.name, size: fam.size });
    const cells = fam.orientations[Math.floor(rng() * fam.orientations.length)];
    return { cells: cells.map(([r, c]): [number, number] => [r, c]), color, family: fam.name };
  });
}

/**
 * Constructive rescue: build the tray against a simulated board. Each piece
 * is sampled (variety-weighted) from shapes that fit the simulated board,
 * then placed at a spot favouring line clears and open space, and the
 * simulation advances. The construction order is a valid placement
 * sequence, so the tray is guaranteed solvable. A single cell always fits
 * while any cell is empty (a placement that fills the board clears lines),
 * so this cannot get stuck.
 */
function woodRescueTray(grid: (string | null)[], difficulty: WoodDifficulty, tier: number, rng: WoodRng): Shape[] {
  const colors = woodDealColors(rng);
  const tray: Shape[] = [];
  const chosen: { family: string; size: number }[] = [];
  let occ = woodOccupancy(grid);
  for (let slot = 0; slot < 3; slot++) {
    // Sample several candidate families, keep the first that can fit.
    let picked: Shape | null = null;
    let pickedStep: { occ: bigint; lines: number } | null = null;
    for (let attempt = 0; attempt < 40 && !picked; attempt++) {
      const fam = woodPickFamily(difficulty, tier, rng, chosen);
      const orientations = [...fam.orientations];
      for (let i = orientations.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [orientations[i], orientations[j]] = [orientations[j], orientations[i]];
      }
      for (const cells of orientations) {
        const shape: Shape = { cells, color: colors[slot], family: fam.name };
        const legal = woodPlacementMasks(shape).filter((m) => (occ & m) === 0n)
          .map((m) => woodApplyMask(occ, m));
        if (legal.length === 0) continue;
        // Prefer clears, then the emptiest resulting board, with jitter so
        // the simulated placement (and thus the next piece) varies.
        legal.sort((a, b) => (b.lines * 100 - woodPopcount(b.occ) + rng() * 6)
          - (a.lines * 100 - woodPopcount(a.occ) + rng() * 6));
        picked = shape; pickedStep = legal[0];
        break;
      }
    }
    if (!picked || !pickedStep) {
      // Last resort: single cell into any hole.
      const single: Shape = { cells: [[0, 0]], color: colors[slot], family: 'single' };
      const legal = woodPlacementMasks(single).filter((m) => (occ & m) === 0n)
        .map((m) => woodApplyMask(occ, m));
      picked = single;
      pickedStep = legal[0] ?? { occ, lines: 0 };
    }
    tray.push({ cells: picked.cells.map(([r, c]): [number, number] => [r, c]), color: picked.color, family: picked.family });
    chosen.push({ family: picked.family ?? '', size: picked.cells.length });
    occ = pickedStep.occ;
  }
  return tray;
}
function woodPopcount(x: bigint): number {
  let n = 0;
  while (x) { x &= x - 1n; n++; }
  return n;
}

/**
 * Deal a tray for `grid`: variety-weighted candidates verified by the
 * solver, constructive rescue if none verify. Always sequence-solvable.
 */
function generateTray(
  grid: (string | null)[],
  difficulty: WoodDifficulty = 'normal',
  tier = 0,
  rng: WoodRng = Math.random,
): (Shape | null)[] {
  for (let attempt = 0; attempt < 28; attempt++) {
    const tray = woodSampleTray(difficulty, tier, rng);
    if (traySequenceSolvable(grid, tray)) return tray;
  }
  return woodRescueTray(grid, difficulty, tier, rng);
}
const copyTray = (tray: (Shape | null)[]): (Shape | null)[] =>
  tray.map((s) => (s ? { cells: s.cells.map(([r, c]): [number, number] => [r, c]), color: s.color, family: s.family } : null));
// __WOOD_PURE_END__

/**
 * One Wood Blocks cell. Ghost preview springs up slightly, a cell that
 * would clear pulses gold, and a just-placed cell settles with a spring
 * (placedTick = score at placement) — no instant colour/size snaps.
 */
function WoodCell({ cs, h, backgroundColor, borderWidth, borderColor, filled, ghost, willClear, placedTick, seed = 0, color }: {
  cs: number; h?: number; backgroundColor: string; borderWidth: number; borderColor: string;
  filled: boolean; ghost: boolean; willClear: boolean; placedTick: number; seed?: number; color?: string;
}) {
  const ch = h ?? cs;
  // Jad: empty cells are BLANK — one solid board colour, no bubble
  // tile, border, gradient or grain. Only placed blocks stand out.
  const blank = !filled && !ghost && !willClear;
  const scale = useRef(new Animated.Value(1)).current;
  const pulse = usePulse(willClear, 1.1, 420);
  const prevTick = useRef(placedTick);
  useEffect(() => {
    Animated.spring(scale, { toValue: ghost ? 1.07 : 1, useNativeDriver: true, speed: 26, bounciness: 9 }).start();
  }, [ghost, scale]);
  useEffect(() => {
    if (placedTick === prevTick.current) return;
    prevTick.current = placedTick;
    if (!placedTick) return;
    scale.setValue(0.62);
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 19, bounciness: 11 }).start();
  }, [placedTick, scale]);
  if (blank) return <View style={{ width: cs, height: ch, backgroundColor }} />;
  return (
    <Animated.View style={{
      width: cs, height: ch, borderRadius: 10, backgroundColor, borderWidth, borderColor, overflow: 'hidden',
      borderTopWidth: filled || ghost || willClear ? borderWidth : 1,
      borderTopColor: filled || ghost || willClear ? borderColor : 'rgba(255,255,255,0.8)',
      borderBottomWidth: filled || ghost || willClear ? 7 : 3,
      borderBottomColor: filled || ghost || willClear ? 'rgba(90,30,0,0.55)' : borderColor,
      ...(filled ? { shadowColor: '#7A3A00', shadowOpacity: 0.38, shadowRadius: 4, shadowOffset: { width: 0, height: 3 }, elevation: 5 } : null),
      transform: [{ scale: Animated.multiply(scale, pulse) }],
    }}>
      <LinearGradient pointerEvents="none"
        colors={filled || ghost
          ? ['rgba(255,255,255,0.55)', 'rgba(255,255,255,0.05)', 'rgba(120,50,0,0.16)']
          : ['rgba(255,255,255,0.62)', 'rgba(255,214,150,0.20)', 'rgba(214,150,70,0.28)']}
        locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 10 }} />
      {(filled || ghost) && color && WOOD_SPRITES[color] && (
        <Image source={WOOD_SPRITES[color]} resizeMode="stretch"
          style={{ position: 'absolute', left: -1, top: -1, width: cs + 2, height: ch + 2, opacity: ghost && !filled ? 0.62 : 1 }} />
      )}
      {/* Gloss over the sprite (the gradient under it was hidden): top
          sheen + bottom shade, chunky candy bevel like the render. */}
      {filled && (
        <>
          {!!color && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 10, backgroundColor: color, opacity: 0.2 }} />}
          <View pointerEvents="none" style={{ position: 'absolute', left: 2, right: 2, top: 2, bottom: 2, borderRadius: 8, borderTopWidth: 3, borderTopColor: 'rgba(255,255,255,0.6)', borderLeftWidth: 2, borderLeftColor: 'rgba(255,255,255,0.35)' }} />
        </>
      )}
      {ghost && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 10, backgroundColor: backgroundColor }} />
      )}
      {willClear && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 10, backgroundColor: 'rgba(255,214,64,0.58)' }} />
      )}
    </Animated.View>
  );
}

/** A cleared line's blocks bursting away: swell, lift, shrink and fade,
 *  staggered along the line. Pure overlay — game state already cleared. */
function WoodClearCell({ cs, h, color, delay }: { cs: number; h?: number; color: string; delay: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 460, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a, delay]);
  return (
    <Animated.View pointerEvents="none" style={{
      width: cs, height: h ?? cs, borderRadius: 10, backgroundColor: color,
      borderWidth: 2.5, borderColor: '#FFB800', alignItems: 'center', justifyContent: 'center',
      opacity: a.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1, 0] }),
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -cs * 0.38] }) },
        { scale: a.interpolate({ inputRange: [0, 0.32, 1], outputRange: [1, 1.18, 0.1] }) },
        { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '10deg'] }) },
      ],
    }}>
      {WOOD_SPRITES[color]
        ? <Image source={WOOD_SPRITES[color]} resizeMode="stretch" style={{ position: 'absolute', left: -1, top: -1, width: cs + 2, height: (h ?? cs) + 2 }} />
        : null}
    </Animated.View>
  );
}

export function WoodBlocksGame() {
  const prog = useLevel('blocks');
  const { noteSolve, splash } = useMotivation();
  // Hero board + render tray; chrome = shell (~248) + XP + chip row +
  // tray bar + control chips.
  const { W, board: boardH } = useFit(420, 200);
  const proof = isProofSeed();
  // Proof seed: real playable mid-game board (~58% filled, no full line,
  // every tray piece fits in some rotation/sequence) with the render's
  // tray — red L, green tri-line, purple T. Normal start stays empty.
  const proofGrid = (): (string | null)[] => {
    const rows = ['RR.Y.TT.', 'R..GP.T.', '.OO.GGP.', 'PP.TYY.O', '.TT.RR.P', 'G.YOO.G.', 'TPP.YY..', '.G...T..'];
    const map: Record<string, string> = { R: WOOD[0], T: WOOD[1], Y: WOOD[2], P: WOOD[3], O: WOOD[4], G: WOOD[5] };
    return rows.flatMap((r) => r.split('').map((ch) => map[ch] ?? null));
  };
  const proofTray = (): (Shape | null)[] => [
    { cells: [[0, 0], [1, 0], [1, 1], [1, 2]], color: WOOD[0], family: 'ell-4' },
    { cells: [[0, 0], [0, 1], [0, 2]], color: WOOD[5], family: 'tri-line' },
    { cells: [[0, 0], [0, 1], [0, 2], [1, 1]], color: WOOD[3], family: 'tee-4' },
  ];
  const [grid, setGrid] = useState<(string | null)[]>(() => proof ? proofGrid() : Array(BS * BS).fill(null));
  const [tray, setTray] = useState<(Shape | null)[]>(() => proof ? proofTray() : generateTray(Array(BS * BS).fill(null), 'normal', prog.tier));
  const [hintsLeft, setHintsLeft] = useState(3);
  // Tray dealt on refill, remembered across an Undo so undo+replace onto the
  // SAME board can't reroll it. Keyed by the resulting board: a different
  // board always deals a fresh (solver-verified) tray — an unkeyed cache
  // re-dealt the identical 3 pieces on every refill.
  const refillCache = useRef<{ boardKey: string; tray: (Shape | null)[] } | null>(null);
  // Tier this run was dealt at (Next Level deals at the new tier before the
  // level state round-trips) and the level goal in cleared lines.
  const [runTier, setRunTier] = useState(proof ? 0 : prog.tier);
  const linesGoal = proof ? 5 : 5 + runTier; // proof stat row: Lines 3/5, Score 1675
  const [levelComplete, setLevelComplete] = useState(false);
  const goalCelebrated = useRef(false);
  const advancing = useRef(false);
  const [sel, setSel] = useState<number | null>(0);
  const [preview, setPreview] = useState<{ r: number; c: number } | null>(null);
  const [score, setScore] = useState(proof ? 1675 : 0);
  const [best, setBest] = useState(0);
  const [lines, setLines] = useState(proof ? 3 : 0);
  useEffect(() => { setTension(linesGoal-lines===1 ? 0.75 : 0); return () => setTension(0); }, [lines, linesGoal]);
  const [streak, setStreak] = useState(proof ? 2 : 0); // consecutive placements that cleared a line
  const [msg, setMsg] = useState('Drag a piece onto the board — or tap a piece, then tap the board.');
  const [lastPlaced, setLastPlaced] = useState<Set<number>>(new Set());
  const [difficulty, setDifficulty] = useState<WoodDifficulty>('normal');
  const [previewTap, setPreviewTap] = useState<number | null>(null);
  const [undoSnap, setUndoSnap] = useState<{ grid: (string | null)[]; tray: (Shape | null)[]; score: number; lines: number; streak: number } | null>(null);
  const shake = useRef(new Animated.Value(0)).current;
  // Blocks of just-cleared lines, animated away as an overlay (the grid
  // itself is already cleared; this is purely the visual burst).
  const [clearing, setClearing] = useState<{ seq: number; cells: { i: number; color: string }[] } | null>(null);
  const clearSeq = useRef(0);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // XP guard: score high-water mark, so undo + replace earns nothing twice.
  const awardedScore = useRef(proof ? 1675 : 0);
  const appliedTier = useRef(proof ? 0 : prog.tier);
  const overSounded = useRef(false);
  const advanceGen = useRef(0);
  const lastPlace = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => () => { if (clearTimer.current) clearTimeout(clearTimer.current); }, []);

  /* --- Block Blast style drag-and-drop ---
     The tray piece lifts to board size, floats with its bottom edge ~70px
     above the finger (so the finger never hides it), and a ghost snaps to
     board cells (green = fits, red = does not). Release on a valid ghost
     places through the exact same placeAt() logic as tap-to-place; release
     anywhere else animates the piece back into its tray slot.
     Coordinates are page coordinates throughout: at grant time the board /
     wrap origins are derived from the touched tray slot's page origin plus
     the layout-time offsets between them, so a scrolled page (stale cached
     page origins) cannot throw the ghost off by the scroll amount. */
  type DragFrame = {
    ti: number; shape: Shape; wasSel: boolean; moved: boolean;
    startPage: { x: number; y: number };
    boardPage: { x: number; y: number } | null;
    wrapPage: { x: number; y: number } | null;
    trayCenterPage: { x: number; y: number };
    grabOffset: { x: number; y: number }; // finger minus tray-piece centre
    grantTime: number;
    pieceW: number; pieceH: number;
    anchor: { r: number; c: number } | null;
  };
  const [dragTi, setDragTi] = useState<number | null>(null);
  const dragPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current; // finger, wrap-local
  const dragLift = useRef(new Animated.Value(0)).current; // 0 in tray -> 1 floating above finger
  const dragScale = useRef(new Animated.Value(1)).current;
  const wrapRef = useRef<View | null>(null);
  const boardGridRef = useRef<View | null>(null);
  const trayRefs = useRef<(View | null)[]>([null, null, null]);
  const origins = useRef<{
    wrap: { x: number; y: number } | null;
    board: { x: number; y: number } | null;
    tray: ({ x: number; y: number } | null)[];
  }>({ wrap: null, board: null, tray: [null, null, null] });
  const dragFrame = useRef<DragFrame | null>(null);
  const returning = useRef(false);
  const measureOrigin = (ref: React.RefObject<View | null>, set: (o: { x: number; y: number }) => void) => {
    ref.current?.measureInWindow((x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) set({ x, y }); });
  };
  // Layout-time measure can race the native commit; re-measure next frame.
  const refreshOriginsSoon = () => { requestAnimationFrame(() => refreshOrigins()); };
  // Always re-measure every origin together: grant-time maths uses the
  // offsets between them, so they must come from the same layout/scroll
  // epoch or the ghost would be thrown off by the difference.
  const refreshOrigins = () => {
    measureOrigin(wrapRef, (o) => { origins.current.wrap = o; });
    measureOrigin(boardGridRef, (o) => { origins.current.board = o; });
    trayRefs.current.forEach((v, i) => measureOrigin({ current: v }, (o) => { origins.current.tray[i] = o; }));
  };
  const cancelDrag = () => {
    if (!dragFrame.current) return;
    dragPos.stopAnimation(); dragLift.stopAnimation(); dragScale.stopAnimation();
    dragFrame.current = null; returning.current = false;
    setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
  };
  // One PanResponder per tray slot, created once; each delegates to the
  // latest render's handlers so grid/tray/placeAt closures are never stale
  // and the responder (and its gesture) is never swapped mid-drag.
  const latestDrag = useRef<{
    canStart: (ti: number) => boolean;
    grant: (ti: number, e: any) => void;
    move: (ti: number, e: any) => void;
    release: (ti: number, e: any) => void;
    terminate: (ti: number) => void;
  } | null>(null);
  const trayPans = useRef([0, 1, 2].map((ti) => PanResponder.create({
    // Capture phase: claim the gesture before any child (or ancestor
    // scroller) can take it — bubble-phase claiming lost drags on native.
    onStartShouldSetPanResponderCapture: () => latestDrag.current?.canStart(ti) ?? false,
    onMoveShouldSetPanResponderCapture: () => (dragFrame.current?.ti === ti) || (latestDrag.current?.canStart(ti) ?? false),
    onStartShouldSetPanResponder: () => latestDrag.current?.canStart(ti) ?? false,
    onMoveShouldSetPanResponder: () => dragFrame.current?.ti === ti,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => latestDrag.current?.grant(ti, e),
    onPanResponderMove: (e) => latestDrag.current?.move(ti, e),
    onPanResponderRelease: (e) => latestDrag.current?.release(ti, e),
    onPanResponderTerminate: () => latestDrag.current?.terminate(ti),
  }))).current;

  useEffect(() => { if (!proof) loadBest('blocks').then(setBest); }, [proof]); // proof: no load overwrites seed
  useEffect(() => {
    if (score > best) { setBest(score); if (!proof) saveBest('blocks', score); }
  }, [score, best, proof]);

  const over = tray.every((s) => s == null || !fitsAnyRotation(grid, s));
  useEffect(() => {
    if (over && score > 0 && !overSounded.current) { overSounded.current = true; playGameSound('blocks', 'error'); }
  }, [over, score]);
  const selShape = sel != null ? tray[sel] : null;
  const previewValid = selShape != null && preview != null && canPlace(grid, selShape, preview.r, preview.c);
  const ghost = useMemo(() => {
    const m = new Map<number, boolean>();
    if (selShape && preview) {
      selShape.cells.forEach(([dr, dc]) => {
        const nr = preview.r + dr, nc = preview.c + dc;
        if (nr >= 0 && nr < BS && nc >= 0 && nc < BS) m.set(nr * BS + nc, previewValid);
      });
    }
    return m;
  }, [selShape, preview, previewValid]);

  const willClear = useMemo(() => {
    const set = new Set<number>();
    if (!previewValid || !selShape || !preview) return set;
    const sim = grid.slice();
    selShape.cells.forEach(([dr, dc]) => { sim[(preview.r + dr) * BS + (preview.c + dc)] = selShape.color; });
    for (let r = 0; r < BS; r++) if (Array.from({ length: BS }, (_, c) => sim[r * BS + c]).every((v) => v != null))
      for (let c = 0; c < BS; c++) set.add(r * BS + c);
    for (let c = 0; c < BS; c++) if (Array.from({ length: BS }, (_, r) => sim[r * BS + c]).every((v) => v != null))
      for (let r = 0; r < BS; r++) set.add(r * BS + c);
    return set;
  }, [grid, selShape, preview, previewValid]);

  const doShake = () => {
    buzz('error');
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -1, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 1, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
  };

  const reset = (diff: WoodDifficulty = difficulty, tierOverride?: number) => {
    cancelDrag();
    advanceGen.current += 1;
    lastPlace.current = null;
    if (clearTimer.current) { clearTimeout(clearTimer.current); clearTimer.current = null; }
    const tier = tierOverride ?? prog.tier;
    refillCache.current = null; setHintsLeft(3);
    appliedTier.current = tier; awardedScore.current = 0; overSounded.current = false;
    goalCelebrated.current = false; advancing.current = false; setLevelComplete(false);
    setRunTier(tier);
    const empty = Array(BS * BS).fill(null);
    setGrid(empty); setTray(generateTray(empty, diff, tier));
    setSel(0); setPreview(null); setPreviewTap(null); setUndoSnap(null);
    setScore(0); setLines(0); setStreak(0);
    setLastPlaced(new Set()); setClearing(null);
    setMsg('Drag a piece onto the board — or tap a piece, then tap the board.');
  };

  /** Win -> advance the actual level, then deal a harder run at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return;
    reset(difficulty, tierForLevel(level));
    setMsg(`Level ${level} — clear ${5 + tierForLevel(level)} lines! Drag a piece onto the board.`);
  };
  useEffect(() => {
    if (!proof && prog.tier !== appliedTier.current && score === 0 && lines === 0 && !undoSnap) reset(difficulty); // proof: saved tier load must not re-deal over the seed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.tier]);
  const rotateSelected = () => {
    if (sel == null || !selShape || over) return;
    cancelDrag();
    const rotated = rotateShape(selShape);
    const same = JSON.stringify(rotated.cells) === JSON.stringify([...selShape.cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]));
    const nextTray = tray.slice();
    nextTray[sel] = rotated;
    setTray(nextTray);
    setPreviewTap(null);
    if (preview) {
      const maxR = Math.max(...rotated.cells.map(([dr]) => dr));
      const maxC = Math.max(...rotated.cells.map(([, dc]) => dc));
      setPreview({
        r: Math.max(0, Math.min(BS - 1 - maxR, preview.r)),
        c: Math.max(0, Math.min(BS - 1 - maxC, preview.c)),
      });
    }
    playGameSound('blocks', 'flip');
    setMsg(same ? 'That piece looks the same rotated.' : 'Piece rotated. Tap the board to preview it.');
  };

  const undoPlace = () => {
    if (!undoSnap) return;
    cancelDrag();
    lastPlace.current = null;
    if (clearTimer.current) { clearTimeout(clearTimer.current); clearTimer.current = null; }
    setGrid(undoSnap.grid.slice());
    setTray(copyTray(undoSnap.tray));
    setScore(undoSnap.score); setLines(undoSnap.lines); setStreak(undoSnap.streak);
    setSel(null); setPreview(null); setPreviewTap(null); setLastPlaced(new Set()); setClearing(null);
    setUndoSnap(null); playGameSound('blocks', 'move');
    if (undoSnap.lines < linesGoal) { goalCelebrated.current = false; setLevelComplete(false); }
    setMsg('Last placement undone.');
  };

  /** Best placement over every piece, rotation and position (lines first). */
  const useHint = () => {
    if (over) return;
    cancelDrag();
    if (hintsLeft === 0) { setMsg('No hints left this game.'); return; }
    let best: { ti: number; shape: Shape; r: number; c: number; cleared: number; value: number } | null = null;
    tray.forEach((shape, ti) => {
      if (!shape) return;
      let s = shape;
      const seen = new Set<string>();
      for (let k = 0; k < 4; k++) {
        const key = JSON.stringify(s.cells);
        if (!seen.has(key)) {
          seen.add(key);
          for (let r = 0; r < BS; r++) for (let c = 0; c < BS; c++) {
            if (!canPlace(grid, s, r, c)) continue;
            const sim = grid.slice();
            s.cells.forEach(([dr, dc]) => { sim[(r + dr) * BS + (c + dc)] = s.color; });
            let cleared = 0;
            for (let rr = 0; rr < BS; rr++) if (Array.from({ length: BS }, (_, cc) => sim[rr * BS + cc]).every((v) => v != null)) cleared++;
            for (let cc = 0; cc < BS; cc++) if (Array.from({ length: BS }, (_, rr) => sim[rr * BS + cc]).every((v) => v != null)) cleared++;
            // Prefer clearing, then keeping the other pieces playable, then bigger pieces.
            // Playability is judged after the clear: a piece that only fits
            // once the line opens up counts as playable.
            const postClear = sim.slice();
            for (let rr = 0; rr < BS; rr++) if (Array.from({ length: BS }, (_, cc) => sim[rr * BS + cc]).every((v) => v != null))
              for (let cc = 0; cc < BS; cc++) postClear[rr * BS + cc] = null;
            for (let cc = 0; cc < BS; cc++) if (Array.from({ length: BS }, (_, rr) => sim[rr * BS + cc]).every((v) => v != null))
              for (let rr = 0; rr < BS; rr++) postClear[rr * BS + cc] = null;
            const othersPlayable = tray.filter((o, oi) => oi !== ti && o != null && fitsAnyRotation(postClear, o)).length;
            const value = cleared * 100 + othersPlayable * 10 + s.cells.length;
            if (!best || value > best.value) best = { ti, shape: s, r, c, cleared, value };
          }
        }
        s = rotateShape(s);
      }
    });
    if (!best) { setMsg('No piece fits anywhere.'); return; }
    setHintsLeft((h) => h - 1); playGameSound('blocks', 'tap');
    const found: { ti: number; shape: Shape; r: number; c: number; cleared: number } = best;
    const nextTray = copyTray(tray);
    nextTray[found.ti] = found.shape;
    setTray(nextTray);
    setSel(found.ti);
    setPreview({ r: found.r, c: found.c });
    setPreviewTap(null);
    setMsg(found.cleared > 0
      ? `Hint: this placement clears ${found.cleared} line${found.cleared > 1 ? 's' : ''}. Press Place Piece.`
      : 'Hint: a safe spot for this piece. Press Place Piece.');
  };

  /** Single placement path for tap-to-place and drag-release alike:
      line clears, streaks, score/XP, sounds and haptics live here only. */
  const placeAt = (ti: number, shape: Shape, r: number, c: number) => {
    // Double-tap / multi-touch with a stale closure must not place the
    // same piece twice (score and lines are functional updates).
    const key = `${ti}-${r}-${c}-${JSON.stringify(shape.cells)}`;
    const now = Date.now();
    if (lastPlace.current && lastPlace.current.key === key && now - lastPlace.current.at < 400) return;
    if (!canPlace(grid, shape, r, c)) return;
    lastPlace.current = { key, at: now };
    setUndoSnap({ grid: grid.slice(), tray: copyTray(tray), score, lines, streak });
    const next = grid.slice();
    const placedIdx: number[] = [];
    shape.cells.forEach(([dr, dc]) => {
      const idx = (r + dr) * BS + (c + dc);
      next[idx] = shape.color;
      placedIdx.push(idx);
    });
    const fullRows: number[] = [];
    const fullCols: number[] = [];
    for (let r = 0; r < BS; r++) if (Array.from({ length: BS }, (_, c) => next[r * BS + c]).every((v) => v != null)) fullRows.push(r);
    for (let c = 0; c < BS; c++) if (Array.from({ length: BS }, (_, r) => next[r * BS + c]).every((v) => v != null)) fullCols.push(c);
    const clearedCells: { i: number; color: string }[] = [];
    fullRows.forEach((r) => { for (let c = 0; c < BS; c++) { const i = r * BS + c; if (next[i]) clearedCells.push({ i, color: next[i]! }); } });
    fullCols.forEach((c) => { for (let r = 0; r < BS; r++) { const i = r * BS + c; if (next[i] && !fullRows.includes(r)) clearedCells.push({ i, color: next[i]! }); } });
    fullRows.forEach((r) => { for (let c = 0; c < BS; c++) next[r * BS + c] = null; });
    fullCols.forEach((c) => { for (let r = 0; r < BS; r++) next[r * BS + c] = null; });
    if (clearedCells.length > 0) {
      clearSeq.current += 1;
      setClearing({ seq: clearSeq.current, cells: clearedCells });
      if (clearTimer.current) clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => setClearing(null), 760);
    }
    const cleared = fullRows.length + fullCols.length;
    const newStreak = cleared > 0 ? streak + 1 : 0;
    const streakMult = cleared > 0 ? Math.min(5, newStreak) : 1;
    const gained = shape.cells.length + (cleared * 40 + (cleared > 1 ? (cleared - 1) * 30 : 0)) * streakMult;
    if (cleared > 0) noteSolve();
    const newScore = score + gained;
    if (newScore > awardedScore.current) {
      if (!proof) prog.award(Math.max(1, Math.round((newScore - awardedScore.current) / 12))); // proof: no XP save
      awardedScore.current = newScore;
    }
    setStreak(newStreak);
    setScore((s) => s + gained);
    setLines((l) => l + cleared);
    setGrid(next);
    setLastPlaced(new Set(placedIdx));
    let nextTray = tray.slice();
    nextTray[ti] = null;
    if (nextTray.every((s) => s == null)) {
      const boardKey = next.map((v) => (v ? '1' : '0')).join('');
      nextTray = refillCache.current?.boardKey === boardKey
        ? copyTray(refillCache.current.tray)
        : generateTray(next, difficulty, runTier);
      refillCache.current = { boardKey, tray: copyTray(nextTray) };
    }
    setTray(nextTray);
    const nxt=nextTray.findIndex(s=>s!=null && fitsAnyRotation(next,s)); setSel(nxt>=0?nxt:null);
    setPreview(null); setPreviewTap(null);
    if (cleared > 0) {
      // Line clear: sparkle at the cleared cells' centroid in their own
      // colours; a multi-line clear earns the bigger stars burst. Before
      // the merge sound, so the central generic sparkle is throttled away.
      const avgC = clearedCells.reduce((s, x) => s + (x.i % BS), 0) / clearedCells.length;
      const avgR = clearedCells.reduce((s, x) => s + Math.floor(x.i / BS), 0) / clearedCells.length;
      const colors = [...new Set(clearedCells.map((x) => x.color))];
      const pos = fxAt(avgC, avgR, BS, BS, 0.42, 0.36);
      if (cleared > 1) burst('stars', { ...pos, count: 28, power: 1.15, colors });
      else burst('sparkle', { ...pos, count: 18, power: 0.8, colors });
    }
    buzz(cleared > 0 ? 'success' : 'light'); playGameSound('blocks', cleared > 0 ? 'merge' : 'drop');
    if (lines + cleared >= linesGoal && !goalCelebrated.current) {
      goalCelebrated.current = true;
      setLevelComplete(true);
      playGameSound('blocks', 'win');
      setMsg(`Level goal reached — ${linesGoal} lines cleared!`);
      return;
    }
    setMsg(cleared > 0 && streakMult > 1
      ? `Streak x${streakMult}! ${cleared > 1 ? `${cleared} lines at once!` : 'Line cleared!'} +${gained}`
      : cleared > 1 ? `${cleared} lines at once! +${gained}` : cleared === 1 ? `Line cleared! +${gained}` : `Placed. +${gained}`);
  };

  const place = () => {
    if (sel == null || !selShape || !preview) return;
    if (!previewValid) { doShake(); playGameSound('blocks', 'error'); setMsg('That piece does not fit there.'); return; }
    placeAt(sel, selShape, preview.r, preview.c);
  };

  const tapCell = (i: number) => {
    if (over || dragFrame.current) return;
    if (sel == null || !selShape) { setMsg('Pick a piece from the tray first.'); return; }
    const r = Math.floor(i / BS), c = i % BS;
    // Anchor the shape by its centre-most actual cell, so the tapped square
    // is always covered by the piece (not by a hole in an L/T shape).
    const maxR = Math.max(...selShape.cells.map(([dr]) => dr));
    const maxC = Math.max(...selShape.cells.map(([, dc]) => dc));
    const centre = selShape.cells.reduce((a, b) =>
      Math.abs(b[0] - maxR / 2) + Math.abs(b[1] - maxC / 2) < Math.abs(a[0] - maxR / 2) + Math.abs(a[1] - maxC / 2) ? b : a);
    const anchor = {
      r: Math.max(0, Math.min(BS - 1 - maxR, r - centre[0])),
      c: Math.max(0, Math.min(BS - 1 - maxC, c - centre[1])),
    };
    // Only the SAME square tapped twice places. Comparing anchors alone
    // would place when a far tap merely clamps to the same edge anchor.
    if (preview && previewTap === i && preview.r === anchor.r && preview.c === anchor.c) place();
    else { setPreview(anchor); setPreviewTap(i); playGameSound('blocks', 'tap'); }
  };

  // Chunky rectangular blocks: full hero width, taller than square (render).
  const cs = Math.max(24, Math.floor((W - 24 - (BS - 1) * 2) / BS));
  const csH = Math.max(26, Math.min(Math.round(cs * 1.16), Math.floor((boardH - 24 - (BS - 1) * 2) / BS)));
  const trayW = Math.floor((W - 8) / 3);
  const trayH = 166; // render tray: tall cream bar, chunky pieces
  // Per-piece tray cell size: pieces render at ~board-cell size like the
  // render (round2 tray pieces read small at the bottom). 3-wide pieces
  // may spill a few px past their slot (slot no longer clips); tall
  // cells match the board's rectangular blocks. Height funded by the
  // +30 chrome above, so the screen still fits one page.
  // Tray cells keep the board cell's exact width:height ratio and never
  // exceed a board cell; a piece is scaled down only as far as needed to
  // fit its slot with clear margin (the old sizing allowed 54px cells
  // wider than the board's, spilling past the slot and clipping at the
  // tray edges). Dragging lifts the piece back to full board size.
  const trayCellFor = (shape: Shape | null) => {
    if (!shape) return 22;
    const cols = Math.max(...shape.cells.map(([, dc]) => dc)) + 1;
    const rows = Math.max(...shape.cells.map(([dr]) => dr)) + 1;
    const byWidth = Math.floor((trayW - 12 - (cols - 1) * 2) / cols);
    const byHeight = Math.floor(((trayH - 26 - (rows - 1) * 2) / rows) / (csH / cs));
    return Math.max(11, Math.min(cs, byWidth, byHeight));
  };
  const trayCellHFor = (shape: Shape | null) =>
    shape ? Math.round(trayCellFor(shape) * (csH / cs)) : 22;
  const pitch = cs + 2; // board cell + gap (x)
  const pitchY = csH + 2;
  const LIFT = 70; // floating piece's bottom edge sits this far above the finger

  const returnToTray = (frame: DragFrame) => {
    returning.current = true;
    setPreview(null); setPreviewTap(null);
    const wrap = frame.wrapPage ?? origins.current.wrap ?? { x: 0, y: 0 };
    Animated.parallel([
      Animated.timing(dragPos, {
        toValue: { x: frame.trayCenterPage.x - wrap.x, y: frame.trayCenterPage.y - wrap.y },
        duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(dragLift, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: trayCellFor(frame.shape) / cs, duration: 220, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished || dragFrame.current !== frame) return;
      // The floating piece lands exactly on the (hidden) tray piece, so
      // swapping back to the tray rendering in the same frame never flashes.
      dragFrame.current = null; returning.current = false;
      setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
    });
  };

  // Ghost anchor from finger page coords vs the measured board origin:
  // floating piece top-left (lifted LIFT above the finger), snapped to the
  // nearest cell. Out-of-board anchors kept so overhang ghosts red.
  const anchorFromPage = (frame: DragFrame, pageX: number, pageY: number) => {
    const board = frame.boardPage ?? origins.current.board;
    if (!board) return null;
    const left = pageX - frame.pieceW / 2;
    const top = pageY - LIFT - frame.pieceH;
    return {
      r: Math.max(-4, Math.min(BS, Math.round((top - board.y) / pitchY))),
      c: Math.max(-4, Math.min(BS, Math.round((left - board.x) / pitch))),
    };
  };
  latestDrag.current = {
    canStart: (ti) => !over && tray[ti] != null && !dragFrame.current && !returning.current,
    grant: (ti, e) => {
      const shape = tray[ti];
      if (!shape || over || dragFrame.current || returning.current) return;
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      // Tray content is pointerEvents="none", so location is relative to the
      // slot itself and this is the slot's true page origin right now.
      const trayOrigin = { x: pageX - locationX, y: pageY - locationY };
      const cached = origins.current;
      const rel = (o: { x: number; y: number } | null) =>
        o && cached.tray[ti] ? { x: trayOrigin.x + (o.x - cached.tray[ti]!.x), y: trayOrigin.y + (o.y - cached.tray[ti]!.y) } : o;
      const rows = Math.max(...shape.cells.map(([dr]) => dr)) + 1;
      const cols = Math.max(...shape.cells.map(([, dc]) => dc)) + 1;
      const frame: DragFrame = {
        ti, shape, wasSel: sel === ti, moved: false,
        startPage: { x: pageX, y: pageY },
        boardPage: rel(cached.board), wrapPage: rel(cached.wrap),
        trayCenterPage: { x: trayOrigin.x + trayW / 2, y: trayOrigin.y + trayH / 2 },
        grabOffset: { x: pageX - (trayOrigin.x + trayW / 2), y: pageY - (trayOrigin.y + trayH / 2) },
        grantTime: Date.now(),
        pieceW: cols * pitch - 2, pieceH: rows * pitchY - 2,
        anchor: null,
      };
      dragFrame.current = frame;
      // Re-measure board/wrap origins in window coords at grant, every time,
      // and overwrite this frame's copies when they land: layout-time
      // measurements can be stale (scroll, banner appearing, rotation),
      // which threw the ghost off the finger on native.
      measureOrigin(boardGridRef, (o) => {
        origins.current.board = o;
        if (dragFrame.current === frame) frame.boardPage = o;
      });
      measureOrigin(wrapRef, (o) => {
        origins.current.wrap = o;
        if (dragFrame.current === frame) frame.wrapPage = o;
      });
      const wrap = frame.wrapPage ?? { x: 0, y: 0 };
      // Start exactly over the tray piece (same size, via dragScale) so the
      // tray->floater swap is invisible; the grab offset then eases out
      // over the lift as the piece centres itself on the finger.
      dragPos.setValue({ x: frame.trayCenterPage.x - wrap.x, y: frame.trayCenterPage.y - wrap.y });
      dragLift.setValue(0);
      dragScale.setValue(trayCellFor(shape) / cs);
      setDragTi(ti);
      setSel(ti); setPreview(null); setPreviewTap(null);
      buzz('light'); playGameSound('blocks', 'tap');
      Animated.parallel([
        Animated.timing(dragLift, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(dragScale, { toValue: 1.06, useNativeDriver: true, speed: 24, bounciness: 6 }),
      ]).start();
    },
    move: (ti, e) => {
      const frame = dragFrame.current;
      if (!frame || frame.ti !== ti || returning.current) return;
      const { pageX, pageY } = e.nativeEvent;
      const wrap = frame.wrapPage ?? origins.current.wrap ?? { x: 0, y: 0 };
      const grabK = 1 - Math.min(1, (Date.now() - frame.grantTime) / 150);
      dragPos.setValue({
        x: pageX - wrap.x - frame.grabOffset.x * grabK,
        y: pageY - wrap.y - frame.grabOffset.y * grabK,
      });
      if (!frame.moved && Math.hypot(pageX - frame.startPage.x, pageY - frame.startPage.y) < 10) return;
      frame.moved = true;
      const anchor = anchorFromPage(frame, pageX, pageY);
      if (!anchor) { // origin not measured yet: fetch it for the next move
        measureOrigin(boardGridRef, (o) => { origins.current.board = o; frame.boardPage = o; });
        return;
      }
      if (!frame.anchor || frame.anchor.r !== anchor.r || frame.anchor.c !== anchor.c) {
        frame.anchor = anchor;
        setPreview(anchor); // only on cell change: no per-move re-render/flash
      }
    },
    release: (ti, e) => {
      const frame = dragFrame.current;
      if (!frame || frame.ti !== ti || returning.current) return;
      // Recompute the anchor from the release point itself: native move
      // events can be coalesced, so the last move may lag the finger.
      const { pageX, pageY } = e?.nativeEvent ?? {};
      if (Number.isFinite(pageX) && Number.isFinite(pageY)) {
        if (Math.hypot(pageX - frame.startPage.x, pageY - frame.startPage.y) >= 10) frame.moved = true;
        const a = anchorFromPage(frame, pageX, pageY);
        if (a && frame.moved) frame.anchor = a;
      }
      if (!frame.moved) {
        // Tap fallback: toggle selection exactly like the old tray tap.
        if (frame.wasSel) setSel(null);
        returnToTray(frame);
        return;
      }
      const a = frame.anchor;
      if (a && canPlace(grid, frame.shape, a.r, a.c)) {
        dragFrame.current = null;
        setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
        placeAt(ti, frame.shape, a.r, a.c); // grid fills as the floater unmounts: no flash
        return;
      }
      const overlapsBoard = a != null && a.r > -4 && a.c > -4 && a.r < BS && a.c < BS;
      if (overlapsBoard) { doShake(); playGameSound('blocks', 'error'); setMsg('That piece does not fit there.'); }
      returnToTray(frame);
    },
    terminate: (ti) => {
      const frame = dragFrame.current;
      if (frame && frame.ti === ti && !returning.current) returnToTray(frame);
    },
  };
  const dragShape = dragTi != null ? tray[dragTi] : null;
  const dragRows = dragShape ? Math.max(...dragShape.cells.map(([dr]) => dr)) + 1 : 0;
  const dragCols = dragShape ? Math.max(...dragShape.cells.map(([, dc]) => dc)) + 1 : 0;
  const dragPieceW = dragCols * pitch - 2;
  const dragPieceH = dragRows * pitchY - 2;
  return (
    <View ref={wrapRef} onLayout={refreshOriginsSoon}
      style={[styles.wrap, { width: W }]}>
      <Animated.View style={{ transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] }) }] }}>
        {/* One solid board colour only (Jad): blank background, placed
            blocks are the only highlighted things on it. */}
        <View style={[styles.board, { backgroundColor: '#0F4C5C', borderColor: '#0F4C5C', borderTopColor: '#0F4C5C', borderBottomColor: '#0F4C5C', borderWidth: 6, borderBottomWidth: 10, borderRadius: 30, padding: 6 }]}>
          <View ref={boardGridRef} onLayout={refreshOriginsSoon}
            pointerEvents={dragTi != null ? 'none' : 'auto'}
            style={{ position: 'relative', flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * BS + (BS - 1) * 2, height: csH * BS + (BS - 1) * 2 }}>
            {grid.map((v, i) => {
              const g = ghost.get(i);
              const filled = v != null;
              return (
                <Pressable key={i} onPress={() => tapCell(i)} hitSlop={2} accessibilityRole="button" accessibilityLabel={`row ${Math.floor(i / BS) + 1} column ${(i % BS) + 1}${filled ? ' filled' : ''}`}>
                  <WoodCell cs={cs} h={csH} seed={i} filled={filled} ghost={g !== undefined} willClear={willClear.has(i)}
                    color={filled ? (v as string) : g !== undefined ? selShape?.color : undefined}
                    placedTick={lastPlaced.has(i) && filled ? score : 0}
                    backgroundColor={willClear.has(i) ? C.gold
                      : g !== undefined
                      ? g ? 'rgba(98,201,60,0.6)' : 'rgba(255,90,78,0.75)'
                      : filled ? v : '#0F4C5C'}
                    borderWidth={filled || g !== undefined || willClear.has(i) ? 2.5 : 0}
                    borderColor={willClear.has(i) ? '#FFB800' : g !== undefined ? (g ? '#3FA46A' : '#D63A2A') : filled ? '#FFD93C' : 'transparent'} />
                </Pressable>
              );
            })}
            {clearing && clearing.cells.map(({ i, color }) => (
              <View key={`${clearing.seq}-${i}`} pointerEvents="none" style={{
                position: 'absolute', left: (i % BS) * pitch, top: Math.floor(i / BS) * pitchY, zIndex: 6,
              }}>
                <WoodClearCell cs={cs} h={csH} color={color} delay={(Math.floor(i / BS) + (i % BS)) * 16} />
              </View>
            ))}
          </View>
          {(levelComplete || over) ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: '38%', zIndex: 20, alignItems: 'center' }}>
              <Banner text={levelComplete ? `Level complete — ${linesGoal} lines!` : 'No piece fits — game over'} tone={levelComplete ? 'teal' : 'red'} />
            </View>
          ) : (!msg.startsWith('Drag a piece') ? <MsgToast text={msg} bottom /> : null)}
          <View pointerEvents="none" style={{ position: 'absolute', left: 8, top: 8, zIndex: 21, backgroundColor: 'rgba(255,255,255,0.72)', borderRadius: 999, paddingVertical: 2, paddingHorizontal: 8 }}>
            <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 10, color: '#7A4A00' }}>
              {`Score ${score} · Lines ${lines}/${linesGoal}${streak > 0 ? ` · Streak x${Math.min(5, streak)}` : ''} · Best ${best}`}
            </Text>
          </View>
          {!levelComplete && !over && (
            <View style={{ position: 'absolute', right: 6, bottom: 6, zIndex: 21, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.72)', borderRadius: 999, paddingHorizontal: 4 }}>
              <QuietAction label="Rotate" onPress={rotateSelected} disabled={sel == null} />
              <QuietAction label={difficulty[0].toUpperCase() + difficulty.slice(1)} onPress={() => {
                const next = difficulty === 'easy' ? 'normal' : difficulty === 'normal' ? 'hard' : 'easy';
                setDifficulty(next); reset(next);
              }} />
              <QuietAction label="New Game" onPress={() => reset()} />
            </View>
          )}
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', width: W, justifyContent: 'center', backgroundColor: '#EAF6F4', borderRadius: 26, borderWidth: 3.5, borderColor: '#0F766E', borderTopColor: '#0F766E', borderBottomWidth: 7, borderBottomColor: '#0F766E', paddingHorizontal: 4, paddingVertical: 4, overflow: 'hidden', ...shadow }}>
        {tray.map((shape, ti) => {
          const isSel = sel === ti;
          const dead = shape != null && !fitsAnyRotation(grid, shape);
          const rows = shape ? Math.max(...shape.cells.map(([dr]) => dr)) + 1 : 0;
          const cols = shape ? Math.max(...shape.cells.map(([, dc]) => dc)) + 1 : 0;
          const cell = trayCellFor(shape);
          const cellH = trayCellHFor(shape);
          return (
            // Plain View responder with explicit size: this exact view owns
            // the capture-phase PanResponder, and every child is
            // pointerEvents="none", so nothing inside can steal the drag
            // and grant location coords are always slot-relative.
            <View
              key={ti}
              ref={(v) => { trayRefs.current[ti] = v; }}
              onLayout={refreshOriginsSoon}
              {...trayPans[ti].panHandlers}
              accessible
              accessibilityRole="button"
              accessibilityLabel={shape == null ? 'used piece slot' : `piece ${ti + 1}${dead ? ', does not fit' : ''}. Drag onto the board, or tap to select.`}
              accessibilityState={{ selected: isSel, disabled: shape == null || over }}
              onAccessibilityTap={() => {
                if (shape == null || over) return;
                setSel(isSel ? null : ti); setPreview(null); setPreviewTap(null); playGameSound('blocks', 'tap');
              }}
              style={{
                width: trayW, height: trayH, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
                backgroundColor: 'transparent',
                opacity: shape == null ? 0.3 : dead && dragTi !== ti ? 0.45 : 1,
                transform: [{ scale: isSel && dragTi !== ti ? 1.04 : 1 }],
              }}
            >
              {shape && isSel && dragTi !== ti && (
                <View pointerEvents="none" style={{
                  position: 'absolute', bottom: 5, width: 46, height: 6, borderRadius: 999,
                  backgroundColor: '#FFB800', borderBottomWidth: 2.5, borderBottomColor: '#C98A1B',
                }} />
              )}
              <View pointerEvents="none" style={{ alignItems: 'center', opacity: dragTi === ti ? 0 : 1 }}>
               <RiseIn key={shape ? `${shape.color}-${shape.family ?? ''}` : 'used'} delay={ti * 70} rise={16} style={{ alignItems: 'center' }}>
                {shape && (
                  <View pointerEvents="none" style={{ width: cols * (cell + 2) - 2, height: rows * (cellH + 2) - 2 }}>
                    {shape.cells.map(([dr, dc], k) => (
                      <View key={k} pointerEvents="none" style={{
                        position: 'absolute', left: dc * (cell + 2) - 1, top: dr * (cellH + 2) - 1,
                        width: cell + 2, height: cellH + 2, borderRadius: 9,
                        shadowColor: '#7A3A00', shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 3 }, elevation: 5,
                      }}>
                        <Image source={WOOD_SPRITES[shape.color]} resizeMode="stretch"
                          style={{ position: 'absolute', left: 0, top: 0, width: cell + 2, height: cellH + 2 }} />
                      </View>
                    ))}
                  </View>
                )}
                {shape == null && <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 12 }}>USED</Text>}
                {dead && <Text style={{ fontFamily: FONT, color: C.red, fontSize: 11, position: 'absolute', bottom: 2, alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.92)', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, overflow: 'hidden' }}>NO FIT</Text>}
               </RiseIn>
              </View>
            </View>
          );
        })}
      </View>
      {levelComplete ? (
        <View style={{ flexDirection: 'row', gap: 10, width: W }}>
          <RenderPill label="Keep Playing" icon="undo" onPress={() => setLevelComplete(false)} />
          <RenderPill label="Next" primary icon="play" onPress={nextLevel} />
        </View>
      ) : over ? (
        <View style={{ flexDirection: 'row', gap: 10, width: W }}>
          <RenderPill label="New Game" icon="undo" onPress={() => reset()} />
          <RenderPill label="Retry" primary icon="play" onPress={() => reset()} />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 9, width: W }}>
            <RenderPill label="Hint" primary icon="hint" badge={hintsLeft} onPress={useHint} disabled={hintsLeft === 0} />
            <RenderPill label="Undo" primary icon="undo" onPress={undoPlace} disabled={!undoSnap} />
            <RenderPill label="Place" primary icon="play" onPress={place} disabled={!preview || sel == null} />
          </View>
        </>
      )}
      {dragShape && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: 0, top: 0, width: dragPieceW, height: dragPieceH, zIndex: 50, elevation: 12,
          transform: [
            { translateX: Animated.add(dragPos.x, -dragPieceW / 2) },
            { translateY: Animated.add(Animated.add(dragPos.y, -dragPieceH / 2),
                dragLift.interpolate({ inputRange: [0, 1], outputRange: [0, -(LIFT + dragPieceH / 2)] })) },
            { scale: dragScale },
          ],
        }}>
          {dragShape.cells.map(([dr, dc], k) => (
            <Image key={k} source={WOOD_SPRITES[dragShape.color]} resizeMode="stretch"
              style={{
                position: 'absolute', left: dc * pitch - 1, top: dr * pitchY - 1,
                width: cs + 2, height: csH + 2,
              }} />
          ))}
        </Animated.View>
      )}
      {splash}
    </View>
  );
}

/* ================================================================
   Checkers — you are red, captures are mandatory, multi-jumps.
   ================================================================ */
type Side = 'red' | 'teal';
type Piece = { side: Side; king: boolean };
type CMove = { from: number; to: number; capture?: number };
const CS8 = 8;
const other = (s: Side): Side => (s === 'red' ? 'teal' : 'red');
const rowOf = (i: number) => Math.floor(i / CS8);
const colOf = (i: number) => i % CS8;

/** Proof-only seed: scattered mid-game like the render (teal king top,
    red king low, a red capture on offer) instead of full start rows.
    Normal starts and every reset deal cInitial() untouched. */
function cProof(): (Piece | null)[] {
  const b: (Piece | null)[] = Array(64).fill(null);
  const put = (r: number, c: number, side: Side, king = false) => { b[r * 8 + c] = { side, king }; };
  put(0, 1, 'teal', true); put(0, 5, 'teal'); put(1, 2, 'teal'); put(2, 1, 'teal'); put(3, 4, 'teal');
  put(4, 3, 'red'); put(4, 7, 'red'); put(5, 0, 'red'); put(5, 6, 'red');
  put(6, 3, 'red'); put(6, 5, 'red', true); put(7, 2, 'red');
  return b;
}

function cInitial(): (Piece | null)[] {
  const b: (Piece | null)[] = Array(64).fill(null);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) b[r * 8 + c] = { side: 'teal', king: false };
  for (let r = 5; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) b[r * 8 + c] = { side: 'red', king: false };
  return b;
}

function cDirs(p: Piece): [number, number][] {
  if (p.king) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const fwd = p.side === 'red' ? -1 : 1;
  return [[fwd, -1], [fwd, 1]];
}

function cMovesFrom(board: (Piece | null)[], idx: number, capturesOnly: boolean): CMove[] {
  const p = board[idx];
  if (!p) return [];
  const r = rowOf(idx), c = colOf(idx);
  const moves: CMove[] = [];
  cDirs(p).forEach(([dr, dc]) => {
    const r1 = r + dr, c1 = c + dc;
    if (r1 < 0 || r1 > 7 || c1 < 0 || c1 > 7) return;
    const mid = board[r1 * 8 + c1];
    if (!capturesOnly && !mid) moves.push({ from: idx, to: r1 * 8 + c1 });
    if (mid && mid.side !== p.side) {
      const r2 = r + 2 * dr, c2 = c + 2 * dc;
      if (r2 >= 0 && r2 <= 7 && c2 >= 0 && c2 <= 7 && !board[r2 * 8 + c2]) {
        moves.push({ from: idx, to: r2 * 8 + c2, capture: r1 * 8 + c1 });
      }
    }
  });
  return moves;
}

function cLegalMoves(board: (Piece | null)[], side: Side): CMove[] {
  const captures: CMove[] = [];
  const steps: CMove[] = [];
  board.forEach((p, i) => {
    if (p && p.side === side) {
      captures.push(...cMovesFrom(board, i, true));
      steps.push(...cMovesFrom(board, i, false).filter((m) => m.capture === undefined));
    }
  });
  return captures.length > 0 ? captures : steps;
}

function cApply(board: (Piece | null)[], m: CMove): { board: (Piece | null)[]; kinged: boolean } {
  const next = board.slice();
  const p = next[m.from];
  if (!p) return { board: next, kinged: false };
  next[m.from] = null;
  if (m.capture !== undefined) next[m.capture] = null;
  const kinged = !p.king && ((p.side === 'red' && rowOf(m.to) === 0) || (p.side === 'teal' && rowOf(m.to) === 7));
  next[m.to] = { side: p.side, king: p.king || kinged };
  return { board: next, kinged };
}

/** All full move sequences for a side (multi-jumps expanded). */
function cSequences(board: (Piece | null)[], side: Side): CMove[][] {
  const out: CMove[][] = [];
  const expand = (b: (Piece | null)[], seq: CMove[]) => {
    const last = seq[seq.length - 1];
    const { board: nb, kinged } = cApply(b, last);
    if (last.capture !== undefined && !kinged) {
      const more = cMovesFrom(nb, last.to, true);
      if (more.length > 0) {
        more.forEach((m) => expand(nb, [...seq, m]));
        return;
      }
    }
    out.push(seq);
  };
  cLegalMoves(board, side).forEach((m) => expand(board, [m]));
  return out;
}

function cEvaluate(board: (Piece | null)[]): number {
  // Positive favours teal (the AI).
  let score = 0;
  board.forEach((p, i) => {
    if (!p) return;
    const r = rowOf(i), c = colOf(i);
    let v = 100 + (p.king ? 70 : 0);
    v += p.side === 'teal' ? r * 5 : (7 - r) * 5;
    if (c >= 2 && c <= 5 && r >= 2 && r <= 5) v += 8;
    if (!p.king && ((p.side === 'teal' && r === 0) || (p.side === 'red' && r === 7))) v += 6;
    score += p.side === 'teal' ? v : -v;
  });
  score += cLegalMoves(board, 'teal').length * 2 - cLegalMoves(board, 'red').length * 2;
  // Penalise leaving a capture open for red.
  if (cLegalMoves(board, 'red').some((m) => m.capture !== undefined)) score -= 45;
  return score;
}

function cSearch(board:(Piece|null)[],side:Side,depth:number,alpha:number,beta:number):number{
  const seqs=cSequences(board,side);
  if(depth===0||seqs.length===0) return cEvaluate(board)+(seqs.length===0?(side==='teal'?-10000:10000):0);
  if(side==='teal'){let best=-Infinity; for(const seq of seqs){let b=board; seq.forEach(m=>b=cApply(b,m).board); best=Math.max(best,cSearch(b,'red',depth-1,alpha,beta)); alpha=Math.max(alpha,best); if(beta<=alpha)break;} return best;}
  let best=Infinity; for(const seq of seqs){let b=board; seq.forEach(m=>b=cApply(b,m).board); best=Math.min(best,cSearch(b,'teal',depth-1,alpha,beta)); beta=Math.min(beta,best); if(beta<=alpha)break;} return best;
}
type Difficulty = 'easy' | 'medium' | 'hard';

/** Best full sequence for `side` (teal maximises the evaluation, red minimises). */
function cBestSequence(board: (Piece | null)[], side: Side, depth: number, noise: number): CMove[] | null {
  const seqs = cSequences(board, side);
  if (seqs.length === 0) return null;
  // Order longer capture chains first so alpha-beta prunes harder.
  const ordered = [...seqs].sort((a, b) =>
    b.filter((m) => m.capture !== undefined).length - a.filter((m) => m.capture !== undefined).length);
  let bestScore = side === 'teal' ? -Infinity : Infinity;
  let best: CMove[][] = [];
  ordered.forEach((seq) => {
    let b = board;
    seq.forEach((m) => { b = cApply(b, m).board; });
    const s = cSearch(b, other(side), depth, -Infinity, Infinity) + (noise > 0 ? (side === 'teal' ? rnd(noise) : -rnd(noise)) : 0);
    const better = side === 'teal' ? s > bestScore + 0.001 : s < bestScore - 0.001;
    if (better) { bestScore = s; best = [seq]; }
    else if (Math.abs(s - bestScore) <= 0.001) best.push(seq);
  });
  return shuffle(best)[0];
}

function cAiChoose(board: (Piece | null)[], difficulty: Difficulty, tier = 0): CMove[] | null {
  const seqs = cSequences(board, 'teal');
  if (seqs.length === 0) return null;
  // Easy/Medium sometimes play a random legal sequence (captures stay
  // mandatory, since cSequences only yields legal sequences).
  // Tier 0..9 slowly sharpens the AI on top of the chosen difficulty:
  // fewer random moves, less evaluation noise, a little more depth.
  if (difficulty === 'easy' && rnd(100) < Math.max(10, 65 - tier * 7)) return shuffle(seqs)[0];
  if (difficulty === 'medium' && rnd(100) < Math.max(0, 15 - tier * 2)) return shuffle(seqs)[0];
  const depth = difficulty === 'hard' ? 4 + (tier >= 8 ? 1 : 0)
    : difficulty === 'medium' ? 2 + (tier >= 5 ? 1 : 0)
    : (tier >= 4 ? 1 : 0) + (tier >= 8 ? 1 : 0);
  const noise = difficulty === 'hard' ? Math.max(0, 4 - Math.floor(tier / 3))
    : difficulty === 'medium' ? Math.max(2, 12 - tier)
    : Math.max(5, 30 - tier * 3);
  return cBestSequence(board, 'teal', depth, noise);
}

/** One checkers disc; springs up (lift + scale) when selected. */
function CheckerPiece({ p, cs, isSel, canMove, mustCapture }: {
  p: Piece; cs: number; isSel: boolean; canMove: boolean; mustCapture: boolean;
}) {
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(lift, { toValue: isSel ? 1 : 0, useNativeDriver: true, speed: 24, bounciness: 9 }).start();
  }, [isSel, lift]);
  // Round-3: bigger + solid. Cells are tall (csH ~1.56cs) so a cs-wide
  // circle read small/glassy in the proof; discs now span the full cell
  // width and stretch 1.24x tall (perspective oval, render-like), with
  // opaque saturated fills and only a small gloss spot.
  const d = cs * 1.04;
  const dark = p.side === 'red' ? '#B92A1E' : '#076B74';
  const face = p.side === 'red' ? '#F0442E' : '#0AA79B';
  const faceLight = p.side === 'red' ? '#FF7A5C' : '#2ED3C6';
  return (
    <Animated.View style={{
      width: d, height: d, borderRadius: d / 2,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: face,
      borderWidth: isSel ? 4 : canMove && mustCapture ? 3.5 : 2.5,
      borderColor: isSel ? '#FFB800' : canMove && mustCapture ? C.gold : dark,
      borderBottomWidth: isSel ? 7 : 6, borderBottomColor: dark,
      overflow: 'hidden', ...shadow,
      transform: [
        { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -cs * 0.1] }) },
        { scaleY: lift.interpolate({ inputRange: [0, 1], outputRange: [1.24, 1.38] }) },
        { scaleX: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) },
      ],
    }}>
      <LinearGradient pointerEvents="none" colors={[faceLight, face, dark]}
        locations={[0, 0.45, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: d / 2 }} />
      {/* Raised inner disc with its own rim (render's concentric checker) */}
      <View style={{
        width: d * 0.7, height: d * 0.7, borderRadius: d * 0.35,
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        borderWidth: 2.5, borderColor: dark,
        borderBottomWidth: 4.5, borderBottomColor: dark,
        backgroundColor: face,
      }}>
        <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.22)']}
          locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: d * 0.35 }} />
        <View style={{
          width: d * 0.46, height: d * 0.46, borderRadius: d * 0.23,
          alignItems: 'center', justifyContent: 'center',
          borderWidth: 1.5, borderColor: p.king ? '#FFE9A8' : 'rgba(255,255,255,0.45)',
          backgroundColor: p.king ? 'rgba(255,201,60,0.35)' : faceLight,
        }}>
          {p.king && (
            <View style={{ shadowColor: '#B97F06', shadowOpacity: 0.55, shadowRadius: 3, shadowOffset: { width: 0, height: 1.5 }, elevation: 3, transform: [{ scaleY: 0.82 }] }}>
              <Icon name="crown" size={Math.round(cs * 0.58)} color="#FFC93C" />
            </View>
          )}
        </View>
      </View>
      {/* Domed gloss: broad top sheen, hot specular spot, bottom rim light */}
      <View pointerEvents="none" style={{ position: 'absolute', left: d * 0.16, top: d * 0.07, width: d * 0.34, height: d * 0.15, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-18deg' }] }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: d * 0.24, top: d * 0.1, width: d * 0.14, height: d * 0.07, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.9)', transform: [{ rotate: '-18deg' }] }} />
    </Animated.View>
  );
}

/** Breathing destination marker (bigger/gold for a capture landing). */
function DestDot({ cs, capture }: { cs: number; capture: boolean }) {
  const pulse = usePulse(true, capture ? 1.28 : 1.18, capture ? 460 : 620);
  const d = capture ? cs * 0.72 : cs * 0.52;
  return (
    <Animated.View style={{
      width: d, height: d, borderRadius: cs * 0.25,
      backgroundColor: capture ? 'rgba(255,201,60,0.3)' : 'rgba(18,181,165,0.22)',
      borderWidth: capture ? 4 : 3.5, borderColor: capture ? '#FFB800' : '#0FA3A3',
      borderBottomWidth: 5, borderBottomColor: capture ? '#C98A1B' : '#0B7C86',
      ...shadow, transform: [{ scale: pulse }],
    }} />
  );
}

export function CheckersGame() {
  const prog = useLevel('checkers');
  const { noteSolve, splash } = useMotivation();
  // Hero board (taller than square, like the render); chrome = shell
  // (~248) + XP + one quiet mode/message row under the board + controls.
  // No stat/instruction rows above the board (render fidelity).
  const { W: fitW, board: boardH } = useFit(212, 240); // taller hero board (render)
  const W = Math.min(560, fitW + 10);
  const proof = isProofSeed();
  const [twoPlayer, setTwoPlayer] = useState(false);
  const [autoFlip, setAutoFlip] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [board, setBoard] = useState<(Piece | null)[]>(() => (proof ? cProof() : cInitial()));
  const [turn, setTurn] = useState<Side>('red');
  const [sel, setSel] = useState<number | null>(null);
  const [locked, setLocked] = useState(false); // mid multi-jump
  const [winner, setWinner] = useState<Side | 'draw' | null>(null);
  const [quietKings, setQuietKings] = useState(0); // half-moves with no capture and no man moving
  const [hintMove, setHintMove] = useState<CMove | null>(null);
  const [hints, setHints] = useState<Record<Side, number>>({ red: 3, teal: 3 });
  const [msg, setMsg] = useState(proof ? 'Your move — a capture is on offer.' : 'You are red. Tap a piece to move.');
  const [lastMove, setLastMove] = useState<{ from: number; to: number } | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('hard');
  // Snapshot taken before the current move started, for one-step Undo
  // (in vs-AI that is the player's move, so Undo also takes back the reply).
  const [undoSnap, setUndoSnap] = useState<{ board: (Piece | null)[]; turn: Side; lastMove: { from: number; to: number } | null; quietKings: number } | null>(null);
  const gameId = useRef(0);
  const aiRun = useRef(0);
  // XP guards: captures already paid for (undo + re-capture earns nothing)
  // and one win bonus per game.
  const awardedCaptures = useRef(proof ? 7 : 0); // proof: 7 teal already taken, never re-paid
  const winAwarded = useRef(false);
  const [runTier, setRunTier] = useState(prog.tier);
  const advancing = useRef(false);
  // Sliding-piece overlay: board state updates instantly (logic unchanged)
  // but the moved disc is drawn gliding from->to (hopping over a capture,
  // which shrinks/fades beneath it) while the destination disc stays
  // hidden until it lands. No teleporting pieces.
  const [animMove, setAnimMove] = useState<{ from: number; to: number; capture?: number; piece: Piece; captured?: Piece; seq: number } | null>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const slideSeq = useRef(0);
  const slideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSlideAt = useRef(0);
  const advanceGen = useRef(0);
  const lastTapMove = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => () => { if (slideTimer.current) clearTimeout(slideTimer.current); }, []);
  const startSlide = (m: CMove, boardBefore: (Piece | null)[]) => {
    const piece = boardBefore[m.from];
    if (!piece) return;
    slideSeq.current += 1;
    lastSlideAt.current = Date.now();
    setAnimMove({
      from: m.from, to: m.to, capture: m.capture, seq: slideSeq.current,
      piece: { ...piece },
      captured: m.capture !== undefined && boardBefore[m.capture] ? { ...boardBefore[m.capture]! } : undefined,
    });
    slide.stopAnimation();
    slide.setValue(0);
    const dur = m.capture !== undefined ? 400 : 330;
    Animated.timing(slide, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    if (slideTimer.current) clearTimeout(slideTimer.current);
    const seq = slideSeq.current;
    slideTimer.current = setTimeout(() => { setAnimMove((cur) => (cur && cur.seq === seq ? null : cur)); }, dur + 30);
  };

  const name = (sd: Side) => (twoPlayer ? (sd === 'red' ? 'Player 1 · Red' : 'Player 2 · Teal') : sd === 'red' ? 'You' : 'Teal');
  const humanTurn = twoPlayer || turn === 'red';
  // Auto-flip puts the player to move at the bottom in 2-player; manual
  // Flip (vs AI, or after turning auto-flip off) is remembered separately.
  const isFlipped = twoPlayer && autoFlip ? turn === 'teal' : flipped;
  // Rendered orientation lags a just-played slide by a beat, so in
  // 2-player the piece lands before the board flips to the next player.
  const [displayFlip, setDisplayFlip] = useState(isFlipped);
  const flipAnim = useRef(new Animated.Value(1)).current;
  const flipMounted = useRef(false);
  useEffect(() => {
    if (displayFlip === isFlipped) return;
    const wait = Date.now() - lastSlideAt.current < 460 ? 440 : 0;
    const t = setTimeout(() => setDisplayFlip(isFlipped), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFlipped]);
  useEffect(() => {
    if (!flipMounted.current) { flipMounted.current = true; return; }
    flipAnim.setValue(0);
    Animated.timing(flipAnim, { toValue: 1, duration: 440, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
  }, [displayFlip, flipAnim]);
  const legal = useMemo(() => (winner ? [] : cLegalMoves(board, turn)), [board, turn, winner]);
  const mustCapture = legal.some((m) => m.capture !== undefined);
  const selMoves = sel != null ? legal.filter((m) => m.from === sel) : [];
  const redCount = board.filter((p) => p?.side === 'red').length;
  const tealCount = board.filter((p) => p?.side === 'teal').length;

  useEffect(() => {
    if (winner) return;
    if (cLegalMoves(board, turn).length === 0) {
      setWinner(other(turn));
      setMsg(`${name(turn)} has no moves left.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, turn, winner]);

  const reset = (tp: boolean = twoPlayer, tierOverride?: number) => {
    advancing.current = false;
    advanceGen.current += 1;
    lastTapMove.current = null;
    if (tierOverride != null) setRunTier(tierOverride);
    gameId.current += 1; aiRun.current += 1;
    setTwoPlayer(tp);
    setAnimMove(null); slide.stopAnimation();
    setBoard(cInitial()); setTurn('red'); setSel(null); setLocked(false);
    setWinner(null); setLastMove(null); setUndoSnap(null); setFlipped(false);
    setQuietKings(0); setHintMove(null); setHints({ red: 3, teal: 3 }); awardedCaptures.current = 0; winAwarded.current = false;
    setMsg(tp ? 'Player 1 (Red) to move. Captures are mandatory.' : 'You are red. Tap a piece to move.');
  };

  /** Win -> advance the actual level, then a fresh board at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return;
    reset(twoPlayer, tierForLevel(level));
    if (!twoPlayer) setMsg(`Level ${level} — Teal thinks deeper. You are red. Tap a piece to move.`);
  };

  useEffect(() => {
    if (!winner || twoPlayer || winAwarded.current) return;
    winAwarded.current = true;
    if (winner === 'red') { if (!proof) prog.award(30 + runTier * 3); playGameSound('checkers', 'win'); }
    else if (winner === 'teal') playGameSound('checkers', 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winner, twoPlayer]);

  const undoMove = () => {
    if (!undoSnap) return;
    lastTapMove.current = null;
    gameId.current += 1; aiRun.current += 1; // cancels any pending / animating AI move
    setAnimMove(null); slide.stopAnimation();
    setBoard(undoSnap.board.map((p) => (p ? { ...p } : null)));
    setTurn(undoSnap.turn);
    setLastMove(undoSnap.lastMove);
    setSel(null);
    setLocked(false);
    setWinner(null);
    setQuietKings(undoSnap.quietKings);
    setHintMove(null);
    setUndoSnap(null);
    setMsg(twoPlayer ? `Move undone. ${name(undoSnap.turn)} to move.` : 'Move undone. Your move.');
  };

  const tap = (i: number) => {
    if (winner || !humanTurn) return;
    const dest = selMoves.find((m) => m.to === i);
    if (sel != null && dest) {
      // Stale-closure double tap must not replay the same move.
      const key = `${dest.from}-${dest.to}`;
      const now = Date.now();
      if (lastTapMove.current && lastTapMove.current.key === key && now - lastTapMove.current.at < 400) return;
      lastTapMove.current = { key, at: now };
      if (!locked) {
        setUndoSnap({ board: board.map((p) => (p ? { ...p } : null)), turn, lastMove, quietKings });
      }
      const mover = turn;
      const wasKing = !!board[dest.from]?.king;
      const { board: next, kinged } = cApply(board, dest);
      startSlide(dest, board);
      // Capture = sparkle on the landing square; kinging = bigger stars
      // (kinging wins if both). Fired before the eat/success sounds below
      // so the central generic burst is throttled away, not duplicated.
      const fxPos = fxAt(displayFlip ? 7 - colOf(dest.to) : colOf(dest.to),
        displayFlip ? 7 - rowOf(dest.to) : rowOf(dest.to), 8, 8, 0.5, 0.4);
      const moveFx = () => {
        if (kinged) burst('stars', { ...fxPos, count: 26, power: 1.1 });
        else if (dest.capture !== undefined) burst('sparkle', { ...fxPos, count: 18, power: 0.8 });
      };
      setLastMove({ from: dest.from, to: dest.to });
      setHintMove(null);
      if (dest.capture !== undefined && !kinged) {
        const more = cMovesFrom(next, dest.to, true);
        if (more.length > 0) {
          setBoard(next); setSel(dest.to); setLocked(true);
          moveFx();
          buzz('success'); playGameSound('checkers', 'eat'); noteSolve();
          if (!twoPlayer) {
            const taken = 12 - next.filter((q) => q?.side === 'teal').length;
            if (taken > awardedCaptures.current) { if (!proof) prog.award((taken - awardedCaptures.current) * 4); awardedCaptures.current = taken; }
          }
          setMsg(twoPlayer ? `${name(mover)} — jump again!` : 'Jump again!');
          return;
        }
      }
      moveFx();
      buzz(dest.capture !== undefined ? 'success' : 'light');
      playGameSound('checkers', dest.capture !== undefined ? 'eat' : kinged ? 'success' : 'move');
      if (dest.capture !== undefined) {
        noteSolve();
        if (!twoPlayer) {
          const taken = 12 - next.filter((q) => q?.side === 'teal').length;
          if (taken > awardedCaptures.current) { if (!proof) prog.award((taken - awardedCaptures.current) * 4); awardedCaptures.current = taken; }
        }
      }
      const progress = dest.capture !== undefined || !wasKing;
      const quiet = progress ? 0 : quietKings + 1;
      setQuietKings(quiet);
      setBoard(next); setSel(null); setLocked(false); setTurn(other(mover));
      if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
      else if (twoPlayer) setMsg(`${kinged ? 'Kinged! ' : dest.capture !== undefined ? 'Captured! ' : ''}${name(other(mover))} to move${autoFlip ? ' — board flipped.' : '.'}`);
      else setMsg(kinged ? 'Kinged! Teal is thinking...' : 'Teal is thinking...');
      return;
    }
    if (locked) { buzz('error'); playGameSound('checkers', 'error'); setMsg('You must keep jumping with that piece.'); return; }
    const p = board[i];
    if (p && p.side === turn) {
      if (legal.some((m) => m.from === i)) { setSel(sel === i ? null : i); setHintMove(null); playGameSound('checkers', 'tap'); }
      else {
        buzz('error'); playGameSound('checkers', 'error');
        setMsg(mustCapture ? 'A capture is available — you must take it.' : 'That piece cannot move.');
      }
    }
  };

  const useHint = () => {
    if (winner || !humanTurn || locked) return;
    if (twoPlayer && hints[turn] === 0) { setMsg(`${name(turn)} has no hints left.`); return; }
    const seq = cBestSequence(board, turn, 3, 0);
    if (!seq) return;
    if (twoPlayer) setHints((h) => ({ ...h, [turn]: h[turn] - 1 }));
    setSel(seq[0].from);
    setHintMove(seq[0]); playGameSound('checkers', 'tap');
    setMsg(seq[0].capture !== undefined
      ? (seq.length > 1 ? `Hint: jump, then keep jumping (${seq.length} captures).` : 'Hint: take the highlighted jump.')
      : 'Hint: move the highlighted piece to the ringed square.');
  };

  // AI turn: play the chosen sequence step by step. Difficulty is read once
  // when the turn starts and is NOT an effect dependency: changing it
  // mid-animation must not cancel a capture halfway and restart the AI
  // from a half-applied board. Inner step timers check a run token that
  // cleanup/undo/reset invalidate.
  useEffect(() => {
    if (twoPlayer || turn !== 'teal' || winner) return;
    const id = gameId.current;
    const run = ++aiRun.current;
    const startBoard = board;
    const startQuiet = quietKings;
    const diff = difficulty;
    const tier = Math.max(runTier, prog.tier);
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => {
      const seq = cAiChoose(startBoard, diff, tier);
      if (!seq) return; // win/lose effect handles it
      let b = startBoard;
      seq.forEach((m, step) => {
        timers.push(setTimeout(() => {
          if (gameId.current !== id || aiRun.current !== run) return;
          const res = cApply(b, m);
          startSlide(m, b);
          b = res.board;
          setBoard(b);
          setLastMove({ from: m.from, to: m.to });
          buzz(m.capture !== undefined ? 'error' : 'light'); playGameSound('checkers', m.capture !== undefined ? 'eat' : 'move');
          if (step === seq.length - 1) {
            setTurn('red');
            const progress = seq.some((x) => x.capture !== undefined) || !(startBoard[seq[0].from]?.king);
            const quiet = progress ? 0 : startQuiet + 1;
            setQuietKings(quiet);
            if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
            else setMsg(seq.some((x) => x.capture !== undefined) ? 'Teal captured. Your move.' : 'Your move.');
          }
        }, step * 420));
      });
    }, 650));
    return () => { aiRun.current += 1; timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, winner, twoPlayer]);

  const cs = Math.max(26, Math.floor((W - 12) / 8));
  const csH = Math.max(28, Math.min(Math.round(cs * 1.56), Math.floor(boardH / 8)));
  const order = displayFlip ? Array.from({ length: 64 }, (_, k) => 63 - k) : Array.from({ length: 64 }, (_, k) => k);
  const disp = (i: number) => displayFlip
    ? { r: 7 - rowOf(i), c: 7 - colOf(i) }
    : { r: rowOf(i), c: colOf(i) };
  return (
    <View style={[styles.wrap, { width: W }]}>
      <Animated.View style={[styles.board, { padding: 6, backgroundColor: '#F9D976', borderColor: '#E9B949', borderTopColor: '#FFF3C4', borderBottomColor: '#B97F06', borderWidth: 4,
        transform: [{ perspective: 1100 }, { rotateY: flipAnim.interpolate({ inputRange: [0, 1], outputRange: ['-86deg', '0deg'] }) }] }]}>
        {/* Self-clipping texture; no parent overflow: hidden — it would
            clip the board shadow and the capture hop / kinging lift that
            rises above the top row. */}
        <BoardTexture radius={23} />
        <View style={{ position: 'relative', flexDirection: 'row', flexWrap: 'wrap', width: cs * 8, height: csH * 8, borderRadius: 14, overflow: 'hidden' }}>
          {order.map((i) => {
            const p = board[i];
            const dark = (rowOf(i) + colOf(i)) % 2 === 1;
            const isSel = sel === i;
            const isDest = selMoves.some((m) => m.to === i);
            const isCaptureDest = selMoves.some((m) => m.to === i && m.capture !== undefined);
            const canMove = humanTurn && !winner && p?.side === turn && legal.some((m) => m.from === i);
            const inLast = lastMove != null && (lastMove.from === i || lastMove.to === i);
            const isHintDest = hintMove != null && hintMove.to === i;
            const isHintFrom = hintMove != null && hintMove.from === i;
            return (
              <Pressable key={i} onPress={() => tap(i)} hitSlop={1}
                accessibilityRole="button"
                accessibilityLabel={`${'abcdefgh'[colOf(i)]}${8 - rowOf(i)}${p ? ` ${p.side}${p.king ? ' king' : ''}` : ''}${isDest ? ' move here' : ''}`}>
                <View style={{
                  width: cs, height: csH, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isHintDest ? '#D9C2F5' : isDest ? '#A8EBC5' : inLast ? (dark ? '#DE925F' : '#FFE9A8') : dark ? '#E39A6B' : '#FFF1DC',
                  borderWidth: isHintDest || isHintFrom ? 3 : inLast ? 2 : 0,
                  borderColor: isHintDest || isHintFrom ? '#9B6BFF' : '#FFB800',
                }}>
                  {isDest && !p && <DestDot cs={cs} capture={isCaptureDest} />}
                  {p && !(animMove && animMove.to === i) && (
                    <CheckerPiece p={p} cs={cs} isSel={isSel} canMove={canMove} mustCapture={mustCapture} />
                  )}
                </View>
              </Pressable>
            );
          })}
          {animMove && (() => {
            const f = disp(animMove.from), t = disp(animMove.to);
            const cap = animMove.capture !== undefined ? disp(animMove.capture) : null;
            return (
              <>
                {cap && animMove.captured && (
                  <Animated.View pointerEvents="none" style={{
                    position: 'absolute', left: cap.c * cs, top: cap.r * csH, width: cs, height: csH,
                    alignItems: 'center', justifyContent: 'center', zIndex: 4,
                    opacity: slide.interpolate({ inputRange: [0, 0.45, 0.8, 1], outputRange: [1, 1, 0.25, 0] }),
                    transform: [{ scale: slide.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.06, 0.15] }) }],
                  }}>
                    <CheckerPiece p={animMove.captured} cs={cs} isSel={false} canMove={false} mustCapture={false} />
                  </Animated.View>
                )}
                <Animated.View pointerEvents="none" style={{
                  position: 'absolute', left: 0, top: 0, width: cs, height: csH,
                  alignItems: 'center', justifyContent: 'center', zIndex: 6,
                  transform: [
                    { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [f.c * cs, t.c * cs] }) },
                    { translateY: Animated.add(
                      slide.interpolate({ inputRange: [0, 1], outputRange: [f.r * csH, t.r * csH] }),
                      // Capture = hop arc over the taken piece; plain move = slight lift.
                      slide.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, animMove.capture !== undefined ? -csH * 0.34 : -csH * 0.07, 0] }),
                    ) },
                    { scale: slide.interpolate({ inputRange: [0, 0.5, 0.88, 1], outputRange: [1, animMove.capture !== undefined ? 1.16 : 1.06, 1.03, 1] }) },
                  ],
                }}>
                  <CheckerPiece p={animMove.piece} cs={cs} isSel={false} canMove={false} mustCapture={false} />
                </Animated.View>
              </>
            );
          })()}
        </View>
        {winner ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: '40%', zIndex: 20, alignItems: 'center' }}>
            <Banner text={winner === 'red' ? (twoPlayer ? 'Player 1 (Red) wins!' : 'You win the board!') : winner === 'teal' ? (twoPlayer ? 'Player 2 (Teal) wins!' : 'Teal wins this time') : 'Draw'} tone={winner === 'red' ? 'teal' : winner === 'teal' ? 'red' : 'gold'} />
          </View>
        ) : null}
      </Animated.View>
      {/* One quiet row under the board: mode toggle + turn/message as plain
          text (captures taken folded into the text, no stat pills). */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: W, paddingHorizontal: 2 }}>
        <ModeToggle twoPlayer={twoPlayer} gameId="checkers" onChange={(tp) => reset(tp)} />
        <View style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: turn === 'red' ? '#FF5A4E' : '#12B5A5', borderWidth: 2, borderColor: '#FFFFFF', borderBottomWidth: 3, borderBottomColor: turn === 'red' ? '#C93A2E' : '#0B7C86' }} />
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT, fontSize: 12.5, color: C.muted }}>
          {winner ? 'Done' : mustCapture && humanTurn && !locked ? `${name(turn)} — capture available, you must jump!` : msg}
          {`  ·  ${12 - tealCount}–${12 - redCount}`}
        </Text>
      </View>
      {winner ? (
        <View style={{ flexDirection: 'row', gap: 7, width: W }}>
          {(twoPlayer || winner === 'red')
            ? <TinyChip label="Next Level" gold flex onPress={nextLevel} />
            : <TinyChip label="Retry" gold flex onPress={() => reset()} />}
          <TinyChip label="New Game" flex onPress={() => reset()} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 6, width: W, justifyContent: 'center' }}>
          {!twoPlayer && <TinyChip label={difficulty[0].toUpperCase() + difficulty.slice(1)} onPress={() => {
            const next = difficulty === 'easy' ? 'medium' : difficulty === 'medium' ? 'hard' : 'easy';
            setDifficulty(next);
            if (turn === 'red' && !winner) setMsg(next === 'easy' ? 'Easy mode — Teal plays loosely.' : next === 'medium' ? 'Medium mode — Teal looks a few moves ahead.' : 'Hard mode — Teal thinks deeper.');
          }} />}
          {twoPlayer && <TinyChip label={autoFlip ? 'Auto-flip On' : 'Auto-flip Off'} selected={autoFlip} onPress={() => setAutoFlip(!autoFlip)} />}
          <TinyChip small label="Flip" onPress={() => { if (twoPlayer) setAutoFlip(false); setFlipped(!isFlipped); playGameSound('checkers', 'flip'); }} />
          <TinyChip label={twoPlayer ? `Hint (${hints[turn]})` : 'Hint'} onPress={useHint} disabled={!humanTurn || locked || (twoPlayer && hints[turn] === 0)} />
          <TinyChip small label="Undo" onPress={undoMove} disabled={!undoSnap} />
          <TinyChip small label="New" gold onPress={() => reset()} />
        </View>
      )}
      {splash}
    </View>
  );
}
