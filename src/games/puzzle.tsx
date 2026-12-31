import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Pill, Row, buzz, playGameSound, rnd, saveBest, shuffle } from '../ui';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { BoardTexture, burst } from '../fx';

/**
 * Height-aware one-screen layout. The app shell reserves ~106px for its header
 * (52 top padding + title row) plus bottom padding, so `avail` is the height a
 * game may actually use. Every board/keyboard below is sized from BOTH bw and
 * avail so nothing needs scrolling on small phones and boards grow on large ones.
 */
function useLayout() {
  const { width, height } = useWindowDimensions();
  const bw = Math.min(width - 32, 430);
  const avail = Math.max(430, height - 128);
  return { bw, avail, compact: avail < 600 };
}

/** Vivid local palette (brighter than the shared deep-teal panels). */
const V = {
  cyan: '#0891B2', cyanBright: '#22D3EE', tealVivid: '#14B8A6', tealDeep: '#0D9488',
  blue: '#2563EB', purple: '#7C3AED', green: '#22C55E', red: '#F43F5E',
  gold: '#FBBF24', boardBg: '#0B3B4A', keyBg: '#155E75', keyBg2: '#0E7490',
};

/** Full-width action button, always >=48px tall (shared Btn small is ~37px). */
function ActionBtn({ label, onPress, tone = 'cyan', disabled, wide, flex, fontSize }: {
  label: string; onPress: () => void; tone?: 'cyan' | 'gold' | 'red' | 'purple'; disabled?: boolean; wide?: boolean;
  /** Share of the row width (default 1; `wide` = 1.7). Long labels get a
      bigger share + smaller font so they fit instead of truncating. */
  flex?: number; fontSize?: number;
}) {
  const bg = tone === 'gold' ? V.gold : tone === 'red' ? V.red : tone === 'purple' ? V.purple : V.keyBg2;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={() => { buzz(); onPress(); }} hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [styles.actionBtn, { backgroundColor: bg, flex: flex ?? (wide ? 1.7 : 1) }, disabled && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.96 }], opacity: 0.85 }]}>
      <Text style={[styles.actionBtnText, tone === 'gold' && { color: C.ink }, fontSize ? { fontSize } : null]}
        numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
    </Pressable>
  );
}

/** Selectable chip, always >=44px tall, shares the row width evenly. */
function Chip({ label, on, onPress, disabled, a11y }: {
  label: string; on?: boolean; onPress: () => void; disabled?: boolean; a11y?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={a11y || label}
      accessibilityState={{ selected: !!on, disabled: !!disabled }} disabled={disabled}
      onPress={onPress} hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, disabled && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}>
      <Text style={[styles.chipText, on && { color: C.ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Win/lose banner overlaid on the board: clear result, zero layout shift. */
function Overlay({ text, tone }: { text: string; tone: 'gold' | 'red' }) {
  return (
    <View pointerEvents="none" style={styles.overlay}>
      <Banner text={text} tone={tone} />
    </View>
  );
}

/** Spring pop whenever `dep` changes (and on mount). `delay` staggers a
    cascade (mines/sudoku/word), `flip` adds a rotateX reveal, `shake`
    wobbles sideways (wrong sudoku digit). All native-driver transforms. */
function Pop({ children, dep, delay = 0, flip, shake, scaleFrom = 0.45 }: {
  children: React.ReactNode; dep: string | number | boolean; delay?: number; flip?: boolean; shake?: boolean; scaleFrom?: number;
}) {
  const s = useRef(new Animated.Value(0)).current;
  const x = useRef(new Animated.Value(0)).current;
  const ranRef = useRef(false);
  useEffect(() => {
    s.stopAnimation();
    // First run is a mount entrance (start hidden, cascade delay applies).
    // A dep change on already-visible content (sudoku peers, word keys)
    // must NOT reset to 0: that blanked it for the whole delay, then it
    // popped back — a flash. Start part-way instead: opacity is already 1
    // there, so it just shrinks and springs back.
    s.setValue(ranRef.current ? 0.55 : 0);
    ranRef.current = true;
    const anim = Animated.spring(s, {
      toValue: 1, useNativeDriver: true, delay, stiffness: 320, damping: 20, mass: 0.7,
    });
    anim.start();
    let wobble: Animated.CompositeAnimation | null = null;
    if (shake) {
      x.setValue(0);
      wobble = Animated.sequence([
        Animated.timing(x, { toValue: 5, duration: 45, delay, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(x, { toValue: -5, duration: 70, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(x, { toValue: 3, duration: 60, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(x, { toValue: 0, duration: 70, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]);
      wobble.start();
    }
    return () => { anim.stop(); wobble?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dep, shake, s, x]);
  // Clamp every interpolation: the spring overshoots past 1, and unclamped
  // extrapolation scaled/rotated past the resting state before snapping back.
  const scale = s.interpolate({ inputRange: [0, 1], outputRange: [scaleFrom, 1], extrapolate: 'clamp' });
  const rotateX = s.interpolate({ inputRange: [0, 1], outputRange: ['82deg', '0deg'], extrapolate: 'clamp' });
  return (
    <Animated.View style={{
      opacity: s.interpolate({ inputRange: [0, 0.35, 1], outputRange: [scaleFrom < 0.8 ? 0 : 0.8, 1, 1], extrapolate: 'clamp' }),
      transform: flip ? [{ perspective: 600 }, { rotateX }, { scale }, { translateX: x }] : [{ scale }, { translateX: x }],
      alignItems: 'center', justifyContent: 'center',
    }}>{children}</Animated.View>
  );
}

/** Mount entrance: glide in from an offset with a spring settle (dealt
    cards, hangman parts, sudoku selection ring). `animate={false}` mounts
    already settled — a card that remounts because it moved columns must
    land exactly where the drag/fly overlay left it, not replay a
    fade/shrink pop. `fade={false}` keeps the card fully opaque while it
    glides (a drawn card sliding off the stock). */
function EnterAnim({ children, delay = 0, fromX = 0, fromY = 10, scaleFrom = 0.92, animate = true, fade = true, style }: {
  children: React.ReactNode; delay?: number; fromX?: number; fromY?: number;
  scaleFrom?: number; animate?: boolean; fade?: boolean; style?: object;
}) {
  const a = useRef(new Animated.Value(animate ? 0 : 1)).current;
  useEffect(() => {
    if (!animate) return; // mounted settled (initial value already 1)
    const anim = Animated.spring(a, {
      toValue: 1, useNativeDriver: true, delay, stiffness: 260, damping: 23, mass: 0.8,
    });
    anim.start();
    return () => anim.stop();
    // Mount-only entrance; later prop changes must neither replay it nor
    // snap a still-settling glide to its end.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const clamp = { extrapolate: 'clamp' as const };
  return (
    <Animated.View style={[style, {
      opacity: fade ? a.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1], ...clamp }) : 1,
      transform: [
        { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [fromX, 0], ...clamp }) },
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0], ...clamp }) },
        { scale: a.interpolate({ inputRange: [0, 1], outputRange: [scaleFrom, 1], ...clamp }) },
      ],
    }]}>{children}</Animated.View>
  );
}

/** True two-sided card flip. Both faces stay mounted and rotate together
    (back 0->180deg, front 180->360deg), so the correct face shows on each
    half of the turn and nothing swaps mid-animation. The old approach
    swapped the art to face-up in the same commit, then an effect snapped
    it edge-on and rotated it back: one flat face-up frame, a vanish, then
    the face again — the reported flip/pop glitch. Opacity also swaps at
    the edge-on midpoint as a belt-and-braces guard: Android can ignore
    backfaceVisibility on elevated/shadowed children and show a mirrored
    wrong face. Initial value matches `up` (no flip on remount after a
    move); `mountFlip` starts face-down and flips on mount (stock draw).
    Toggling `up` mid-flip reverses smoothly from the current angle. */
function FlipCard({ up, front, back, width, height, mountFlip, delay = 0, onFlipDone }: {
  up: boolean; front: React.ReactNode; back: React.ReactNode;
  width: number; height: number; mountFlip?: boolean; delay?: number;
  onFlipDone?: () => void;
}) {
  const f = useRef(new Animated.Value(mountFlip ? 0 : up ? 1 : 0)).current;
  const doneRef = useRef(onFlipDone);
  doneRef.current = onFlipDone;
  const firstRef = useRef(true);
  useEffect(() => {
    const first = firstRef.current;
    firstRef.current = false;
    if (first && !mountFlip) return; // already showing the right face
    const anim = Animated.timing(f, {
      toValue: up ? 1 : 0, duration: 380, delay: first ? delay : 0,
      easing: Easing.inOut(Easing.cubic), useNativeDriver: true,
    });
    anim.start(({ finished }) => { if (finished && first) doneRef.current?.(); });
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [up, f]);
  const clamp = { extrapolate: 'clamp' as const };
  const face = (rotateY: Animated.AnimatedInterpolation<string>, opacity: Animated.AnimatedInterpolation<number>) => ({
    position: 'absolute' as const, left: 0, top: 0, width, height,
    backfaceVisibility: 'hidden' as const, opacity,
    transform: [{ perspective: 700 }, { rotateY }],
  });
  return (
    <Animated.View style={{
      width, height, position: 'relative',
      transform: [{ scale: f.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.96, 1], ...clamp }) }],
    }}>
      <Animated.View pointerEvents="none" style={face(
        f.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'], ...clamp }),
        f.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [1, 1, 0, 0], ...clamp }),
      )}>{back}</Animated.View>
      <Animated.View
        pointerEvents={up ? 'auto' : 'none'}
        accessibilityElementsHidden={!up}
        importantForAccessibility={up ? 'auto' : 'no-hide-descendants'}
        style={face(
          f.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'], ...clamp }),
          f.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [0, 0, 1, 1], ...clamp }),
        )}>{front}</Animated.View>
    </Animated.View>
  );
}

/** Absolutely-positioned child that springs to `offset` whenever it
    changes (waste fan cards shifting right as new cards are drawn),
    starting from `fromX` on mount instead of teleporting. */
function GlideX({ offset, fromX, delay = 0, children }: {
  offset: number; fromX: number; delay?: number; children: React.ReactNode;
}) {
  const x = useRef(new Animated.Value(fromX)).current;
  const firstRef = useRef(true);
  useEffect(() => {
    const anim = Animated.spring(x, {
      toValue: offset, useNativeDriver: true, delay: firstRef.current ? delay : 0,
      stiffness: 260, damping: 24, mass: 0.8,
    });
    firstRef.current = false;
    anim.start();
    return () => anim.stop();
  }, [offset, delay, x]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: 0, top: 0, opacity: 0.85,
      transform: [{ translateX: x }],
    }}>{children}</Animated.View>
  );
}

/** Expanding flash ring/fill on mount, staggered by `delay`: makes a
    flood-reveal cascade visible even on empty tiles. Ends invisible. */
function RevealFlash({ delay = 0, color = 'rgba(165,243,252,0.55)', radius = 4 }: {
  delay?: number; color?: string; radius?: number;
}) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(a, {
      toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: radius,
      backgroundColor: color,
      opacity: a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.85, 0] }),
      transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.06] }) }],
    }} />
  );
}

/* ---------------- Drawn glyphs (no emoji anywhere) ----------------
   Suit/flag/mine/check/key glyphs as text (spade, heart, flag, erase...)
   fall back to the colour-emoji font on native when the display font lacks
   them, ignoring the styled colour. Every icon below is drawn with plain
   Views instead, so it always renders in the game's own colours. */

const markBox = (size: number) => ({ width: size, height: size, position: 'relative' as const });
const disc = (size: number, left: number, top: number, color: string) => ({
  position: 'absolute' as const, left: left * size, top: top * size,
  width: 0.52 * size, height: 0.52 * size, borderRadius: 0.26 * size, backgroundColor: color,
});
const diamondShape = (size: number, left: number, top: number, side: number, color: string) => ({
  position: 'absolute' as const, left: left * size, top: top * size,
  width: side * size, height: side * size, backgroundColor: color,
  transform: [{ rotate: '45deg' }],
});
const stemShape = (size: number, color: string) => ({
  position: 'absolute' as const, left: 0.33 * size, bottom: 0, width: 0.34 * size, height: 0,
  borderLeftWidth: 0.09 * size, borderRightWidth: 0.09 * size, borderBottomWidth: 0.24 * size,
  borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
});

/** Card suit drawn with Views: 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
function SuitMark({ suit, size, color }: { suit: number; size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      {suit === 2 ? (
        <View style={diamondShape(size, 0.19, 0.19, 0.62, color)} />
      ) : suit === 1 ? (
        <>
          <View style={disc(size, 0.0, 0.06, color)} />
          <View style={disc(size, 0.48, 0.06, color)} />
          <View style={diamondShape(size, 0.21, 0.3, 0.58, color)} />
        </>
      ) : suit === 0 ? (
        <>
          <View style={diamondShape(size, 0.25, 0.12, 0.5, color)} />
          <View style={disc(size, 0.02, 0.36, color)} />
          <View style={disc(size, 0.46, 0.36, color)} />
          <View style={stemShape(size, color)} />
        </>
      ) : (
        <>
          <View style={disc(size, 0.24, 0.0, color)} />
          <View style={disc(size, 0.0, 0.34, color)} />
          <View style={disc(size, 0.48, 0.34, color)} />
          <View style={stemShape(size, color)} />
        </>
      )}
    </View>
  );
}

function FlagMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      <View style={{ position: 'absolute', left: 0.18 * size, top: 0.04 * size, width: Math.max(2, 0.11 * size), height: 0.92 * size, borderRadius: 2, backgroundColor: color }} />
      <View style={{
        position: 'absolute', left: 0.3 * size, top: 0.06 * size, width: 0, height: 0,
        borderLeftWidth: 0.62 * size, borderTopWidth: 0.21 * size, borderBottomWidth: 0.21 * size,
        borderLeftColor: color, borderTopColor: 'transparent', borderBottomColor: 'transparent',
      }} />
    </View>
  );
}

function MineMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      {[0, 60, 120].map((deg) => (
        <View key={deg} style={{
          position: 'absolute', left: 0, top: 0.42 * size, width: size, height: 0.16 * size,
          borderRadius: 0.08 * size, backgroundColor: color, transform: [{ rotate: `${deg}deg` }],
        }} />
      ))}
      <View style={{
        position: 'absolute', left: 0.21 * size, top: 0.21 * size, width: 0.58 * size, height: 0.58 * size,
        borderRadius: 0.29 * size, backgroundColor: color,
      }} />
    </View>
  );
}

function XMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      {[45, -45].map((deg) => (
        <View key={deg} style={{
          position: 'absolute', left: 0, top: 0.41 * size, width: size, height: 0.18 * size,
          borderRadius: 0.09 * size, backgroundColor: color, transform: [{ rotate: `${deg}deg` }],
        }} />
      ))}
    </View>
  );
}

function CheckMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      <View style={{
        position: 'absolute', left: 0.02 * size, top: 0.58 * size, width: 0.42 * size, height: 0.17 * size,
        borderRadius: 0.08 * size, backgroundColor: color, transform: [{ rotate: '45deg' }],
      }} />
      <View style={{
        position: 'absolute', left: 0.3 * size, top: 0.4 * size, width: 0.74 * size, height: 0.17 * size,
        borderRadius: 0.08 * size, backgroundColor: color, transform: [{ rotate: '-45deg' }],
      }} />
    </View>
  );
}

/** Circular-arrow "recycle the waste" mark for the empty stock slot. */
function RecycleMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      <View style={{
        position: 'absolute', left: 0.08 * size, top: 0.08 * size, width: 0.84 * size, height: 0.84 * size,
        borderRadius: 0.42 * size, borderWidth: Math.max(2.5, 0.15 * size), borderColor: color,
        borderTopColor: 'transparent', transform: [{ rotate: '45deg' }],
      }} />
      <View style={{
        position: 'absolute', right: -0.04 * size, top: -0.02 * size, width: 0, height: 0,
        borderTopWidth: 0.3 * size, borderLeftWidth: 0.18 * size, borderRightWidth: 0.18 * size,
        borderTopColor: color, borderLeftColor: 'transparent', borderRightColor: 'transparent',
        transform: [{ rotate: '-35deg' }],
      }} />
    </View>
  );
}

/* ---------------- Next Level ----------------
   Solving a puzzle offers Next Level as the primary action: it advances the
   game's actual persistent level via useLevel().advance() and regenerates
   at the new level's tier. New Game stays secondary (same level), and a
   loss offers Retry at the same tier. advance() may resolve with the new
   {level, tier}, a level number, or nothing; the tier maths below covers
   every shape, and a double-tap can never advance twice. */
type AdvanceResult = { level?: number; tier?: number } | number | void;
type Advanceable = { level: number; tier: number; advance?: () => Promise<AdvanceResult> | AdvanceResult };
function useAdvance(lvl: Advanceable) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const nextTier = async (): Promise<number | null> => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await lvl.advance?.();
      if (typeof r === 'number' && Number.isFinite(r)) return tierForLevel(r);
      if (r && typeof r === 'object' && typeof r.tier === 'number') return r.tier;
      if (r && typeof r === 'object' && typeof r.level === 'number') return tierForLevel(r.level);
      return tierForLevel(lvl.level + 1);
    } catch {
      return lvl.tier; // advance failed: still deal a fresh puzzle, same tier
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return { busy, nextTier };
}

/* ---------------- Sudoku ---------------- */

type SudokuDiff = 'Easy' | 'Medium' | 'Hard';
const SUDOKU_REMOVE: Record<SudokuDiff, number> = { Easy: 32, Medium: 40, Hard: 48 };

function makeSudoku(removeTarget = 40) {
  const bandOrder = () => shuffle([0, 1, 2]).flatMap((b) => shuffle([0, 1, 2]).map((i) => b * 3 + i));
  // Count solutions up to `limit`, always branching on the most-constrained
  // empty cell (MRV). The old first-empty search could stall for seconds on
  // Hard removals; MRV keeps every uniqueness check near-instant.
  const countSolutions = (b: number[], limit = 2): number => {
    let best = -1;
    let bestCands: number[] | null = null;
    for (let i = 0; i < 81; i++) {
      if (b[i]) continue;
      const r = Math.floor(i / 9);
      const c = i % 9;
      const used = new Set<number>();
      for (let k = 0; k < 9; k++) {
        used.add(b[r * 9 + k]);
        used.add(b[k * 9 + c]);
        used.add(b[(Math.floor(r / 3) * 3 + Math.floor(k / 3)) * 9 + Math.floor(c / 3) * 3 + (k % 3)]);
      }
      const cands = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !used.has(d));
      if (!cands.length) return 0;
      if (!bestCands || cands.length < bestCands.length) {
        best = i;
        bestCands = cands;
        if (cands.length === 1) break;
      }
    }
    if (best < 0) return 1;
    let total = 0;
    for (const d of bestCands as number[]) {
      b[best] = d;
      total += countSolutions(b, limit);
      b[best] = 0;
      if (total >= limit) return total;
    }
    return total;
  };
  // A single removal pass sometimes stalls short of the target (puzzle easier
  // than its label). Retry fresh grids and keep the best, so Hard is Hard.
  let bestResult: { solution: number[]; board: number[]; given: boolean[]; removed: number } | null = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const rows = bandOrder();
    const cols = bandOrder();
    const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const solution: number[] = new Array(81).fill(0);
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++) {
        const pr = rows[r];
        const pc = cols[c];
        solution[r * 9 + c] = digits[(3 * (pr % 3) + Math.floor(pr / 3) + pc) % 9];
      }
    const board = [...solution];
    const given = new Array<boolean>(81).fill(true);
    let removed = 0;
    for (const i of shuffle(Array.from({ length: 81 }, (_, i) => i))) {
      if (removed >= removeTarget) break;
      const keep = board[i];
      board[i] = 0;
      if (countSolutions([...board]) !== 1) board[i] = keep;
      else { given[i] = false; removed++; }
    }
    if (!bestResult || removed > bestResult.removed) bestResult = { solution, board, given, removed };
    if (removed >= removeTarget) break;
  }
  const { solution, board, given } = bestResult as { solution: number[]; board: number[]; given: boolean[] };
  return { solution, board, given };
}

/* Resume-an-unfinished-puzzle persistence + coin hint tokens (hub shop).
   Free hints per puzzle; beyond that each hint spends 1 token. */
const SUDOKU_SAVE_KEY = 'ac-sudoku-game';
const HINT_TOKENS_KEY = 'ac-hint-tokens';
const SUDOKU_FREE_HINTS = 3;
const sIsInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const sValidDigits = (v: unknown, lo: number): v is number[] =>
  Array.isArray(v) && v.length === 81 && v.every((n) => sIsInt(n, lo, 9));
const sValidNotes = (v: unknown): v is number[][] =>
  Array.isArray(v) && v.length === 81 && v.every((ns) =>
    Array.isArray(ns) && ns.length <= 9 && ns.every((n) => sIsInt(n, 1, 9))
    && new Set(ns).size === ns.length);
function sValidSolution(v: unknown): v is number[] {
  if (!sValidDigits(v, 1)) return false;
  const unitOk = (idx: number[]) => new Set(idx.map((i) => v[i])).size === 9;
  for (let k = 0; k < 9; k++) {
    if (!unitOk(Array.from({ length: 9 }, (_, j) => k * 9 + j))) return false;
    if (!unitOk(Array.from({ length: 9 }, (_, j) => j * 9 + k))) return false;
    const br = Math.floor(k / 3) * 3, bc = (k % 3) * 3;
    if (!unitOk(Array.from({ length: 9 }, (_, j) => (br + Math.floor(j / 3)) * 9 + bc + (j % 3)))) return false;
  }
  return true;
}
type SudokuSave = {
  diff: SudokuDiff; tierSnap: number; solution: number[]; initial: number[];
  given: boolean[]; board: number[]; notes: number[][]; notesMode: boolean;
  hints: number; secs: number; sel: number; mistakes: number;
  history: { board: number[]; notes: number[][] }[]; rewarded: number[];
};
function sParseSave(raw: string | null): SudokuSave | null {
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as Partial<SudokuSave>;
    if (!g || typeof g !== 'object') return null;
    if (g.diff !== 'Easy' && g.diff !== 'Medium' && g.diff !== 'Hard') return null;
    if (!sIsInt(g.tierSnap, 0, 99) || !sIsInt(g.hints, 0, 1000) || !sIsInt(g.secs, 0, 3599)) return null;
    if (!sIsInt(g.sel, -1, 80) || !sIsInt(g.mistakes, 0, 4)) return null; // 5 = lost, finished
    if (typeof g.notesMode !== 'boolean') return null;
    if (!sValidSolution(g.solution) || !sValidDigits(g.initial, 0) || !sValidDigits(g.board, 0)) return null;
    if (!Array.isArray(g.given) || g.given.length !== 81 || !g.given.every((b) => typeof b === 'boolean')) return null;
    if (!sValidNotes(g.notes)) return null;
    if (!Array.isArray(g.history) || g.history.length > 100
      || !g.history.every((h) => !!h && sValidDigits(h.board, 0) && sValidNotes(h.notes))) return null;
    if (!Array.isArray(g.rewarded) || !g.rewarded.every((n) => sIsInt(n, 0, 80))) return null;
    for (let i = 0; i < 81; i++) {
      // Givens are exactly the pre-filled clues and can never change.
      if (g.given[i] !== (g.initial[i] !== 0)) return null;
      if (g.given[i] && (g.initial[i] !== g.solution[i] || g.board[i] !== g.solution[i])) return null;
    }
    if (g.board.every((v, i) => v === g.solution![i])) return null; // already won
    return g as SudokuSave;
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

export function SudokuGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('sudoku');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  // Tier is snapshotted when a puzzle starts: levelling up mid-puzzle must
  // not change the givens under the player. Higher tier = slowly fewer givens.
  const [tierSnap, setTierSnap] = useState(0);
  const rewardedRef = useRef<Set<number>>(new Set());
  const removeFor = (d: SudokuDiff, tier: number) => Math.min(54, SUDOKU_REMOVE[d] + tier);
  const [diff, setDiff] = useState<SudokuDiff>('Medium');
  const [game, setGame] = useState(() => makeSudoku(SUDOKU_REMOVE.Medium));
  const [board, setBoard] = useState<number[]>(game.board);
  const [notes, setNotes] = useState<number[][]>(() => Array.from({ length: 81 }, () => []));
  const [notesMode, setNotesMode] = useState(false);
  const [hints, setHints] = useState(0);
  const [secs, setSecs] = useState(0);
  const [sel, setSel] = useState(-1);
  const [mistakes, setMistakes] = useState(0);
  useEffect(() => { setTension(mistakes>=4 ? 0.9 : mistakes===3 ? 0.5 : 0); return () => setTension(0); }, [mistakes]);
  const [history, setHistory] = useState<{ board: number[]; notes: number[][] }[]>([]);
  const [hintTokens, setHintTokens] = useState(0);
  const [hintMsg, setHintMsg] = useState('');
  const [lastPlace, setLastPlace] = useState<{ i: number; stamp: number; wrong: boolean } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const dirtyRef = useRef(false);     // player acted before the save loaded
  const restoredRef = useRef(false);  // resumed puzzle: tier re-deal must not wipe it
  const hintBusyRef = useRef(false);
  const placeGuardRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const wonRef = useRef(false);
  const pushHistory = () => setHistory((h) => [...h.slice(-99), { board, notes }]);
  const undo = () => {
    if (hintBusyRef.current) return; // token spend in flight
    // Double-tap guard: a stale second tap would pop two history entries
    // but restore the same board, silently skipping a state.
    if (placeGuardRef.current.key === 'undo' && Date.now() - placeGuardRef.current.at < 350) return;
    placeGuardRef.current = { key: 'undo', at: Date.now() };
    dirtyRef.current = true;
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setBoard(last.board);
    setNotes(last.notes);
    setLastPlace(null);
    // Mistakes/hints are monotonic: undoing must not refund the penalty or
    // let a spent hint be re-spent for free.
    wonRef.current = false;
    buzz('light');
  };

  const conflicts = useMemo(() => {
    const bad = new Set<number>();
    for (let i = 0; i < 81; i++) {
      if (!board[i]) continue;
      const r = Math.floor(i / 9);
      const c = i % 9;
      for (let j = 0; j < 81; j++) {
        if (j === i || board[j] !== board[i]) continue;
        const r2 = Math.floor(j / 9);
        const c2 = j % 9;
        if (r === r2 || c === c2 || (Math.floor(r / 3) === Math.floor(r2 / 3) && Math.floor(c / 3) === Math.floor(c2 / 3))) bad.add(i);
      }
    }
    return bad;
  }, [board]);

  const filled = board.filter((v) => v !== 0).length;
  const won = filled === 81 && conflicts.size === 0;
  // First load: once the saved level arrives, re-deal an untouched puzzle at
  // the real tier (later tier-ups only affect the next New Game).
  const pristine = filled === game.given.filter(Boolean).length && mistakes === 0 && hints === 0;
  useEffect(() => {
    if (!restoredRef.current && lvl.tier > 0 && tierSnap === 0 && pristine) newGame(diff, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const lost = !won && mistakes >= 5;
  const over = won || lost;

  // Restore an unfinished puzzle (and the hint-token balance) on mount.
  useEffect(() => {
    let alive = true;
    loadHintTokens().then((n) => { if (alive) setHintTokens(n); });
    AsyncStorage.getItem(SUDOKU_SAVE_KEY)
      .then((raw) => {
        if (!alive || dirtyRef.current) return;
        const g = sParseSave(raw);
        if (!g) { if (raw) AsyncStorage.removeItem(SUDOKU_SAVE_KEY).catch(() => {}); return; }
        restoredRef.current = true;
        rewardedRef.current = new Set(g.rewarded);
        wonRef.current = false;
        setTierSnap(g.tierSnap); setDiff(g.diff);
        setGame({ solution: g.solution, board: g.initial, given: g.given });
        setBoard(g.board); setNotes(g.notes); setNotesMode(g.notesMode);
        setHints(g.hints); setSecs(g.secs); setSel(g.sel);
        setMistakes(g.mistakes); setHistory(g.history);
        setHintMsg('Welcome back — puzzle resumed!');
      })
      .catch(() => {})
      .finally(() => { if (alive) setHydrated(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist the full puzzle on every change; a won/lost puzzle clears the
  // save instead, so only unfinished puzzles ever resume.
  useEffect(() => {
    if (!hydrated) return;
    if (over) { AsyncStorage.removeItem(SUDOKU_SAVE_KEY).catch(() => {}); return; }
    const save: SudokuSave = {
      diff, tierSnap, solution: game.solution, initial: game.board, given: game.given,
      board, notes, notesMode, hints, secs, sel, mistakes, history,
      rewarded: [...rewardedRef.current],
    };
    AsyncStorage.setItem(SUDOKU_SAVE_KEY, JSON.stringify(save)).catch(() => {});
  }, [hydrated, over, diff, tierSnap, game, board, notes, notesMode, hints, secs, sel, mistakes, history]);

  useEffect(() => {
    if (won && !wonRef.current) {
      wonRef.current = true;
      buzz('success');
      playGameSound('sudoku', 'win');
      lvl.award(30 + tierSnap * 3 + (diff === 'Hard' ? 20 : diff === 'Medium' ? 10 : 0));
      const base = diff === 'Hard' ? 1600 : diff === 'Medium' ? 1200 : 800;
      saveBest('sudoku', Math.max(100, base - mistakes * 50 - hints * 75 - Math.floor(secs / 10)));
    }
  }, [won, mistakes, diff, hints, secs]);

  useEffect(() => {
    if (over) return;
    const t = setInterval(() => setSecs((s) => Math.min(3599, s + 1)), 1000);
    return () => clearInterval(t);
  }, [over]);

  const newGame = (d: SudokuDiff = diff, tier: number = lvl.tier) => {
    if (hintBusyRef.current) return; // token spend in flight
    dirtyRef.current = true; restoredRef.current = false;
    AsyncStorage.removeItem(SUDOKU_SAVE_KEY).catch(() => {}); // clear old save; effect saves the fresh puzzle
    setHintMsg('');
    setTierSnap(tier);
    rewardedRef.current = new Set();
    const g = makeSudoku(removeFor(d, tier));
    setDiff(d);
    setGame(g);
    setBoard(g.board);
    setNotes(Array.from({ length: 81 }, () => []));
    setNotesMode(false);
    setHints(0);
    setSecs(0);
    setSel(-1);
    setMistakes(0);
    setHistory([]);
    setLastPlace(null);
    wonRef.current = false;
  };

  const nextLevel = async () => {
    if (!won) return;
    const tier = await adv.nextTier();
    if (tier == null) return;
    playGameSound('sudoku', 'tap');
    newGame(diff, tier);
  };
  const retry = () => { playGameSound('sudoku', 'tap'); newGame(diff, tierSnap); };

  /** Clear digit d from the pencil marks of every peer (row/col/box) of cell i. */
  const clearPeerNotes = (i: number, d: number, from: number[][]) => {
    const r = Math.floor(i / 9);
    const c = i % 9;
    return from.map((ns, j) => {
      if (!ns.includes(d)) return ns;
      const r2 = Math.floor(j / 9);
      const c2 = j % 9;
      const peer = r === r2 || c === c2 || (Math.floor(r / 3) === Math.floor(r2 / 3) && Math.floor(c / 3) === Math.floor(c2 / 3));
      return peer ? ns.filter((n) => n !== d) : ns;
    });
  };

  /** Sparkle when a placement newly completes its row, column or box.
      Fired before the success sound so this positioned burst replaces the
      central generic sparkle (small bursts throttle); the final cell is
      left to the win celebrate. */
  const unitBurst = (next: number[], i: number) => {
    if (next.every((v, j) => v === game.solution[j])) return;
    const r = Math.floor(i / 9);
    const c = i % 9;
    const row = Array.from({ length: 9 }, (_, k) => r * 9 + k).every((j) => next[j] === game.solution[j]);
    const col = Array.from({ length: 9 }, (_, k) => k * 9 + c).every((j) => next[j] === game.solution[j]);
    const br = Math.floor(r / 3) * 3;
    const bc = Math.floor(c / 3) * 3;
    const box = Array.from({ length: 9 }, (_, k) => (br + Math.floor(k / 3)) * 9 + bc + (k % 3))
      .every((j) => next[j] === game.solution[j]);
    if (row || col || box) {
      burst('sparkle', {
        x: 0.5 + (c - 4) * 0.094, y: 0.4 + (r - 4) * 0.045,
        count: (row ? 1 : 0) + (col ? 1 : 0) + (box ? 1 : 0) > 1 ? 28 : 20, power: 0.85,
      });
    }
  };

  const place = (d: number) => {
    if (hintBusyRef.current) return; // token spend in flight
    dirtyRef.current = true;
    if (sel < 0 || game.given[sel] || over) return;
    // Double-tap guard (digit entry only; note toggling stays instant):
    // a stale second tap of the same digit would count a second mistake
    // and push a duplicate history entry for one placement.
    if (!notesMode || d === 0) {
      const key = `${sel}:${d}`;
      if (placeGuardRef.current.key === key && Date.now() - placeGuardRef.current.at < 350) return;
      placeGuardRef.current = { key, at: Date.now() };
    }
    setHintMsg('');
    // A digit already placed 9 times is complete; placing it again can only
    // create a conflict (and farm mistakes), so refuse it — and say why.
    if (d !== 0 && board[sel] !== d && board.filter((v) => v === d).length >= 9) {
      buzz('error'); playGameSound('sudoku', 'error');
      setHintMsg(`All 9 ${d}s are placed — erase one first.`);
      return;
    }
    if (notesMode && d !== 0) {
      if (board[sel] !== 0) { setHintMsg('That cell already has a number — erase it first.'); return; }
      pushHistory();
      setNotes((prev) =>
        prev.map((ns, j) => (j !== sel ? ns : ns.includes(d) ? ns.filter((n) => n !== d) : [...ns, d].sort((a, b) => a - b))),
      );
      buzz('light');
      playGameSound('sudoku', 'tap');
      return;
    }
    if (board[sel] === d) {
      if (d === 0 && notes[sel].length) {
        pushHistory();
        setNotes((prev) => prev.map((ns, j) => (j === sel ? [] : ns)));
      }
      return;
    }
    pushHistory();
    setLastPlace({ i: sel, stamp: Date.now(), wrong: d !== 0 && d !== game.solution[sel] });
    const next = [...board];
    next[sel] = d;
    setBoard(next);
    if (d !== 0) setNotes((prev) => clearPeerNotes(sel, d, prev.map((ns, j) => (j === sel ? [] : ns))));
    // Only count a mistake when a fresh wrong digit lands; swapping one wrong
    // digit for another in the same cell is the same mistake, not a new one.
    const prevWrong = board[sel] !== 0 && board[sel] !== game.solution[sel];
    if (d !== 0 && d !== game.solution[sel] && !prevWrong) {
      setMistakes((m) => m + 1);
      buzz('error');
      playGameSound('sudoku', 'error');
    } else if (d !== 0 && d === game.solution[sel]) {
      buzz('light');
      unitBurst(next, sel);
      playGameSound('sudoku', 'success');
      noteSolve();
      // XP once per cell per puzzle: erase/undo/re-place cannot farm it.
      if (!rewardedRef.current.has(sel)) { rewardedRef.current.add(sel); lvl.award(2); }
    } else { buzz('light'); playGameSound('sudoku', 'tap'); }
  };

  const useHint = async () => {
    dirtyRef.current = true;
    // Busy for the WHOLE hint, free ones included: a double-tap on a free
    // hint read stale state and burned two hints revealing one cell.
    if (over || hintBusyRef.current) return;
    hintBusyRef.current = true;
    try {
      // Reveal the selected cell if it is empty/wrong, else the first empty/wrong cell.
      let i = sel >= 0 && !game.given[sel] && board[sel] !== game.solution[sel] ? sel : -1;
      if (i < 0) i = board.findIndex((v, j) => !game.given[j] && v !== game.solution[j]);
      if (i < 0) return;
      let spentToken = false;
      if (hints >= SUDOKU_FREE_HINTS) {
        // Free hints exhausted: spend 1 coin hint token (fresh read, so a
        // hub-shop purchase is honoured), else point at the shop.
        const tokens = await loadHintTokens();
        setHintTokens(tokens);
        if (tokens <= 0) {
          buzz('error'); playGameSound('sudoku', 'error');
          setHintMsg('No free hints left — buy hint tokens in the hub shop.');
          return;
        }
        await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
        setHintTokens(tokens - 1);
        spentToken = true;
      }
      setHintMsg(spentToken ? 'Used 1 hint token — cell revealed.' : '');
      pushHistory();
      const d = game.solution[i];
      const next = [...board];
      next[i] = d;
      setBoard(next);
      setNotes((prev) => clearPeerNotes(i, d, prev.map((ns, j) => (j === i ? [] : ns))));
      setSel(i);
      setLastPlace({ i, stamp: Date.now(), wrong: false });
      setHints((h) => h + 1);
      rewardedRef.current.add(i);
      buzz('success');
      unitBurst(next, i);
      playGameSound('sudoku', 'move');
    } finally {
      hintBusyRef.current = false;
    }
  };

  // -6: the board adds its 3px border each side, so cell*9+6 must fit bw/avail.
  const cell = Math.max(26, Math.min(46, Math.floor((Math.min(bw, avail - (compact ? 318 : 336)) - 6) / 9))); // +42 reserves LevelBar
  const selVal = sel >= 0 ? board[sel] : 0;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <View style={[styles.root, { width: bw, gap: compact ? 7 : 10 }]}>
      <LevelBar gameId="sudoku" />
      <Row>
        <Pill label="TIME" value={clock} />
        <Pill label="MISTAKES" value={`${mistakes}/5`} />
        <Pill label="LEFT" value={81 - filled} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Medium', 'Hard'] as SudokuDiff[]).map((d) => (
          <Chip key={d} label={d === 'Medium' ? 'Med' : d} a11y={`${d} difficulty`} on={diff === d} onPress={() => newGame(d)} />
        ))}
        <Chip label="Notes" a11y="Notes mode" on={notesMode} disabled={over} onPress={() => setNotesMode((n) => !n)} />
        <Chip label={hints < SUDOKU_FREE_HINTS ? `Hint·${SUDOKU_FREE_HINTS - hints}` : `Hint·${hintTokens}`}
          a11y={hints < SUDOKU_FREE_HINTS ? `Hint, ${SUDOKU_FREE_HINTS - hints} free left` : `Hint, costs 1 token, ${hintTokens} tokens`}
          disabled={over} onPress={useHint} />
        <Chip label="Undo" disabled={over || !history.length} onPress={undo} />
      </View>
      <View style={{ position: 'relative' }}>
      <View style={[styles.sudokuBoard, { width: cell * 9 + 6, height: cell * 9 + 6 }]}>
        <BoardTexture radius={12} />
        {board.map((v, i) => {
          const r = Math.floor(i / 9);
          const c = i % 9;
          const isSel = i === sel;
          const peer = sel >= 0 && (r === Math.floor(sel / 9) || c === sel % 9 || (Math.floor(r/3)===Math.floor(sel/27)&&Math.floor(c/3)===Math.floor((sel%9)/3)));
          const same = v !== 0 && v === selVal;
          const bad = conflicts.has(i);
          const lp = lastPlace;
          const lpPeer = !!lp && lp.i !== i && (r === Math.floor(lp.i / 9) || c === lp.i % 9
            || (Math.floor(r / 3) === Math.floor(lp.i / 27) && Math.floor(c / 3) === Math.floor((lp.i % 9) / 3)));
          const popDelay = lp && lp.i === i ? 0 : lpPeer && lp
            ? Math.min(220, Math.max(Math.abs(r - Math.floor(lp.i / 9)), Math.abs(c - (lp.i % 9))) * 45)
            : (r + c) * 16; // fresh puzzle: givens cascade in diagonally
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`Row ${r + 1} column ${c + 1}${v ? `, ${v}` : ', empty'}${game.given[i] ? ', clue' : ''}`}
              onPress={() => { if (i !== sel) playGameSound('sudoku', 'tap'); setSel(i); }}
              style={{
                width: cell,
                height: cell,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: bad ? 'rgba(244,63,94,0.75)' : isSel ? V.gold : same ? 'rgba(34,211,238,0.55)' : peer ? 'rgba(34,211,238,0.16)' : (Math.floor(r / 3) + Math.floor(c / 3)) % 2 ? 'rgba(37,99,235,0.14)' : 'transparent',
                borderRightWidth: c === 8 ? 0 : c % 3 === 2 ? 2.5 : 0.75,
                borderBottomWidth: r === 8 ? 0 : r % 3 === 2 ? 2.5 : 0.75,
                borderColor: (c%3===2||r%3===2)?'rgba(255,217,112,0.85)':C.line,
              }}>
              {isSel ? (
                <EnterAnim scaleFrom={0.88} fromY={0} style={{ position: 'absolute', left: 1, top: 1, right: 1, bottom: 1 }}>
                  <View style={{ flex: 1, borderWidth: 2.5, borderColor: '#FFFFFF', borderRadius: 6 }} />
                </EnterAnim>
              ) : null}
              {v !== 0 ? (
                <Pop dep={lpPeer && lp ? `${i}-${v}-${lp.stamp}` : `${i}-${v}`} delay={popDelay}
                  scaleFrom={lp && lp.i === i ? 0.4 : lpPeer ? 0.84 : 0.55}
                  shake={!!lp && lp.i === i && lp.wrong}>
                  <Text
                    style={{
                      fontFamily: game.given[i] ? FONT2 : FONT,
                      fontSize: cell * 0.52,
                      color: bad ? '#fff' : isSel ? C.ink : game.given[i] ? '#FFFFFF' : V.cyanBright,
                    }}>
                    {v}
                  </Text>
                </Pop>
              ) : notes[i].length ? (
                <Pop dep={`${i}-notes-${notes[i].join('')}`} scaleFrom={0.72}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: cell - 4, justifyContent: 'center' }}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                    <Text
                      key={d}
                      style={{
                        width: (cell - 4) / 3,
                        textAlign: 'center',
                        fontFamily: FONT,
                        fontSize: cell * 0.26,
                        lineHeight: cell * 0.3,
                        color: isSel ? C.ink : notes[i].includes(d) ? C.gold2 : 'transparent',
                      }}>
                      {d}
                    </Text>
                  ))}
                </View>
                </Pop>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {won ? <Overlay text="Puzzle complete. Brilliant!" tone="gold" /> : null}
      {lost ? <Overlay text="5 mistakes — game over. Tap Retry!" tone="red" /> : null}
      </View>
      <Text style={styles.hint} numberOfLines={1}>
        {!over && hintMsg ? hintMsg : over
          ? won ? 'Solved! Tap Next Level to keep going' : 'Out of mistakes — tap Retry for a fresh puzzle'
          : notesMode
          ? 'Notes mode: tap numbers to pencil-mark the gold cell'
          : sel < 0
            ? 'Tap a cell, then tap a number'
            : game.given[sel]
              ? 'That cell is a given clue'
              : 'Tap a number to fill the gold cell'}
      </Text>
      <View style={styles.padRow}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
          const count = board.filter((v) => v === d).length;
          const done = count >= 9;
          return (
            <Pressable
              key={d} accessibilityRole="button" accessibilityLabel={`Place ${d}, ${Math.max(0, 9 - count)} left`}
              disabled={over}
              onPress={() => place(d)} hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed }) => [styles.padKey, selVal === d && { backgroundColor: V.gold }, (done || over) && { opacity: 0.35 }, pressed && { transform: [{ scale: 0.93 }] }]}>
              <Text style={[styles.padKeyText, selVal === d && { color: C.ink }]}>{d}</Text>
              {done
                ? <CheckMark size={11} color={selVal === d ? C.ink : '#A5F3FC'} />
                : <Text style={[styles.padKeySub, selVal === d && { color: C.ink }]}>{Math.max(0, 9 - count)}</Text>}
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button" accessibilityLabel="Erase cell" disabled={over}
          onPress={() => place(0)} hitSlop={{ top: 4, bottom: 4 }}
          style={({ pressed }) => [styles.padKey, { backgroundColor: V.red }, over && { opacity: 0.35 }, pressed && { transform: [{ scale: 0.93 }] }]}>
          <Text style={[styles.padKeyText, { color: '#fff', fontSize: 12 }]} numberOfLines={1}>DEL</Text>
          <Text style={[styles.padKeySub, { color: '#fff', fontSize: 8 }]} numberOfLines={1}>erase</Text>
        </Pressable>
      </View>
      <View style={styles.actionRow}>
        {won ? (
          <>
            <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('sudoku', 'tap'); newGame(); }} />
          </>
        ) : lost ? (
          <>
            <ActionBtn label="Retry" tone="gold" wide onPress={retry} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('sudoku', 'tap'); newGame(); }} />
          </>
        ) : (
          <ActionBtn label="New Game" tone="gold" onPress={() => { playGameSound('sudoku', 'tap'); newGame(); }} />
        )}
      </View>
      {splash}
    </View>
  );
}

/* ---------------- Minesweeper ---------------- */

type MCell = { mine: boolean; rev: boolean; flag: boolean; n: number };
type MineDiff = 'Easy' | 'Medium' | 'Hard';
const MINE_CFG: Record<MineDiff, { rows: number; cols: number; mines: number; base: number }> = {
  Easy: { rows: 9, cols: 9, mines: 10, base: 1000 },
  Medium: { rows: 11, cols: 10, mines: 22, base: 1600 },
  Hard: { rows: 12, cols: 12, mines: 34, base: 2400 },
};
const MINE_HINTS_MAX = 3;
const MINE_COLORS = ['', '#22D3EE', '#4ADE80', '#FB7185', '#C084FC', '#FBBF24', '#F472B6', '#60A5FA', '#FFFFFF'];

function neighbors(i: number, rows: number, cols: number): number[] {
  const r = Math.floor(i / cols);
  const c = i % cols;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) out.push(rr * cols + cc);
    }
  return out;
}

/** Flood-reveal from i inside `next` (mutates it). Caller must ensure i is not a mine. */
function flood(next: MCell[], i: number, rows: number, cols: number) {
  const stack = [i];
  while (stack.length) {
    const k = stack.pop() as number;
    if (next[k].rev || next[k].flag || next[k].mine) continue;
    next[k].rev = true;
    if (next[k].n === 0) neighbors(k, rows, cols).forEach((j) => stack.push(j));
  }
}

export function MinesweeperGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('mines');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [diff, setDiff] = useState<MineDiff>('Easy');
  // Tier snapshotted per field (a mid-game level-up must not resize the
  // board): slowly more mines, +1 column from tier 4, +1 row from tier 7.
  const [tierSnap, setTierSnap] = useState(0);
  const awardedTilesRef = useRef(0);
  const scaledCfg = (d: MineDiff, tier: number) => {
    const b = MINE_CFG[d];
    const cols = b.cols + (tier >= 4 ? 1 : 0);
    const rows = b.rows + (tier >= 7 ? 1 : 0);
    return { ...b, rows, cols, mines: Math.min(rows * cols - 9, b.mines + Math.floor(tier * 0.8)) };
  };
  const cfg = scaledCfg(diff, tierSnap);
  const total = cfg.rows * cfg.cols;
  const safeTotal = total - cfg.mines;
  const [cells, setCells] = useState<MCell[]>(() =>
    Array.from({ length: 81 }, () => ({ mine: false, rev: false, flag: false, n: 0 })),
  );
  const [started, setStarted] = useState(false);
  const [over, setOver] = useState<'win' | 'lose' | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [secs, setSecs] = useState(0);
  const [hintIdx, setHintIdx] = useState(-1);
  const [hints, setHints] = useState(0);
  const [boomIdx, setBoomIdx] = useState(-1);
  const [revealFrom, setRevealFrom] = useState(-1); // cascade origin (animation only)
  // Tile whose long-press just fired: its release onPress must be swallowed
  // however long the finger stayed down (the old 400ms window let a long
  // hold that LIFTED a flag dig the tile on release). Cleared on the next
  // press-in, so a release that never fires onPress cannot eat a real tap.
  const suppressPressRef = useRef(-1);
  const mineTapGuardRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  useEffect(() => {
    if (!started || over) return;
    const t = setInterval(() => setSecs((s) => Math.min(999, s + 1)), 1000);
    return () => clearInterval(t);
  }, [started, over]);

  useEffect(() => {
    if (lvl.tier > 0 && tierSnap === 0 && !started && cells.every((c) => !c.flag && !c.rev)) newGame(diff, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const flags = cells.filter((c) => c.flag).length;
  const revealed = cells.filter((c) => c.rev && !c.mine).length;

  const newGame = (d: MineDiff = diff, tier: number = lvl.tier) => {
    setTierSnap(tier);
    awardedTilesRef.current = 0;
    const c = scaledCfg(d, tier);
    setDiff(d);
    setCells(Array.from({ length: c.rows * c.cols }, () => ({ mine: false, rev: false, flag: false, n: 0 })));
    setStarted(false);
    setOver(null);
    setFlagMode(false);
    setSecs(0);
    setHintIdx(-1);
    setHints(0);
    setBoomIdx(-1);
    setRevealFrom(-1);
  };

  const nextLevel = async () => {
    if (over !== 'win') return;
    const tier = await adv.nextTier();
    if (tier == null) return;
    playGameSound('mines', 'tap');
    newGame(diff, tier);
  };
  const retry = () => { playGameSound('mines', 'tap'); newGame(diff, tierSnap); };

  const toggleFlag = (i: number) => {
    if (over || cells[i].rev) return;
    if (!cells[i].flag && flags >= cfg.mines) {
      buzz('error');
      playGameSound('mines', 'error');
      return;
    }
    const placing = !cells[i].flag;
    const next = cells.map((c) => ({ ...c }));
    next[i].flag = !next[i].flag;
    setCells(next);
    if (hintIdx === i) setHintIdx(-1);
    buzz('light');
    if (placing) {
      burst('sparkle', {
        x: 0.5 + ((i % cfg.cols) - (cfg.cols - 1) / 2) / cfg.cols * 0.85,
        y: 0.4 + (Math.floor(i / cfg.cols) - (cfg.rows - 1) / 2) / cfg.rows * 0.42,
        count: 8, power: 0.45,
      });
    }
    playGameSound('mines', 'tap');
  };

  /** Commit a dug board: handles the loss reveal, the win check and scoring in one update. */
  const commit = (next: MCell[], hitMine: boolean, boom = -1) => {
    if (hitMine) {
      setBoomIdx(boom);
      next.forEach((c) => {
        if (c.mine) c.rev = true;
      });
      setCells(next);
      setOver('lose');
      buzz('error');
      // Bigger positioned smoke puff at the mine, fired before the error
      // sound so it replaces the central generic smoke (throttle).
      burst('smoke', {
        x: boom >= 0 ? 0.5 + ((boom % cfg.cols) - (cfg.cols - 1) / 2) / cfg.cols * 0.85 : 0.5,
        y: boom >= 0 ? 0.4 + (Math.floor(boom / cfg.cols) - (cfg.rows - 1) / 2) / cfg.rows * 0.42 : 0.4,
        count: 28, power: 1.5,
        colors: ['rgba(244,63,94,0.55)', 'rgba(120,130,140,0.5)', 'rgba(255,180,80,0.5)', 'rgba(255,255,255,0.4)'],
      });
      playGameSound('mines', 'error');
      return;
    }
    buzz('light');
    playGameSound('mines', 'move');
    const revealedNow = next.filter((c) => c.rev && !c.mine).length;
    if (revealedNow > revealed) noteSolve();
    // XP per 10 newly cleared safe tiles, on a high-water mark (no farming).
    const milestones = Math.floor(revealedNow / 10);
    if (milestones > awardedTilesRef.current) {
      lvl.award((milestones - awardedTilesRef.current) * 3);
      awardedTilesRef.current = milestones;
    }
    if (revealedNow === safeTotal) {
      next.forEach((c) => {
        if (c.mine) c.flag = true;
      });
      setCells(next);
      setOver('win');
      buzz('success');
      playGameSound('mines', 'win');
      lvl.award(40 + tierSnap * 4 + (diff === 'Hard' ? 25 : diff === 'Medium' ? 12 : 0));
      saveBest('minesweeper', Math.max(100, cfg.base - secs * 5 - hints * 50));
      return;
    }
    setCells(next);
  };

  const tap = (i: number) => {
    if (over) return;
    // Double-tap guard: a stale second tap before the first dig rendered
    // re-ran first-tap mine placement and silently re-dealt the field.
    const key = `${i}:${flagMode ? 1 : 0}`;
    if (mineTapGuardRef.current.key === key && Date.now() - mineTapGuardRef.current.at < 350) return;
    mineTapGuardRef.current = { key, at: Date.now() };
    setHintIdx(-1);
    setRevealFrom(i);
    // Chord: tapping a satisfied number digs all its unflagged neighbours at once.
    // Done in a single state update — recursing through tap() would read stale cells
    // and each neighbour would overwrite the previous one's reveal.
    if (cells[i].rev && cells[i].n > 0 && !flagMode) {
      const ns = neighbors(i, cfg.rows, cfg.cols);
      if (ns.filter((j) => cells[j].flag).length !== cells[i].n) return;
      const targets = ns.filter((j) => !cells[j].rev && !cells[j].flag);
      if (!targets.length) return;
      const next = cells.map((c) => ({ ...c }));
      const boom = targets.find((j) => next[j].mine);
      if (boom !== undefined) return commit(next, true, boom);
      targets.forEach((j) => flood(next, j, cfg.rows, cfg.cols));
      commit(next, false);
      return;
    }
    if (cells[i].rev) return;
    if (flagMode) return toggleFlag(i);
    if (cells[i].flag) return;
    const next = cells.map((c) => ({ ...c }));
    if (!started) {
      const safe = new Set([i, ...neighbors(i, cfg.rows, cfg.cols)]);
      // Flags planted before the first dig can't be mines inside the safe zone; lift them
      // so they don't block the opening flood.
      safe.forEach((k) => (next[k].flag = false));
      const spots = shuffle(Array.from({ length: total }, (_, k) => k).filter((k) => !safe.has(k))).slice(0, cfg.mines);
      spots.forEach((k) => (next[k].mine = true));
      for (let k = 0; k < total; k++) next[k].n = neighbors(k, cfg.rows, cfg.cols).filter((j) => next[j].mine).length;
      setStarted(true);
    }
    if (next[i].mine) return commit(next, true, i);
    flood(next, i, cfg.rows, cfg.cols);
    commit(next, false);
  };

  const useHint = () => {
    if (mineTapGuardRef.current.key === 'hint' && Date.now() - mineTapGuardRef.current.at < 350) return;
    mineTapGuardRef.current = { key: 'hint', at: Date.now() };
    if (over || !started || hints >= MINE_HINTS_MAX) {
      buzz('error');
      playGameSound('mines', 'error');
      return;
    }
    const safe = cells.map((c, i) => ({ c, i })).filter(({ c }) => !c.rev && !c.flag && !c.mine);
    if (!safe.length) return;
    // Prefer an opening (0) tile, else any safe tile.
    const openings = safe.filter(({ c }) => c.n === 0);
    const pool = openings.length ? openings : safe;
    setHintIdx(pool[rnd(pool.length)].i);
    setHints((h) => h + 1);
    buzz('success');
    playGameSound('mines', 'success');
  };

  // One size for both axes, capped by width AND by the height left after
  // pills/chips/hint/actions, so cells are true squares and the controls
  // below the board always stay on screen.
  const cell = Math.max(22, Math.min(Math.floor((bw - 6) / cfg.cols), Math.floor((avail - (compact ? 255 : 273)) / cfg.rows))); // +42 reserves LevelBar
  return (
    <View style={[styles.root, { width: bw, gap: compact ? 7 : 10 }]}>
      <LevelBar gameId="mines" />
      <Row>
        <Pill label="MINES LEFT" value={cfg.mines - flags} />
        <Pill label="TIME" value={`${secs}s`} />
        <Pill label="CLEARED" value={`${revealed}/${safeTotal}`} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Medium', 'Hard'] as MineDiff[]).map((d) => {
          const c = scaledCfg(d, tierSnap); // label describes the field on screen
          return <Chip key={d} label={`${d === 'Medium' ? 'Med' : d} ${c.cols}×${c.rows}·${c.mines}`} on={diff === d} onPress={() => { playGameSound('mines', 'tap'); newGame(d); }} />;
        })}
      </View>
      <View style={{ position: 'relative' }}>
      <View style={[styles.mineBoard, { width: cell * cfg.cols + 6, height: cell * cfg.rows + 6 }]}>
        <BoardTexture radius={12} />
        {cells.map((c, i) => {
          const origin = c.mine && boomIdx >= 0 ? boomIdx : revealFrom;
          const dist = origin >= 0
            ? Math.max(Math.abs(Math.floor(i / cfg.cols) - Math.floor(origin / cfg.cols)), Math.abs((i % cfg.cols) - (origin % cfg.cols)))
            : 0;
          const cascade = Math.min(420, dist * 34);
          return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`Tile ${i + 1}${c.flag ? ', flagged' : c.rev ? (c.mine ? ', mine' : `, ${c.n} nearby`) : ''}`}
            onPressIn={() => { if (suppressPressRef.current === i) suppressPressRef.current = -1; }}
            onPress={() => {
              if (suppressPressRef.current === i) { suppressPressRef.current = -1; return; }
              tap(i);
            }}
            onLongPress={() => { suppressPressRef.current = i; toggleFlag(i); }}
            delayLongPress={250}
            style={({ pressed }) => ({
              width: cell,
              height: cell,
              aspectRatio: 1,
              flexGrow: 0,
              flexShrink: 0,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: i === boomIdx ? '#F43F5E' : c.rev ? (c.mine ? 'rgba(244,63,94,0.45)' : 'rgba(2,32,44,0.55)') : (Math.floor(i / cfg.cols) + (i % cfg.cols)) % 2 ? V.tealVivid : V.tealDeep,
              borderWidth: i === hintIdx ? 3 : 0.75,
              borderColor: i === hintIdx ? V.gold : 'rgba(6,42,48,0.55)',
              borderRadius: 4,
              opacity: pressed && !c.rev ? 0.75 : 1,
            })}>
            {c.rev ? <RevealFlash delay={cascade} color={c.mine ? 'rgba(251,113,133,0.6)' : undefined} /> : null}
            {i === hintIdx ? <RevealFlash color="rgba(251,191,36,0.65)" /> : null}
            {over === 'lose' && c.flag && !c.mine ? (
              <Pop dep={`x${i}`} delay={cascade}><XMark size={cell * 0.5} color="#FB7185" /></Pop>
            ) : c.flag && !c.rev ? (
              <Pop dep={`f${i}`} delay={over === 'win' ? cascade : 0}><FlagMark size={cell * 0.62} color="#FDE68A" /></Pop>
            ) : c.rev && c.mine ? (
              <Pop dep={`m${i}`} delay={i === boomIdx ? 0 : cascade}><MineMark size={cell * 0.66} color="#fff" /></Pop>
            ) : c.rev && c.n > 0 ? (
              <Pop dep={`n${i}`} delay={cascade}><Text style={{ fontFamily: FONT2, fontSize: cell * 0.55, color: MINE_COLORS[c.n] }}>{c.n}</Text></Pop>
            ) : null}
          </Pressable>
          );
        })}
      </View>
      {over === 'win' ? <Overlay text={`Field cleared in ${secs}s!`} tone="gold" /> : null}
      {over === 'lose' ? <Overlay text="Boom! That was a mine." tone="red" /> : null}
      </View>
      <Text style={styles.hint} numberOfLines={1}>
        {over
          ? over === 'win' ? 'Field cleared! Tap Next Level to keep going' : 'X marks a wrong flag — tap Retry'
          : !started
            ? 'Tap a tile to start — your first tap is always safe'
            : hintIdx >= 0
            ? 'The gold-ringed tile is safe to dig'
            : flagMode
              ? 'Flag mode: tap a tile to plant or lift a flag'
              : 'Tap to dig · long-press to flag · tap a number to chord'}
      </Text>
      <View style={styles.actionRow}>
        {over === 'win' ? (
          <>
            <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('mines', 'tap'); newGame(); }} />
          </>
        ) : over === 'lose' ? (
          <>
            <ActionBtn label="Retry" tone="gold" wide onPress={retry} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('mines', 'tap'); newGame(); }} />
          </>
        ) : (
          <>
            <ActionBtn label={flagMode ? 'Flag: ON' : 'Flag: OFF'} tone={flagMode ? 'gold' : 'cyan'} onPress={() => setFlagMode((f) => !f)} />
            <ActionBtn label={`Hint ${hints}/${MINE_HINTS_MAX}`} disabled={!started || hints >= MINE_HINTS_MAX} onPress={useHint} />
            <ActionBtn label="New Game" tone="gold" onPress={() => { playGameSound('mines', 'tap'); newGame(); }} />
          </>
        )}
      </View>
      {splash}
    </View>
  );
}

/* ---------------- Solitaire (Klondike) ---------------- */

type Card = { id: number; suit: number; rank: number; up: boolean };
type Sel = { src: 'waste' | 'tab' | 'found'; col: number; idx: number } | null;
type DragHover = { kind: 'found' | 'tab'; col: number; valid: boolean } | null;
type DragInfo = { sel: NonNullable<Sel>; cards: Card[]; origin: { x: number; y: number }; offUp: number };
type FlyInfo = { sel: NonNullable<Sel>; cards: Card[]; from: { x: number; y: number }; offUp: number };
type Rect = { x: number; y: number; width: number; height: number };
type SolState = { stock: Card[]; waste: Card[]; tab: Card[][]; found: Card[][]; moves: number };

const SUIT_NAMES = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];
const SUIT_SHORT = ['S', 'H', 'D', 'C'];
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const isRed = (c: Card) => c.suit === 1 || c.suit === 2;

function dealSolitaire(): SolState {
  const deck: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) deck.push({ id: s * 13 + r, suit: s, rank: r, up: false });
  const shuffled = shuffle(deck);
  const tab: Card[][] = [];
  let p = 0;
  for (let col = 0; col < 7; col++) {
    const pile: Card[] = [];
    for (let k = 0; k <= col; k++) pile.push({ ...shuffled[p++], up: k === col });
    tab.push(pile);
  }
  return { stock: shuffled.slice(p), waste: [], tab, found: [[], [], [], []], moves: 0 };
}

function cloneSol(s: SolState): SolState {
  return {
    stock: [...s.stock],
    waste: [...s.waste],
    tab: s.tab.map((p) => [...p]),
    found: s.found.map((p) => [...p]),
    moves: s.moves,
  };
}
function selCards(s: SolState, sel: NonNullable<Sel>): Card[] {
  if (sel.src === 'waste') return s.waste.length ? [s.waste[s.waste.length - 1]] : [];
  if (sel.src === 'found') {
    const p = s.found[sel.col];
    return p.length ? [p[p.length - 1]] : [];
  }
  return s.tab[sel.col].slice(sel.idx);
}
function removeSel(s: SolState, sel: NonNullable<Sel>) {
  if (sel.src === 'waste') s.waste.pop();
  else if (sel.src === 'found') s.found[sel.col].pop();
  else {
    s.tab[sel.col].splice(sel.idx);
    const pile = s.tab[sel.col];
    if (pile.length && !pile[pile.length - 1].up) pile[pile.length - 1] = { ...pile[pile.length - 1], up: true };
  }
}
function canFoundation(card: Card, pile: Card[], suit: number): boolean {
  if (card.suit !== suit) return false;
  if (!pile.length) return card.rank === 1;
  const top = pile[pile.length - 1];
  return top.suit === card.suit && card.rank === top.rank + 1;
}
function canTableau(card: Card, pile: Card[]): boolean {
  if (!pile.length) return card.rank === 13;
  const top = pile[pile.length - 1];
  return top.up && isRed(top) !== isRed(card) && card.rank === top.rank - 1;
}
/** Try to send the selected single card to any foundation. Returns new state or null. */
function sendToFoundation(s: SolState, sel: NonNullable<Sel>): SolState | null {
  const cards = selCards(s, sel);
  if (cards.length !== 1) return null;
  const card = cards[0];
  for (let f = 0; f < 4; f++) {
    if (canFoundation(card, s.found[f], f)) {
      const next = cloneSol(s);
      removeSel(next, sel);
      next.found[f].push({ ...card, up: true });
      next.moves++;
      return next;
    }
  }
  return null;
}

/** A tableau suffix is draggable only as a properly built sequence. */
function isValidSequence(cards: Card[]): boolean {
  return cards.length > 0 && cards.every((c) => c.up)
    && cards.every((c, i) => i === 0 || (c.rank === cards[i - 1].rank - 1 && isRed(c) !== isRed(cards[i - 1])));
}

export function SolitaireGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('solitaire');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  // Tier snapshotted per deal: higher tiers deal Draw 3 more often and raise
  // the foundation target that pays a bonus.
  const [tierSnap, setTierSnap] = useState(0);
  const maxFoundRef = useRef(0);
  const targetPaidRef = useRef(false);
  const suggestedDraw = (tier: number): 1 | 3 => (tier >= 6 ? 3 : tier >= 3 && rnd(2) === 0 ? 3 : 1);
  const target = Math.min(52, 26 + tierSnap * 3);
  const [st, setSt] = useState<SolState>(dealSolitaire);
  const [sel, setSel] = useState<Sel>(null);
  const [history, setHistory] = useState<SolState[]>([]);
  const [drawMode, setDrawMode] = useState<1 | 3>(1);
  // Deal epoch: keying tableau entrances by it replays the deal cascade on
  // New Game only — a card remounting mid-game (moved columns) must not pop.
  const [dealId, setDealId] = useState(0);
  // Cards drawn by the latest stock tap, in draw order. Only these flip on
  // the waste; a waste top merely revealed by moving the card above it (or
  // restored by undo) appears settled. Cleared when the top card's flip
  // finishes so a later undo cannot re-flip it.
  const [drawnIds, setDrawnIds] = useState<number[]>([]);
  const [hintMsg, setHintMsg] = useState('');
  /* Drag-and-drop, native-proofed:
     - Each draggable is a plain, explicitly-sized, non-collapsable View that
       claims the gesture in the CAPTURE phase; its card art is
       pointerEvents="none", so the plain View is always the touch target
       (inner Text/Views can never steal or offset the touch) and
       locationX/Y are relative to the card itself.
     - PanResponders are created ONCE per slot and delegate to the latest
       render's handlers, so a re-render mid-drag (hover highlight, lifted
       overlay) never swaps the responder under the finger.
     - Origins are measured, not derived from the touch: every card caches
       its root-local origin via measureLayout on layout, and the root /
       foundation / tableau-column page rects are re-measured on layout and
       at every grant. The overlay sits at the measured local origin and
       moves purely by Animated translation (exact grab offset, no
       re-render per move); hover/drop maths runs in page coords against
       the measured target rects, frozen in one epoch per drag.
     - A short touch is a tap (select / move-onto / double-tap home);
       travelling past the threshold lifts a valid stack. Legal targets
       ring green while dragging, the hovered one strong green/red;
       release snaps onto a legal target or glides back home. */
  const [drag, setDrag] = useState<DragInfo | null>(null);
  const [hover, setHover] = useState<DragHover>(null);
  const dragPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const dragScale = useRef(new Animated.Value(1)).current;
  // Tap-move glide: the stack flies from its measured origin to the target
  // slot on an arc, and the state commit lands only when it arrives, so a
  // tap move reads exactly like a drag drop instead of teleporting.
  const [fly, setFly] = useState<FlyInfo | null>(null);
  const flyRef = useRef(false);
  const flyPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const flyArc = useRef(new Animated.Value(0)).current;
  const flyAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const geometryRef = useRef({ offUp: 22, cardW: 48, cardH: 66 });
  const rootRef = useRef<View>(null);
  const rootPageRef = useRef({ x: 0, y: 0 });
  const foundRefs = useRef<(View | null)[]>([]);
  const tabRefs = useRef<(View | null)[]>([]);
  const foundRectsRef = useRef<(Rect | null)[]>([null, null, null, null]);
  const tabRectsRef = useRef<(Rect | null)[]>([null, null, null, null, null, null, null]);
  const nodeRefs = useRef(new Map<string, View>());
  const nodeRefCbs = useRef(new Map<string, (v: View | null) => void>());
  const nodeLocalRef = useRef(new Map<string, { x: number; y: number }>());
  const nodePageRef = useRef(new Map<string, Rect>());
  const panCache = useRef(new Map<string, ReturnType<typeof PanResponder.create>['panHandlers']>());
  const dragRef = useRef<null | {
    key: string; sel: NonNullable<Sel>; card: Card; cards: Card[];
    originPage: { x: number; y: number }; originLocal: { x: number; y: number };
    rootPage: { x: number; y: number };
    active: boolean; locked: boolean; hoverKey: string; grantAt: number;
  }>(null);
  const latestDragRef = useRef<{
    canStart: (key: string) => boolean;
    grant: (key: string, e: { nativeEvent: { pageX: number; pageY: number; locationX: number; locationY: number } }) => void;
    move: (key: string, gs: { dx: number; dy: number }) => void;
    release: (key: string, gs: { dx: number; dy: number }) => void;
    terminate: (key: string) => void;
  } | null>(null);
  const stRef = useRef(st);
  useEffect(() => { stRef.current = st; }, [st]);
  useEffect(() => () => { dragPos.stopAnimation(); dragScale.stopAnimation(); flyAnimRef.current?.stop(); }, [dragPos, dragScale]);
  /** Re-measure drop targets in page coords (layout + every drag grant, so
      scrolling/layout shifts between deals cannot stale the rects). */
  const measureTargets = () => {
    rootRef.current?.measureInWindow((x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) rootPageRef.current = { x, y }; });
    foundRefs.current.forEach((v, i) => v?.measureInWindow((x, y, width, height) => { foundRectsRef.current[i] = { x, y, width, height }; }));
    tabRefs.current.forEach((v, i) => v?.measureInWindow((x, y, width, height) => { tabRectsRef.current[i] = { x, y, width, height }; }));
  };
  /** Cache one card's measured origins: root-local (overlay placement) and
      page (hover maths). Runs on the card's layout, so it is always warm
      before a finger lands. */
  const measureNode = (key: string) => {
    const node = nodeRefs.current.get(key);
    if (!node) return;
    if (rootRef.current) {
      node.measureLayout(rootRef.current as never,
        (x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) nodeLocalRef.current.set(key, { x, y }); },
        () => {});
    }
    node.measureInWindow((x, y, width, height) => {
      if (Number.isFinite(x) && Number.isFinite(y)) nodePageRef.current.set(key, { x, y, width, height });
    });
  };
  const nodeRefCb = (key: string) => {
    let cb = nodeRefCbs.current.get(key);
    if (!cb) {
      cb = (v: View | null) => { if (v) nodeRefs.current.set(key, v); else nodeRefs.current.delete(key); };
      nodeRefCbs.current.set(key, cb);
    }
    return cb;
  };
  const cancelDrag = () => {
    flyAnimRef.current?.stop();
    flyAnimRef.current = null;
    flyRef.current = false;
    setFly(null);
    dragRef.current = null;
    dragPos.stopAnimation();
    dragScale.stopAnimation();
    dragScale.setValue(1);
    setDrag(null);
    setHover(null);
  };
  /** Glide `cards` from sel's measured slot to a foundation/tableau slot,
      then run `commit` (the exact state change the tap always made).
      Missing measurements fall back to committing instantly. */
  const startFly = (src: NonNullable<Sel>, cards: Card[], kind: 'found' | 'tab', col: number, commit: () => void) => {
    const key = src.src === 'waste' ? 'waste' : src.src === 'found' ? `found:${src.col}` : `tab:${src.col}:${src.idx}`;
    const origin = nodeLocalRef.current.get(key);
    const rect = kind === 'found' ? foundRectsRef.current[col] : tabRectsRef.current[col];
    if (!origin || !rect || flyRef.current) { commit(); return; }
    const pile = stRef.current.tab[col];
    const topOff = kind === 'tab' && pile.length
      ? pile.reduce((a, c) => a + (c.up ? geometryRef.current.offUp : 8), 0)
      : 0;
    const to = { x: rect.x - rootPageRef.current.x, y: rect.y - rootPageRef.current.y + topOff };
    flyRef.current = true;
    flyPos.setValue({ x: 0, y: 0 });
    flyArc.setValue(0);
    setFly({ sel: src, cards, from: { ...origin }, offUp: geometryRef.current.offUp });
    const dist = Math.hypot(to.x - origin.x, to.y - origin.y);
    const duration = Math.max(220, Math.min(380, 200 + dist * 0.45));
    const anim = Animated.parallel([
      Animated.timing(flyPos, {
        toValue: { x: to.x - origin.x, y: to.y - origin.y },
        duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(flyArc, { toValue: 1, duration, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
    ]);
    flyAnimRef.current = anim;
    anim.start(({ finished }) => {
      if (flyAnimRef.current !== anim) return; // superseded/cancelled flight
      flyAnimRef.current = null;
      flyRef.current = false;
      setFly(null);
      if (finished) commit(); // cancelled flight: the cancelling action owns state
    });
  };
  // Refresh every measured origin after each state/layout change: a tableau
  // card's own layout does not change when its wrapper's top shifts (fan
  // offsets compress as piles grow), so onLayout alone would stale the cache.
  useEffect(() => {
    measureTargets();
    nodeRefs.current.forEach((_node, key) => measureNode(key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st, bw, avail]);
  // Snapshots share card objects safely: every move replaces cards instead of mutating them.
  const pushHistory = () => setHistory((h) => [...h.slice(-99), cloneSol(st)]);
  const undo = () => {
    if (solGuard('undo')) return; // stale double-tap popped two entries, restored one state
    cancelDrag();
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    // Move counter is monotonic: undo restores the cards, not the score.
    setDrawnIds([]);
    setSt({ ...last, moves: Math.max(last.moves, st.moves) });
    setSel(null);
    setHintMsg('');
    wonRef.current = false;
    buzz('light');
    playGameSound('solitaire', 'tap');
  };
  const lastTap = useRef<{ id: number; t: number }>({ id: -1, t: 0 });
  const solGuardRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  /** True when this is a stale double-tap of the same button (<300ms). */
  const solGuard = (key: string) => {
    if (solGuardRef.current.key === key && Date.now() - solGuardRef.current.at < 300) return true;
    solGuardRef.current = { key, at: Date.now() };
    return false;
  };
  const wonRef = useRef(false);

  const foundCount = st.found.reduce((a, p) => a + p.length, 0);
  const won = foundCount === 52;
  /** Sparkle at a foundation slot (top row, columns 3-6 of 7). Fired
      before the success sound so it replaces the central generic sparkle. */
  const foundationBurst = (f: number, count = 16) =>
    burst('sparkle', { x: 0.04 + 0.92 * ((f + 3.5) / 7), y: 0.24, count, power: 0.65 });

  // XP on a foundation high-water mark: undo + re-send cannot farm it.
  useEffect(() => {
    if (foundCount > maxFoundRef.current) {
      lvl.award((foundCount - maxFoundRef.current) * 2);
      maxFoundRef.current = foundCount;
      noteSolve();
      if (foundCount >= target && !targetPaidRef.current) {
        targetPaidRef.current = true;
        lvl.award(15 + tierSnap * 2);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foundCount]);
  useEffect(() => {
    if (lvl.tier > 0 && tierSnap === 0 && st.moves === 0) newGame(undefined, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  useEffect(() => {
    if (won && !wonRef.current) {
      wonRef.current = true;
      buzz('success');
      playGameSound('solitaire', 'win');
      lvl.award(50 + tierSnap * 5 + (drawMode === 3 ? 25 : 0));
      saveBest('solitaire', Math.max(100, (drawMode === 3 ? 2600 : 2000) - st.moves * 5));
    }
  }, [won, st.moves, drawMode]);

  const newGame = (mode?: 1 | 3, tier: number = lvl.tier) => {
    cancelDrag();
    setDealId((d) => d + 1);
    setDrawnIds([]);
    setTierSnap(tier);
    maxFoundRef.current = 0;
    targetPaidRef.current = false;
    setDrawMode(mode ?? suggestedDraw(tier));
    setSt(dealSolitaire());
    setSel(null);
    setHistory([]);
    setHintMsg('');
    wonRef.current = false;
  };

  const nextLevel = async () => {
    if (!won) return;
    const tier = await adv.nextTier();
    if (tier == null) return;
    playGameSound('solitaire', 'tap');
    newGame(drawMode, tier); // keep the chosen draw mode, deal at the new tier
  };

  const drawStock = () => {
    if (solGuard('draw')) return; // accidental double-tap drew/recycled twice
    cancelDrag();
    if (won) return;
    const next = cloneSol(st);
    if (next.stock.length) {
      const drawn: number[] = [];
      for (let k = 0; k < drawMode && next.stock.length; k++) {
        const card = next.stock.pop() as Card;
        next.waste.push({ ...card, up: true });
        drawn.push(card.id);
      }
      setDrawnIds(drawn);
    } else if (next.waste.length) {
      next.stock = next.waste.reverse().map((c) => ({ ...c, up: false }));
      next.waste = [];
      setDrawnIds([]);
    } else return;
    next.moves++;
    pushHistory();
    setSt(next);
    setSel(null);
    setHintMsg('');
    buzz('light');
    playGameSound('solitaire', 'flip');
  };

  const auto = () => {
    if (solGuard('auto')) return; // stale double-tap pushed a duplicate history entry
    cancelDrag();
    let cur = st;
    let moved = true;
    let guard = 0;
    while (moved && guard++ < 60) {
      moved = false;
      const candidates: NonNullable<Sel>[] = [];
      if (cur.waste.length) candidates.push({ src: 'waste', col: 0, idx: cur.waste.length - 1 });
      cur.tab.forEach((pile, col) => {
        if (pile.length && pile[pile.length - 1].up) candidates.push({ src: 'tab', col, idx: pile.length - 1 });
      });
      for (const cand of candidates) {
        const card = selCards(cur, cand)[0];
        const oppMin = Math.min(
          ...cur.found.filter((_, fi) => isRed({ suit: fi } as Card) !== isRed(card)).map((p) => p.length),
        );
        const allUp = cur.tab.every((p) => p.every((c) => c.up)) && !cur.stock.length && !cur.waste.length;
        if(!allUp && card.rank>oppMin+2) continue;
        const next = sendToFoundation(cur, cand);
        if (next) {
          cur = next;
          moved = true;
          break;
        }
      }
    }
    if (cur !== st) {
      pushHistory();
      setSt(cur);
      setSel(null);
      setHintMsg(cur.found.reduce((a, p) => a + p.length, 0) === 52 ? '' : 'Sent every safe card home.');
      buzz('success');
      // AUTO cascade sparkle over the foundations; a cascade that wins is
      // left to the win sound's celebrate, not duplicated here.
      if (cur.found.reduce((a, p) => a + p.length, 0) < 52)
        burst('sparkle', { x: 0.72, y: 0.24, count: 26, power: 0.9 });
      playGameSound('solitaire', 'success');
    } else {
      buzz('error'); playGameSound('solitaire', 'error');
      setHintMsg('No safe card can go home yet — draw or move a card first.');
    }
  };

  /** Tap on a selectable card. Handles double-tap to foundation. */
  const tapCard = (next: NonNullable<Sel>, card: Card) => {
    if (won || flyRef.current) return;
    const now = Date.now();
    const isDouble = lastTap.current.id === card.id && now - lastTap.current.t < 380;
    lastTap.current = { id: card.id, t: now };
    if (isDouble) {
      const moved = sendToFoundation(st, next);
      if (moved) {
        lastTap.current = { id: -1, t: 0 };
        buzz('success');
        foundationBurst(card.suit);
        playGameSound('solitaire', 'success');
        startFly(next, [card], 'found', card.suit, () => {
          pushHistory();
          setSt(moved);
          setSel(null);
          setHintMsg('');
        });
        return;
      }
    }
    // If a different card is already selected, tapping a tableau card means "move onto its column".
    if (sel && next.src === 'tab' && !(sel.src === 'tab' && sel.col === next.col)) {
      if (tryMoveToTableau(next.col)) return;
      // Tapped the destination column's top card but the move is illegal:
      // keep the selection and say so, instead of reselecting the destination.
      // Tapping a buried card still picks up that sequence instead.
      if (next.idx === st.tab[next.col].length - 1) { buzz('error'); playGameSound('solitaire', 'error'); return; }
    }
    if (sel && sel.src === next.src && sel.col === next.col && sel.idx === next.idx) setSel(null);
    else {
      setSel(next);
      buzz('light');
      playGameSound('solitaire', 'tap');
    }
  };

  const tryMoveToTableau = (col: number): boolean => {
    if (!sel || won || flyRef.current) return false;
    if (sel.src === 'tab' && sel.col === col) return false;
    const cards = selCards(st, sel);
    if (!cards.length || !canTableau(cards[0], st.tab[col])) return false;
    if (!st.tab[col].length && sel.src === 'tab' && sel.idx === 0) return false; // whole King column sideways
    const flips = sel.src === 'tab' && sel.idx > 0 && !st.tab[sel.col][sel.idx - 1].up;
    const next = cloneSol(st);
    removeSel(next, sel);
    cards.forEach((c) => next.tab[col].push({ ...c, up: true }));
    next.moves++;
    buzz('light');
    playGameSound('solitaire', 'drop');
    const src = sel;
    startFly(src, cards, 'tab', col, () => {
      pushHistory();
      setSt(next);
      setSel(null);
      setHintMsg('');
      if (flips) noteSolve();
    });
    return true;
  };

  const tapFoundation = (f: number) => {
    if (won || flyRef.current) return;
    if (sel) {
      if (sel.src === 'found' && sel.col === f) {
        setSel(null);
        return;
      }
      const cards = selCards(st, sel);
      if (cards.length === 1 && canFoundation(cards[0], st.found[f], f)) {
        const next = cloneSol(st);
        removeSel(next, sel);
        next.found[f].push({ ...cards[0], up: true });
        next.moves++;
        buzz('success');
        foundationBurst(f);
        playGameSound('solitaire', 'success');
        const src = sel;
        startFly(src, cards, 'found', f, () => {
          pushHistory();
          setSt(next);
          setSel(null);
          setHintMsg('');
        });
        return;
      }
      buzz('error');
      playGameSound('solitaire', 'error');
      return;
    }
    const pile = st.found[f];
    if (pile.length) tapCard({ src: 'found', col: f, idx: pile.length - 1 }, pile[pile.length - 1]);
  };

  const cardName = (c: Card) => `${RANKS[c.rank]}${SUIT_SHORT[c.suit]}`;
  const useHint = () => {
    cancelDrag();
    if (won) return;
    type Cand = { sel: NonNullable<Sel>; text: string; score: number };
    const cands: Cand[] = [];
    const sources: NonNullable<Sel>[] = [];
    if (st.waste.length) sources.push({ src: 'waste', col: 0, idx: st.waste.length - 1 });
    st.tab.forEach((pile, col) => pile.forEach((c, idx) => c.up && sources.push({ src: 'tab', col, idx })));
    for (const src of sources) {
      const cards = selCards(st, src);
      if (!cards.length) continue;
      const flips = src.src === 'tab' && src.idx > 0 && !st.tab[src.col][src.idx - 1].up;
      if (cards.length === 1 && canFoundation(cards[0], st.found[cards[0].suit], cards[0].suit))
        cands.push({ sel: src, text: `Hint: send ${cardName(cards[0])} to its foundation`, score: flips ? 100 : 60 });
      for (let col = 0; col < 7; col++) {
        if (src.src === 'tab' && src.col === col) continue;
        if (!st.tab[col].length && src.src === 'tab' && src.idx === 0) continue;
        if (canTableau(cards[0], st.tab[col])) {
          const dest = st.tab[col].length ? cardName(st.tab[col][st.tab[col].length - 1]) : 'an empty column';
          cands.push({ sel: src, text: `Hint: move ${cardName(cards[0])} onto ${dest}`, score: flips ? 90 : src.src === 'waste' ? 50 : 40 });
        }
      }
    }
    cands.sort((a, b) => b.score - a.score);
    if (cands.length) {
      setSel(cands[0].sel);
      setHintMsg(cands[0].text);
      buzz('success');
      playGameSound('solitaire', 'success');
      return;
    }
    // No move on the table. Cycling the stock only helps if some buried card
    // could ever land on a foundation/tableau as things stand; otherwise the
    // game is genuinely stuck and "draw" would loop forever.
    const buried = [...st.stock, ...st.waste];
    const buriedPlayable = buried.some(
      (c) => canFoundation(c, st.found[c.suit], c.suit) || st.tab.some((pile) => canTableau(c, pile)),
    );
    setSel(null);
    if (buriedPlayable) {
      setHintMsg(st.stock.length ? 'Hint: draw from the stock' : 'Hint: tap the stock slot to recycle the waste');
      buzz('success');
      playGameSound('solitaire', 'success');
    } else {
      setHintMsg('No moves left — Undo or start a New Game');
      buzz('error');
      playGameSound('solitaire', 'error');
    }
  };

  const gap = 6;
  const cardW = Math.floor((bw - gap * 6) / 7);
  // Chrome: pills 52 + hint 20 + actions 48 + gaps. Split what's left between
  // the top row and the tableau; shrink card height, then fan offsets, so a
  // long column compresses instead of scrolling.
  const cardsAvail = avail - (compact ? 202 : 218); // +42 reserves LevelBar
  const maxLen = Math.max(1, ...st.tab.map((p) => p.length));
  const maxDown = Math.max(0, ...st.tab.map((p) => p.filter((c) => !c.up).length));
  let cardH = Math.round(cardW * 1.38);
  let tabAvail = cardsAvail - cardH - gap;
  const offDown = 8;
  let offUp = maxLen > 1 ? Math.floor((tabAvail - cardH - maxDown * offDown) / Math.max(1, maxLen - 1 - maxDown)) : 22;
  offUp = Math.max(11, Math.min(22, offUp));
  if (cardH + (maxLen - 1) * offUp > tabAvail) {
    cardH = Math.max(46, tabAvail - (maxLen - 1) * offUp);
    tabAvail = cardsAvail - cardH - gap;
  }
  const colHeight = (pile: Card[]) =>
    pile.length === 0 ? cardH : cardH + pile.slice(0, -1).reduce((a, c) => a + (c.up ? offUp : offDown), 0);
  // Reserve a real tableau area (not just the tallest pile right now) so the
  // whole group fills the screen height and centres instead of huddling at
  // the top, and columns can grow without the hint/actions jumping.
  const tabH = Math.max(cardH, ...st.tab.map(colHeight), Math.min(tabAvail, cardH + 150));
  geometryRef.current = { offUp, cardW, cardH };

  const isSelected = (src: string, col: number, idx: number) =>
    !!sel && sel.src === src && sel.col === col && idx >= sel.idx;

  const renderCard = (card: Card, selected: boolean, onPress?: () => void) => {
    const red = isRed(card);
    const ink = red ? '#E11D48' : '#111827';
    const inner = card.up ? (
      <View pointerEvents="none" style={[styles.cardFace, { width: cardW, height: cardH }, selected && styles.cardSel]}>
        <Text style={[styles.cardRank, { color: ink, fontSize: cardW * 0.34 }]}>{RANKS[card.rank]}</Text>
        <SuitMark suit={card.suit} size={cardW * 0.42} color={ink} />
      </View>
    ) : (
      <View pointerEvents="none" style={[styles.cardBack, { width: cardW, height: cardH }, selected && styles.cardSel]}>
        <View style={{
          width: cardW * 0.34, height: cardW * 0.34, backgroundColor: C.gold2,
          borderRadius: 3, transform: [{ rotate: '45deg' }],
        }} />
      </View>
    );
    return onPress ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={card.up ? `${RANKS[card.rank]} of ${SUIT_NAMES[card.suit]}` : 'Face-down card'}
        onPress={onPress}
        style={({ pressed }) => (pressed ? { opacity: 0.8 } : null)}>
        {inner}
      </Pressable>
    ) : inner;
  };

  const isDragged = (src: string, col: number, idx: number) =>
    (!!drag && drag.sel.src === src && drag.sel.col === col && (src === 'tab' ? idx >= drag.sel.idx : true))
    || (!!fly && fly.sel.src === src && fly.sel.col === col && (src === 'tab' ? idx >= fly.sel.idx : true));
  const isSource = (kind: 'found' | 'tab', col: number, src: NonNullable<Sel>) =>
    (kind === 'found' && src.src === 'found' && src.col === col)
    || (kind === 'tab' && src.src === 'tab' && src.col === col);
  const targetValid = (kind: 'found' | 'tab', col: number, cards: Card[], src: NonNullable<Sel>): boolean => {
    if (!cards.length || isSource(kind, col, src)) return false;
    if (kind === 'found') return cards.length === 1 && canFoundation(cards[0], stRef.current.found[col], col);
    if (!stRef.current.tab[col].length && src.src === 'tab' && src.idx === 0) return false; // whole King column sideways
    return canTableau(cards[0], stRef.current.tab[col]);
  };
  /** Drop target under the dragged top card's centre (page coords, measured
      rects). Tableau columns accept anywhere in the column, like the tap
      target does. If the centre lands just outside every target, the
      nearest LEGAL target within a forgiving margin still counts, so a
      near-miss drop on a small phone screen lands instead of bouncing. */
  const hoverAt = (cx: number, cy: number, cards: Card[], src: NonNullable<Sel>): DragHover => {
    for (let f = 0; f < 4; f++) {
      const r = foundRectsRef.current[f];
      if (r && cx >= r.x - 8 && cx <= r.x + r.width + 8 && cy >= r.y - 8 && cy <= r.y + r.height + 8)
        return isSource('found', f, src) ? null : { kind: 'found', col: f, valid: targetValid('found', f, cards, src) };
    }
    for (let col = 0; col < 7; col++) {
      const r = tabRectsRef.current[col];
      if (r && cx >= r.x - 3 && cx <= r.x + r.width + 3 && cy >= r.y - 6 && cy <= r.y + r.height + 10)
        return isSource('tab', col, src) ? null : { kind: 'tab', col, valid: targetValid('tab', col, cards, src) };
    }
    let best: DragHover = null;
    let bestDist = 26; // forgiving margin around a legal target, px
    const consider = (kind: 'found' | 'tab', col: number, r: Rect | null) => {
      if (!r || isSource(kind, col, src) || !targetValid(kind, col, cards, src)) return;
      const dx = Math.max(r.x - cx, 0, cx - (r.x + r.width));
      const dy = Math.max(r.y - cy, 0, cy - (r.y + r.height));
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) { bestDist = dist; best = { kind, col, valid: true }; }
    };
    foundRectsRef.current.forEach((r, f) => consider('found', f, r));
    tabRectsRef.current.forEach((r, col) => consider('tab', col, r));
    return best;
  };
  const commitDrag = (src: NonNullable<Sel>, dest: NonNullable<DragHover>) => {
    const cur = stRef.current;
    const cards = selCards(cur, src);
    if (!cards.length || !targetValid(dest.kind, dest.col, cards, src)) { setDrag(null); setSel(src); return; }
    const flips = src.src === 'tab' && src.idx > 0 && !cur.tab[src.col][src.idx - 1].up;
    const next = cloneSol(cur);
    removeSel(next, src);
    if (dest.kind === 'found') next.found[dest.col].push({ ...cards[0], up: true });
    else cards.forEach((c) => next.tab[dest.col].push({ ...c, up: true }));
    next.moves++;
    setHistory((h) => [...h.slice(-99), cloneSol(cur)]);
    setSt(next);
    setDrag(null);
    setSel(null);
    setHintMsg('');
    if (dest.kind === 'found') { buzz('success'); foundationBurst(dest.col); playGameSound('solitaire', 'success'); }
    else { buzz('light'); playGameSound('solitaire', 'drop'); if (flips) noteSolve(); }
  };
  /** Snap to a legal target (committing only once the overlay sits exactly
      where the real card will appear) or glide back to the origin. */
  const finishDrag = (dest: DragHover, d: NonNullable<typeof dragRef.current>) => {
    d.locked = true;
    const origin = d.originLocal;
    let to = { x: 0, y: 0 };
    if (dest?.valid) {
      const r = dest.kind === 'found' ? foundRectsRef.current[dest.col] : tabRectsRef.current[dest.col];
      if (!r) { dragRef.current = null; setHover(null); commitDrag(d.sel, dest); return; }
      const pile = stRef.current.tab[dest.col];
      const topOff = dest.kind === 'tab' && pile.length ? colHeight(pile) - cardH + offUp : 0;
      // Page rect minus the drag's frozen root origin = root-local landing spot.
      to = { x: r.x - rootPageRef.current.x - origin.x, y: r.y - rootPageRef.current.y + topOff - origin.y };
    } else if (dest) { buzz('error'); playGameSound('solitaire', 'error'); }
    Animated.parallel([
      Animated.spring(dragPos, {
        toValue: to, useNativeDriver: true,
        stiffness: dest?.valid ? 280 : 210, damping: dest?.valid ? 30 : 23, mass: 0.9,
        restDisplacementThreshold: 0.4, restSpeedThreshold: 0.4,
      }),
      Animated.spring(dragScale, { toValue: 1, stiffness: 280, damping: 22, mass: 0.8, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished) return; // cancelled by a button: that action owns state now
      dragRef.current = null;
      setHover(null);
      if (dest?.valid) commitDrag(d.sel, dest);
      else { setDrag(null); setSel(d.sel); } // returned home, left selected for tap-to-move
    });
  };
  /* Slot keys: waste/foundation are single slots (top card resolved at
     grant time), tableau slots are per column+index. */
  const keyOf = (src: NonNullable<Sel>) =>
    src.src === 'waste' ? 'waste' : src.src === 'found' ? `found:${src.col}` : `tab:${src.col}:${src.idx}`;
  const resolveSel = (key: string): NonNullable<Sel> | null => {
    const cur = stRef.current;
    if (key === 'waste') return cur.waste.length ? { src: 'waste', col: 0, idx: cur.waste.length - 1 } : null;
    const [kind, a, b] = key.split(':');
    if (kind === 'found') {
      const col = Number(a);
      return cur.found[col].length ? { src: 'found', col, idx: cur.found[col].length - 1 } : null;
    }
    const col = Number(a);
    const idx = Number(b);
    return cur.tab[col][idx]?.up ? { src: 'tab', col, idx } : null;
  };
  const tapFor = (d: NonNullable<typeof dragRef.current>) => {
    if (d.sel.src === 'found') tapFoundation(d.sel.col);
    else tapCard(d.sel, d.card);
  };
  latestDragRef.current = {
    canStart: (key) => {
      if (won || flyRef.current) return false;
      const d = dragRef.current;
      if (!d) return true;
      if (d.active || d.locked) return false; // live drag / snap owns the board
      if (d.key === key) return false; // second finger on the pending card
      // A stale pending (never-lifted) touch older than 2s cannot block
      // the board forever.
      return Date.now() - d.grantAt > 2000;
    },
    grant: (key, e) => {
      if (won) return;
      const prev = dragRef.current;
      if (prev && (prev.active || prev.locked)) return;
      const src = resolveSel(key);
      if (!src) { dragRef.current = null; return; }
      const cards = selCards(stRef.current, src);
      if (!cards.length || !cards[0].up) { dragRef.current = null; return; }
      measureTargets(); // refresh target rects for this drag's hover maths
      measureNode(key);
      const rootPage = { ...rootPageRef.current };
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      // Measured origin first; touch-derived origin only as a cold-cache
      // fallback (location is card-relative: art is pointerEvents="none").
      const local = nodeLocalRef.current.get(key);
      const page = nodePageRef.current.get(key);
      const originLocal = local
        ? { ...local }
        : page
          ? { x: page.x - rootPage.x, y: page.y - rootPage.y }
          : { x: pageX - locationX - rootPage.x, y: pageY - locationY - rootPage.y };
      dragRef.current = {
        key, sel: src, card: cards[0], cards,
        originLocal,
        originPage: { x: rootPage.x + originLocal.x, y: rootPage.y + originLocal.y },
        rootPage, active: false, locked: false, hoverKey: '', grantAt: Date.now(),
      };
    },
    move: (key, gs) => {
      const d = dragRef.current;
      if (!d || d.locked || d.key !== key) return;
      if (!d.active) {
        if (Math.hypot(gs.dx, gs.dy) < 7 || !isValidSequence(d.cards)) return; // drag threshold
        d.active = true;
        dragPos.setValue({ x: gs.dx, y: gs.dy });
        dragScale.stopAnimation();
        Animated.spring(dragScale, { toValue: 1.06, stiffness: 320, damping: 21, mass: 0.7, useNativeDriver: true }).start();
        setSel(null);
        setDrag({ sel: d.sel, cards: d.cards, origin: d.originLocal, offUp });
        buzz('light');
      } else {
        dragPos.setValue({ x: gs.dx, y: gs.dy });
      }
      // Recompute the page origin from the LIVE measured root: the grant-time
      // re-measure lands asynchronously, so the frozen originPage can be
      // stale by exactly the layout shift it was meant to correct.
      const originPage = { x: rootPageRef.current.x + d.originLocal.x, y: rootPageRef.current.y + d.originLocal.y };
      const h = hoverAt(originPage.x + gs.dx + cardW / 2, originPage.y + gs.dy + cardH / 2, d.cards, d.sel);
      const hKey = h ? `${h.kind}${h.col}${h.valid}` : '';
      if (hKey !== d.hoverKey) { d.hoverKey = hKey; setHover(h); }
    },
    release: (key, gs) => {
      const d = dragRef.current;
      if (!d || d.locked || d.key !== key) return;
      if (!d.active) {
        dragRef.current = null;
        if (Math.hypot(gs.dx, gs.dy) < 10) tapFor(d); // tap / double-tap fallback
        return;
      }
      const originPage = { x: rootPageRef.current.x + d.originLocal.x, y: rootPageRef.current.y + d.originLocal.y };
      finishDrag(hoverAt(originPage.x + gs.dx + cardW / 2, originPage.y + gs.dy + cardH / 2, d.cards, d.sel), d);
    },
    terminate: (key) => {
      const d = dragRef.current;
      if (!d || d.key !== key) return;
      if (d.active && !d.locked) finishDrag(null, d); // glide back home
      else if (!d.locked) dragRef.current = null;
    },
  };
  /** One PanResponder per slot, created once and never swapped mid-drag;
      capture-phase claiming beats any ancestor/sibling pressable. */
  const getPan = (key: string) => {
    let pan = panCache.current.get(key);
    if (!pan) {
      pan = PanResponder.create({
        onStartShouldSetPanResponderCapture: () => latestDragRef.current?.canStart(key) ?? false,
        onStartShouldSetPanResponder: () => latestDragRef.current?.canStart(key) ?? false,
        onMoveShouldSetPanResponderCapture: () =>
          dragRef.current?.key === key || (latestDragRef.current?.canStart(key) ?? false),
        onMoveShouldSetPanResponder: () =>
          dragRef.current?.key === key || (latestDragRef.current?.canStart(key) ?? false),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => latestDragRef.current?.grant(key, e),
        onPanResponderMove: (_e, gs) => latestDragRef.current?.move(key, gs),
        onPanResponderRelease: (_e, gs) => latestDragRef.current?.release(key, gs),
        onPanResponderTerminate: () => latestDragRef.current?.terminate(key),
      }).panHandlers;
      panCache.current.set(key, pan);
    }
    return pan;
  };
  const renderDraggable = (src: NonNullable<Sel>, card: Card, tapFn: () => void) => {
    const key = keyOf(src);
    const art = renderCard(card, isSelected(src.src, src.col, src.idx));
    return (
      <View
        key={card.id}
        ref={nodeRefCb(key)} collapsable={false}
        onLayout={() => measureNode(key)}
        accessible accessibilityRole="button" onAccessibilityTap={tapFn}
        accessibilityLabel={`${RANKS[card.rank]} of ${SUIT_NAMES[card.suit]}`}
        style={{ width: cardW, height: cardH, opacity: isDragged(src.src, src.col, src.idx) ? 0 : 1 }}
        {...getPan(key)}>
        {art}
      </View>
    );
  };
  /** Faint ring on every legal target while dragging; strong green/red on
      the hovered one. */
  const targetHighlight = (kind: 'found' | 'tab', col: number, top = 0) => {
    if (!drag || isSource(kind, col, drag.sel)) return null;
    const isHover = !!hover && hover.kind === kind && hover.col === col;
    if (!isHover && !targetValid(kind, col, drag.cards, drag.sel)) return null;
    return (
      <View pointerEvents="none" style={{
        position: 'absolute', left: -2, top: top - 2, width: cardW + 4, height: cardH + 4,
        borderRadius: 9, borderWidth: isHover ? 3 : 2, zIndex: 4,
        borderColor: isHover ? (hover.valid ? V.green : V.red) : 'rgba(34,197,94,0.55)',
        backgroundColor: isHover ? (hover.valid ? 'rgba(34,197,94,0.18)' : 'rgba(244,63,94,0.18)') : 'transparent',
      }} />
    );
  };

  const wasteTop = st.waste[st.waste.length - 1];

  return (
    <View ref={rootRef} onLayout={measureTargets} style={[styles.root, { width: bw, gap: compact ? 7 : 10 }]}>
      <LevelBar gameId="solitaire" />
      <Row>
        <Pill label="MOVES" value={st.moves} />
        <Pill label="FOUNDATION" value={`${foundCount}/52`} />
        <Pill label="STOCK" value={st.stock.length} />
      </Row>

      {/* Top row: stock, waste, spacer, 4 foundations */}
      <View style={{ flexDirection: 'row', gap, width: bw, justifyContent: 'space-between', position: 'relative' }}>
        <Pressable accessibilityRole="button" accessibilityLabel={st.stock.length ? 'Draw from stock' : 'Recycle waste into stock'} onPress={drawStock}>
          {st.stock.length ? (
            // Plain back, no keyed entrance: the next stock card is
            // identical art, and remounting it faded/shrank the pile on
            // every draw.
            renderCard(st.stock[st.stock.length - 1], false)
          ) : (
            <View pointerEvents="none" style={[styles.cardSlot, { width: cardW, height: cardH }]}>
              <RecycleMark size={cardW * 0.44} color="#A5F3FC" />
            </View>
          )}
        </Pressable>
        <View style={{ width: cardW, height: cardH }}>
          {wasteTop ? (
            <>
              {/* Fan the last drawn cards into the spacer so Draw 3 is readable;
                  only the top card is tappable. */}
              {st.waste.slice(-3, -1).map((c, k, arr) => {
                const offset = (arr.length - k) * 13;
                const drawnAt = drawnIds.indexOf(c.id);
                return (
                  <GlideX key={c.id} offset={offset}
                    fromX={drawnAt >= 0 ? -cardW - gap : offset - 13}
                    delay={drawnAt >= 0 ? drawnAt * 90 : 0}>
                    <FlipCard up width={cardW} height={cardH} mountFlip={drawnAt >= 0}
                      delay={drawnAt >= 0 ? drawnAt * 90 + 60 : 0}
                      back={renderCard({ ...c, up: false }, false)}
                      front={renderCard(c, false)} />
                  </GlideX>
                );
              })}
              <EnterAnim key={wasteTop.id} animate={drawnIds.includes(wasteTop.id)}
                fade={false} fromX={-cardW - gap} fromY={0} scaleFrom={0.97}
                delay={Math.max(0, drawnIds.length - 1) * 90}>
                <FlipCard up width={cardW} height={cardH}
                  mountFlip={drawnIds.includes(wasteTop.id)}
                  delay={Math.max(0, drawnIds.length - 1) * 90 + 60}
                  onFlipDone={() => setDrawnIds([])}
                  back={renderCard({ ...wasteTop, up: false }, false)}
                  front={renderDraggable({ src: 'waste', col: 0, idx: st.waste.length - 1 }, wasteTop, () =>
                    tapCard({ src: 'waste', col: 0, idx: st.waste.length - 1 }, wasteTop))} />
              </EnterAnim>
            </>
          ) : (
            <View style={[styles.cardSlot, { width: cardW, height: cardH }]} />
          )}
        </View>
        <View style={{ width: cardW }} />
        {st.found.map((pile, f) => {
          const top = pile[pile.length - 1];
          return (
            <View key={f} ref={(v) => { foundRefs.current[f] = v; }} onLayout={measureTargets}
              style={{ width: cardW, height: cardH, position: 'relative' }}>
              {top ? (
                renderDraggable({ src: 'found', col: f, idx: pile.length - 1 }, top, () => tapFoundation(f))
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={`Foundation ${SUIT_NAMES[f]}`} onPress={() => tapFoundation(f)}>
                  <View pointerEvents="none" style={[styles.cardSlot, { width: cardW, height: cardH }]}>
                    <SuitMark suit={f} size={cardW * 0.44} color={f === 1 || f === 2 ? 'rgba(242,96,76,0.7)' : C.muted} />
                  </View>
                </Pressable>
              )}
              {targetHighlight('found', f)}
            </View>
          );
        })}
      </View>

      {/* Tableau */}
      <View style={{ flexDirection: 'row', gap, width: bw, height: tabH }}>
        {st.tab.map((pile, col) => {
          let y = 0;
          const tops = pile.map((c) => {
            const t = y;
            y += c.up ? offUp : offDown;
            return t;
          });
          return (
            <View key={col} ref={(v) => { tabRefs.current[col] = v; }} onLayout={measureTargets}
              style={{ width: cardW, height: tabH, position: 'relative' }}>
              {/* Whole column is the drop target, not just the empty slot:
                  tapping anywhere below the pile moves the selection there. */}
              <Pressable
                accessibilityRole="button" accessibilityLabel={`Column ${col + 1}`}
                onPress={() => {
                  if (!fly && !tryMoveToTableau(col) && sel) { buzz('error'); playGameSound('solitaire', 'error'); }
                }}
                style={{ width: cardW, height: tabH, position: 'absolute', top: 0, left: 0 }}>
                <View pointerEvents="none" style={[styles.cardSlot, { width: cardW, height: cardH }]}>
                  <Text style={styles.slotText}>K</Text>
                </View>
              </Pressable>
              {pile.map((card, idx) => (
                <View key={card.id} pointerEvents={card.up ? 'auto' : 'none'}
                  style={{ position: 'absolute', top: tops[idx], left: 0, width: cardW, height: cardH }}>
                  <EnterAnim key={dealId}
                    animate={st.moves === 0}
                    delay={col * 55 + idx * 40}
                    fromY={-16} scaleFrom={0.94}>
                    <FlipCard up={card.up} width={cardW} height={cardH}
                      back={renderCard({ ...card, up: false }, false)}
                      front={renderDraggable({ src: 'tab', col, idx }, { ...card, up: true }, () => tapCard({ src: 'tab', col, idx }, card))} />
                  </EnterAnim>
                </View>
              ))}
              {targetHighlight('tab', col, pile.length ? colHeight(pile) - cardH : 0)}
            </View>
          );
        })}
      </View>

      <Text style={styles.hint} numberOfLines={1}>
        {won ? 'Every card home! Tap Next Level to keep going'
          : hintMsg || (drag ? 'Drop on a green target' : sel ? 'Now tap a column or foundation' : `Target ${target} home · drag or tap · double-tap = home`)}
      </Text>
      <View style={styles.actionRow}>
        {won ? (
          <>
            <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('solitaire', 'tap'); newGame(); }} />
          </>
        ) : (
          <>
            <ActionBtn label="Undo" flex={0.95} fontSize={13} disabled={!history.length} onPress={undo} />
            <ActionBtn label="Hint" flex={0.8} fontSize={13} onPress={useHint} />
            <ActionBtn label="Auto Home" tone="purple" flex={1.55} fontSize={13} onPress={auto} />
            <ActionBtn label={`Draw ${drawMode}`} flex={1} fontSize={13} onPress={() => { playGameSound('solitaire', 'flip'); newGame(drawMode === 1 ? 3 : 1); }} />
            <ActionBtn label="New" tone="gold" flex={0.8} fontSize={13} onPress={() => { playGameSound('solitaire', 'tap'); newGame(); }} />
          </>
        )}
      </View>
      {won ? <Overlay text="You win! Every card home." tone="gold" /> : null}
      {splash}
      {fly ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: fly.from.x, top: fly.from.y, width: cardW,
          height: cardH + (fly.cards.length - 1) * fly.offUp, zIndex: 59, elevation: 11, opacity: 0.98,
          transform: [
            { translateX: flyPos.x },
            { translateY: flyPos.y },
            { translateY: flyArc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -18, 0] }) },
            { scale: flyArc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] }) },
            { rotate: flyArc.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '-1.6deg', '0deg'] }) },
          ],
        }}>
          {fly.cards.map((c, i) => (
            <View key={c.id} pointerEvents="none" style={{ position: 'absolute', left: 0, top: i * fly.offUp, width: cardW, height: cardH }}>
              {renderCard(c, false)}
            </View>
          ))}
        </Animated.View>
      ) : null}
      {drag ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: drag.origin.x, top: drag.origin.y, width: cardW,
          height: cardH + (drag.cards.length - 1) * drag.offUp, zIndex: 60, elevation: 12, opacity: 0.98,
          transform: [{ translateX: dragPos.x }, { translateY: dragPos.y }, { scale: dragScale }],
        }}>
          {drag.cards.map((c, i) => (
            <View key={c.id} pointerEvents="none" style={{ position: 'absolute', left: 0, top: i * drag.offUp, width: cardW, height: cardH }}>
              {renderCard(c, false)}
            </View>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

/* ---------------- Word Guess ---------------- */

const WORDS = (
  'APPLE BRAVE CRANE DELTA EAGLE FLAME GRAPE HAPPY IVORY JOLLY KOALA LEMON MANGO NOBLE OCEAN PIANO QUEEN RIVER SOLAR TIGER ' +
  'VIVID WATER YOUTH ZEBRA ABOUT ABOVE ACTOR ADMIT ADORE AGILE ALARM ALBUM ALERT ALIKE ALIVE ALLEY ALLOW ALONE ALPHA AMBER ' +
  'AMPLE ANGEL ANGLE ANGRY ANKLE APART APRIL ARENA ARGUE ARISE ARMOR AROMA ARRAY ARROW ASHEN ASIDE ASSET ATLAS AUDIO AUDIT ' +
  'AVOID AWAKE AWARD AWARE AXIOM AZURE BACON BADGE BAGEL BAKER BALMY BANJO BARGE BARON BASIL BASIN BATCH BEACH BEARD BEAST ' +
  'BERRY BIRCH BISON BLADE BLAME BLANK BLAST BLAZE BLEND BLESS BLIND BLINK BLISS BLOCK BLOND BLOOM BLUES BLUNT BLUSH BOARD ' +
  'BOAST BONUS BOOST BOOTH BOUND BRAIN BRAND BRASS BREAD BREAK BRICK BRIDE BRIEF BRING BRINK BRISK BROAD BROKE BROOK BROOM ' +
  'BROTH BROWN BRUSH BUDDY BUILD BULKY BUNCH BURST BUTTE BUYER CABIN CABLE CACAO CACHE CADET CAGEY CAIRN ' +
  'CANDY COBRA DANCE DELVE DIZZY EARTH EMBER FABLE FJORD FROST GECKO GIANT GLYPH HAZEL HONEY IGLOO INBOX ' +
  'JAZZY JOKER JUMBO KARMA KIOSK KNEEL LILAC LOTUS LUMEN MAGIC MINTY MOOSE NIGHT ONION OASIS PEARL PUPPY ' +
  'QUEST QUILT ROBOT RUSTY SALSA SNAKE TOAST TULIP ULTRA UMBER VAPOR VIOLA WALTZ WITTY XENON YACHT YEAST ZESTY'
).split(' ').filter((w) => w.length === 5);

type LetterState = 'hit' | 'near' | 'miss';
function scoreGuess(guess: string, target: string): LetterState[] {
  const out: LetterState[] = new Array(5).fill('miss');
  const pool: Record<string, number> = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === target[i]) out[i] = 'hit';
    else pool[target[i]] = (pool[target[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (out[i] === 'hit') continue;
    if (pool[guess[i]] > 0) {
      out[i] = 'near';
      pool[guess[i]]--;
    }
  }
  return out;
}

const KEY_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

type WordDiff = 'Easy' | 'Normal' | 'Hard';
const WORD_TRIES: Record<WordDiff, number> = { Easy: 7, Normal: 6, Hard: 5 };
const WORD_BASE: Record<WordDiff, number> = { Easy: 500, Normal: 700, Hard: 900 };

// Harder pool at higher tiers: rare letters, repeated letters, few vowels.
const wordHardness = (w: string) =>
  w.split('').reduce((a, ch) => a + ('JQXZVK'.includes(ch) ? 3 : 'AEIOU'.includes(ch) ? -1 : 0), 0) +
  (5 - new Set(w.split('')).size) * 2;
const WORDS_BY_HARD = [...WORDS].sort((a, b) => wordHardness(a) - wordHardness(b));
function pickWord(tier: number, exclude?: string): string {
  const from = tier >= 6 ? Math.floor(WORDS_BY_HARD.length * 0.55) : tier >= 3 ? Math.floor(WORDS_BY_HARD.length * 0.3) : 0;
  const pool = WORDS_BY_HARD.slice(from);
  let w = pool[rnd(pool.length)];
  if (w === exclude) w = pool[(pool.indexOf(w) + 1) % pool.length];
  return w;
}

/** One guess tile. On scoring it flips (rotateX to edge-on, colour swaps
    at the midpoint, flips back), staggered left-to-right; a winning row
    then bounces tile by tile. Typing pops the letter via Pop. */
function WordTile({ tile, ch, state, index, bounce }: {
  tile: number; ch: string; state?: LetterState; index: number; bounce?: boolean;
}) {
  const flip = useRef(new Animated.Value(0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!state) { flip.stopAnimation(); setRevealed(false); flip.setValue(0); return; }
    const delay = index * 150;
    let anim: Animated.CompositeAnimation | null = null;
    const t1 = setTimeout(() => {
      anim = Animated.timing(flip, { toValue: 1, duration: 460, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
      anim.start();
    }, delay);
    const t2 = setTimeout(() => setRevealed(true), delay + 230);
    // Stop the timing too: clearing only the timeouts let a flip started
    // before New Game keep running on the fresh empty tile.
    return () => { clearTimeout(t1); clearTimeout(t2); anim?.stop(); };
  }, [state, index, flip]);
  useEffect(() => {
    if (!bounce) return;
    hop.setValue(0);
    const anim = Animated.sequence([
      Animated.delay(850 + index * 95),
      Animated.timing(hop, { toValue: -13, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(hop, { toValue: 0, stiffness: 300, damping: 11, mass: 0.7, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [bounce, index, hop]);
  const bg = revealed && state
    ? (state === 'hit' ? V.green : state === 'near' ? V.gold : 'rgba(2,32,44,0.65)')
    : 'rgba(21,94,117,0.45)';
  return (
    <Animated.View style={{
      width: tile, height: tile, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
      backgroundColor: bg, borderWidth: 2,
      borderColor: ch && !state ? V.gold : 'rgba(34,211,238,0.4)',
      transform: [
        { perspective: 650 },
        { translateY: hop },
        { rotateX: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '88deg', '0deg'] }) },
        { scale: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.94, 1] }) },
      ],
    }}>
      {ch ? (
        <Pop dep={`${index}-${ch}`} scaleFrom={0.55}>
          <Text style={{
            fontFamily: FONT2, fontSize: tile * 0.5,
            color: revealed && state === 'near' ? C.ink : C.cream,
          }}>{ch}</Text>
        </Pop>
      ) : null}
    </Animated.View>
  );
}

export function WordGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('word');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [tierSnap, setTierSnap] = useState(0);
  const knownHitRef = useRef<Set<number>>(new Set());
  const knownNearRef = useRef<Set<string>>(new Set());
  const [diff, setDiff] = useState<WordDiff>('Normal');
  const maxTries = WORD_TRIES[diff];
  const [target, setTarget] = useState(() => WORDS[rnd(WORDS.length)]);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [message, setMessage] = useState('Green = right spot · gold = wrong spot');
  const [hintText, setHintText] = useState<string | null>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const shakeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const enterGuardRef = useRef<{ guess: string; at: number }>({ guess: '', at: 0 });

  useEffect(() => { setTension(guesses.length===maxTries-1 ? 0.9 : 0); return () => setTension(0); }, [guesses.length, maxTries]);
  const won = guesses.length > 0 && guesses[guesses.length - 1] === target;
  const lost = !won && guesses.length >= maxTries;
  const over = won || lost;

  // Keyboard colours and the result overlay used to update in the same
  // commit as the guess, spoiling/covering the staggered tile flip.
  // Hold both until the flip (4*150ms stagger + 460ms) has played.
  const [keysShown, setKeysShown] = useState(0);
  const [overShown, setOverShown] = useState(false);
  useEffect(() => {
    if (guesses.length === 0) { setKeysShown(0); return; }
    const t = setTimeout(() => setKeysShown(guesses.length), 1060);
    return () => clearTimeout(t);
  }, [guesses.length]);
  useEffect(() => {
    if (!over) { setOverShown(false); return; }
    const t = setTimeout(() => setOverShown(true), won ? 1750 : 1150);
    return () => clearTimeout(t);
  }, [over, won]);

  const keyStates = useMemo(() => {
    const map: Record<string, LetterState> = {};
    const rank: Record<LetterState, number> = { miss: 1, near: 2, hit: 3 };
    guesses.slice(0, keysShown).forEach((g) => {
      const scored = scoreGuess(g, target);
      g.split('').forEach((ch, i) => {
        if (!map[ch] || rank[scored[i]] > rank[map[ch]]) map[ch] = scored[i];
      });
    });
    return map;
  }, [guesses, target, keysShown]);

  useEffect(() => {
    if (lvl.tier > 0 && tierSnap === 0 && guesses.length === 0 && current === '') newGame(diff, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const newGame = (d: WordDiff = diff, tier: number = lvl.tier) => {
    const w = pickWord(tier, target);
    setTierSnap(tier);
    knownHitRef.current = new Set();
    knownNearRef.current = new Set();
    setDiff(d);
    setTarget(w);
    setGuesses([]);
    setCurrent('');
    setHintText(null);
    setMessage('Green = right spot · gold = wrong spot');
  };

  const nextLevel = async () => {
    if (!won) return;
    const tier = await adv.nextTier();
    if (tier == null) return;
    playGameSound('word', 'tap');
    newGame(diff, tier);
  };
  const retry = () => { playGameSound('word', 'tap'); newGame(diff, tierSnap); };

  const doShake = () => {
    shakeAnimRef.current?.stop();
    shake.setValue(0);
    shakeAnimRef.current = Animated.sequence([
      Animated.timing(shake, { toValue: 9, duration: 55, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(shake, { toValue: -9, duration: 85, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 75, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(shake, { toValue: -3, duration: 65, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.spring(shake, { toValue: 0, stiffness: 320, damping: 15, useNativeDriver: true }),
    ]);
    shakeAnimRef.current.start();
  };

  const pressKey = (k: string) => {
    if (over) return;
    if (k === 'DEL') { playGameSound('word', 'tap'); return setCurrent((c) => c.slice(0, -1)); }
    if (k === 'ENTER') {
      if (current.length < 5) {
        setMessage('Type 5 letters first — any letters are accepted.');
        doShake();
        buzz('error');
        playGameSound('word', 'error');
        return;
      }
      if (guesses.includes(current)) {
        setMessage(`You already tried ${current}.`);
        doShake();
        buzz('error');
        playGameSound('word', 'error');
        return;
      }
      // Double-tap guard: a stale second ENTER submitted the same guess
      // twice, burning two tries and paying its XP twice.
      if (enterGuardRef.current.guess === current && Date.now() - enterGuardRef.current.at < 600) return;
      enterGuardRef.current = { guess: current, at: Date.now() };
      const next = [...guesses, current];
      setGuesses(next);
      setCurrent('');
      // XP for newly discovered letters only (re-guessing known letters pays 0).
      const scored = scoreGuess(current, target);
      let xp = 0;
      let newHit = false;
      scored.forEach((st, i) => {
        if (st === 'hit' && !knownHitRef.current.has(i)) { knownHitRef.current.add(i); xp += 3; newHit = true; }
        if (st === 'near' && !knownNearRef.current.has(current[i])) { knownNearRef.current.add(current[i]); xp += 1; }
      });
      if (xp > 0) lvl.award(xp);
      if (newHit) noteSolve();
      if (current === target) {
        setMessage('You found it! Tap Next Level to keep going.');
        buzz('success');
        // Stars over the all-green row, timed to the tile-flip reveal /
        // bounce; the win sound's celebrate confetti runs alongside.
        const rowY = Math.min(0.62, 0.27 + (next.length - 1) * 0.06);
        setTimeout(() => burst('stars', {
          x: 0.5, y: rowY, count: 28, power: 0.9,
          colors: ['#22C55E', '#FBBF24', '#FFF9E6', '#4ADE80'],
        }), 800);
        playGameSound('word', 'win');
        lvl.award(35 + tierSnap * 3 + (diff === 'Hard' ? 20 : diff === 'Normal' ? 10 : 0));
        saveBest('word', Math.max(100, WORD_BASE[diff] - next.length * 80 - (hintText ? 150 : 0)));
      } else if (next.length >= maxTries) {
        setMessage(`Out of tries. The word was ${target}. Tap Retry.`);
        buzz('error');
        playGameSound('word', 'error');
      } else {
        setMessage(`${maxTries - next.length} ${maxTries - next.length === 1 ? 'try' : 'tries'} left.`);
        buzz('light');
        playGameSound('word', newHit ? 'success' : 'move');
      }
      return;
    }
    if (current.length < 5) { playGameSound('word', 'tap'); setCurrent((c) => c + k); }
  };

  const keyH = compact ? 46 : 52;
  const tile = Math.max(
    25,
    // Reserve enough for pills + hint + 3 key rows + actions + gaps + a
    // bottom margin, so the action row never sits on the screen edge.
    Math.min(58, Math.floor((bw - 24) / 5), Math.floor((avail - (compact ? 404 : 448)) / maxTries)),
  );
  const tileBg = (s?: LetterState) => (s === 'hit' ? V.green : s === 'near' ? V.gold : s === 'miss' ? 'rgba(2,32,44,0.65)' : 'transparent');

  const nextDiff: WordDiff = diff === 'Easy' ? 'Normal' : diff === 'Normal' ? 'Hard' : 'Easy';
  return (
    <View style={[styles.root, { width: bw, gap: compact ? 7 : 10, paddingBottom: 16 }]}>
      <LevelBar gameId="word" />
      <Row>
        <Pill label="TRY" value={`${Math.min(guesses.length + (over ? 0 : 1), maxTries)}/${maxTries}`} />
        <Pill label="MODE" value={`${diff}·${maxTries}`} />
        <Pill label="HINT" value={hintText ?? '—'} />
      </Row>

      {/* No overflow clip here: the winning row bounces above the board and
          the current row shakes sideways; BoardTexture self-clips instead. */}
      <View style={{ gap: 6, position: 'relative', borderRadius: 16 }}>
        <BoardTexture radius={16} />
        {overShown && won ? <Overlay text={`Solved in ${guesses.length}! The word was ${target}`} tone="gold" /> : null}
        {overShown && lost ? <Overlay text={`The word was ${target}`} tone="red" /> : null}
        {Array.from({ length: maxTries }, (_, row) => {
          const guess = guesses[row];
          const isCurrent = row === guesses.length && !over;
          const scored = guess ? scoreGuess(guess, target) : null;
          const rowView = (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {Array.from({ length: 5 }, (_, i) => {
                const ch = guess ? guess[i] : isCurrent ? current[i] || '' : '';
                return (
                  <WordTile key={i} tile={tile} ch={ch} index={i}
                    state={scored ? scored[i] : undefined}
                    bounce={won && row === guesses.length - 1} />
                );
              })}
            </View>
          );
          return isCurrent ? (
            <Animated.View key={row} style={{ transform: [{ translateX: shake }] }}>{rowView}</Animated.View>
          ) : (
            <View key={row}>{rowView}</View>
          );
        })}
      </View>

      <Text style={styles.hint} numberOfLines={1}>{message}</Text>

      <View style={{ gap: 6, width: bw }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
            {r === 2 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Enter guess" onPress={() => pressKey('ENTER')} hitSlop={{ top: 3, bottom: 3 }}
                style={({ pressed }) => [styles.key, styles.keyWide, { height: keyH, backgroundColor: V.tealVivid }, pressed && { transform: [{ scale: 0.94 }] }]}>
                <Text style={[styles.keyText, { fontSize: 12 }]}>ENTER</Text>
              </Pressable>
            ) : null}
            {rowStr.split('').map((k, ki) => {
              const s = keyStates[k];
              return (
                <Pressable
                  key={k}
                  accessibilityRole="button" accessibilityLabel={`Letter ${k}`}
                  onPress={() => pressKey(k)} hitSlop={{ top: 3, bottom: 3 }}
                  style={({ pressed }) => [styles.key, { height: keyH, backgroundColor: s ? tileBg(s) : V.keyBg }, s === 'miss' && { opacity: 0.5 }, pressed && { transform: [{ scale: 0.92 }] }]}>
                  <Pop dep={`${k}-${s ?? 'x'}`} delay={ki * 10} scaleFrom={0.6}>
                    <Text style={[styles.keyText, s === 'near' && { color: C.ink }]}>{k}</Text>
                  </Pop>
                </Pressable>
              );
            })}
            {r === 2 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Delete letter" onPress={() => pressKey('DEL')} hitSlop={{ top: 3, bottom: 3 }}
                style={({ pressed }) => [styles.key, styles.keyWide, { height: keyH, backgroundColor: V.red }, pressed && { transform: [{ scale: 0.94 }] }]}>
                <Text style={[styles.keyText, { fontSize: 12 }]}>DEL</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      <View style={styles.actionRow}>
        {over ? (
          won ? (
            <>
              <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
              <ActionBtn label="New Game" onPress={() => { playGameSound('word', 'tap'); newGame(); }} />
            </>
          ) : (
            <>
              <ActionBtn label="Retry" tone="gold" wide onPress={retry} />
              <ActionBtn label="New Game" onPress={() => { playGameSound('word', 'tap'); newGame(); }} />
            </>
          )
        ) : (
          <>
        <ActionBtn label={`Mode ${diff}>${nextDiff}`} flex={1.55} fontSize={13} onPress={() => newGame(nextDiff)} />
        <ActionBtn
          flex={0.8} fontSize={13}
          label={tierSnap >= 8 ? 'No Hint' : 'Hint'}
          disabled={!!hintText || over || tierSnap >= 8}
          onPress={() => {
            // Higher tiers get a weaker hint: from tier 4 it only counts
            // distinct letters, from tier 8 there is no hint at all.
            if (tierSnap >= 4) {
              setHintText(`${new Set(target.split('')).size} letters`);
              setMessage(`Hint: the word has ${new Set(target.split('')).size} different letters.`);
            } else {
              const pinned = new Set<number>();
              guesses.forEach((g) => scoreGuess(g, target).forEach((st, i) => st === 'hit' && pinned.add(i)));
              const open = [0, 1, 2, 3, 4].filter((i) => !pinned.has(i));
              const i = open[rnd(open.length)];
              setHintText(`${i + 1}=${target[i]}`);
              setMessage(
                `Hint: letter ${i + 1} is ${target[i]}. The word has ${new Set(target.split('')).size} different letters.`,
              );
            }
            buzz('success');
            playGameSound('word', 'success');
          }}
        />
        <ActionBtn label="New Game" tone="gold" onPress={() => { playGameSound('word', 'tap'); newGame(); }} />
          </>
        )}
      </View>
      {splash}
    </View>
  );
}

/* ---------------- Hangman ---------------- */

const HANGMAN_WORDS: [string, string][] = [
  ['ELEPHANT', 'Animal'], ['GIRAFFE', 'Animal'], ['PENGUIN', 'Animal'], ['OCTOPUS', 'Animal'], ['DOLPHIN', 'Animal'],
  ['BUTTERFLY', 'Animal'], ['KANGAROO', 'Animal'], ['CHEETAH', 'Animal'], ['FLAMINGO', 'Animal'], ['HEDGEHOG', 'Animal'],
  ['BANANA', 'Food'], ['PIZZA', 'Food'], ['CHOCOLATE', 'Food'], ['PANCAKE', 'Food'], ['AVOCADO', 'Food'],
  ['STRAWBERRY', 'Food'], ['CUPCAKE', 'Food'], ['SPAGHETTI', 'Food'], ['WATERMELON', 'Food'], ['POPCORN', 'Food'],
  ['RAINBOW', 'Nature'], ['VOLCANO', 'Nature'], ['WATERFALL', 'Nature'], ['LIGHTNING', 'Nature'], ['SNOWFLAKE', 'Nature'],
  ['MOUNTAIN', 'Nature'], ['DESERT', 'Nature'], ['JUNGLE', 'Nature'], ['GLACIER', 'Nature'], ['TORNADO', 'Nature'],
  ['TREASURE', 'Adventure'], ['PIRATE', 'Adventure'], ['CASTLE', 'Adventure'], ['DRAGON', 'Adventure'], ['WIZARD', 'Adventure'],
  ['ROCKET', 'Space'], ['PLANET', 'Space'], ['ASTRONAUT', 'Space'], ['TELESCOPE', 'Space'], ['GALAXY', 'Space'],
  ['FOOTBALL', 'Sport'], ['TENNIS', 'Sport'], ['SWIMMING', 'Sport'], ['BASKETBALL', 'Sport'], ['GYMNASTICS', 'Sport'],
  ['GUITAR', 'Music'], ['PIANO', 'Music'], ['TRUMPET', 'Music'], ['VIOLIN', 'Music'], ['DRUMS', 'Music'],
  ['LIBRARY', 'Place'], ['MUSEUM', 'Place'], ['AIRPORT', 'Place'], ['HOSPITAL', 'Place'], ['BAKERY', 'Place'],
  ['BICYCLE', 'Thing'], ['UMBRELLA', 'Thing'], ['CAMERA', 'Thing'], ['KEYBOARD', 'Thing'], ['BACKPACK', 'Thing'],
  ['DIAMOND', 'Treasure'], ['EMERALD', 'Treasure'], ['SAPPHIRE', 'Treasure'], ['CRYSTAL', 'Treasure'], ['GOLDEN', 'Treasure'],
  ['ADVENTURE', 'Idea'], ['MYSTERY', 'Idea'], ['JOURNEY', 'Idea'], ['VICTORY', 'Idea'], ['HARMONY', 'Idea'],
];

type HangDiff = 'Easy' | 'Normal' | 'Hard';
const HANG_WRONG: Record<HangDiff, number> = { Easy: 8, Normal: 6, Hard: 4 };
const HANG_BASE: Record<HangDiff, number> = { Easy: 450, Normal: 600, Hard: 800 };

// Harder pool at higher tiers: longer words and rare letters.
function pickHangman(tier: number, exclude?: string): [string, string] {
  const rare = (w: string) => w.split('').some((ch) => 'JQXZVK'.includes(ch));
  const pool = HANGMAN_WORDS.filter(([w]) =>
    tier >= 6 ? w.length >= 8 || rare(w) : tier >= 3 ? w.length >= 7 : true,
  );
  let e = pool[rnd(pool.length)];
  if (e[0] === exclude) e = pool[(pool.indexOf(e) + 1) % pool.length];
  return e;
}

/** Parts map: the wooden guy has 6 parts (head, body, arms, legs) and is
    complete exactly on the final miss on every budget — Easy (8) used to
    complete him a miss early with the plain ceil mapping. */
function hangmanParts(wrong: number, maxWrong: number, lost: boolean): number {
  if (wrong <= 0) return 0;
  if (lost) return 6;
  return Math.min(5, Math.ceil((wrong / maxWrong) * 6));
}

/** The old classic wooden guy (no fox), dark teal/gold dress: jointed wood
    head/arms/legs, teal torso, gold buttons and joints. Parts appear in
    order 1 head, 2 body, 3 left arm, 4 right arm, 5 left leg, 6 right leg,
    each popping in at its joint. Drawn with Views in the 200x196 gallows
    box; limb rotation lives on inner views (EnterAnim owns its transform). */
function WoodenGuy({ stage, won, lost }: { stage: number; won: boolean; lost: boolean }) {
  const wood = '#D99A55', woodD = '#8A5A24', outline = '#5E3A12';
  const limb = { position: 'absolute' as const, width: 50, height: 14, borderRadius: 7,
    backgroundColor: wood, borderWidth: 2, borderColor: outline };
  const joint = { position: 'absolute' as const, width: 15, height: 15, borderRadius: 8,
    backgroundColor: V.gold, borderWidth: 2, borderColor: outline };
  const hand = { position: 'absolute' as const, width: 17, height: 17, borderRadius: 9,
    backgroundColor: wood, borderWidth: 2, borderColor: outline };
  const shoe = { position: 'absolute' as const, width: 23, height: 11, borderRadius: 5,
    backgroundColor: '#3B2410', borderWidth: 1.5, borderColor: V.gold };
  return (
    <>
      {stage >= 5 ? (
        <EnterAnim fromY={0} scaleFrom={0.2} style={{ position: 'absolute', left: 94, top: 128, width: 56, height: 50 }}>
          <View style={{ ...limb, left: 2, top: 16, transform: [{ rotate: '-36deg' }] }} />
          <View style={{ ...shoe, left: 0, bottom: 2 }} />
          <View style={{ ...joint, right: 4, top: 2 }} />
        </EnterAnim>
      ) : null}
      {stage >= 6 ? (
        <EnterAnim fromY={0} scaleFrom={0.2} style={{ position: 'absolute', left: 134, top: 128, width: 56, height: 50 }}>
          <View style={{ ...limb, left: 4, top: 16, transform: [{ rotate: '36deg' }] }} />
          <View style={{ ...shoe, right: 0, bottom: 2 }} />
          <View style={{ ...joint, left: 4, top: 2 }} />
        </EnterAnim>
      ) : null}
      {stage >= 2 ? (
        <EnterAnim fromY={-14} scaleFrom={0.35} style={{ position: 'absolute', left: 123, top: 68, width: 38, height: 58 }}>
          <View style={{ flex: 1, borderRadius: 14, backgroundColor: V.keyBg2, borderWidth: 2.5, borderColor: outline }}>
            <View style={{ position: 'absolute', left: 0, right: 0, top: 10, height: 3, backgroundColor: 'rgba(255,255,255,0.25)' }} />
            {[20, 32].map((top) => (
              <View key={top} style={{ position: 'absolute', left: 15, top, width: 7, height: 7, borderRadius: 4, backgroundColor: V.gold }} />
            ))}
            <View style={{ position: 'absolute', left: 0, right: 0, bottom: 8, height: 7, backgroundColor: woodD }} />
            <View style={{ position: 'absolute', left: 14, bottom: 8, width: 9, height: 7, backgroundColor: V.gold }} />
          </View>
        </EnterAnim>
      ) : null}
      {stage >= 3 ? (
        <EnterAnim fromY={0} scaleFrom={0.2} style={{ position: 'absolute', left: 94, top: 82, width: 56, height: 44 }}>
          <View style={{ ...limb, left: 2, top: 12, transform: [{ rotate: '34deg' }] }} />
          <View style={{ ...hand, left: 0, top: 26 }} />
          <View style={{ ...joint, right: 2, top: 4 }} />
        </EnterAnim>
      ) : null}
      {stage >= 4 ? (
        <EnterAnim fromY={0} scaleFrom={0.2} style={{ position: 'absolute', left: 134, top: 82, width: 56, height: 44 }}>
          <View style={{ ...limb, left: 4, top: 12, transform: [{ rotate: '-34deg' }] }} />
          <View style={{ ...hand, right: 0, top: 26 }} />
          <View style={{ ...joint, left: 2, top: 4 }} />
        </EnterAnim>
      ) : null}
      {stage >= 1 ? (
        <EnterAnim fromY={-8} scaleFrom={0.3} style={{ position: 'absolute', left: 119, top: 27, width: 46, height: 46 }}>
          <View style={{ position: 'absolute', left: -4, top: 18, width: 10, height: 12, borderRadius: 5, backgroundColor: wood, borderWidth: 2, borderColor: outline }} />
          <View style={{ position: 'absolute', right: -4, top: 18, width: 10, height: 12, borderRadius: 5, backgroundColor: wood, borderWidth: 2, borderColor: outline }} />
          <View style={{ flex: 1, borderRadius: 23, backgroundColor: wood, borderWidth: 2.5, borderColor: outline, overflow: 'hidden' }}>
            <View style={{ position: 'absolute', left: 4, right: 4, top: -8, height: 18, borderRadius: 9, backgroundColor: woodD }} />
            <View style={{ position: 'absolute', left: 11, top: 19, width: 6, height: 6, borderRadius: 3, backgroundColor: '#2A1A08' }} />
            <View style={{ position: 'absolute', right: 11, top: 19, width: 6, height: 6, borderRadius: 3, backgroundColor: '#2A1A08' }} />
            <View style={{ position: 'absolute', left: 20, top: 24, width: 6, height: 8, borderRadius: 3, backgroundColor: woodD }} />
            <View style={{
              position: 'absolute', left: 14, top: lost ? 36 : 31, width: 16, height: 9, borderRadius: 8,
              borderBottomWidth: lost ? 0 : 3, borderTopWidth: lost ? 3 : 0, borderColor: '#2A1A08',
            }} />
            {won ? <View style={{ position: 'absolute', left: 6, top: 27, width: 8, height: 6, borderRadius: 3, backgroundColor: 'rgba(244,114,182,0.65)' }} /> : null}
            {won ? <View style={{ position: 'absolute', right: 6, top: 27, width: 8, height: 6, borderRadius: 3, backgroundColor: 'rgba(244,114,182,0.65)' }} /> : null}
          </View>
        </EnterAnim>
      ) : null}
    </>
  );
}

export function HangmanGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('hangman');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [tierSnap, setTierSnap] = useState(0);
  const [diff, setDiff] = useState<HangDiff>('Normal');
  const maxWrong = HANG_WRONG[diff];
  const [entry, setEntry] = useState<[string, string]>(() => HANGMAN_WORDS[rnd(HANGMAN_WORDS.length)]);
  const [guessed, setGuessed] = useState<string[]>([]);
  // Synchronous mirrors: a double-tap reads stale `guessed` and used to add
  // the same wrong letter twice (two misses for one tap).
  const guessedRef = useRef<string[]>([]);
  const hintRef = useRef(false);
  const overRef = useRef(false);
  const [hintUsed, setHintUsed] = useState(false);
  const scoredRef = useRef(false);
  const streakRef = useRef(0); // consecutive correct letters, for the streak burst
  const word = entry[0];
  const wrong = guessed.filter((g) => !word.includes(g)).length;
  const won = word.split('').every((ch) => guessed.includes(ch));
  const lost = !won && wrong >= maxWrong; // a solved word can never also lose
  const over = won || lost;
  const stage = hangmanParts(wrong, maxWrong, lost);
  useEffect(() => { setTension(wrong===maxWrong-1 ? 0.9 : 0); return () => setTension(0); }, [wrong, maxWrong]);

  useEffect(() => {
    if ((won || lost) && !scoredRef.current) {
      scoredRef.current = true;
      if (won) {
        buzz('success');
        playGameSound('hangman', 'win');
        lvl.award(35 + tierSnap * 3 + (diff === 'Hard' ? 20 : diff === 'Normal' ? 10 : 0));
        saveBest('hangman', Math.max(100, HANG_BASE[diff] - wrong * 60 - (hintUsed ? 150 : 0)));
      } else { buzz('error'); playGameSound('hangman', 'error'); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won, lost]);

  useEffect(() => {
    if (lvl.tier > 0 && tierSnap === 0 && guessed.length === 0) newGame(diff, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const newGame = (d: HangDiff = diff, tier: number = lvl.tier) => {
    const e = pickHangman(tier, word);
    setTierSnap(tier);
    setDiff(d);
    setEntry(e);
    guessedRef.current = [];
    hintRef.current = false;
    overRef.current = false;
    setGuessed([]);
    setHintUsed(false);
    scoredRef.current = false;
    streakRef.current = 0;
  };

  const nextLevel = async () => {
    if (!won) return;
    const tier = await adv.nextTier();
    if (tier == null) return;
    playGameSound('hangman', 'tap');
    newGame(diff, tier);
  };
  const retry = () => { playGameSound('hangman', 'tap'); newGame(diff, tierSnap); };

  const useHint = () => {
    if (over || overRef.current || hintUsed || hintRef.current || tierSnap >= 7) return; // no hint at high tiers
    const hidden = [...new Set(word.split(''))].filter((ch) => !guessedRef.current.includes(ch));
    if (!hidden.length) return;
    hintRef.current = true;
    setHintUsed(true);
    const next = [...guessedRef.current, hidden[rnd(hidden.length)]];
    guessedRef.current = next;
    if (word.split('').every((ch) => next.includes(ch))) overRef.current = true;
    setGuessed(next);
    buzz('success');
    playGameSound('hangman', 'success');
  };

  const guess = (k: string) => {
    if (over || overRef.current || guessedRef.current.includes(k)) return;
    const next = [...guessedRef.current, k];
    guessedRef.current = next;
    const nextWrong = next.filter((g) => !word.includes(g)).length;
    if (nextWrong >= maxWrong || word.split('').every((ch) => next.includes(ch))) overRef.current = true;
    setGuessed(next);
    if (word.includes(k)) {
      buzz('light');
      streakRef.current += 1;
      // 3+ correct in a row: stars over the blanks, before the success
      // sound so it replaces the central sparkle. The solving letter is
      // left to the win sound's celebrate.
      const completes = word.split('').every((ch) => ch === k || guessed.includes(ch));
      if (streakRef.current >= 3 && !completes)
        burst('stars', { x: 0.5, y: 0.54, count: 20, power: 0.8 });
      playGameSound('hangman', 'success');
      noteSolve();
      lvl.award(3); // each letter can only be guessed once: no farming
    } else {
      streakRef.current = 0;
      buzz('error');
      playGameSound('hangman', 'error');
    }
  };

  const wood = '#B7793B'; // gallows timber (was pale cream, read as plastic)
  const sway = useRef(new Animated.Value(0)).current;
  const prevWrongRef = useRef(0);
  useEffect(() => {
    // Sway on every miss, even when the parts map holds the same stage
    // (Easy holds stage 3 across misses 3-4).
    if (wrong <= prevWrongRef.current) { prevWrongRef.current = wrong; return; }
    prevWrongRef.current = wrong;
    sway.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(sway, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(sway, { toValue: 0, stiffness: 90, damping: 7, mass: 1.1, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [wrong, sway]);
  const keyH = compact ? 46 : 52;
  // Gallows is drawn at 200x196 and scaled to whatever height is left after
  // pills + blanks + hint + keyboard + actions, so it never pushes keys off.
  // Cap raised 196 -> 240 so the scene actually fills its area on tall
  // phones instead of floating small in the middle of it.
  const gallowsH = Math.max(88, Math.min(240, avail - (compact ? 408 : 438))); // LevelBar reserve, keys trimmed
  const gScale = gallowsH / 196;
  const nextDiff: HangDiff = diff === 'Easy' ? 'Normal' : diff === 'Normal' ? 'Hard' : 'Easy';

  return (
    <View style={[styles.root, { width: bw, gap: compact ? 7 : 10 }]}>
      <LevelBar gameId="hangman" />
      <Row>
        <Pill label="CATEGORY" value={entry[1]} />
        <Pill label="WRONG" value={`${wrong}/${maxWrong}`} />
        <Pill label="MODE" value={`${diff}·${maxWrong}`} />
      </Row>

      {/* Gallows + figure, drawn with Views, scaled to fit the screen.
          No overflow clip: the result banner is wider than this container
          and must spill out; BoardTexture self-clips to its radius. */}
      <View style={{ width: 200 * gScale, height: gallowsH, position: 'relative', borderRadius: 16, alignSelf: 'center' }}>
        <BoardTexture radius={16} />
        {won ? <Overlay text={`You saved him! The word was ${word}`} tone="gold" /> : null}
        {lost ? <Overlay text={`Out of chances. The word was ${word}`} tone="red" /> : null}
      <View style={{ width: 200, height: 196, position: 'absolute', left: -100 * (1 - gScale), top: -98 * (1 - gScale), transform: [{ scale: gScale }] }}>
        <View style={{ position: 'absolute', left: 20, bottom: 0, width: 130, height: 7, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, bottom: 0, width: 7, height: 188, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, top: 0, width: 112, height: 7, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, top: 26, width: 44, height: 6, borderRadius: 3, backgroundColor: wood, transform: [{ rotate: '-38deg' }] }} />
        <View style={{ position: 'absolute', left: 140, top: 0, width: 4, height: 30, backgroundColor: C.muted }} />
        <Animated.View style={{
          position: 'absolute', left: 0, top: 0, width: 200, height: 196,
          transformOrigin: '142px 28px',
          transform: [{ rotate: sway.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '3.2deg'] }) }],
        }}>
        <WoodenGuy stage={stage} won={won} lost={lost} />
        </Animated.View>
      </View>
      </View>

      {/* Word blanks */}
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', justifyContent: 'center', maxWidth: bw }}>
        {word.split('').map((ch, i) => {
          const show = guessed.includes(ch) || lost;
          const missed = lost && !guessed.includes(ch);
          return (
            <View key={i} style={{ width: Math.min(30,Math.floor((bw-10)/word.length)-5), alignItems: 'center' }}>
              <View style={{ height: 36, justifyContent: 'center' }}>
                {show ? (
                  <Pop dep={`${word}-${i}-${ch}`} delay={i * 70} flip>
                    <Text style={{ fontFamily: FONT2, fontSize: 26, color: missed ? '#FB7185' : '#FFFFFF' }}>{ch}</Text>
                  </Pop>
                ) : null}
              </View>
              <View style={{ width: Math.min(28,Math.floor((bw-10)/word.length)-7), height: 4, borderRadius: 2, backgroundColor: show ? V.cyanBright : V.gold }} />
            </View>
          );
        })}
      </View>

      <Text style={styles.hint} numberOfLines={1}>
        {won ? 'You saved him! Tap Next Level to keep going' : lost ? 'Out of chances — tap Retry for another word' : `Guess a letter — ${maxWrong - wrong} wrong ${maxWrong - wrong === 1 ? 'guess' : 'guesses'} left`}
      </Text>

      <View style={{ gap: 6, width: bw }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
            {rowStr.split('').map((k) => {
              const used = guessed.includes(k);
              const good = used && word.includes(k);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="button" accessibilityLabel={`Letter ${k}`}
                  disabled={used || over}
                  onPress={() => guess(k)} hitSlop={{ top: 3, bottom: 3 }}
                  style={({ pressed }) => [styles.key, { height: keyH, backgroundColor: good ? V.green : used ? 'rgba(244,63,94,0.6)' : V.keyBg }, used && { opacity: 0.7 }, pressed && { transform: [{ scale: 0.92 }] }]}>
                  <Pop dep={`${k}-${used ? (good ? 'g' : 'b') : 'x'}`} scaleFrom={0.6}>
                    <Text style={styles.keyText}>{k}</Text>
                  </Pop>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.actionRow}>
        {won ? (
          <>
            <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('hangman', 'tap'); newGame(); }} />
          </>
        ) : lost ? (
          <>
            <ActionBtn label="Retry" tone="gold" wide onPress={retry} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('hangman', 'tap'); newGame(); }} />
          </>
        ) : (
          <>
            <ActionBtn label={`Mode ${diff}>${nextDiff}`} flex={1.55} fontSize={13} onPress={() => newGame(nextDiff)} />
            <ActionBtn label={tierSnap >= 7 ? 'No Hint' : 'Hint'} flex={0.8} fontSize={13} disabled={hintUsed || tierSnap >= 7} onPress={useHint} />
            <ActionBtn label="New Game" tone="gold" onPress={() => { playGameSound('hangman', 'tap'); newGame(); }} />
          </>
        )}
      </View>
      {splash}
    </View>
  );
}

/* ---------------- Shared styles ---------------- */

const styles = StyleSheet.create({
  root: {
    flex: 1, alignSelf: 'center', alignItems: 'center', justifyContent: 'center',
    gap: 10, paddingVertical: 4, position: 'relative',
  },
  hint: { fontFamily: FONT, color: '#CFFAFE', fontSize: 13, textAlign: 'center', paddingHorizontal: 8 },
  chipRow: { flexDirection: 'row', gap: 6, justifyContent: 'center', width: '100%' },
  chip: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#155E75',
    borderWidth: 1.5,
    borderColor: 'rgba(34,211,238,0.45)',
    borderRadius: 999,
    paddingHorizontal: 4,
    ...shadow,
  },
  chipOn: { backgroundColor: '#FBBF24', borderColor: '#FDE68A' },
  chipText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 13 },
  actionRow: { flexDirection: 'row', gap: 8, width: '100%' },
  actionBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    paddingHorizontal: 4,
    ...shadow,
  },
  actionBtnText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 14 },
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12,
  },
  sudokuBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#0B3B4A',
    borderWidth: 3,
    borderColor: '#FBBF24',
    borderRadius: 12,
    overflow: 'hidden',
    ...shadow,
  },
  // Inset 4px each side so the 10 keys (incl. DEL) sit inside the board's
  // width with a clear margin instead of touching the screen edges.
  padRow: { flexDirection: 'row', gap: 4, width: '100%', justifyContent: 'center', paddingHorizontal: 4 },
  padKey: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    paddingHorizontal: 1,
    height: 56,
    backgroundColor: '#0E7490',
    borderWidth: 1.5,
    borderColor: 'rgba(34,211,238,0.55)',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  padKeyText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 20 },
  padKeySub: { fontFamily: FONT, color: '#A5F3FC', fontSize: 9 },
  mineBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // Never stretch rows/cells to fill leftover height: square cells only.
    alignContent: 'flex-start',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    alignSelf: 'center',
    backgroundColor: '#0B3B4A',
    borderWidth: 3,
    borderColor: '#FBBF24',
    borderRadius: 12,
    overflow: 'hidden',
    ...shadow,
  },
  cardFace: {
    backgroundColor: '#FFFFFF',
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: 'rgba(8,50,58,0.35)',
    paddingLeft: 4,
    paddingTop: 2,
    ...shadow,
  },
  cardBack: {
    backgroundColor: '#7C3AED',
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#FBBF24',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  cardSel: { borderColor: '#FBBF24', borderWidth: 3, backgroundColor: '#FEF3C7' },
  cardRank: { fontFamily: FONT2, lineHeight: 20 },
  cardSlot: {
    borderRadius: 7,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(34,211,238,0.55)',
    backgroundColor: 'rgba(21,94,117,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotText: { fontFamily: FONT2, color: '#A5F3FC', fontSize: 18 },
  key: {
    flex: 1,
    height: 52,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(34,211,238,0.4)',
    ...shadow,
  },
  keyWide: { flex: 1.6 },
  keyText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 16 },
});
