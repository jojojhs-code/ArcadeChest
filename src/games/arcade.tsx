import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT, FONT2, GRAD, gloss, shadow } from '../theme';
import { Banner, Btn, Row, loadBest, playGameSound, rnd, saveBest, shuffle } from '../ui';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { Mark, TriMark, type MarkKind } from '../icons';
import { BoardTexture, GlassShine, burst, celebrate } from '../fx';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * Bright local palette (approved bright renders): white/cream boards with
 * teal+gold trim, vivid glossy pieces. `cream` stays a pale surface/burst
 * tint; `ink` is the dark-teal text colour on light surfaces.
 */
const V = {
  board: '#FFFFFF', boardEdge: '#12B5A5', cell: '#FFF8E8',
  empty: 'rgba(255,214,170,0.55)', cream: '#FFF7E0', ink: '#0B4A57',
  cyan: '#0EA5C6', teal: '#00A99A', green: '#16B364', gold: '#FFC93C',
  orange: '#FF8A3D', pink: '#FF5C8A', red: '#FF5A45', purple: '#8B5CF6',
  blue: '#2E9BFF', muted: '#4E7A85',
};
const P1 = V.red;    // Player 1 / X: coral, per bright renders
const P2 = V.teal;   // Player 2 / O: teal, per bright renders

/**
 * Proof seed (web screenshot harness only): ?proof=1 starts each game in a
 * real, playable mid-game state matching its bright render, instead of the
 * old ghost/preview overlays. Native builds can never set it, and every
 * seeded game skips persistence writes so a proof run cannot pollute a
 * player's saved board/tally/best.
 */
const PROOF = Platform.OS === 'web' && (() => {
  const loc = (globalThis as any).location;
  return /(?:^|[?&#])proof=1(?:&|#|$)/.test(`${loc?.search ?? ''}${loc?.hash ?? ''}`);
})();

/** Glossy dimensional sprites (PIL, assets/sprites/arcade): tile bases per
 *  colour family, X/O, discs, cream hole, snake head/body, apple, gem.
 *  Numbers/text stay dynamic on top of the tile bases. */
const SPR = {
  tileCream: require('../../assets/sprites/arcade/tile-cream.png'),
  tileOrange: require('../../assets/sprites/arcade/tile-orange.png'),
  tileRed: require('../../assets/sprites/arcade/tile-red.png'),
  tileTeal: require('../../assets/sprites/arcade/tile-teal.png'),
  tilePurple: require('../../assets/sprites/arcade/tile-purple.png'),
  tileYellow: require('../../assets/sprites/arcade/tile-yellow.png'),
  tileBlue: require('../../assets/sprites/arcade/tile-blue.png'),
  tileGold: require('../../assets/sprites/arcade/tile-gold.png'),
  tttX: require('../../assets/sprites/arcade/ttt-x.png'),
  tttO: require('../../assets/sprites/arcade/ttt-o.png'),
  discYellow: require('../../assets/sprites/arcade/disc-yellow.png'),
  discRed: require('../../assets/sprites/arcade/disc-red.png'),
  holeCream: require('../../assets/sprites/arcade/hole-cream.png'),
  snakeHead: require('../../assets/sprites/gen-arcade/snake-head-green.png'),
  snakeBody: require('../../assets/sprites/gen-arcade/snake-body-green.png'),
  apple: require('../../assets/sprites/arcade/apple.png'),
  gem: require('../../assets/sprites/arcade/gem.png'),
};

/**
 * Height-aware board budget. `reserve` is everything that is NOT board:
 * app header + body padding (~128) plus this game's pills/chips/pad/buttons.
 * Width is capped by the app shell (maxWidth 480, 16px padding each side)
 * and by `cap` so tablets get a big-but-not-absurd board. On a 320pt phone
 * the width term wins (288); on a short phone the height term wins, so the
 * whole game fits one screen with no scrolling.
 */
function useAvail(reserve: number, cap = 432) {
  const { width, height } = useWindowDimensions();
  const w = Math.max(216, Math.min(cap, Math.min(width, 480) - 32));
  const h = Math.max(216, height - reserve);
  return { w, h, width, height, compact: height < 700, square: Math.min(w, h) };
}

type Dir = 'up' | 'down' | 'left' | 'right';
const DELTA: Record<Dir, { x: number; y: number }> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

function useBest(key: string, proofBest = 0): [number, (v: number) => void] {
  const [best, setBest] = useState(PROOF ? proofBest : 0);
  const knownRef = useRef(PROOF ? proofBest : 0);
  useEffect(() => {
    if (PROOF) return; // proof: never load (seed above) or save a best
    let alive = true;
    knownRef.current = 0;
    setBest(0);
    loadBest(key).then((v) => { if (alive) { knownRef.current = Math.max(knownRef.current, v); setBest(knownRef.current); } });
    return () => { alive = false; };
  }, [key]);
  const update = useCallback((v: number) => {
    // Only persist when actually beating the known best: avoids an
    // AsyncStorage read-modify-write race on every point scored.
    if (v <= knownRef.current) return;
    knownRef.current = v;
    setBest(v);
    if (!PROOF) saveBest(key, v);
  }, [key]);
  return [best, update];
}

/** State persisted to AsyncStorage (difficulty choices, tallies). */
function useStoredState<T,>(key: string, initial: T, validate?: (v: unknown) => boolean, proofValue?: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  // Proof seed: start from proofValue and neither load nor save, so the
  // screenshot state is exact and stored progress is untouched.
  const seeded = PROOF;
  const [value, setValue] = useState<T>(PROOF && proofValue !== undefined ? proofValue : initial);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);
  useEffect(() => {
    if (seeded) return;
    let alive = true;
    AsyncStorage.getItem(key)
      .then((v) => { if (alive && v != null && !dirty.current) { try { const parsed: unknown = JSON.parse(v); if (!validate || validate(parsed)) setValue(parsed as T); } catch {} } })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [key, seeded]);
  useEffect(() => {
    if (loaded && !seeded) AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
  }, [key, value, loaded, seeded]);
  const set = useCallback<React.Dispatch<React.SetStateAction<T>>>((v) => { dirty.current = true; setValue(v); }, []);
  return [value, set];
}

/** A stored tally may be missing/corrupt fields — never let NaN in. */
type Tally = { w: number; d: number; l: number };
const oneOf = (...vals: string[]) => (v: unknown) => typeof v === 'string' && vals.includes(v);
const saneTally = (t: Partial<Tally> | null | undefined): Tally => ({
  w: Math.max(0, Math.floor(t?.w ?? 0)) || 0,
  d: Math.max(0, Math.floor(t?.d ?? 0)) || 0,
  l: Math.max(0, Math.floor(t?.l ?? 0)) || 0,
});
type DuoTally = { p1: number; p2: number; d: number };
const saneDuo = (t: Partial<DuoTally> | null | undefined): DuoTally => ({
  p1: Math.max(0, Math.floor(t?.p1 ?? 0)) || 0,
  p2: Math.max(0, Math.floor(t?.p2 ?? 0)) || 0,
  d: Math.max(0, Math.floor(t?.d ?? 0)) || 0,
});

/**
 * Swipe recogniser: fires per 12pt of travel, on the move itself — never
 * waiting for touch-end — so steering feels instant (one long drag can chain
 * turns), and reports clean taps separately so tap-to-steer never fights
 * the swipe path. Claims the gesture so the page ScrollView cannot steal
 * a steer mid-drag.
 */
function useSwipe(onSwipe: (d: Dir) => void, onTap?: (x: number, y: number) => void) {
  const cb = useRef(onSwipe);
  cb.current = onSwipe;
  const tapCb = useRef(onTap);
  tapCb.current = onTap;
  const handled = useRef(false);
  const grantAt = useRef(0);
  const touchId = useRef<number | string | null>(null);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e, g) => { handled.current = false; grantAt.current = Date.now(); touchId.current = e.nativeEvent.identifier; (g as any)._lx = g.dx; (g as any)._ly = g.dy; },
      onPanResponderMove: (e, g) => {
        if (e.nativeEvent.identifier !== touchId.current) return; // second finger must not steer
        const lx = (g as any)._lx ?? 0, ly = (g as any)._ly ?? 0;
        const dx = g.dx - lx, dy = g.dy - ly, ax = Math.abs(dx), ay = Math.abs(dy);
        if (Math.max(ax, ay) < 12) return;
        (g as any)._lx = g.dx; (g as any)._ly = g.dy; handled.current = true;
        cb.current(ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      },
      onPanResponderRelease: (e, g) => {
        if (e.nativeEvent.identifier !== touchId.current) return;
        touchId.current = null;
        if (handled.current) return;
        const ax = Math.abs(g.dx), ay = Math.abs(g.dy);
        if (Math.max(ax, ay) >= 12) {
          handled.current = true;
          cb.current(ax > ay ? (g.dx > 0 ? 'right' : 'left') : g.dy > 0 ? 'down' : 'up');
        } else if (tapCb.current && Date.now() - grantAt.current < 350) {
          tapCb.current(e.nativeEvent.locationX, e.nativeEvent.locationY);
        }
      },
      onPanResponderTerminate: () => { handled.current = true; touchId.current = null; },
    }),
  ).current;
  return responder.panHandlers;
}

/** Gradient depth + top light laid inside a board; parent radius clips it. */
function BoardSheen({ radius = 24 }: { radius?: number }) {
  return (
    <>
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)', 'rgba(185,126,16,0.10)']}
        locations={[0, 0.42, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.8, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: 3, height: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.85)' }} />
    </>
  );
}

/** Small round-ish pressable with a spring squash, used for arrows. */
function PadButton({ dir, label, onPress, size = 52 }: { dir: Dir; label: string; onPress: () => void; size?: number }) {
  const s = useRef(new Animated.Value(1)).current;
  const spring = (to: number) =>
    Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 45, bounciness: 8 }).start();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label}
      onPress={onPress} // game handler plays its own per-game sound; no generic buzz on top
      onPressIn={() => spring(0.86)}
      onPressOut={() => spring(1)}
      hitSlop={4}
    >
      <Animated.View style={[styles.padBtn, { width: size, height: size * 0.72, transform: [{ scale: s }] }]}>
        <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#EFFBF7', '#D9F2EA']} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View pointerEvents="none" style={gloss} />
        <TriMark dir={dir} size={size * 0.34} color="#0B8C96" />
      </Animated.View>
    </Pressable>
  );
}

function ArrowPad({ onDir }: { onDir: (d: Dir) => void }) {
  const { height } = useWindowDimensions();
  const size = height < 700 ? 40 : 46;
  return (
    <View style={styles.padRow}>
      <PadButton dir="left" label="Move left" size={size} onPress={() => onDir('left')} />
      <PadButton dir="up" label="Move up" size={size} onPress={() => onDir('up')} />
      <PadButton dir="down" label="Move down" size={size} onPress={() => onDir('down')} />
      <PadButton dir="right" label="Move right" size={size} onPress={() => onDir('right')} />
    </View>
  );
}

type Mode = 'solo' | 'duo';

/** Tiny segmented control for the single compact row above each board.
 *  Mode/difficulty labels carry no ad placement, so these do not need the
 *  shared Btn (Hint/Undo/New below still use it, keeping their ads). */
function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string; a11y?: string }[];
  value: T; onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      <LinearGradient pointerEvents="none" colors={GRAD.teal} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="button" accessibilityLabel={o.a11y ?? o.label}
            accessibilityState={{ selected: active }} hitSlop={4} onPress={() => onChange(o.value)}>
            <View style={[styles.segment, active && styles.segmentActive]}>
              {active ? (
                <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
              ) : null}
              <Text numberOfLines={1} style={[styles.miniChipText, active && { color: V.ink }]}>{o.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** All of a game's stats in one quiet white pill (was a row of big pills). */
function StatStrip({ items }: { items: { label: string; value: string | number }[] }) {
  return (
    <View style={styles.statStrip}>
      <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FFF6E4']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      {items.map((it, i) => (
        <React.Fragment key={it.label}>
          {i > 0 ? <View style={styles.statDot} /> : null}
          <Text numberOfLines={1} style={styles.statLabel}>{it.label}</Text>
          <Text numberOfLines={1} style={styles.statValue}>{it.value}</Text>
        </React.Fragment>
      ))}
    </View>
  );
}

/** Chunky versus score pill (bright TTT/Connect4 renders): glossy colour
 *  slab with a badge (X / O / disc) and the round score. */
function DuoPill({ badge, value, colors, dark, large }: {
  badge: React.ReactNode; value: string | number; colors: [string, string, string]; dark?: boolean; large?: boolean;
}) {
  return (
    <View style={[styles.duoPill, large && styles.duoPillLarge, { borderBottomColor: dark ? '#B97E10' : 'rgba(11,74,87,0.45)' }]}>
      <LinearGradient pointerEvents="none" colors={colors} locations={[0, 0.5, 1]}
        start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      {badge}
      <Text style={[styles.duoPillValue, large && styles.duoPillValueLarge, dark && { color: V.ink }]}>{value}</Text>
    </View>
  );
}

/** Whose-turn bar: coloured dot + text, impossible to miss between turns. */
function TurnBar({ color, text }: { color: string; text: string }) {
  const a = useRef(new Animated.Value(1)).current;
  const firstBar = useRef(true);
  useEffect(() => {
    if (firstBar.current) { firstBar.current = false; return; }
    // Grow-then-settle from the current scale: no setValue teleport.
    Animated.sequence([
      Animated.timing(a, { toValue: 1.035, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 10 }),
    ]).start();
  }, [text, a]);
  return (
    <Animated.View style={[styles.turnBar, { borderColor: color, transform: [{ scale: a }] }]}>
      <LinearGradient pointerEvents="none" colors={GRAD.deep} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      <View style={[styles.turnDot, { backgroundColor: color }]} />
      <Text style={styles.turnText}>{text}</Text>
    </Animated.View>
  );
}

const fmtTime = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

/** Pops its children in with a spring whenever `popKey` changes. */
function Pop({ popKey, children }: { popKey: string | number; children: React.ReactNode }) {
  const s = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    s.setValue(0); // mount/key-change only: children are new, nothing to jump from
    Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 13 }).start();
  }, [popKey, s]);
  return (
    <Animated.View style={{
      opacity: s.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 1, 1] }),
      transform: [
        { scale: s.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) },
        { rotate: s.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '0deg'] }) },
      ],
    }}>{children}</Animated.View>
  );
}

/** Banner floating over the board's bottom edge — saves a layout row. */
function OverlayBanner({ text, tone }: { text: string; tone?: 'gold' | 'red' | 'teal' }) {
  return (
    <View pointerEvents="none" style={styles.overlay}>
      <Banner key={text} text={text} tone={tone} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Snake — fixed-timestep sim, rAF-interpolated render (no jump/flash) */
/* ------------------------------------------------------------------ */

const S_COLS = 12;
const S_ROWS = 16;
type Pt = { x: number; y: number };

function snakeFood(snake: Pt[]): Pt {
  const taken = new Set(snake.map((s) => s.y * S_COLS + s.x));
  const empty: Pt[] = [];
  for (let y = 0; y < S_ROWS; y++) for (let x = 0; x < S_COLS; x++) if (!taken.has(y * S_COLS + x)) empty.push({ x, y });
  return empty.length ? empty[rnd(empty.length)] : { x: -1, y: -1 };
}
const freshSnake = (): Pt[] => [{ x: 7, y: 8 }, { x: 6, y: 8 }, { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }];
/** Proof seed: longer S-curve snake (render 03), head facing right toward
 *  the apple/gem. A real sim state — swipe from ready and it plays. */
const PROOF_SNAKE: Pt[] = [
  { x: 9, y: 5 }, { x: 8, y: 5 }, { x: 8, y: 6 }, { x: 8, y: 7 }, { x: 7, y: 7 },
  { x: 6, y: 7 }, { x: 5, y: 7 }, { x: 5, y: 8 }, { x: 5, y: 9 }, { x: 4, y: 9 },
  { x: 3, y: 9 }, { x: 2, y: 9 }, { x: 2, y: 10 }, { x: 2, y: 11 }, { x: 3, y: 11 },
  { x: 4, y: 11 }, { x: 5, y: 11 },
];
const startSnake = (): Pt[] => (PROOF ? PROOF_SNAKE.map((pt) => ({ ...pt })) : freshSnake());

type SnakeDiff = 'chill' | 'classic' | 'turbo';
const SNAKE_SPEED: Record<SnakeDiff, { base: number; floor: number }> = {
  chill: { base: 215, floor: 120 },
  classic: { base: 165, floor: 80 },
  turbo: { base: 122, floor: 62 },
};
// Level tier (0..9) shaves a few ms per tier: slowly faster as you level,
// on top of the within-run speed-up from eating.
const snakeStepMs = (diff: SnakeDiff, score: number, tier = 0) =>
  Math.max(SNAKE_SPEED[diff].floor - tier * 2,
    SNAKE_SPEED[diff].base - tier * 3 - Math.floor(score / 10) * 6);

// snake-logic:start
/**
 * Pure steering/interpolation logic (extracted & unit-tested by
 * tools/test_snake_logic.js — keep this block free of RN imports).
 *
 * queueSnakeDir: buffer up to 3 turns, each legal against the previous
 * buffered turn (or current heading). Same/opposite directions and spam
 * past the buffer are dropped, so a fast double-swipe around a corner
 * registers instantly but can never queue a delayed 180-degree death.
 */
export function queueSnakeDir(queue: Dir[], current: Dir, d: Dir): Dir[] {
  const last = queue.length ? queue[queue.length - 1] : current;
  if (d === last || d === OPPOSITE[last] || queue.length >= 3) return queue;
  return [...queue, d];
}

/** Dominant-axis swipe direction once travel passes `threshold` pt. */
export function swipeDir(dx: number, dy: number, threshold: number): Dir | null {
  const ax = Math.abs(dx); const ay = Math.abs(dy);
  if (Math.max(ax, ay) < threshold) return null;
  return ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/**
 * Render positions between the previous and current sim cells.
 * Segment i lerps prev[i] -> curr[i] (follow-the-leader path, corners
 * cut slightly). A just-grown tail segment lerps out of the old tail
 * cell instead of popping in. alpha is clamped; positions are monotonic
 * in alpha, so a segment can never jump backwards between frames.
 */
/** One sim step on cells: wall/self collision (tail cell is free unless
 *  eating, since it vacates), growth only on food. Pure + unit-tested. */
export function snakeStepCells(
  snake: Pt[], dir: Dir, food: Pt, cols: number, rows: number,
): { snake: Pt[]; eats: boolean; dead: boolean } {
  const d = dir === 'up' ? { x: 0, y: -1 } : dir === 'down' ? { x: 0, y: 1 }
    : dir === 'left' ? { x: -1, y: 0 } : { x: 1, y: 0 };
  const nh = { x: snake[0].x + d.x, y: snake[0].y + d.y };
  const eats = nh.x === food.x && nh.y === food.y;
  const body = eats ? snake : snake.slice(0, -1);
  const dead = nh.x < 0 || nh.y < 0 || nh.x >= cols || nh.y >= rows
    || body.some((seg) => seg.x === nh.x && seg.y === nh.y);
  return { snake: dead ? snake : [nh, ...body], eats, dead };
}

export function interpSnakePts(prev: Pt[], curr: Pt[], alpha: number): Pt[] {
  const a = Math.max(0, Math.min(1, alpha));
  return curr.map((c, i) => {
    const p = prev[Math.min(i, prev.length - 1)] ?? c;
    return { x: p.x + (c.x - p.x) * a, y: p.y + (c.y - p.y) * a };
  });
}
// snake-logic:end

/**
 * Rendered size of segment i of `count`. The sim grid stays 12x16, but the
 * body is drawn over one cell (head ~2.2 wide, trunk ~1.18 thick,
 * tapering to a point) so overlapping segments read as one dimensional
 * snake —
 * the hero of the bright render — instead of tiny separated dots. Centres
 * still sit exactly on sim cells, so steering/collision reading is unchanged.
 */
/**
 * Capsule dims per segment: body pieces are elongated ALONG the heading
 * (w ~1.46 cells, h ~1.18 cells) and rotated to face the next segment, so
 * neighbours overlap into one smooth tube. Round discs, however shaded,
 * scalloped into a caterpillar. Head stays a round cute hero ~2.3 cells.
 */
function snakeSegDims(i: number, count: number, cell: number): { w: number; h: number } {
  // OLD classic style (Jad): distinct rounded-square segments on the grid,
  // bright theme. Head a touch bigger; body uniform, last two taper a
  // little so the tail reads. Small gaps between segments = classic feel.
  if (i === 0) { const d = cell * 1.22; return { w: d, h: d }; }
  let f = 0.94;
  if (i === count - 1) f = 0.74; else if (i === count - 2) f = 0.86;
  const d = cell * f; return { w: d, h: d };
}

/** Tiny quiet arrow row above the big pills (2048/Snake only): swipe is
 *  the primary input, arrows are a small fallback, not the hero controls. */
function QuietArrows({ onDir }: { onDir: (d: Dir) => void }) {
  return (
    <View style={[styles.padRow, { opacity: 0.72, marginTop: 1 }]}>
      <PadButton dir="left" label="Move left" size={36} onPress={() => onDir('left')} />
      <PadButton dir="up" label="Move up" size={36} onPress={() => onDir('up')} />
      <PadButton dir="down" label="Move down" size={36} onPress={() => onDir('down')} />
      <PadButton dir="right" label="Move right" size={36} onPress={() => onDir('right')} />
    </View>
  );
}

/** Grass + flower strip hugging the Snake board's bottom edge (render 03:
 *  the board sits in a meadow). Static, pointer-transparent, overlaps the
 *  frame by a few points so it feels planted, not pasted below. */
function GrassStrip({ width }: { width: number }) {
  const blades = Array.from({ length: 30 }, (_v, i) => i);
  const flowers: [number, string][] = [[0.06, '#FFFFFF'], [0.2, '#FF9EC4'], [0.38, '#FFD34D'], [0.57, '#FFFFFF'], [0.74, '#FF9EC4'], [0.9, '#FFFFFF']];
  return (
    <View pointerEvents="none" style={{ width: width + 10, height: 34, marginTop: -15, zIndex: 2 }}>
      <LinearGradient pointerEvents="none" colors={['#5ED46E', '#22B84E', '#0E8A3C']}
        locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 22, borderRadius: 14 }} />
      {blades.map((i) => (
        <View key={i} style={{
          position: 'absolute', bottom: 14, left: `${(i / 29) * 97 + 1}%`,
          width: 5, height: 13 + ((i * 7) % 11), borderRadius: 999,
          backgroundColor: i % 3 === 0 ? '#35C759' : i % 3 === 1 ? '#1CAF48' : '#6ED67A',
          transform: [{ rotate: `${((i * 13) % 31) - 15}deg` }],
        }} />
      ))}
      {flowers.map(([fx, col]) => (
        <View key={fx} style={{
          position: 'absolute', bottom: 7, left: `${fx * 100}%`, width: 15, height: 15,
          alignItems: 'center', justifyContent: 'center',
        }}>
          {[0, 72, 144, 216, 288].map((deg) => (
            <View key={deg} style={{
              position: 'absolute', width: 7, height: 7, borderRadius: 999, backgroundColor: col,
              transform: [{ rotate: `${deg}deg` }, { translateY: -4.5 }],
            }} />
          ))}
          <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: '#FFC93C' }} />
        </View>
      ))}
    </View>
  );
}

/**
 * Top-left draw position for a segment, clamped so the oversized body is
 * never half-clipped by the meadow edge when hugging a wall (a small
 * 0.22-cell overflow keeps the dimensional overlap with the frame).
 */
function snakeSegXY(pt: Pt, i: number, count: number, cell: number): Pt {
  const { w, h } = snakeSegDims(i, count, cell);
  const over = cell * 0.3;
  const cx = Math.min(Math.max(pt.x * cell + cell / 2, h / 2 - over), S_COLS * cell - h / 2 + over);
  const cy = Math.min(Math.max(pt.y * cell + cell / 2, h / 2 - over), S_ROWS * cell - h / 2 + over);
  return { x: cx - w / 2, y: cy - h / 2 };
}

export function SnakeGame() {
  const { tier, award: awardRaw, advance: advanceRaw } = useLevel('snake');
  const award = PROOF ? (_n: number) => {} : awardRaw; // proof never writes XP/progress
  const advance = PROOF ? async () => 1 : advanceRaw;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { height: winH } = useWindowDimensions();
  const avail = useAvail(winH < 700 ? 282 : 298); // compact row + grass strip + tiny arrows + big pills
  const cell = Math.floor(Math.min((avail.w - 14) / S_COLS, (avail.h - 14) / S_ROWS));
  const boardPxW = cell * S_COLS;
  const boardPxH = cell * S_ROWS;
  const outerW = boardPxW + 14;
  const outerH = boardPxH + 14;

  // Segment positions live in Animated.ValueXYs painted from the rAF loop
  // (transform only, native side) — NOT React state. The old design set
  // state every frame and positioned segments with left/top, so the whole
  // screen (LevelBar, pills, chips, pad) re-rendered + re-laid-out 60x/s;
  // dropped frames there are exactly the "jumpy" motion Jad saw. React now
  // re-renders Snake only on eat/turn/status changes; segCount is the only
  // per-segment state and changes only when the snake grows/shrinks.
  const [segCount, setSegCount] = useState(() => startSnake().length);
  const segValsRef = useRef<Animated.ValueXY[] | null>(null);
  const segRotRef = useRef<Animated.Value[]>([]);
  const segRotLastRef = useRef<number[]>([]);
  if (!segValsRef.current) {
    const start = startSnake();
    segValsRef.current = start.map((pt, i) => new Animated.ValueXY(snakeSegXY(pt, i, start.length, cell)));
    segRotRef.current = start.map(() => new Animated.Value(0));
    segRotLastRef.current = start.map(() => 0);
  }
  const cellRef = useRef(cell);
  cellRef.current = cell;
  /** Paint interpolated points onto the segment Animated values (no setState). */
  const paintSegments = useCallback((pts: Pt[]) => {
    const vals = segValsRef.current!;
    const rots = segRotRef.current;
    const last = segRotLastRef.current;
    const c = cellRef.current;
    for (let i = 0; i < pts.length; i++) {
      const xy = snakeSegXY(pts[i], i, pts.length, c);
      if (vals[i]) vals[i].setValue(xy);
      else vals[i] = new Animated.ValueXY(xy); // just-grown tail, born at its lerped spot
      // Capsule heading: face the segment ahead (tail faces its neighbour).
      const ahead = pts[Math.max(0, i - 1)];
      const behind = pts[Math.min(pts.length - 1, i + 1)];
      let deg = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI;
      const prev = last[i] ?? deg;
      while (deg - prev > 180) deg -= 360; // unwrap: never spin the long way
      while (deg - prev < -180) deg += 360;
      last[i] = deg;
      if (rots[i]) rots[i].setValue(deg);
      else rots[i] = new Animated.Value(deg);
    }
  }, []);
  const [food, setFood] = useState<Pt>(() => (PROOF ? { x: 10, y: 2 } : snakeFood(freshSnake())));
  const [score, setScore] = useState(PROOF ? 80 : 0);
  const [status, setStatus] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready');
  const [won, setWon] = useState(false);
  const [, setDirUi] = useState<Dir>('right'); // heading now read from segment rotation
  const [diff, setDiff] = useStoredState<SnakeDiff>('ac-snake-diff', 'classic', oneOf('chill', 'classic', 'turbo'), 'classic');
  const [best, updateBest] = useBest(diff === 'classic' ? 'snake' : `snake-${diff}`, 860);
  const [eatFx, setEatFx] = useState<{ x: number; y: number; key: number } | null>(null);
  const [hintDir, setHintDir] = useState<Dir | null>(null);

  const shake = useRef(new Animated.Value(0)).current;
  const winAwardedRef = useRef(false);
  // Level goal: reach this score to clear the level (board-clear also
  // wins). Locked at reset so mid-run tier changes can't move the target.
  const [goal, setGoal] = useState(() => 150 + tier * 50);
  useEffect(() => { setTension(status==='playing' && goal-score<=20 && score<goal ? 0.8 : 0); return () => setTension(0); }, [score, goal, status]);
  const goalRef = useRef(goal);
  const goalClearedRef = useRef(false);

  const snakeRef = useRef<Pt[]>(startSnake()); // current sim cells
  const prevRef = useRef<Pt[]>(snakeRef.current); // sim cells one step ago
  const foodRef = useRef(food);
  const dirRef = useRef<Dir>('right');
  const queueRef = useRef<Dir[]>([]);
  const scoreRef = useRef(PROOF ? 80 : 0);
  const statusRef = useRef(status);
  // Tier loads async: if it arrives before the run starts, the goal must
  // follow it (mid-run it stays locked, per reset()).
  useEffect(() => {
    if (statusRef.current === 'ready' && scoreRef.current === 0) {
      goalRef.current = 150 + tier * 50;
      setGoal(goalRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier]);
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const accRef = useRef(0); // ms accumulated toward the next sim step
  const outerRef = useRef({ w: outerW, h: outerH });
  outerRef.current = { w: outerW, h: outerH };
  // Measured page-space origin of the board. Touch coords MUST come from
  // pageX/pageY minus this: locationX/locationY are relative to the
  // deepest touched child (a segment/food view), so tap-to-steer used to
  // read near-zero coords and steer left/up almost regardless of tap side.
  const boardViewRef = useRef<View>(null);
  const boardOriginRef = useRef({ x: 0, y: 0 });
  const measureBoard = useCallback(() => {
    boardViewRef.current?.measureInWindow((x, y) => { boardOriginRef.current = { x, y }; });
  }, []);

  useEffect(() => { paintSegments(snakeRef.current); }, [cell, paintSegments]);

  /** One fixed sim step. Returns false when the run ended. */
  const stepSim = useCallback((): boolean => {
    const next = queueRef.current.shift();
    if (next && next !== OPPOSITE[dirRef.current]) { dirRef.current = next; setDirUi(next); }
    const stepped = snakeStepCells(snakeRef.current, dirRef.current, foodRef.current, S_COLS, S_ROWS);
    const nh = stepped.snake[0] === snakeRef.current[0]
      ? { x: snakeRef.current[0].x + DELTA[dirRef.current].x, y: snakeRef.current[0].y + DELTA[dirRef.current].y }
      : stepped.snake[0];
    const eats = stepped.eats;
    if (stepped.dead) {
      statusRef.current = 'over';
      setStatus('over');
      playGameSound('snake', 'error');
      if (!PROOF) updateBest(scoreRef.current);
      shake.setValue(0);
      Animated.sequence([
        Animated.timing(shake, { toValue: -7, duration: 45, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 7, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -4, duration: 60, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
      ]).start();
      return false;
    }
    const grown = stepped.snake;
    snakeRef.current = grown;
    if (eats) {
      // Birth the new tail's Animated value at the old tail cell BEFORE the
      // segCount render, so it lerps out of the tail instead of popping in.
      const vals = segValsRef.current!;
      const tail = prevRef.current[prevRef.current.length - 1] ?? nh;
      const xy = snakeSegXY(tail, grown.length - 1, grown.length, cellRef.current);
      if (vals[grown.length - 1]) vals[grown.length - 1].setValue(xy);
      else vals[grown.length - 1] = new Animated.ValueXY(xy);
      if (!segRotRef.current[grown.length - 1]) {
        segRotRef.current[grown.length - 1] = new Animated.Value(segRotLastRef.current[grown.length - 2] ?? 0);
        segRotLastRef.current[grown.length - 1] = segRotLastRef.current[grown.length - 2] ?? 0;
      }
      setSegCount(grown.length);
      scoreRef.current += 10;
      setScore(scoreRef.current);
      if (!PROOF) updateBest(scoreRef.current);
      setEatFx({ x: nh.x, y: nh.y, key: Date.now() });
      // Local stars at the head, fired before the eat sound so the central
      // success burst is throttled out instead of doubling up.
      burst('stars', {
        x: 0.2 + 0.6 * (nh.x / (S_COLS - 1)), y: 0.3 + 0.32 * (nh.y / (S_ROWS - 1)),
        count: 14, power: 0.55, colors: [V.gold, V.teal, V.cream],
      });
      playGameSound('snake', 'eat');
      award(2); // small XP per food; finite board, no loop to farm
      if (grown.length >= S_COLS * S_ROWS || (!goalClearedRef.current && scoreRef.current >= goalRef.current)) {
        goalClearedRef.current = true;
        setWon(true);
        playGameSound('snake', 'win');
        if (!winAwardedRef.current) { winAwardedRef.current = true; award(grown.length >= S_COLS * S_ROWS ? 50 : 20); }
        statusRef.current = 'over';
        setStatus('over');
        return false;
      }
      const f = snakeFood(grown);
      foodRef.current = f;
      setFood(f);
    }
    return true;
  }, [award, shake, updateBest]);

  // Fixed-timestep sim decoupled from render: rAF only accumulates real
  // elapsed time, the sim advances in whole snakeStepMs steps, and the
  // render interpolates prev->curr by the leftover fraction. Display
  // refresh rate (60/120Hz, dropped frames) changes neither game speed
  // nor smoothness; a long stall is clamped so it can't spiral.
  useEffect(() => {
    if (status !== 'playing') return;
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      if (statusRef.current !== 'playing') return;
      if (!last) last = now;
      accRef.current += Math.min(100, Math.max(0, now - last));
      last = now;
      let stepMs = snakeStepMs(diffRef.current, scoreRef.current, tierRef.current);
      let steps = 0;
      while (accRef.current >= stepMs && steps < 4) {
        prevRef.current = snakeRef.current;
        const alive = stepSim();
        accRef.current -= stepMs;
        steps++;
        if (!alive || statusRef.current !== 'playing') {
          paintSegments(snakeRef.current); // settle exactly on the final cells
          return;
        }
        stepMs = snakeStepMs(diffRef.current, scoreRef.current, tierRef.current);
      }
      if (steps === 4 && accRef.current >= stepMs) accRef.current %= stepMs; // drop backlog, keep phase
      paintSegments(interpSnakePts(prevRef.current, snakeRef.current, accRef.current / stepMs));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [status, stepSim, paintSegments]);

  const advanceGenRef = useRef(0);
  const reset = useCallback((play: boolean, tierOverride?: number) => {
    advanceGenRef.current += 1;
    winAwardedRef.current = false;
    goalClearedRef.current = false;
    goalRef.current = 150 + (tierOverride ?? tierRef.current) * 50;
    setGoal(goalRef.current);
    const s = freshSnake();
    const f = snakeFood(s);
    snakeRef.current = s;
    prevRef.current = s;
    foodRef.current = f;
    dirRef.current = 'right';
    queueRef.current = [];
    scoreRef.current = 0;
    accRef.current = 0;
    setSegCount(s.length);
    paintSegments(s);
    setFood(f);
    setScore(0);
    setWon(false);
    setEatFx(null);
    setHintDir(null);
    setDirUi('right');
    statusRef.current = play ? 'playing' : 'ready';
    setStatus(statusRef.current);
  }, [paintSegments]);

  const steer = useCallback((d: Dir) => {
    if (statusRef.current === 'over' || statusRef.current === 'paused') return;
    // Swiping straight back at the start card used to launch the run
    // heading right anyway (the turn is illegal, the start was not).
    if (statusRef.current === 'ready' && queueRef.current.length === 0
      && d === OPPOSITE[dirRef.current]) return;
    setHintDir(null);
    const q = queueSnakeDir(queueRef.current, dirRef.current, d);
    if (q !== queueRef.current) {
      if (queueRef.current.length === 0) setDirUi(d); // eyes turn now: swipe registers instantly
      queueRef.current = q;
      playGameSound('snake', 'move');
    }
    if (statusRef.current === 'ready') {
      accRef.current = 0;
      statusRef.current = 'playing';
      setStatus('playing');
    }
  }, []);

  /** Tap a side of the board to steer that way; tapping behind you turns
   *  toward the nearer perpendicular side instead of doing nothing.
   *  x/y are board-local points derived from page coords (see pan). */
  const tapSteer = useCallback((x: number, y: number) => {
    const o = outerRef.current;
    const dx = x - o.w / 2, dy = y - o.h / 2;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < Math.min(o.w, o.h) * 0.12) return; // dead zone
    let d: Dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    const last = queueRef.current[queueRef.current.length - 1] ?? dirRef.current;
    if (d === OPPOSITE[last]) {
      d = last === 'left' || last === 'right' ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left';
    }
    steer(d);
  }, [steer]);

  // Capture-phase PanResponder: the board claims the touch before any
  // child or ancestor (page ScrollView) can steal it mid-swipe, and
  // refuses termination. Steering fires on the move itself per 10pt of
  // travel from a page-coord anchor (reset on each fire, so one long
  // drag chains turns); taps are resolved from pageX/pageY minus the
  // measured board origin, never locationX/locationY.
  const touchRef = useRef<{ id: string; ax: number; ay: number; at: number; handled: boolean } | null>(null);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      measureBoard();
      const { pageX, pageY, identifier } = e.nativeEvent;
      touchRef.current = { id: identifier, ax: pageX, ay: pageY, at: Date.now(), handled: false };
    },
    onPanResponderMove: (e) => {
      const t = touchRef.current;
      if (!t || e.nativeEvent.identifier !== t.id) return;
      const { pageX, pageY } = e.nativeEvent;
      const d = swipeDir(pageX - t.ax, pageY - t.ay, 10);
      if (!d) return;
      t.ax = pageX; t.ay = pageY; t.handled = true;
      steer(d);
    },
    onPanResponderRelease: (e) => {
      const t = touchRef.current;
      touchRef.current = null;
      if (!t || e.nativeEvent.identifier !== t.id || t.handled) return;
      if (Date.now() - t.at < 350) {
        const o = boardOriginRef.current;
        tapSteer(e.nativeEvent.pageX - o.x, e.nativeEvent.pageY - o.y);
      }
    },
    onPanResponderTerminate: () => { touchRef.current = null; },
  }), [measureBoard, steer, tapSteer]);

  const pause = () => { statusRef.current = 'paused'; setStatus('paused'); };
  const resume = () => { statusRef.current = 'playing'; setStatus('playing'); }; // acc kept: motion resumes mid-step, no jump
  const changeDiff = (d: SnakeDiff) => {
    if (d === diff) return;
    setDiff(d);
    diffRef.current = d;
    reset(false); // difficulty never changes mid-run (best-score exploit)
  };

  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return; // double-tap must not re-reset a fresh run
    advancingRef.current = true;
    const gen = advanceGenRef.current;
    try {
      const lvl = await advance(); // exactly one level (deduped vs win XP)
      if (advanceGenRef.current === gen) reset(true, tierForLevel(lvl));
    } finally { advancingRef.current = false; }
  };
  const keepPlaying = () => {
    // Goal already cleared this run; endless from here, no re-trigger.
    prevRef.current = snakeRef.current;
    accRef.current = 0;
    statusRef.current = 'playing';
    setStatus('playing');
  };

  /** Hint pill (render 03): safest swipe toward the apple — never the
   *  illegal reverse; perpendicular toward the food when head-on. */
  const showHint = () => {
    const head = snakeRef.current[0];
    const f = foodRef.current;
    if (!head || f.x < 0) return;
    const dx = f.x - head.x, dy = f.y - head.y;
    const horiz: Dir = dx > 0 ? 'right' : 'left';
    const vert: Dir = dy > 0 ? 'down' : 'up';
    const order: Dir[] = Math.abs(dx) >= Math.abs(dy) ? [horiz, vert] : [vert, horiz];
    const last = queueRef.current[queueRef.current.length - 1] ?? dirRef.current;
    setHintDir(order.find((d) => d !== OPPOSITE[last]) ?? order[0]);
  };

  const dim = status === 'over' && !won;
  return (
    <View style={styles.wrap}>
      <View style={styles.compactRow}>
        <StatStrip items={[
          { label: 'Score', value: `${score}/${goal}` },
          { label: 'Best', value: Math.max(best, score) },
          { label: 'Len', value: segCount },
        ]} />
        <Segmented value={diff} onChange={changeDiff} options={[
          { value: 'chill', label: 'Chill' }, { value: 'classic', label: 'Classic' }, { value: 'turbo', label: 'Turbo' },
        ]} />
      </View>

      <View style={{ width: outerW, height: outerH }}>
        <View
          ref={boardViewRef}
          onLayout={measureBoard}
          style={{ width: outerW, height: outerH }}
          {...pan.panHandlers}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.board, { width: outerW, height: outerH, padding: 7, backgroundColor: '#F2FFF4', borderWidth: 4, borderColor: '#12B5A5', borderTopColor: '#BFF3E4', borderBottomWidth: 8, borderBottomColor: '#0B7C86', transform: [{ translateX: shake }] }]}
          >
            <BoardTexture radius={25} tint="rgba(22,179,100,0.10)" />
            <BoardSheen />
            {/* gold inner rim + frame gloss, per the render's white/gold frame */}
            <View pointerEvents="none" style={{ position: 'absolute', left: 3, right: 3, top: 3, bottom: 3, borderRadius: 22, borderWidth: 2, borderColor: 'rgba(255,201,60,0.9)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 22, right: 22, top: 2, height: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)' }} />
            <View style={{ width: boardPxW, height: boardPxH, backgroundColor: '#FFFBEC', borderRadius: 19, overflow: 'hidden', borderWidth: 3, borderColor: 'rgba(18,181,165,0.7)', borderBottomWidth: 4, borderBottomColor: 'rgba(11,124,134,0.55)' }}>
              <SnakeChecker cell={cell} />
              {food.x >= 0 ? (
                <SnakeFoodView key={`${food.x}-${food.y}`} x={food.x} y={food.y} cell={cell} />
              ) : null}
              {PROOF && status === 'ready' ? (
                <Image source={SPR.gem} resizeMode="contain"
                  style={{ position: 'absolute', left: Math.min(11 * cell + cell / 2 - cell * 0.85, S_COLS * cell - cell * 1.7), top: 3 * cell + cell / 2 - cell * 0.85, width: cell * 1.7, height: cell * 1.7 }} />
              ) : null}
              {/* Two shaping passes, tail first so the head draws on top.
                  Pass 0 lays a dark outline + ground shadow capsule under
                  EVERY segment first, so the union gets one clean
                  silhouette (per-segment outlines in a single pass ring
                  the tube like a caterpillar). Pass 1 is the glossy coat:
                  gradient, elongated top gloss, cream belly crescent and
                  continuous gloss/belly. Position comes from the Animated
                  value (transform), never left/top. */}
              {Array.from({ length: segCount }, (_v, k) => segCount - 1 - k).map((i) => {
                const head = i === 0;
                const dims = snakeSegDims(i, segCount, cell);
                const val = segValsRef.current![i];
                const rot = segRotRef.current[i];
                if (!val) return null;
                const r = dims.w * 0.3;
                return (
                  <Animated.View key={i} pointerEvents="none" style={{
                    position: 'absolute', left: 0, top: 0, width: dims.w, height: dims.h,
                    opacity: dim ? 0.55 : 1,
                    transform: head && rot ? [...val.getTranslateTransform(),
                      { rotate: rot.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] }) }]
                      : val.getTranslateTransform(),
                  }}>
                    {/* ground shadow */}
                    <View pointerEvents="none" style={{ position:'absolute', left:1, top:3, width:dims.w, height:dims.h, borderRadius:r, backgroundColor:'rgba(11,90,46,0.28)' }} />
                    <LinearGradient colors={head ? ['#5CE878','#22C55E','#128A3E'] : i % 2 ? ['#4ADE6B','#1DB954','#0E8F3E'] : ['#3BD45F','#17A84B','#0B7F37']}
                      locations={[0,0.55,1]} start={{x:0.5,y:0}} end={{x:0.5,y:1}}
                      style={{ width:dims.w, height:dims.h, borderRadius:r, borderWidth:2, borderColor:'#0B6E33', overflow:'hidden' }}>
                      <View pointerEvents="none" style={{ position:'absolute', left:'12%', right:'12%', top:'8%', height:'20%', borderRadius:999, backgroundColor:'rgba(255,255,255,0.45)' }} />
                      {!head ? <View pointerEvents="none" style={{ position:'absolute', left:'24%', right:'24%', top:'24%', bottom:'24%', borderRadius:r*0.6, backgroundColor:'rgba(255,255,255,0.14)' }} /> : null}
                      {head ? (<>
                        {/* classic eyes, facing +x (heading rotation applied above) */}
                        {[0.24,0.58].map((t)=>(<View key={t} pointerEvents="none" style={{ position:'absolute', left:dims.w*0.52, top:dims.h*t, width:dims.w*0.3, height:dims.h*0.3, borderRadius:999, backgroundColor:'#FFFFFF', borderWidth:1.5, borderColor:'#0B6E33', alignItems:'center', justifyContent:'center' }}>
                          <View style={{ width:dims.w*0.15, height:dims.h*0.15, borderRadius:999, backgroundColor:'#123524', marginLeft:dims.w*0.07 }} />
                        </View>))}
                        {/* tongue */}
                        <View pointerEvents="none" style={{ position:'absolute', left:dims.w*0.94, top:dims.h*0.46, width:dims.w*0.3, height:3.5, borderRadius:2, backgroundColor:'#F43F5E' }} />
                        <View pointerEvents="none" style={{ position:'absolute', left:dims.w*1.18, top:dims.h*0.4, width:dims.w*0.14, height:3, borderRadius:2, backgroundColor:'#F43F5E', transform:[{rotate:'-28deg'}] }} />
                        <View pointerEvents="none" style={{ position:'absolute', left:dims.w*1.18, top:dims.h*0.54, width:dims.w*0.14, height:3, borderRadius:2, backgroundColor:'#F43F5E', transform:[{rotate:'28deg'}] }} />
                        {/* cheeks */}
                        {[0.1,0.72].map((t)=>(<View key={t} pointerEvents="none" style={{ position:'absolute', left:dims.w*0.42, top:dims.h*t, width:dims.w*0.2, height:dims.h*0.14, borderRadius:999, backgroundColor:'rgba(255,150,170,0.65)' }} />))}
                      </>) : null}
                    </LinearGradient>
                  </Animated.View>
                );
              })}
              {eatFx ? <EatFx key={eatFx.key} x={eatFx.x} y={eatFx.y} cell={cell} /> : null}
            </View>
          </Animated.View>
        </View>
        {status === 'over' ? (
          <OverlayBanner text={won ? `Level cleared — score ${score}!` : `Game over — score ${score}`} tone={won ? 'gold' : 'red'} />
        ) : status === 'paused' ? (
          <OverlayBanner text="Paused" tone="teal" />
        ) : hintDir ? (
          <OverlayBanner text={`Hint: swipe ${hintDir} toward the apple`} tone="teal" />
        ) : status === 'ready' ? (
          <OverlayBanner text={`Swipe to steer · reach ${goal} to clear the level`} tone="teal" />
        ) : null}
      </View>
      <GrassStrip width={outerW} />

      <QuietArrows onDir={steer} />
      <Row>
        {status !== 'over' ? <Btn label="Hint" disabled={status === 'paused'} onPress={showHint} /> : null}
        {status === 'over' && won ? (
          <>
            <Btn label="Next" gold onPress={nextLevel} />
            {segCount < S_COLS * S_ROWS ? <Btn label="Keep Playing" small onPress={keepPlaying} /> : null}
          </>
        ) : status === 'playing' ? (
          <Btn label="Pause" onPress={pause} />
        ) : status === 'paused' ? (
          <Btn label="Resume" gold onPress={resume} />
        ) : (
          <Btn label={status === 'over' ? 'Play Again' : 'Start'} gold onPress={() => reset(true)} />
        )}
        <Btn label="New Game" onPress={() => reset(false)} />
      </Row>
    </View>
  );
}

/** Static checkerboard, one square per sim cell (render 03 scale: pale
 *  green / warm cream), memoised on cell size — never re-renders in play. */
const SnakeChecker = React.memo(function SnakeChecker({ cell }: { cell: number }) {
  const blocks: React.ReactNode[] = [];
  for (let y = 0; y < S_ROWS; y++) {
    for (let x = 0; x < S_COLS; x++) {
      if ((x + y) % 2 === 0) continue;
      blocks.push(
        <View
          key={`${x}-${y}`}
          pointerEvents="none"
          style={{
            position: 'absolute', left: x * cell, top: y * cell,
            width: cell, height: cell, backgroundColor: '#C9EDD2',
          }}
        />,
      );
    }
  }
  // Meadow dressing (render 03): petal flowers, grass tufts, clover and
  // sparkles around the edges so the board itself is the hero surface,
  // not a bare checker. All static + memoised; centres stay clear of play.
  const flowers: [number, number, string][] = [
    [0.35, 1.1, '#FF9EC4'], [10.7, 0.45, '#FFFFFF'],
    [10.8, 7.0, '#FFD34D'], [0.4, 11.3, '#FFD34D'],
    [10.6, 13.5, '#FF9EC4'], [2.2, 0.35, '#FFFFFF'],
  ];
  for (const [fx, fy, col] of flowers) {
    const d = cell * 0.62;
    blocks.push(
      <View key={`f${fx}-${fy}`} pointerEvents="none"
        style={{ position: 'absolute', left: fx * cell, top: fy * cell, width: d, height: d, alignItems: 'center', justifyContent: 'center' }}>
        {[0, 72, 144, 216, 288].map((deg) => (
          <View key={deg} style={{
            position: 'absolute', width: d * 0.44, height: d * 0.44, borderRadius: 999,
            backgroundColor: col, borderWidth: 1, borderColor: 'rgba(255,255,255,0.95)',
            transform: [{ rotate: `${deg}deg` }, { translateY: -d * 0.27 }],
          }} />
        ))}
        <View style={{ width: d * 0.36, height: d * 0.36, borderRadius: 999, backgroundColor: '#FFC93C', borderWidth: 1, borderColor: '#E09A06' }} />
      </View>,
    );
  }
  const tufts: [number, number][] = [
    [0.15, 3.6], [11.35, 4.6], [11.35, 12.1], [6.2, 0.12], [9.8, 0.12],
  ];
  for (const [tx, ty] of tufts) {
    blocks.push(
      <View key={`t${tx}-${ty}`} pointerEvents="none"
        style={{ position: 'absolute', left: tx * cell, top: ty * cell, width: cell * 0.55, height: cell * 0.6, alignItems: 'center' }}>
        {[-20, 0, 20].map((deg, k) => (
          <View key={deg} style={{
            position: 'absolute', bottom: 0, width: Math.max(3, cell * 0.14), height: cell * (k === 1 ? 0.6 : 0.46),
            borderRadius: 999, backgroundColor: k === 1 ? '#22C55E' : '#16A34A',
            transform: [{ rotate: `${deg}deg` }, { translateX: (k - 1) * cell * 0.13 }],
          }} />
        ))}
      </View>,
    );
  }
  const sparkles: [number, number][] = [[3.4, 2.4], [8.6, 5.4], [2.6, 9.8], [9.4, 11.8], [5.8, 13.4]];
  for (const [sx, sy] of sparkles) {
    blocks.push(
      <View key={`s${sx}-${sy}`} pointerEvents="none"
        style={{ position: 'absolute', left: sx * cell, top: sy * cell, width: cell * 0.3, height: cell * 0.3, borderRadius: 3, backgroundColor: 'rgba(255,201,60,0.85)', transform: [{ rotate: '45deg' }] }} />,
    );
  }
  // Soft top light + bottom shade so the meadow has depth under the snake.
  blocks.push(
    <LinearGradient key="meadow-light" pointerEvents="none"
      colors={['rgba(255,255,255,0.5)', 'rgba(255,255,255,0)', 'rgba(22,163,74,0.16)']}
      locations={[0, 0.4, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={{ position: 'absolute', left: 0, top: 0, width: cell * S_COLS, height: cell * S_ROWS }} />,
  );
  return <>{blocks}</>;
});

/** Food pops in with a spring, then pulses gently so it reads as alive. */
function SnakeFoodView({ x, y, cell }: { x: number; y: number; cell: number }) {
  const pop = useRef(new Animated.Value(0.3)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 14 }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.13, duration: 620, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pop, pulse]);
  // Glossy hero apple (render 03), ~1.6 cells wide (head stays bigger); centre exactly on
  // the food cell so the eat target reads clearly, clamped at the walls.
  const d = cell * 1.28;
  const left = Math.min(Math.max(x * cell + cell / 2 - d / 2, -cell * 0.2), S_COLS * cell - d + cell * 0.2);
  const top = Math.min(Math.max(y * cell + cell / 2 - d / 2, -cell * 0.2), S_ROWS * cell - d + cell * 0.2);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left, top,
        width: d, height: d, borderRadius: d / 2,
        transform: [{ scale: Animated.multiply(pop, pulse) }],
      }}
    >
      {/* ground shadow + sparkles lift the apple off the meadow */}
      <View pointerEvents="none" style={{ position: 'absolute', left: '12%', bottom: '-4%', width: '76%', height: '18%', borderRadius: 999, backgroundColor: 'rgba(11,90,46,0.28)' }} />
      {([[6, 18], [88, 30], [80, 74]] as [number, number][]).map(([lx, ty]) => (
        <View key={`${lx}-${ty}`} pointerEvents="none"
          style={{ position: 'absolute', left: `${lx}%`, top: `${ty}%`, width: Math.max(5, cell * 0.24), height: Math.max(5, cell * 0.24), borderRadius: 2, backgroundColor: 'rgba(255,201,60,0.95)', transform: [{ rotate: '45deg' }] }} />
      ))}
      <Image source={SPR.apple} resizeMode="contain"
        style={{ width: d, height: d }} />
    </Animated.View>
  );
}

/** Expanding ring + floating +10 where food was eaten. */
function EatFx({ x, y, cell }: { x: number; y: number; cell: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 480, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [a]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: x * cell - cell * 0.4, top: y * cell - cell * 0.9,
        width: cell * 1.8, alignItems: 'center',
        opacity: a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }),
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [6, -16] }) }],
      }}
    >
      <Text style={{ fontFamily: FONT2, fontSize: Math.max(13, cell * 0.72), color: '#0E7C3A', textShadowColor: 'rgba(255,255,255,0.9)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>+10</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* 2048 — tiles keep identity, slide, then merge-pop; input buffered   */
/* ------------------------------------------------------------------ */

type TileCol = { bg: string; fg: string; edge: string; grad: [string, string, string] };
const TILE_COLORS: Record<number, TileCol> = {
  // Vivid saturated render-04 hues, white bold numbers on every tile.
  // `edge` is the dark bottom shade (3D lip), not a pale outline — pale
  // edges + a big white gloss are what washed round 1 out.
  2: { bg: '#FFDCAE', fg: '#8A5A2B', edge: '#C98A4A', grad: ['#FFF3DC', '#FFDCAE', '#F5BE82'] },
  4: { bg: '#FF9E00', fg: '#FFFFFF', edge: '#B34E00', grad: ['#FFC04D', '#FF9E00', '#F57C00'] },
  8: { bg: '#FF3B26', fg: '#FFFFFF', edge: '#A81608', grad: ['#FF6647', '#FF3B26', '#D92B1C'] },
  16: { bg: '#00A99A', fg: '#FFFFFF', edge: '#04594F', grad: ['#0FBFAD', '#00A99A', '#078277'] },
  32: { bg: '#8B5CF6', fg: '#FFFFFF', edge: '#4A1FA8', grad: ['#A87FFF', '#8B5CF6', '#6D3FD6'] },
  64: { bg: '#F43F4E', fg: '#FFFFFF', edge: '#9E1424', grad: ['#FF6B7A', '#F43F4E', '#C81E2E'] },
  128: { bg: '#FFAA00', fg: '#FFFFFF', edge: '#A85E04', grad: ['#FFBE1F', '#FFAA00', '#E8890C'] },
  256: { bg: '#0E93C4', fg: '#FFFFFF', edge: '#085A82', grad: ['#2EB9E6', '#0E93C4', '#0B6E9E'] },
  512: { bg: '#FF5E1F', fg: '#FFFFFF', edge: '#B83A0E', grad: ['#FF8A4D', '#FF5E1F', '#E04A12'] },
  1024: { bg: '#0097A7', fg: '#FFFFFF', edge: '#00525E', grad: ['#14B8C4', '#0097A7', '#006B7A'] },
  2048: { bg: '#FFB800', fg: '#FFFFFF', edge: '#B97E10', grad: ['#FFE066', '#FFB800', '#E09A06'] },
};
const tileStyle = (v: number): TileCol => TILE_COLORS[v] ?? { bg: '#7C3AED', fg: '#FFFFFF', edge: '#4C1D95', grad: ['#A78BFA', '#7C3AED', '#5B21B6'] };
/** Glossy sprite base per colour family; the number stays dynamic on top. */
const tileSprite = (v: number) =>
  v === 2 ? SPR.tileCream : v === 4 ? SPR.tileOrange
  : v === 8 || v === 64 || v === 512 ? SPR.tileRed
  : v === 16 || v === 1024 ? SPR.tileTeal
  : v === 128 ? SPR.tileYellow : v === 256 ? SPR.tileBlue
  : v >= 2048 ? SPR.tileGold : SPR.tilePurple;
/** Proof seed: render-04 board values (bottom-right 32 instead of 4 so the
 *  full board has a real merge and stays playable), score 18,240. */
const PROOF_2048 = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2, 2048, 8, 16, 32, 32];

const isPow2 = (n: number) => Number.isInteger(n) && n >= 2 && n <= 131072 && (n & (n - 1)) === 0;
const validBoard2048 = (b: unknown): b is number[] =>
  Array.isArray(b) && b.length === 16 && b.every((n) => typeof n === 'number' && (n === 0 || isPow2(n)));

// Level tier slowly raises the 4-spawn chance: 10% at tier 0 to 19% at
// tier 9. Slightly tighter boards, never a sudden wall.
const fourChance = (tier: number) => 0.1 + Math.min(9, Math.max(0, tier)) * 0.01;
function spawnCell(board: number[], p4 = 0.1): { idx: number; value: number } | null {
  const empty: number[] = [];
  board.forEach((v, i) => { if (v === 0) empty.push(i); });
  if (empty.length === 0) return null;
  return { idx: empty[rnd(empty.length)], value: Math.random() < 1 - p4 ? 2 : 4 };
}
function fresh2048(tier = 0): number[] {
  const b = new Array<number>(16).fill(0);
  for (let k = 0; k < 2; k++) { const s = spawnCell(b, fourChance(tier)); if (s) b[s.idx] = s.value; }
  return b;
}
/** Line index groups in travel order for a direction. */
function lines2048(dir: Dir): number[][] {
  const lines: number[][] = [];
  for (let a = 0; a < 4; a++) {
    const line: number[] = [];
    for (let b = 0; b < 4; b++) {
      if (dir === 'left') line.push(a * 4 + b);
      else if (dir === 'right') line.push(a * 4 + (3 - b));
      else if (dir === 'up') line.push(b * 4 + a);
      else line.push((3 - b) * 4 + a);
    }
    lines.push(line);
  }
  return lines;
}
function move2048(board: number[], dir: Dir): { board: number[]; gained: number; moved: boolean } {
  const next = [...board];
  let gained = 0;
  for (const line of lines2048(dir)) {
    const vals = line.map((i) => board[i]).filter((v) => v !== 0);
    const merged: number[] = [];
    for (let i = 0; i < vals.length; i++) {
      if (i + 1 < vals.length && vals[i] === vals[i + 1]) {
        merged.push(vals[i] * 2);
        gained += vals[i] * 2;
        i++;
      } else {
        merged.push(vals[i]);
      }
    }
    while (merged.length < 4) merged.push(0);
    line.forEach((idx, k) => { next[idx] = merged[k]; });
  }
  return { board: next, gained, moved: next.some((v, i) => v !== board[i]) };
}
function canMove2048(board: number[]): boolean {
  if (board.some((v) => v === 0)) return true;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = board[r * 4 + c];
      if (c < 3 && board[r * 4 + c + 1] === v) return true;
      if (r < 3 && board[(r + 1) * 4 + c] === v) return true;
    }
  }
  return false;
}

/** Heuristic best-move hint: merges + empty space + keeping the top tile cornered. */
function hint2048(board: number[]): Dir | null {
  let bestDir: Dir | null = null;
  let bestScore = -Infinity;
  for (const dir of ['left', 'down', 'right', 'up'] as Dir[]) {
    const res = move2048(board, dir);
    if (!res.moved) continue;
    const b = res.board;
    const empty = b.filter((v) => v === 0).length;
    let mergeable = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const v = b[r * 4 + c];
      if (v === 0) continue;
      if (c < 3 && b[r * 4 + c + 1] === v) mergeable++;
      if (r < 3 && b[(r + 1) * 4 + c] === v) mergeable++;
    }
    const top = Math.max(...b);
    const cornered = [0, 3, 12, 15].some((i) => b[i] === top) ? Math.log2(top) * 6 : 0;
    let edge = 0;
    for (let c = 0; c < 3; c++) if (b[12 + c] >= b[13 + c]) edge += 2;
    const score = res.gained * 1.5 + empty * 14 + mergeable * 18 + cornered + edge;
    if (score > bestScore) { bestScore = score; bestDir = dir; }
  }
  return bestDir;
}
const DIR_WORD: Record<Dir, string> = { up: 'up', down: 'down', left: 'left', right: 'right' };

/** A tile with identity: slides from (fr,fc) to (r,c), then pops if merged/spawned. */
type Tile = {
  id: number; v: number; r: number; c: number; fr: number; fc: number;
  spawn?: boolean; merged?: boolean; gone?: boolean; delay?: number;
};
type Snap2048 = { board: number[]; score: number; won: boolean };

const TileView = React.memo(function TileView({ tile, cellW, cellH, stepX, stepY, pad, prog }: {
  tile: Tile; cellW: number; cellH: number; stepX: number; stepY: number; pad: number; prog: Animated.Value;
}) {
  const scale = useRef(new Animated.Value(tile.spawn ? 0.4 : 1)).current;
  useEffect(() => {
    if (tile.spawn) {
      // Grow+fade in (staggered on deal/undo/reset) instead of popping in.
      scale.setValue(0.4);
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 12, delay: tile.delay ?? 40 }).start();
    } else if (tile.merged) {
      // Swell then settle from the current scale — the old setValue(1.22)
      // teleported the tile big in one frame.
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.18, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 26, bounciness: 14 }),
      ]).start();
    }
  }, [tile.spawn, tile.merged, tile.v, tile.delay, scale]);
  const col = tileStyle(tile.v);
  const tx = prog.interpolate({ inputRange: [0, 1], outputRange: [0, (tile.c - tile.fc) * stepX] });
  const ty = prog.interpolate({ inputRange: [0, 1], outputRange: [0, (tile.r - tile.fr) * stepY] });
  const digits = String(tile.v).length;
  return (
    <Animated.View
      style={[
        styles.tile2048,
        {
          position: 'absolute', width: cellW, height: cellH,
          left: pad + tile.fc * stepX, top: pad + tile.fr * stepY,
          backgroundColor: col.bg, overflow: 'visible',
          shadowColor: tile.v >= 2048 ? '#FFB800' : '#7A3A08',
          shadowOpacity: tile.v >= 2048 ? 0.75 : 0.28, shadowRadius: tile.v >= 2048 ? 14 : 5,
          shadowOffset: { width: 0, height: 4 }, elevation: tile.v >= 2048 ? 8 : 3,
          zIndex: tile.gone ? 1 : tile.spawn ? 3 : 2,
          opacity: tile.spawn
            ? scale.interpolate({ inputRange: [0.4, 0.85, 1], outputRange: [0, 1, 1] })
            : 1,
          transform: [{ translateX: tx }, { translateY: ty }, { scale }],
        },
      ]}
    >
      <Image source={tileSprite(tile.v)} resizeMode="stretch"
        style={{ position: 'absolute', left: 0, top: 0, width: cellW, height: cellH }} />
      <Text style={[styles.tile2048Text, { color: col.fg, fontSize: cellW * (digits >= 5 ? 0.34 : digits === 4 ? 0.42 : digits === 3 ? 0.52 : digits === 2 ? 0.62 : 0.72), textShadowColor: tile.v === 2 ? 'rgba(255,255,255,0.65)' : 'rgba(90,40,0,0.38)', textShadowRadius: 1, textShadowOffset: { width: 0, height: 2 } }]}>
        {tile.v}
      </Text>
    </Animated.View>
  );
});

/**
 * Static empty-cell grid, memoised so moves never re-render it. Empty slots
 * are pale cream wells (render 04: quiet cream, faint centre diamond) so the
 * numbered tiles carry all the colour.
 */
const Cells2048 = React.memo(function Cells2048({ cellW, cellH, stepX, stepY, pad }: {
  cellW: number; cellH: number; stepX: number; stepY: number; pad: number;
}) {
  return (
    <>
      {Array.from({ length: 16 }, (_v, i) => (
        <View
          key={i}
          style={{
            position: 'absolute', width: cellW, height: cellH, borderRadius: 18,
            borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)',
            borderTopWidth: 3, borderTopColor: 'rgba(201,138,74,0.45)',
            borderBottomWidth: 3, borderBottomColor: 'rgba(255,255,255,0.98)',
            left: pad + (i % 4) * stepX, top: pad + Math.floor(i / 4) * stepY,
            backgroundColor: '#FFE7CC', overflow: 'hidden',
          }}
        >
          <LinearGradient pointerEvents="none" colors={['#FFE0BC', '#FFECD4', '#FFF3E0']}
            locations={[0, 0.5, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
          {/* subtle inner shadow: darker recessed band under the top lip,
              bright catch-light along the bottom — an empty well */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 3, right: 3, top: 2, height: '20%', borderRadius: 999, backgroundColor: 'rgba(217,130,60,0.28)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 5, right: 5, top: 5, bottom: 5, borderRadius: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.65)', borderTopColor: 'rgba(201,138,74,0.28)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '45%', top: '45%', width: '10%', height: '10%', borderRadius: 3, backgroundColor: 'rgba(232,150,80,0.38)', transform: [{ rotate: '45deg' }] }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '12%', right: '12%', bottom: '4%', height: '8%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.7)' }} />
        </View>
      ))}
    </>
  );
});

export function Game2048() {
  const { tier, award: awardRaw, advance: advanceRaw } = useLevel('2048');
  const award = PROOF ? (_n: number) => {} : awardRaw; // proof never writes XP/progress
  const advance = PROOF ? async () => 1 : advanceRaw;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { noteSolve, splash } = useMotivation();
  const { height } = useWindowDimensions();
  const avail = useAvail(height < 700 ? 232 : 248); // compact row + tiny swipe hint + big pills (no arrow pad)
  const pad = 14;
  const gap = 9;
  // Hero board (render 04): claim nearly the full screen width (past the
  // shell padding) and give tiles extra height so the board fills the
  // screen instead of floating small with dead space below the pills.
  const heroW = Math.min(avail.width - 14, 452);
  const cellW = Math.floor((heroW - pad * 2 - gap * 3) / 4);
  const cellH = Math.floor(Math.min(cellW * 1.34, (avail.h - pad * 2 - gap * 3) / 4));
  const stepX = cellW + gap;
  const stepY = cellH + gap;
  const boardW = pad * 2 + cellW * 4 + gap * 3;
  const boardH = pad * 2 + cellH * 4 + gap * 3;

  const idRef = useRef(1);
  // deal=true: tiles grow in staggered (new game / undo / resume) instead
  // of the whole board teleporting to its new state in one frame.
  const tilesFrom = useCallback((board: number[], deal = false): Tile[] =>
    board.flatMap((v, i) => (v === 0 ? [] : [{
      id: idRef.current++, v, r: Math.floor(i / 4), c: i % 4, fr: Math.floor(i / 4), fc: i % 4,
      ...(deal ? { spawn: true, delay: Math.min(i, 8) * 35 } : null),
    }])), []);

  const [board, setBoard] = useState<number[]>(() => (PROOF ? [...PROOF_2048] : fresh2048()));
  const [tiles, setTiles] = useState<Tile[]>(() => tilesFrom(board, true));
  const [score, setScore] = useState(PROOF ? 18240 : 0);
  const [over, setOver] = useState(false);
  const [showWin, setShowWin] = useState(false);
  const [locked, setLocked] = useState(false);
  const [gainFx, setGainFx] = useState<{ n: number; key: number } | null>(null);
  const [best, updateBest] = useBest('2048', 18240);
  const wonRef = useRef(PROOF); // proof board already holds 2048: no win banner/XP
  const [history, setHistory] = useState<Snap2048[]>([]);
  const [hint, setHint] = useState<Dir | null>(null);
  const stateRef = useRef({ board, score, over });
  stateRef.current = { board, score, over };
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const lockRef = useRef(false);
  const bufferRef = useRef<Dir | null>(null);   // one buffered move while sliding
  const genRef = useRef(0);                     // invalidates stale animation callbacks
  const prog = useRef(new Animated.Value(1)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const dirtyRef = useRef(PROOF);               // user acted before saved game loaded
  const xpWatermarkRef = useRef(PROOF ? 18240 : 0); // highest score XP was paid for this run
  const winAwardedRef = useRef(PROOF);          // 2048 bonus paid once per run (undo can't re-farm it)
  const [hydrated, setHydrated] = useState(false);

  // Resume an unfinished game (incl. undo history) across app restarts.
  useEffect(() => {
    if (PROOF) { setHydrated(true); return; } // seed stays exact, saved game untouched
    let alive = true;
    AsyncStorage.getItem('ac-2048-game')
      .then((v) => {
        if (!alive || !v || dirtyRef.current) return;
        try {
          const g = JSON.parse(v) as { board?: unknown; score?: unknown; won?: unknown; history?: unknown };
          if (!validBoard2048(g.board)) return;
          const b = g.board;
          const sc = typeof g.score === 'number' && Number.isFinite(g.score) && g.score >= 0 ? Math.floor(g.score) : 0;
          wonRef.current = g.won === true || b.some((n) => n >= 2048);
          xpWatermarkRef.current = sc; // resumed score was already paid for
          winAwardedRef.current = wonRef.current;
          const hist = Array.isArray(g.history)
            ? (g.history as Snap2048[]).filter((s) => s && validBoard2048(s.board) && typeof s.score === 'number').slice(-20)
            : [];
          stateRef.current = { board: b, score: sc, over: !canMove2048(b) };
          setBoard(b);
          setTiles(tilesFrom(b, true));
          setScore(sc);
          setOver(!canMove2048(b));
          setHistory(hist);
        } catch {}
      })
      .catch(() => {})
      .finally(() => { if (alive) setHydrated(true); });
    return () => { alive = false; };
  }, [tilesFrom]);
  useEffect(() => {
    if (!hydrated || PROOF) return;
    AsyncStorage.setItem('ac-2048-game', JSON.stringify({ board, score, won: wonRef.current, history: history.slice(-20) })).catch(() => {});
  }, [board, score, history, hydrated]);

  const advanceGenRef = useRef(0);
  const reset = useCallback((tierOverride?: number) => {
    advanceGenRef.current += 1;
    dirtyRef.current = true;
    genRef.current += 1;
    prog.stopAnimation();
    prog.setValue(1);
    lockRef.current = false;
    bufferRef.current = null;
    setLocked(false);
    wonRef.current = false;
    xpWatermarkRef.current = 0;
    winAwardedRef.current = false;
    const b = fresh2048(tierOverride ?? tierRef.current);
    stateRef.current = { board: b, score: 0, over: false };
    setBoard(b);
    setTiles(tilesFrom(b, true));
    setScore(0);
    setOver(false);
    setShowWin(false);
    setHistory([]);
    setHint(null);
    setGainFx(null);
  }, [prog, tilesFrom]);

  const doMoveRef = useRef<(d: Dir) => void>(() => {});
  const doMove = useCallback((dir: Dir) => {
    const cur = stateRef.current;
    if (cur.over) return;
    if (lockRef.current) { bufferRef.current = dir; return; } // buffer, don't drop or double-apply
    const res = move2048(cur.board, dir);
    if (!res.moved) {
      playGameSound('2048', 'error');
      shake.setValue(0);
      Animated.sequence([
        Animated.timing(shake, { toValue: dir === 'left' ? -5 : dir === 'right' ? 5 : 0, duration: 50, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 70, useNativeDriver: true }),
      ]).start();
      return;
    }
    dirtyRef.current = true;
    setHint(null);

    // Build the slide plan: every current tile travels to its slot; a merged
    // pair travels together, the survivor then pops at double value.
    const byPos = new Map(tilesRef.current.map((t) => [t.r * 4 + t.c, t]));
    const moving: Tile[] = [];
    const final: Tile[] = [];
    for (const line of lines2048(dir)) {
      const entries = line.filter((i) => cur.board[i] !== 0).map((i) => ({ idx: i, tile: byPos.get(i) }));
      let slot = 0;
      for (let k = 0; k < entries.length; k++) {
        const dest = line[slot];
        const dr = Math.floor(dest / 4), dc = dest % 4;
        const e = entries[k];
        const merges = k + 1 < entries.length && cur.board[entries[k + 1].idx] === cur.board[e.idx];
        const mk = (src: typeof e, v: number, extra: Partial<Tile>): Tile => ({
          id: src.tile?.id ?? idRef.current++, v,
          r: dr, c: dc, fr: Math.floor(src.idx / 4), fc: src.idx % 4, ...extra,
        });
        moving.push(mk(e, cur.board[e.idx], {}));
        if (merges) {
          moving.push(mk(entries[k + 1], cur.board[e.idx], { gone: true }));
          final.push({ ...mk(e, cur.board[e.idx] * 2, { merged: true }), fr: dr, fc: dc });
          k++;
        } else {
          final.push({ ...mk(e, cur.board[e.idx], {}), fr: dr, fc: dc });
        }
        slot++;
      }
    }
    const spawned = spawnCell(res.board, fourChance(tierRef.current));
    const nextBoard = [...res.board];
    if (spawned) {
      nextBoard[spawned.idx] = spawned.value;
      const r = Math.floor(spawned.idx / 4), c = spawned.idx % 4;
      final.push({ id: idRef.current++, v: spawned.value, r, c, fr: r, fc: c, spawn: true });
    }
    const newScore = cur.score + res.gained;
    setHistory((h) => [...h.slice(-29), { board: cur.board, score: cur.score, won: wonRef.current }]);
    if (res.gained > 0) {
      setGainFx({ n: res.gained, key: Date.now() });
      // Big merges get a stronger local sparkle in the new tile's colour,
      // fired before the merge sound so the central success burst is
      // throttled out rather than doubling. Small merges keep the central one.
      const biggestMerged = Math.max(0, ...final.filter((t) => t.merged).map((t) => t.v));
      if (biggestMerged >= 256) {
        burst('sparkle', {
          count: 26, power: 1.35,
          colors: [tileStyle(biggestMerged).bg, tileStyle(biggestMerged).edge, V.cream],
        });
      }
      playGameSound('2048', 'merge');
      noteSolve(); // splash only if they thought >4.5s before this merge
      // XP only for score beyond this run's watermark: undo + re-merge
      // back to the same score pays nothing, so it can't be farmed.
      const newScorePre = cur.score + res.gained;
      if (newScorePre > xpWatermarkRef.current) {
        xpWatermarkRef.current = newScorePre;
        award(Math.min(12, Math.max(1, Math.round(Math.log2(res.gained)))));
      }
    } else playGameSound('2048', 'move');

    lockRef.current = true;
    setLocked(true);
    const gen = ++genRef.current;
    prog.setValue(0); // before the moving tiles commit: no one-frame flash at destination
    setTiles(moving);
    Animated.timing(prog, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => {
        if (!finished || genRef.current !== gen) return;
        lockRef.current = false;
        setLocked(false);
        const isOver = !canMove2048(nextBoard);
        stateRef.current = { board: nextBoard, score: newScore, over: isOver };
        setTiles(final);
        setBoard(nextBoard);
        setScore(newScore);
        if (!PROOF) updateBest(newScore);
        if (!wonRef.current && nextBoard.some((v) => v >= 2048)) {
          wonRef.current = true;
          setShowWin(true);
          celebrate({ count: 30 }); // the 2048 tile itself, on top of the win sound's central confetti
          playGameSound('2048', 'win');
          if (!winAwardedRef.current) { winAwardedRef.current = true; award(40); }
        }
        if (isOver) { setOver(true); playGameSound('2048', 'error'); }
        const buffered = bufferRef.current;
        bufferRef.current = null;
        if (buffered && !isOver) doMoveRef.current(buffered);
      });
  }, [prog, shake, updateBest, award, noteSolve]);
  doMoveRef.current = doMove;

  const undo = () => {
    if (lockRef.current || history.length === 0) return;
    dirtyRef.current = true;
    bufferRef.current = null;
    const h = history[history.length - 1];
    setHistory(history.slice(0, -1));
    wonRef.current = h.won;               // undoing past 2048 re-arms the win banner
    stateRef.current = { board: h.board, score: h.score, over: !canMove2048(h.board) };
    prog.setValue(1);
    setTiles(tilesFrom(h.board, true));
    setBoard(h.board);
    setScore(h.score);
    setOver(!canMove2048(h.board));
    setShowWin(false);
    setHint(null);
    setGainFx(null);
  };

  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    const gen = advanceGenRef.current;
    try { const lvl = await advance(); if (advanceGenRef.current === gen) reset(tierForLevel(lvl)); } finally { advancingRef.current = false; }
  };
  const pan = useSwipe(doMove);
  const top = Math.max(...board);

  return (
    <View style={styles.wrap}>
      <View style={styles.compactRow}>
        <StatStrip items={[
          { label: 'Score', value: score.toLocaleString('en-US') },
          { label: 'Best', value: Math.max(best, score) },
          { label: 'Top tile', value: top },
        ]} />
      </View>

      <View style={{ width: boardW, height: boardH }}>
        <Animated.View
          style={[styles.board, { width: boardW, height: boardH, padding: 0, backgroundColor: '#FFDFBA', borderWidth: 7, borderColor: '#FFC79A', borderTopColor: '#FFF6E8', borderBottomWidth: 10, borderBottomColor: '#E08F4E', transform: [{ translateX: shake }] }]}
          {...pan}
        >
          <LinearGradient pointerEvents="none" colors={['#FFF1DC', '#FFE0BA', '#FFD09A']}
            locations={[0, 0.55, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 21 }} />
          <BoardTexture radius={25} tint="rgba(245,140,40,0.08)" />
          <BoardSheen />
          {/* cream inner frame line + thin teal rim, per the render frame */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 2, right: 2, top: 2, bottom: 2, borderRadius: 21, borderWidth: 3, borderColor: 'rgba(255,251,242,0.95)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 6, right: 6, top: 6, bottom: 6, borderRadius: 18, borderWidth: 2, borderColor: 'rgba(18,181,165,0.65)' }} />
          <Cells2048 cellW={cellW} cellH={cellH} stepX={stepX} stepY={stepY} pad={pad} />
          {tiles.map((t) => (
            <TileView key={t.id} tile={t} cellW={cellW} cellH={cellH} stepX={stepX} stepY={stepY} pad={pad} prog={prog} />
          ))}
          {gainFx ? <GainFx key={gainFx.key} n={gainFx.n} /> : null}
        </Animated.View>
        {over ? (
          <OverlayBanner text={`No moves left — score ${score}`} tone="red" />
        ) : showWin ? (
          <OverlayBanner text="You made 2048! Keep going" />
        ) : hint ? (
          <OverlayBanner text={`Hint: swipe ${DIR_WORD[hint]}`} tone="teal" />
        ) : null}
      </View>

      <Text style={styles.swipeHint}>Swipe to slide · merge matching tiles</Text>
      <Row>
        <Btn label="Undo" disabled={!history.length || locked} onPress={undo} />
        <Btn label="Hint" disabled={over || locked} onPress={() => setHint(hint2048(stateRef.current.board))} />
        <Btn label="New Game" gold={!showWin} onPress={() => reset()} />
        {showWin ? <Btn label="Next Level" gold onPress={nextLevel} /> : null}
        {showWin && !over ? <Btn label="Continue" small onPress={() => setShowWin(false)} /> : null}
      </Row>
      {splash}
    </View>
  );
}

function GainFx({ n }: { n: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [a]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', top: 14, left: 0, right: 0, alignItems: 'center', zIndex: 5,
        opacity: a.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [8, -18] }) }],
      }}
    >
      <Text style={{ fontFamily: FONT2, fontSize: 24, color: '#B97E10', textShadowColor: 'rgba(255,255,255,0.9)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>+{n}</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Memory — solo, or pass-and-play: match to keep your turn            */
/* ------------------------------------------------------------------ */

const MEM_MARKS: MarkKind[] = ['diamond', 'dot', 'tri', 'square', 'star', 'cross', 'sparkle', 'hex', 'heart', 'sun', 'moon', 'spade'];
const MEM_NAMES = ['diamond', 'dot', 'triangle', 'square', 'star', 'cross', 'sparkle', 'hexagon', 'heart', 'sun', 'moon', 'spade'];
const MEM_COLORS = ['#F59E0B', '#EC4899', '#0891B2', '#8B5CF6', '#D97706', '#16A34A', '#C026D3', '#E83A26', '#DB2777', '#EA580C', '#2563EB', '#0D9488'];

type MemLevel = 'easy' | 'classic' | 'hard';
const MEM_PAIRS: Record<MemLevel, number> = { easy: 6, classic: 8, hard: 12 };
// Level tier slowly adds pairs: +1 every 3 tiers, capped at the 12 marks.
// Locked in at deal time (see dealtPairs) so levelling up mid-game can
// never change the win target under the player.
const memPairs = (level: MemLevel, tier: number) =>
  Math.min(12, MEM_PAIRS[level] + Math.floor(Math.min(9, Math.max(0, tier)) / 3));

type MemCard = { id: number; sym: number; flipped: boolean; matched: boolean; owner: 0 | 1 | 2 };
function freshMemory(pairCount: number): MemCard[] {
  const pool = shuffle([...Array(pairCount).keys()]);
  const syms = shuffle([...pool, ...pool]);
  return syms.map((sym, id) => ({ id, sym, flipped: false, matched: false, owner: 0 as const }));
}

/** Treasure-chest card back (bright Memory render): a small 3/4-view
 *  gold-banded teal chest — domed lid, darker right side face, gold base
 *  trim and a small keyhole plate — centred on the teal card, drawn from
 *  Views (no chest sprite exists in assets/sprites). The old front-on,
 *  card-filling lock chest read as a padlock, not the render's chest. */
function ChestBack({ size }: { size: number }) {
  const w = size * 0.8, h = size * 0.66;
  const gold = '#FFC93C', goldDark = '#B97E10', goldLight = '#FFE98A';
  const band = (left: string) => ({
    position: 'absolute' as const, top: 0, bottom: 0, left: left as any,
    width: '11%' as any, backgroundColor: gold,
    borderLeftWidth: 1.5, borderLeftColor: goldLight,
    borderRightWidth: 1.5, borderRightColor: goldDark,
  });
  const rivet = (left: string, top: string) => ({
    position: 'absolute' as const, left: left as any, top: top as any,
    width: Math.max(3, size * 0.04), height: Math.max(3, size * 0.04),
    borderRadius: 999, backgroundColor: '#FFF3B0',
    borderWidth: 1, borderColor: goldDark,
  });
  const side = { transform: [{ skewY: '-28deg' }] };
  return (
    <View pointerEvents="none" style={{ width: w, height: h }}>
      {/* ground shadow */}
      <View style={{ position: 'absolute', left: '7%', right: '1%', bottom: 0, height: h * 0.11, borderRadius: 999, backgroundColor: 'rgba(4,60,66,0.35)' }} />
      {/* right side face, body then lid (skewed parallelograms) */}
      <View style={[side, { position: 'absolute', right: 0, top: h * 0.44, width: w * 0.3, height: h * 0.44, backgroundColor: '#065A63', borderWidth: 2.5, borderColor: gold, borderRightColor: goldDark, borderBottomWidth: 4, borderBottomColor: goldDark, borderBottomRightRadius: 6, overflow: 'hidden' }]}>
        <LinearGradient pointerEvents="none" colors={['#0E7C86', '#065A63', '#03333A']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View style={band('42%')} />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '13%', backgroundColor: gold, borderTopWidth: 1.5, borderTopColor: goldLight }} />
      </View>
      <View style={[side, { position: 'absolute', right: 0, top: h * 0.08, width: w * 0.3, height: h * 0.34, backgroundColor: '#075E66', borderWidth: 2.5, borderColor: gold, borderTopColor: goldLight, borderRightColor: goldDark, borderTopRightRadius: h * 0.3, overflow: 'hidden' }]}>
        <LinearGradient pointerEvents="none" colors={['#15919B', '#075E66', '#04454C']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View style={band('42%')} />
        <View style={{ position: 'absolute', left: '8%', top: '10%', width: '46%', height: '26%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.4)' }} />
      </View>
      {/* front body */}
      <View style={{ position: 'absolute', left: 0, top: h * 0.52, width: w * 0.72, height: h * 0.44, backgroundColor: '#0E7C86', borderWidth: 3, borderColor: gold, borderBottomWidth: 4.5, borderBottomColor: goldDark, borderBottomLeftRadius: 7, borderBottomRightRadius: 4, overflow: 'hidden' }}>
        <LinearGradient pointerEvents="none" colors={['#3ED6C8', '#0E7C86', '#04454C']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View style={band('15%')} />
        <View style={band('74%')} />
        <View style={{ position: 'absolute', left: '6%', top: '10%', width: '32%', height: '20%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.45)' }} />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '13%', backgroundColor: gold, borderTopWidth: 1.5, borderTopColor: goldLight }} />
      </View>
      {/* domed front lid */}
      <View style={{ position: 'absolute', left: 0, top: h * 0.1, width: w * 0.72, height: h * 0.42, backgroundColor: '#0B8C96', borderWidth: 3, borderColor: gold, borderTopColor: goldLight, borderTopLeftRadius: h * 0.42, borderTopRightRadius: h * 0.3, overflow: 'hidden' }}>
        <LinearGradient pointerEvents="none" colors={['#5FE8DC', '#0B8C96', '#055A63']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View style={band('15%')} />
        <View style={band('74%')} />
        <View style={{ position: 'absolute', left: '8%', top: '12%', width: '38%', height: '30%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)' }} />
      </View>
      {/* gold lid-base trim, front + side */}
      <View style={[side, { position: 'absolute', right: -1, top: h * 0.405, width: w * 0.31, height: h * 0.075, backgroundColor: gold, borderWidth: 1.5, borderColor: goldDark, borderTopColor: goldLight, borderRadius: 3, overflow: 'hidden' }]}>
        <LinearGradient pointerEvents="none" colors={['#FFF3B0', gold, '#D98E06']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      </View>
      <View style={{ position: 'absolute', left: -2, top: h * 0.5, width: w * 0.74, height: h * 0.075, backgroundColor: gold, borderWidth: 1.5, borderColor: goldDark, borderTopColor: goldLight, borderRadius: 3, overflow: 'hidden' }}>
        <LinearGradient pointerEvents="none" colors={['#FFF3B0', gold, '#D98E06']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      </View>
      <View style={rivet('4%', '51.5%')} />
      <View style={rivet('64%', '51.5%')} />
      {/* small keyhole plate straddling the trim */}
      <View style={{ position: 'absolute', left: w * 0.305, top: h * 0.47, width: w * 0.13, height: h * 0.2, borderRadius: 4, backgroundColor: gold, borderWidth: 2, borderColor: goldDark, borderTopColor: '#FFF3B0', borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <LinearGradient pointerEvents="none" colors={['#FFF3B0', gold, '#D98E06']} locations={[0, 0.5, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View style={{ width: Math.max(4, size * 0.055), height: Math.max(4, size * 0.055), borderRadius: 999, backgroundColor: '#0B4A57' }} />
        <View style={{ width: Math.max(2.5, size * 0.032), height: size * 0.055, borderRadius: 999, backgroundColor: '#0B4A57', marginTop: 1 }} />
      </View>
      {/* sparkles around the chest */}
      {([[2, 6], [88, 26], [6, 74]] as [number, number][]).map(([sx, sy]) => (
        <View key={`${sx}-${sy}`} style={{ position: 'absolute', left: `${sx}%` as any, top: `${sy}%` as any, width: Math.max(5, size * 0.07), height: Math.max(5, size * 0.07), borderRadius: 1.5, backgroundColor: '#FFE98A', transform: [{ rotate: '45deg' }] }} />
      ))}
    </View>
  );
}


/**
 * True 3D flip: two faces (backfaceVisibility hidden) rotateY 0->180deg
 * with in-out cubic easing on the native driver. The old scaleX squash
 * (linear to 0, swap face, bouncy spring back past full width) read as a
 * jump. Cards also deal in staggered on a new game, peek flips cascade
 * across the grid, and a match swells-then-settles once the flip lands.
 */
const MemoryCardView = React.memo(function MemoryCardView({ card, w, h, peek, index, onFlip }: {
  card: MemCard; w: number; h: number; peek: boolean; index: number; onFlip: (id: number) => void;
}) {
  const faceUp = card.flipped || card.matched || (peek && !card.matched);
  const flipA = useRef(new Animated.Value(faceUp ? 1 : 0)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const prevPeek = useRef(peek);
  const prevMatched = useRef(card.matched);

  useEffect(() => {
    Animated.spring(enter, {
      toValue: 1, useNativeDriver: true, speed: 20, bounciness: 10,
      delay: Math.min(420, index * 28),
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enter]);

  useEffect(() => {
    const cascade = peek !== prevPeek.current; // peek open/close ripples across the grid
    prevPeek.current = peek;
    Animated.timing(flipA, {
      toValue: faceUp ? 1 : 0, duration: 300,
      delay: cascade ? Math.min(360, index * 18) : 0,
      easing: Easing.inOut(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [faceUp, peek, index, flipA]);

  useEffect(() => {
    if (card.matched && !prevMatched.current) {
      Animated.sequence([
        Animated.delay(170), // let the flip land first
        Animated.timing(pop, { toValue: 1.13, duration: 100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 13 }),
      ]).start();
    }
    prevMatched.current = card.matched;
  }, [card.matched, pop]);

  const ownerColor = card.owner === 1 ? P1 : card.owner === 2 ? P2 : V.gold;
  const faceBg = card.matched
    ? (card.owner === 1 ? '#FFE3DE' : card.owner === 2 ? '#D9F5F0' : '#FFF3C4')
    : '#FFFFFF';
  const faceBase = {
    position: 'absolute' as const, left: 0, top: 0, width: w, height: h,
    backfaceVisibility: 'hidden' as const,
  };
  const gem = Math.min(w, h);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={faceUp ? `Card ${MEM_NAMES[card.sym]}` : 'Hidden card'}
      onPress={() => onFlip(card.id)} disabled={faceUp}
    >
      <Animated.View
        style={{
          width: w, height: h,
          opacity: enter.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
          transform: [
            { perspective: 800 },
            { scale: Animated.multiply(
                enter.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }), pop) },
          ],
        }}
      >
        {/* back face */}
        <Animated.View
          style={[styles.memCard, faceBase, {
            backgroundColor: '#0EA5A0', borderColor: '#FFFFFF', borderWidth: 3, borderBottomWidth: 6, borderBottomColor: '#B97E10',
            transform: [{ perspective: 800 }, { rotateY: flipA.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
          }]}
        >
          <LinearGradient pointerEvents="none" colors={GRAD.teal}
            locations={[0, 0.5, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
          <View pointerEvents="none" style={gloss} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '12%', top: '5%', width: '44%', height: '9%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.4)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '10%', right: '10%', bottom: '4%', height: '8%', borderRadius: 999, backgroundColor: 'rgba(4,60,66,0.22)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 4, right: 4, top: 4, bottom: 4, borderRadius: 15, borderWidth: 2.5, borderColor: 'rgba(255,201,60,0.95)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 9, right: 9, top: 9, bottom: 9, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.45)' }} />
          {/* gold diamond studs top/bottom centre, per the render frame */}
          <View pointerEvents="none" style={{ position: 'absolute', left: '50%', top: 2, marginLeft: -4, width: 8, height: 8, borderRadius: 1.5, backgroundColor: '#FFC93C', borderWidth: 1.5, borderColor: '#FFF3B0', transform: [{ rotate: '45deg' }] }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '50%', bottom: 4, marginLeft: -4, width: 8, height: 8, borderRadius: 1.5, backgroundColor: '#FFC93C', borderWidth: 1.5, borderColor: '#FFF3B0', transform: [{ rotate: '45deg' }] }} />
          <ChestBack size={w * 0.9} />
        </Animated.View>
        {/* front face */}
        <Animated.View
          style={[styles.memCard, faceBase, {
            backgroundColor: faceBg,
            borderColor: card.matched ? ownerColor : '#FFFFFF',
            borderWidth: 3, borderBottomWidth: 5,
            borderBottomColor: card.matched ? ownerColor : MEM_COLORS[card.sym],
            transform: [{ perspective: 800 }, { rotateY: flipA.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] }) }],
          }]}
        >
          <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.5)', 'rgba(255,240,220,0)', 'rgba(185,126,16,0.10)']}
            locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
          <View pointerEvents="none" style={{ position: 'absolute', width: gem * 0.86, height: gem * 0.86, borderRadius: 999, backgroundColor: card.matched ? 'rgba(255,201,60,0.35)' : 'rgba(255,227,194,0.65)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 4, right: 4, top: 4, bottom: 4, borderRadius: 15, borderWidth: 2, borderColor: 'rgba(255,201,60,0.75)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', right: '16%', top: '12%', width: 7, height: 7, backgroundColor: '#FFC93C', transform: [{ rotate: '45deg' }] }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: '14%', top: '6%', width: '40%', height: '9%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.75)' }} />
          <Mark kind={MEM_MARKS[card.sym]} size={gem * 0.68} color={MEM_COLORS[card.sym]} bg={faceBg} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

export function MemoryGame() {
  const { tier, award: awardRaw, advance: advanceRaw } = useLevel('memory');
  const award = PROOF ? (_n: number) => {} : awardRaw; // proof never writes XP/progress
  const advance = PROOF ? async () => 1 : advanceRaw;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { noteSolve, splash } = useMotivation();
  const avail = useAvail(248); // stats/mode/status overlay the grid; big trio below
  const [level, setLevel] = useStoredState<MemLevel>('ac-memory-level', 'classic', oneOf('easy', 'classic', 'hard'), 'classic');
  const [mode, setMode] = useStoredState<Mode>('ac-memory-mode', 'solo', oneOf('solo', 'duo'), 'solo');
  const [pairCount, setPairCount] = useState(8); // pairs in the current deal
  const cols = 4;
  const rows = Math.ceil((pairCount * 2) / cols);
  const gap = 8;
  // Hero grid (render 07): bleed into the shell padding so cards span
  // ~95% of the phone width, and stretch taller (1.42 ratio) to fill
  // the height the old stats row + status bar used to take.
  const cellW = Math.max(44, Math.floor((Math.min(avail.width, 480) - 18 - gap * (cols - 1)) / cols));
  const cellH = Math.max(44, Math.floor(Math.min(
    cellW * 1.42,
    (avail.h - gap * (rows - 1)) / rows,
  )));

  const [cards, setCards] = useState<MemCard[]>(() => freshMemory(8));
  const [moves, setMoves] = useState(0);
  const [pairs, setPairs] = useState(0);
  useEffect(() => { setTension(pairCount-pairs===1 ? 0.75 : 0); return () => setTension(0); }, [pairs, pairCount]);
  const [secs, setSecs] = useState(0);
  const [started, setStarted] = useState(false);
  const [peek, setPeek] = useState(false);
  const [peeksLeft, setPeeksLeft] = useState(1);
  const [gameId, setGameId] = useState(0);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [duoScore, setDuoScore] = useState({ p1: 0, p2: 0 });
  const [duoTally, setDuoTally] = useStoredState('ac-memory-tally2p', { p1: 0, p2: 0, d: 0 }, undefined, { p1: 0, p2: 0, d: 0 });
  const [best, updateBest] = useBest(level === 'classic' ? 'memory' : `memory-${level}`);

  const cardsRef = useRef(cards);
  const openRef = useRef<number[]>([]);
  const lockRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const movesRef = useRef(0);
  const secsRef = useRef(0);
  const pairsRef = useRef(0);
  const turnRef = useRef<1 | 2>(1);
  const scoreRef = useRef({ p1: 0, p2: 0 });
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const countedRef = useRef(false);
  const genRef = useRef(0);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
  }, []);

  const advanceGenRef = useRef(0);
  const reset = useCallback((pc: number) => {
    advanceGenRef.current += 1;
    genRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    openRef.current = [];
    lockRef.current = false;
    movesRef.current = 0;
    secsRef.current = 0;
    pairsRef.current = 0;
    turnRef.current = 1;
    scoreRef.current = { p1: 0, p2: 0 };
    countedRef.current = false;
    setPairCount(pc);
    const dealt = freshMemory(pc);
    cardsRef.current = dealt;
    setCards(dealt);
    setMoves(0);
    setSecs(0);
    setStarted(false);
    setPeek(false);
    setPeeksLeft(pc <= 6 ? 2 : 1);
    setPairs(0);
    setTurn(1);
    setDuoScore({ p1: 0, p2: 0 });
    setGameId((g) => g + 1);
  }, []);

  // Re-deal when level/mode changes (including stored values loading in).
  const firstDeal = useRef(true);
  const userDealChange = useRef(false); // chip tap vs stored value landing
  useEffect(() => {
    if (firstDeal.current) {
      firstDeal.current = false;
      if (level === 'classic' && mode === 'solo' && memPairs(level, tierRef.current) === 8) return;
    }
    // Stored level/mode landing after the player already flipped a card
    // must not wipe the deal under them (a chip tap still re-deals).
    const user = userDealChange.current;
    userDealChange.current = false;
    if (!user && (movesRef.current > 0 || pairsRef.current > 0 || openRef.current.length > 0)) return;
    reset(memPairs(level, tierRef.current));
  }, [level, mode, reset]);
  // Tier loads async: if it arrives before the first flip, re-deal at the
  // tier size. Once play has started the deal (and win target) is locked.
  useEffect(() => {
    if (movesRef.current === 0 && pairsRef.current === 0 && openRef.current.length === 0) {
      const want = memPairs(level, tier);
      if (want !== pairCount) reset(want);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier]);

  const won = pairs === pairCount;

  useEffect(() => {
    if (!started || won) return;
    const id = setInterval(() => { secsRef.current += 1; setSecs(secsRef.current); }, 1000);
    return () => clearInterval(id);
  }, [started, won]);

  const doPeek = () => {
    // Solo only: in 2-player a peek would show both players the board.
    if (modeRef.current !== 'solo' || peek || peeksLeft <= 0 || lockRef.current || openRef.current.length > 0 || won) return;
    setPeeksLeft((n) => n - 1);
    movesRef.current += 2; // peek costs 2 moves
    setMoves(movesRef.current);
    setStarted(true);
    playGameSound('memory', 'tap');
    setPeek(true);
    lockRef.current = true;
    const gen = genRef.current;
    peekTimerRef.current = setTimeout(() => {
      if (genRef.current !== gen) return;
      setPeek(false);
      lockRef.current = false;
    }, 1200);
  };

  const flip = useCallback((id: number) => {
    if (lockRef.current || peek) return;
    if (openRef.current.includes(id)) return; // fast double-tap must not pair a card with itself
    const card = cardsRef.current[id];
    if (!card || card.flipped || card.matched) return;
    // Second card of a pair resolves immediately: its sound is the
    // match/miss sound below, not a flip on top of it.
    if (openRef.current.length === 0) playGameSound('memory', 'flip');
    setStarted(true);
    // cardsRef is authoritative: two taps in one frame cannot unflip each other.
    const next = cardsRef.current.map((c) => (c.id === id ? { ...c, flipped: true } : c));
    cardsRef.current = next;
    setCards(next);
    openRef.current = [...openRef.current, id];
    if (openRef.current.length < 2) return;

    const [a, b] = openRef.current;
    openRef.current = [];
    movesRef.current += 1;
    setMoves(movesRef.current);
    const duo = modeRef.current === 'duo';
    const who = turnRef.current;

    if (next[a].sym === next[b].sym) {
      const isFinal = pairsRef.current + 1 === pairCount;
      // Sparkle in the matched symbol's colour, before the sound so the
      // central success burst is throttled out instead of doubling.
      burst('sparkle', { count: 20, power: 0.85, colors: [MEM_COLORS[next[a].sym], V.gold, V.cream] });
      playGameSound('memory', isFinal ? 'win' : 'success');
      noteSolve(); // splash only after >4.5s of thinking
      award(duo ? 2 : 3); // per match; finite pairs per deal, no farm loop
      const matched = next.map((c) =>
        c.id === a || c.id === b ? { ...c, matched: true, owner: (duo ? who : 0) as 0 | 1 | 2 } : c);
      cardsRef.current = matched;
      setCards(matched);
      const newPairs = pairsRef.current + 1;
      pairsRef.current = newPairs;
      setPairs(newPairs);
      if (duo) {
        scoreRef.current = who === 1
          ? { ...scoreRef.current, p1: scoreRef.current.p1 + 1 }
          : { ...scoreRef.current, p2: scoreRef.current.p2 + 1 };
        setDuoScore(scoreRef.current);
        // Match = go again: turn does not change.
      }
      if (newPairs === pairCount && !countedRef.current) {
        countedRef.current = true;
        award(duo ? 10 : 20); // completion bonus, once per deal
        if (duo) {
          const s = scoreRef.current;
          setDuoTally((t) => { const cur = saneDuo(t); return {
            p1: cur.p1 + (s.p1 > s.p2 ? 1 : 0),
            p2: cur.p2 + (s.p2 > s.p1 ? 1 : 0),
            d: cur.d + (s.p1 === s.p2 ? 1 : 0),
          }; });
        } else {
          updateBest(Math.max(0, pairCount * 25 - movesRef.current * 5 - Math.floor(secsRef.current / 2)));
        }
      }
    } else {
      playGameSound('memory', 'error');
      lockRef.current = true;
      const gen = genRef.current;
      timerRef.current = setTimeout(() => {
        if (genRef.current !== gen) return;
        lockRef.current = false;
        const back = cardsRef.current.map((c) => (c.id === a || c.id === b ? { ...c, flipped: false } : c));
        cardsRef.current = back;
        setCards(back);
        if (duo) {
          turnRef.current = who === 1 ? 2 : 1; // miss = pass the device
          setTurn(turnRef.current);
        }
      }, 880);
    }
  }, [pairCount, peek, award, noteSolve, updateBest, setDuoTally]);

  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    const gen = advanceGenRef.current;
    try { const lvl = await advance(); if (advanceGenRef.current === gen) reset(memPairs(level, tierForLevel(lvl))); } finally { advancingRef.current = false; }
  };
  const duo = mode === 'duo';
  const status = won
    ? duo
      ? duoScore.p1 === duoScore.p2
        ? `It's a tie ${duoScore.p1}-${duoScore.p2}!`
        : `Player ${duoScore.p1 > duoScore.p2 ? 1 : 2} wins ${Math.max(duoScore.p1, duoScore.p2)}-${Math.min(duoScore.p1, duoScore.p2)}!`
      : `All pairs in ${moves} moves · ${fmtTime(secs)}!`
    : duo
      ? `Player ${turn}'s turn — match to go again · ${pairCount - pairs} left`
      : `Find all ${pairCount} pairs${best ? ` · best ${best} pts` : ''}`;

  return (
    <View style={styles.wrap}>
      <View style={{ position: 'relative', marginTop: 12, marginBottom: 16 }}>
        <View style={[styles.memGrid, { width: cellW * cols + gap * (cols - 1), gap }]}>
          {/* No overflow:'hidden' here: matched cards pop to 1.13 scale and
              edge cards would clip. BoardTexture clips itself to its radius. */}
          <LinearGradient pointerEvents="none" colors={['#FFE8D6', '#FFDCEC', '#E4DCFF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', left: -6, right: -6, top: -6, bottom: -6, borderRadius: 24, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' }} />
          <BoardTexture radius={20} tint="rgba(185,126,16,0.10)" />
          {cards.map((card, i) => (
            <MemoryCardView key={`${gameId}-${card.id}`} card={card} w={cellW} h={cellH} peek={peek} index={i} onFlip={flip} />
          ))}
        </View>
        {/* Quiet overlay chips straddling the grid's top edge (render 07
            has no stats row): moves/pairs/time left, mode + pairs right.
            All controls stay tappable; chips sit above the card backs. */}
        <View style={{ position: 'absolute', top: -12, left: 2, zIndex: 5 }}>
          {duo ? (
            <StatStrip items={[
              { label: 'P1', value: duoScore.p1 },
              { label: 'P2', value: duoScore.p2 },
              { label: 'Rounds', value: `${saneDuo(duoTally).p1}-${saneDuo(duoTally).p2}` },
            ]} />
          ) : (
            <StatStrip items={[
              { label: 'Moves', value: moves },
              { label: 'Pairs', value: `${pairs}/${pairCount}` },
              { label: '', value: fmtTime(secs) },
            ]} />
          )}
        </View>
        <View style={{ position: 'absolute', top: -12, right: 2, zIndex: 5, flexDirection: 'row', gap: 4 }}>
          <Segmented value={mode} onChange={(m: Mode) => { userDealChange.current = true; setMode(m); }} options={[
            { value: 'solo', label: 'Solo' }, { value: 'duo', label: '2P', a11y: '2 Players' },
          ]} />
          <Segmented value={level} onChange={(l: MemLevel) => { userDealChange.current = true; setLevel(l); }} options={
            (['easy', 'classic', 'hard'] as MemLevel[]).map((l) => ({
              value: l, label: String(memPairs(l, tier)),
              a11y: `${l[0].toUpperCase() + l.slice(1)} - ${memPairs(l, tier)} pairs`,
            }))
          } />
        </View>
        {/* Status pill straddling the grid's bottom edge, not a layout row */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: -15, alignItems: 'center', zIndex: 5 }}>
          <View style={{ transform: [{ scale: 0.9 }] }}>
            <TurnBar color={won ? V.gold : duo ? (turn === 1 ? P1 : P2) : V.teal} text={status} />
          </View>
        </View>
      </View>

      {/* Render bottom trio: big glossy Hint / New Game / Next pills.
          Hint is the peek power (same interstitialPowers placement as the
          old Peek label); Next Level stays visible but disabled until the
          board is cleared, so it can never fire its ad early. */}
      <Row>
        {!duo ? (
          <Btn label={`Hint (${peeksLeft})`} disabled={peeksLeft <= 0 || peek || won} onPress={doPeek} />
        ) : (
          <Btn label="Reset Rounds" onPress={() => { setDuoTally({ p1: 0, p2: 0, d: 0 }); reset(memPairs(level, tier)); }} />
        )}
        <Btn label="New Game" onPress={() => reset(memPairs(level, tier))} />
        <Btn label="Next Level" gold disabled={!won} onPress={nextLevel} />
      </Row>
      {splash}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Tic Tac Toe — minimax AI, or pass-and-play                          */
/* ------------------------------------------------------------------ */

type Mark = '' | 'X' | 'O';
const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
function tttWinner(b: Mark[]): { mark: Mark; line: number[] } | null {
  for (const line of TTT_LINES) {
    const [a, c, d] = line;
    if (b[a] !== '' && b[a] === b[c] && b[a] === b[d]) return { mark: b[a], line };
  }
  return null;
}
function tttMinimax(b: Mark[], isAI: boolean, depth: number): number {
  const w = tttWinner(b);
  if (w) return w.mark === 'O' ? 10 - depth : depth - 10;
  if (b.every((v) => v !== '')) return 0;
  let best = isAI ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    b[i] = isAI ? 'O' : 'X';
    const score = tttMinimax(b, !isAI, depth + 1);
    b[i] = '';
    best = isAI ? Math.max(best, score) : Math.min(best, score);
  }
  return best;
}
function tttBestMove(b: Mark[]): number {
  let bestScore = -Infinity;
  let choices: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    const copy = [...b];
    copy[i] = 'O';
    const score = tttMinimax(copy, false, 0);
    if (score > bestScore) { bestScore = score; choices = [i]; }
    else if (score === bestScore) choices.push(i);
  }
  return choices[rnd(choices.length)];
}

/** Best move for the player (X): minimise the O-centric minimax score. */
function tttHintMove(b: Mark[]): number {
  let bestScore = Infinity;
  let choices: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    const copy = [...b];
    copy[i] = 'X';
    const score = tttMinimax(copy, true, 0);
    if (score < bestScore) { bestScore = score; choices = [i]; }
    else if (score === bestScore) choices.push(i);
  }
  return choices.length ? choices[rnd(choices.length)] : -1;
}

type TttDiff = 'easy' | 'medium' | 'hard';
const TTT_BLUNDER: Record<TttDiff, number> = { easy: 0.65, medium: 0.32, hard: 0 };
// Level tier slowly sharpens the AI: blunder rate -3pts per tier
// (easy 65% to 38%, medium 32% to 5% by tier 9; hard is already perfect).
const tttBlunder = (diff: TttDiff, tier: number) =>
  Math.max(0, TTT_BLUNDER[diff] - Math.min(9, Math.max(0, tier)) * 0.03);

/**
 * One square: press squash spring, gold win fill fades in (was a one-frame
 * background teleport), hint ring pulses, last-move ring fades in.
 * The mark itself pops via Pop (scale+rotate+fade spring).
 */
/* Chunky glossy X (saturated red sprite) / O (teal ring sprite), render 08. */
function TttMark({ mark, size }: { mark: 'X' | 'O'; size: number }) {
  const d = mark === 'X' ? size * 1.04 : size * 0.98;
  return (
    <Image source={mark === 'X' ? SPR.tttX : SPR.tttO} resizeMode="contain"
      style={{ width: d, height: d, opacity: 1 }} />
  );
}

const TttCell = React.memo(function TttCell({ mark, cellW, cellH, inLine, hinted, isLast, popKey, disabled, label, onPress }: {
  mark: Mark; cellW: number; cellH: number; inLine: boolean; hinted: boolean; isLast: boolean;
  popKey: string; disabled: boolean; label: string; onPress: () => void;
}) {
  const press = useRef(new Animated.Value(1)).current;
  const winA = useRef(new Animated.Value(0)).current;
  const hintA = useRef(new Animated.Value(0)).current;
  const lastA = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(winA, { toValue: inLine ? 1 : 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [inLine, winA]);
  useEffect(() => {
    Animated.timing(lastA, { toValue: isLast && !inLine ? 1 : 0, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [isLast, inLine, lastA]);
  useEffect(() => {
    if (!hinted) { Animated.timing(hintA, { toValue: 0, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(hintA, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(hintA, { toValue: 0.25, duration: 420, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [hinted, hintA]);
  const ring = { position: 'absolute' as const, left: 0, top: 0, right: 0, bottom: 0, borderRadius: 21 };
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label}
      onPress={onPress} disabled={disabled}
      onPressIn={() => Animated.spring(press, { toValue: 0.93, useNativeDriver: true, speed: 42, bounciness: 7 }).start()}
      onPressOut={() => Animated.spring(press, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 11 }).start()}
    >
      <Animated.View
        style={[styles.tttCell, {
          width: cellW, height: cellH, backgroundColor: V.cell, borderColor: '#CDEEE8', borderWidth: 2.5, borderTopColor: '#FFFFFF', borderBottomWidth: 5, borderBottomColor: 'rgba(185,126,16,0.45)',
          transform: [{ scale: press }],
        }]}
      >
        <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FFF8E8', '#FFEFD2']}
          locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View pointerEvents="none" style={{ position: 'absolute', left: '10%', top: '5%', width: '48%', height: '13%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.85)' }} />
        <GlassShine radius={21} />
        <Animated.View pointerEvents="none" style={[ring, { backgroundColor: 'rgba(255,201,60,0.38)', opacity: winA }]} />
        <Animated.View pointerEvents="none" style={[ring, { borderWidth: 2.5, borderColor: 'rgba(185,126,16,0.65)', opacity: lastA }]} />
        <Animated.View pointerEvents="none" style={[ring, { borderWidth: 3.5, borderColor: V.teal, opacity: hintA }]} />
        {mark !== '' ? (
          <Pop popKey={popKey}>
            <TttMark mark={mark} size={cellW * 1.0} />
          </Pop>
        ) : (
          <View pointerEvents="none" style={{ width: cellW * 0.13, height: cellW * 0.13, borderRadius: 3, backgroundColor: 'rgba(255,201,60,0.28)', borderWidth: 1.5, borderColor: 'rgba(185,126,16,0.3)', transform: [{ rotate: '45deg' }] }} />
        )}
      </Animated.View>
    </Pressable>
  );
});

export function TicTacToeGame() {
  const { tier, award: awardRaw, advance: advanceRaw } = useLevel('tictac');
  const award = PROOF ? (_n: number) => {} : awardRaw; // proof never writes XP/progress
  const advance = PROOF ? async () => 1 : advanceRaw;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const avail = useAvail(338); // large X/O score pills + compact chips row
  const cellW = Math.floor((avail.w - 16) / 3);
  const cellH = Math.floor(Math.min(cellW * 1.14, (avail.h - 16) / 3));

  const [board, setBoard] = useState<Mark[]>(() => (PROOF ? ['X', 'O', '', 'O', 'X', '', '', 'O', 'X'] : new Array<Mark>(9).fill('')));
  const [mode, setMode] = useStoredState<Mode>('ac-ttt-mode', 'solo', oneOf('solo', 'duo'), 'solo');
  const [tally, setTally] = useStoredState('ac-ttt-tally', { w: 0, d: 0, l: 0 }, undefined, { w: 3, d: 0, l: 2 });
  const [duoTally, setDuoTally] = useStoredState('ac-ttt-tally2p', { w: 0, d: 0, l: 0 }, undefined, { w: 3, d: 0, l: 2 }); // w=X rounds, l=O rounds
  const [diff, setDiff] = useStoredState<TttDiff>('ac-ttt-diff', 'medium', oneOf('easy', 'medium', 'hard'), 'medium');
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [aiTurn, setAiTurn] = useState(false);
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [lastMove, setLastMove] = useState(PROOF ? 8 : -1);
  const [hint, setHint] = useState(-1);
  const [history, setHistory] = useState<{ board: Mark[]; turn: 'X' | 'O' }[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockRef = useRef(false);
  const roundRef = useRef(0);
  const nextStarterRef = useRef<'X' | 'O'>('O'); // X opens round 1, then alternate
  // Authoritative board/turn for tap handlers: in 2-player there is no AI
  // lock, so two near-simultaneous taps (multi-touch) would otherwise both
  // read the same stale board closure and one mark would overwrite the other.
  const boardRef = useRef(board);
  boardRef.current = board;
  const turnRef = useRef(turn);
  turnRef.current = turn;

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const win = tttWinner(board);
  const full = board.every((v) => v !== '');
  const roundOver = win !== null || full;
  const duo = mode === 'duo';
  const soloTally = saneTally(tally);
  const duoT = saneTally(duoTally);

  /** Record a finished board exactly once (called only on the deciding move). */
  const finishIfOver = useCallback((b: Mark[]): boolean => {
    const w = tttWinner(b);
    const isDuo = modeRef.current === 'duo';
    if (w) {
      if (isDuo) {
        setDuoTally((t) => { const s = saneTally(t); return w.mark === 'X' ? { ...s, w: s.w + 1 } : { ...s, l: s.l + 1 }; });
      } else {
        setTally((t) => { const s = saneTally(t); return w.mark === 'X' ? { ...s, w: s.w + 1 } : { ...s, l: s.l + 1 }; });
      }
      // Stars over the winning line (skipped when the AI wins solo — the
      // error smoke covers that); confetti still comes from the win sound.
      if (isDuo || w.mark === 'X') {
        burst('stars', { count: 24, power: 1, colors: [V.gold, w.mark === 'X' ? V.red : V.teal, '#FFFFFF'] });
      }
      playGameSound('tictac', isDuo || w.mark === 'X' ? 'win' : 'error');
      // Once per round (finishIfOver only runs on the deciding move and
      // undo is blocked after it): win pays most, a loss still pays a token.
      award(isDuo ? 8 : w.mark === 'X' ? 15 : 2);
      return true;
    }
    if (b.every((v) => v !== '')) {
      if (isDuo) setDuoTally((t) => { const s = saneTally(t); return { ...s, d: s.d + 1 }; });
      else setTally((t) => { const s = saneTally(t); return { ...s, d: s.d + 1 }; });
      playGameSound('tictac', 'success');
      award(isDuo ? 4 : 6);
      return true;
    }
    return false;
  }, [setTally, setDuoTally, award]);

  const scheduleAi = useCallback((from: Mark[]) => {
    setAiTurn(true);
    turnRef.current = 'O';
    setTurn('O');
    lockRef.current = true;
    const round = roundRef.current;
    timerRef.current = setTimeout(() => {
      if (roundRef.current !== round) return;
      const empties = from.map((v, idx) => (v === '' ? idx : -1)).filter((x) => x >= 0);
      if (empties.length === 0) { setAiTurn(false); lockRef.current = false; return; }
      const move = Math.random() < tttBlunder(diffRef.current, tierRef.current)
        ? empties[rnd(empties.length)]
        : tttBestMove(from);
      const after = [...from];
      after[move] = 'O';
      boardRef.current = after;
      setBoard(after);
      setLastMove(move);
      setAiTurn(false);
      lockRef.current = false;
      turnRef.current = 'X';
      setTurn('X');
      if (!finishIfOver(after)) playGameSound('tictac', 'move');
    }, 380);
  }, [finishIfOver]);

  const play = (i: number) => {
    const curBoard = boardRef.current;
    if (lockRef.current || aiTurn || tttWinner(curBoard) || curBoard.every((v) => v !== '') || curBoard[i] !== '') return;
    const mark: 'X' | 'O' = duo ? turnRef.current : 'X';
    lockRef.current = true;
    setHint(-1);
    setHistory((h) => [...h, { board: curBoard, turn: mark }]);
    const next = [...curBoard];
    next[i] = mark;
    boardRef.current = next;
    setBoard(next);
    setLastMove(i);
    if (finishIfOver(next)) { lockRef.current = false; return; }
    playGameSound('tictac', 'move');
    if (duo) {
      turnRef.current = mark === 'X' ? 'O' : 'X';
      setTurn(turnRef.current);
      lockRef.current = false;
    } else {
      scheduleAi(next);
    }
  };

  const undo = () => {
    // Solo: take back your move + the AI reply. 2P: take back one move.
    // Never after the round ends — the tally is already recorded.
    if (aiTurn || roundOver || history.length === 0) return;
    const prev = history[history.length - 1];
    boardRef.current = prev.board;
    turnRef.current = prev.turn;
    setBoard(prev.board);
    setTurn(prev.turn);
    setHistory(history.slice(0, -1));
    setLastMove(-1);
    setHint(-1);
  };

  const advanceGenRef = useRef(0);
  const newRound = useCallback((forMode: Mode) => {
    advanceGenRef.current += 1;
    roundRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    const empty = new Array<Mark>(9).fill('');
    boardRef.current = empty;
    setBoard(empty);
    setHint(-1);
    setHistory([]);
    setLastMove(-1);
    setAiTurn(false);
    lockRef.current = false;
    // Alternate who opens — first move is a real advantage in TTT.
    const starter = nextStarterRef.current;
    nextStarterRef.current = starter === 'X' ? 'O' : 'X';
    turnRef.current = starter;
    setTurn(starter);
    if (forMode === 'solo' && starter === 'O') scheduleAi(empty);
  }, [scheduleAi]);

  const changeMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    modeRef.current = m;
    nextStarterRef.current = 'X';
    newRound(m);
  };
  const changeDiff = (d: TttDiff) => {
    if (d === diff) return;
    setDiff(d);
    diffRef.current = d;
    if (boardRef.current.some((v) => v !== '') && !roundOver) newRound('solo'); // no mid-round strength swap
  };
  // Stored mode landing after the player already started a round must not
  // flip the game type mid-round: keep the mode they are playing. On an
  // untouched board, adopt it with a fresh round.
  useEffect(() => {
    if (modeRef.current === mode) return;
    if (boardRef.current.some((v) => v !== '')) { setMode(modeRef.current); return; }
    modeRef.current = mode;
    nextStarterRef.current = 'X';
    newRound(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    const gen = advanceGenRef.current;
    try { await advance(); if (advanceGenRef.current === gen) newRound(modeRef.current); } finally { advancingRef.current = false; }
  };

  const status = win
    ? duo ? `Player ${win.mark === 'X' ? '1 (X)' : '2 (O)'} wins!` : win.mark === 'X' ? 'You win this round!' : 'AI wins this round'
    : full ? "It's a draw"
    : duo ? `Player ${turn === 'X' ? '1' : '2'}'s turn (${turn})`
    : aiTurn ? 'AI is thinking...'
    : board.every((v) => v === '') ? 'Your move — you open (X)' : 'Your move — you are X';
  const turnColor = win ? V.gold : (duo ? turn : aiTurn ? 'O' : 'X') === 'X' ? V.red : V.teal;

  return (
    <View style={styles.wrap}>
      <View style={{ flexDirection: 'row', gap: 12, width: cellW * 3 + 16, alignSelf: 'center' }}>
        <DuoPill large colors={['#FF8A70', '#FF4A3D', '#D92B1C']} value={duo ? duoT.w : soloTally.w}
          badge={<Text style={[styles.duoBadge, { fontSize: 36 }]}>X</Text>} />
        <DuoPill large colors={['#2ED3C0', '#00A99A', '#078A8A']} value={duo ? duoT.l : soloTally.l}
          badge={<Text style={[styles.duoBadge, { fontSize: 36 }]}>O</Text>} />
      </View>
      <View style={styles.compactRow}>
        <StatStrip items={[{ label: 'Draws', value: duo ? duoT.d : soloTally.d }]} />
        <Segmented value={mode} onChange={changeMode} options={[
          { value: 'solo', label: 'AI', a11y: 'Vs AI' }, { value: 'duo', label: '2P', a11y: '2 Players' },
        ]} />
        {!duo ? (
          <Segmented value={diff} onChange={changeDiff} options={[
            { value: 'easy', label: 'E', a11y: 'Easy' },
            { value: 'medium', label: 'M', a11y: 'Medium' },
            { value: 'hard', label: 'H', a11y: 'Hard' },
          ]} />
        ) : null}
      </View>

      <View style={[styles.tttGrid, { width: cellW * 3 + 16, borderRadius: 26, padding: 0 }]}>
        {/* White/gold glossy frame + teal grid bars (render 08), replacing
            the solid teal slab so the cream cells sit in a bright frame. */}
        <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FFF6E4', '#FFE9C9']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
          style={{ position: 'absolute', left: -10, right: -10, top: -10, bottom: -10, borderRadius: 30, borderWidth: 3, borderColor: 'rgba(255,201,60,0.9)', borderTopColor: '#FFFFFF', borderBottomWidth: 7, borderBottomColor: '#0B8C96', shadowColor: '#0B4A57', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 6, elevation: 3 }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 18, right: 18, top: -7, height: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)' }} />
        {([cellW + 1, cellW * 2 + 9] as number[]).map((x) => (
          <View key={`v${x}`} pointerEvents="none" style={{ position: 'absolute', left: x, top: 2, width: 6, height: cellH * 3 + 12, borderRadius: 999, backgroundColor: '#12B5A5' }} />
        ))}
        {([cellH + 1, cellH * 2 + 9] as number[]).map((y) => (
          <View key={`h${y}`} pointerEvents="none" style={{ position: 'absolute', top: y, left: 2, height: 6, width: cellW * 3 + 12, borderRadius: 999, backgroundColor: '#12B5A5' }} />
        ))}
        <BoardTexture radius={20} tint="rgba(18,181,165,0.08)" />
        {board.map((mark, i) => (
          <TttCell
            key={i}
            mark={mark}
            cellW={cellW} cellH={cellH}
            inLine={win !== null && win.line.includes(i)}
            hinted={i === hint}
            isLast={i === lastMove}
            popKey={`${roundRef.current}-${i}-${mark}`}
            disabled={mark !== '' || aiTurn || roundOver}
            label={`Square ${i + 1}${mark ? `, ${mark}` : ', empty'}`}
            onPress={() => play(i)}
          />
        ))}
        {win ? (() => {
          const c = (i: number) => ({ x: (i % 3) * (cellW + 8) + cellW / 2, y: Math.floor(i / 3) * (cellH + 8) + cellH / 2 });
          const a = c(win.line[0]), b = c(win.line[2]);
          const len = Math.hypot(b.x - a.x, b.y - a.y) + cellW * 0.6;
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          return (
            <LinearGradient pointerEvents="none" colors={['#FFE98A', '#FFC93C', '#E09A06']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
              style={{ position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 6, width: len, height: 12, borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', zIndex: 5, transform: [{ rotate: `${ang}rad` }] }} />
          );
        })() : null}
      </View>

      <TurnBar color={turnColor} text={status} />
      <Row>
        {!duo ? <Btn label="Hint" small disabled={aiTurn || roundOver} onPress={() => setHint(tttHintMove(board))} /> : null}
        <Btn label="Undo" small disabled={aiTurn || roundOver || history.length === 0} onPress={undo} />
        {win && (duo || win.mark === 'X') ? (
          <Btn label="Next Level" gold onPress={nextLevel} />
        ) : null}
        <Btn label="New Round" small gold={!(win && (duo || win.mark === 'X'))} onPress={() => newRound(mode)} />
        <Btn
          label="Reset Tally"
          small
          onPress={() => {
            if (duo) setDuoTally({ w: 0, d: 0, l: 0 }); else setTally({ w: 0, d: 0, l: 0 });
            nextStarterRef.current = 'X';
            newRound(mode);
          }}
        />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Connect 4 — alpha-beta AI, or pass-and-play                         */
/* ------------------------------------------------------------------ */

const C4_COLS = 7;
const C4_ROWS = 6;
type Disc = 0 | 1 | 2; // 1 = player 1 / you, 2 = player 2 / AI
const c4Idx = (r: number, c: number) => r * C4_COLS + c;

function c4DropRow(b: Disc[], col: number): number {
  for (let r = C4_ROWS - 1; r >= 0; r--) if (b[c4Idx(r, col)] === 0) return r;
  return -1;
}
function c4WinLine(b: Disc[], who: Disc): number[] | null {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      if (b[c4Idx(r, c)] !== who) continue;
      for (const [dr, dc] of dirs) {
        const line = [c4Idx(r, c)];
        for (let k = 1; k < 4; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS || b[c4Idx(rr, cc)] !== who) break;
          line.push(c4Idx(rr, cc));
        }
        if (line.length === 4) return line;
      }
    }
  }
  return null;
}
/** Win check restricted to lines through one disc — the minimax hot path. */
function c4WinThrough(b: Disc[], idx: number, who: Disc): boolean {
  const r0 = Math.floor(idx / C4_COLS);
  const c0 = idx % C4_COLS;
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (const [dr, dc] of dirs) {
    let count = 1;
    for (const sign of [1, -1]) {
      for (let k = 1; k < 4; k++) {
        const r = r0 + dr * k * sign;
        const c = c0 + dc * k * sign;
        if (r < 0 || r >= C4_ROWS || c < 0 || c >= C4_COLS || b[c4Idx(r, c)] !== who) break;
        count++;
      }
    }
    if (count >= 4) return true;
  }
  return false;
}
// All 69 four-cell windows, precomputed once for the evaluator.
const C4_WINDOWS: number[][] = (() => {
  const wins: number[][] = [];
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      for (const [dr, dc] of dirs) {
        const win: number[] = [];
        for (let k = 0; k < 4; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS) { win.length = 0; break; }
          win.push(c4Idx(rr, cc));
        }
        if (win.length === 4) wins.push(win);
      }
    }
  }
  return wins;
})();

function c4Evaluate(b: Disc[]): number {
  let score = 0;
  for (let r = 0; r < C4_ROWS; r++) if (b[c4Idx(r, 3)] === 2) score += 8;
  for (const win of C4_WINDOWS) {
    let mine = 0;
    let theirs = 0;
    for (let k = 0; k < 4; k++) {
      const v = b[win[k]];
      if (v === 2) mine++;
      else if (v === 1) theirs++;
    }
    const empty = 4 - mine - theirs;
    if (mine === 4) score += 100000;
    else if (theirs === 4) score -= 100000;
    else if (mine === 3 && empty === 1) score += 120;
    else if (theirs === 3 && empty === 1) score -= 140;
    else if (mine === 2 && empty === 2) score += 14;
    else if (theirs === 2 && empty === 2) score -= 16;
  }
  return score;
}
const C4_ORDER = [3, 2, 4, 1, 5, 0, 6];
function c4Minimax(b: Disc[], depth: number, alpha: number, beta: number, aiTurn: boolean, lastIdx = -1): number {
  if (lastIdx >= 0) {
    // Only the player who just moved can have completed four.
    if (aiTurn ? c4WinThrough(b, lastIdx, 1) : c4WinThrough(b, lastIdx, 2)) {
      return aiTurn ? -1000000 - depth : 1000000 + depth;
    }
  } else {
    if (c4WinLine(b, 2)) return 1000000 + depth;
    if (c4WinLine(b, 1)) return -1000000 - depth;
  }
  if (depth === 0 || b.every((v) => v !== 0)) return c4Evaluate(b);
  if (aiTurn) {
    let best = -Infinity;
    for (const col of C4_ORDER) {
      const r = c4DropRow(b, col);
      if (r < 0) continue;
      b[c4Idx(r, col)] = 2;
      best = Math.max(best, c4Minimax(b, depth - 1, alpha, beta, false, c4Idx(r, col)));
      b[c4Idx(r, col)] = 0;
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const col of C4_ORDER) {
    const r = c4DropRow(b, col);
    if (r < 0) continue;
    b[c4Idx(r, col)] = 1;
    best = Math.min(best, c4Minimax(b, depth - 1, alpha, beta, true, c4Idx(r, col)));
    b[c4Idx(r, col)] = 0;
    beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  return best;
}
type C4Diff = 'easy' | 'medium' | 'hard';
const C4_AI: Record<C4Diff, { depth: number; blunder: number }> = {
  easy: { depth: 2, blunder: 0.45 },
  medium: { depth: 4, blunder: 0 },
  hard: { depth: 5, blunder: 0 },
};

function c4BestMove(b: Disc[], diff: C4Diff = 'medium', tier = 0): number {
  // Level tier slowly strengthens the AI: easy blunders less and searches
  // deeper, medium gains a ply from tier 6. Hard stays depth 5 — deeper
  // alpha-beta would jank the drop animation on phone CPUs.
  const t = Math.min(9, Math.max(0, tier));
  const depth = diff === 'easy' ? C4_AI.easy.depth + Math.floor(t / 4)
    : diff === 'medium' && t >= 6 ? 5 : C4_AI[diff].depth;
  const blunder = Math.max(0, C4_AI[diff].blunder - t * 0.04);
  const valid = C4_ORDER.filter((col) => c4DropRow(b, col) >= 0);
  if (valid.length === 0) return -1;
  // 1) always take an immediate win.
  for (const col of valid) {
    const copy = [...b];
    copy[c4Idx(c4DropRow(b, col), col)] = 2;
    if (c4WinLine(copy, 2)) return col;
  }
  // Easy sometimes just drops somewhere (and may miss the block).
  if (blunder > 0 && Math.random() < blunder) return valid[rnd(valid.length)];
  // 2) block an immediate loss, 3) alpha-beta search.
  for (const col of valid) {
    const copy = [...b];
    copy[c4Idx(c4DropRow(b, col), col)] = 1;
    if (c4WinLine(copy, 1)) return col;
  }
  let bestScore = -Infinity;
  let choices: number[] = [];
  for (const col of valid) {
    const copy = [...b];
    const idx = c4Idx(c4DropRow(b, col), col);
    copy[idx] = 2;
    const score = c4Minimax(copy, depth, -Infinity, Infinity, false, idx);
    if (score > bestScore) { bestScore = score; choices = [col]; }
    else if (score === bestScore) choices.push(col);
  }
  return choices.length ? choices[rnd(choices.length)] : -1;
}

/** Best column for the player: win, block, else minimise the AI-centric search. */
function c4HintMove(b: Disc[]): number {
  const valid = C4_ORDER.filter((col) => c4DropRow(b, col) >= 0);
  if (valid.length === 0) return -1;
  for (const who of [1, 2] as Disc[]) {
    for (const col of valid) {
      const copy = [...b];
      copy[c4Idx(c4DropRow(b, col), col)] = who;
      if (c4WinLine(copy, who)) return col;
    }
  }
  let bestScore = Infinity;
  let bestCol = valid[0];
  for (const col of valid) {
    const copy = [...b];
    const idx = c4Idx(c4DropRow(b, col), col);
    copy[idx] = 1;
    const score = c4Minimax(copy, 4, -Infinity, Infinity, true, idx);
    if (score < bestScore) { bestScore = score; bestCol = col; }
  }
  return bestCol;
}

const discColor = (d: Disc) => (d === 1 ? V.gold : V.red);

/**
 * Disc drop with gravity: accelerate in (ease-in quad, duration grows with
 * fall distance), one small rebound, spring settle. The old
 * Easing.out(bounce) decelerated from the top and stutter-bounced, which
 * read as jumpy. Only the disc that was just dropped animates
 * (animateDrop, set at drop time) — undo no longer replays the previous
 * disc's fall. Ghost preview fades/scales in; winning discs pulse eased.
 */
const DiscView = React.memo(function DiscView({ disc, animateDrop, row, cellW, cellH, highlighted, ghost, ghostDisc }: {
  disc: Disc; animateDrop: boolean; row: number; cellW: number; cellH: number;
  highlighted: boolean; ghost?: boolean; ghostDisc?: 1 | 2;
}) {
  const discPx = Math.min(cellW, cellH) - 3;
  const ty = useRef(new Animated.Value(animateDrop ? -(row + 1) * cellH : 0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const ghostA = useRef(new Animated.Value(0)).current;
  const wasDropping = useRef(false);
  useEffect(() => {
    // Only the false->true edge starts a fall. The old cleanup stopped the
    // animation when animateDrop flipped back (next disc dropped ~430ms
    // later, mid-fall for low rows), teleporting this disc to its slot;
    // a resize mid-fall likewise must not restart it from the top.
    if (!animateDrop) { wasDropping.current = false; return; }
    if (wasDropping.current) return;
    wasDropping.current = true;
    ty.setValue(-(row + 1) * cellH);
    Animated.sequence([
      Animated.timing(ty, {
        toValue: 0, duration: 130 + row * 48,
        easing: Easing.in(Easing.quad), useNativeDriver: true, // gravity: speeds up as it falls
      }),
      Animated.timing(ty, {
        toValue: -cellH * 0.09, duration: 75,
        easing: Easing.out(Easing.quad), useNativeDriver: true, // one small rebound
      }),
      Animated.spring(ty, { toValue: 0, useNativeDriver: true, speed: 30, bounciness: 8 }),
    ]).start();
  }, [animateDrop, row, cellH, ty]);
  useEffect(() => {
    if (!highlighted) {
      Animated.spring(pulse, { toValue: 1, useNativeDriver: true, speed: 26, bounciness: 8 }).start();
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.13, duration: 380, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 380, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [highlighted, pulse]);
  useEffect(() => {
    if (ghost) Animated.spring(ghostA, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 10 }).start();
    else Animated.timing(ghostA, { toValue: 0, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [ghost, ghostA]);
  return (
    <View style={[styles.c4Slot, { width: cellW, height: cellH }]}>
      {/* Cream hole sprite with baked inner shadow (render 09) */}
      <Image source={SPR.holeCream} resizeMode="contain"
        style={{ position: 'absolute', width: discPx, height: discPx }} />
      {disc === 0 && ghost ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', width: discPx, height: discPx,
          opacity: ghostA.interpolate({ inputRange: [0, 1], outputRange: [0, 0.4] }),
          transform: [{ scale: ghostA.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }) }],
        }}>
          <Image source={ghostDisc === 2 ? SPR.discRed : SPR.discYellow} resizeMode="contain"
            style={{ width: discPx, height: discPx }} />
        </Animated.View>
      ) : null}
      {disc !== 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute', width: discPx, height: discPx,
            shadowColor: highlighted ? '#FFB800' : 'rgba(90,40,0,0.6)',
            shadowOpacity: highlighted ? 0.85 : 0.25, shadowRadius: highlighted ? 10 : 3,
            shadowOffset: { width: 0, height: 2 }, elevation: highlighted ? 6 : 2,
            transform: [{ translateY: ty }, { scale: pulse }],
          }}
        >
          <View pointerEvents="none" style={{ position: 'absolute', left: 1, top: 1, width: discPx - 2, height: discPx - 2, borderRadius: 999, backgroundColor: disc === 1 ? '#FFB800' : '#E8260F' }} />
          <Image source={disc === 1 ? SPR.discYellow : SPR.discRed} resizeMode="contain"
            style={{ width: discPx, height: discPx, opacity: 1 }} />
          {highlighted ? (
            <View pointerEvents="none" style={{ position: 'absolute', left: -2, top: -2, right: -2, bottom: -2, borderRadius: 999, borderWidth: 3.5, borderColor: '#FFD34D' }} />
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
});

/** Proof seed: render-09 bottom rows as real dropped discs (1=yellow,
 *  2=red), adjusted so no four is complete yet — yellow to move, next
 *  disc floats above column 6. Bottom three rows full/solid; no four complete.
 *  R11/Y10, gravity-valid, yellow to move. */
const PROOF_C4: Disc[] = [
  0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0,
  1, 1, 2, 1, 2, 1, 2,
  2, 2, 1, 2, 1, 2, 1,
  2, 1, 2, 1, 2, 1, 2,
];

export function Connect4Game() {
  const { tier, award: awardRaw, advance: advanceRaw } = useLevel('connect4');
  const award = PROOF ? (_n: number) => {} : awardRaw; // proof never writes XP/progress
  const advance = PROOF ? async () => 1 : advanceRaw;
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const avail = useAvail(252); // score/mode overlay the frame; disc overlaps it
  // Hero board (render 09): bleed into the shell padding so the thick
  // teal/gold frame spans ~96% of the phone width, and stretch cells
  // taller than wide (1.22, the render's slot ratio) so the board is a
  // big near-square filling the height instead of sitting low/small.
  // Frame chrome is 38 wide / 47 tall (13+6 padding sides, 13/18+8 top/bottom).
  const cellW = Math.max(36, Math.floor((Math.min(avail.width, 480) - 16 - 38) / C4_COLS));
  const cellH = Math.max(40, Math.floor(Math.min(cellW * 1.22, (avail.h - 47) / C4_ROWS)));
  const discPx = cellW - 3;

  const [board, setBoard] = useState<Disc[]>(() => (PROOF ? [...PROOF_C4] : new Array<Disc>(C4_COLS * C4_ROWS).fill(0)));
  const [mode, setMode] = useStoredState<Mode>('ac-c4-mode', 'solo', oneOf('solo', 'duo'), 'solo');
  const [tally, setTally] = useStoredState('ac-c4-tally', { w: 0, d: 0, l: 0 }, undefined, { w: 0, d: 0, l: 0 });
  const [duoTally, setDuoTally] = useStoredState('ac-c4-tally2p', { w: 0, d: 0, l: 0 }, undefined, { w: 0, d: 0, l: 0 }); // w=P1, l=P2
  const [diff, setDiff] = useStoredState<C4Diff>('ac-c4-diff', 'medium', oneOf('easy', 'medium', 'hard'), 'medium');
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [aiTurn, setAiTurn] = useState(false);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [lastMove, setLastMove] = useState(PROOF ? c4Idx(3, 6) : -1);
  const [dropIdx, setDropIdx] = useState(-1); // disc allowed to play its fall (undo clears it)
  const [hintCol, setHintCol] = useState(-1);
  const [hoverCol, setHoverCol] = useState(-1);
  const [history, setHistory] = useState<{ board: Disc[]; lastMove: number; turn: 1 | 2 }[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockRef = useRef(false);
  const roundRef = useRef(0);
  const nextStarterRef = useRef<1 | 2>(2); // P1 opens round 1, then alternate
  const boardRef = useRef(board);
  boardRef.current = board;

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
  }, []);

  const p1Line = c4WinLine(board, 1);
  const p2Line = c4WinLine(board, 2);
  const winLine = p1Line ?? p2Line;
  const full = board.every((v) => v !== 0);
  const roundOver = winLine !== null || full;
  const duo = mode === 'duo';
  const soloTally = saneTally(tally);
  const duoT = saneTally(duoTally);

  const finishIfOver = useCallback((b: Disc[]): boolean => {
    const isDuo = modeRef.current === 'duo';
    const bump = (k: 'w' | 'd' | 'l') => {
      if (isDuo) setDuoTally((t) => { const s = saneTally(t); return { ...s, [k]: s[k] + 1 }; });
      else setTally((t) => { const s = saneTally(t); return { ...s, [k]: s[k] + 1 }; });
    };
    // Once per round (deciding drop only; undo blocked afterwards).
    // Stars over the winning four (not when the AI wins solo — error smoke
    // covers that); confetti still comes from the win sound.
    if (c4WinLine(b, 1)) { bump('w'); burst('stars', { count: 24, power: 1, colors: [V.gold, V.orange, V.cream] }); playGameSound('connect4', 'win'); award(isDuo ? 10 : 20); return true; }
    if (c4WinLine(b, 2)) { bump('l'); if (isDuo) burst('stars', { count: 24, power: 1, colors: [V.red, V.gold, V.cream] }); playGameSound('connect4', isDuo ? 'win' : 'error'); award(isDuo ? 10 : 2); return true; }
    if (b.every((v) => v !== 0)) { bump('d'); playGameSound('connect4', 'success'); award(isDuo ? 5 : 8); return true; }
    return false;
  }, [setTally, setDuoTally, award]);

  const scheduleAi = useCallback((from: Disc[]) => {
    setAiTurn(true);
    setTurn(2);
    lockRef.current = true;
    const round = roundRef.current;
    timerRef.current = setTimeout(() => {
      if (roundRef.current !== round) return;
      const aiCol = c4BestMove(from, diffRef.current, tierRef.current);
      setAiTurn(false);
      lockRef.current = false;
      setTurn(1);
      if (aiCol < 0) return;
      const ar = c4DropRow(from, aiCol);
      const after = [...from];
      after[c4Idx(ar, aiCol)] = 2;
      setBoard(after);
      setLastMove(c4Idx(ar, aiCol));
      setDropIdx(c4Idx(ar, aiCol));
      if (!finishIfOver(after)) playGameSound('connect4', 'drop');
    }, 430);
  }, [finishIfOver]);

  const drop = (col: number) => {
    if (lockRef.current || aiTurn || roundOver) return;
    const r = c4DropRow(board, col);
    if (r < 0) { playGameSound('connect4', 'error'); return; } // full column: no turn consumed
    const who: 1 | 2 = duo ? turn : 1;
    lockRef.current = true;
    setHintCol(-1);
    setHoverCol(-1);
    setHistory((h) => [...h, { board, lastMove, turn: who }]);
    const next = [...board];
    next[c4Idx(r, col)] = who;
    setBoard(next);
    setLastMove(c4Idx(r, col));
    setDropIdx(c4Idx(r, col));
    if (finishIfOver(next)) { lockRef.current = false; return; }
    playGameSound('connect4', 'drop');
    if (duo) {
      setTurn(who === 1 ? 2 : 1);
      // Brief lock while the disc falls so a double-tap can't drop two.
      lockTimerRef.current = setTimeout(() => { lockRef.current = false; }, 260);
    } else {
      scheduleAi(next);
    }
  };

  const undo = () => {
    if (aiTurn || roundOver || history.length === 0) return;
    // Cancel the brief post-drop lock too, or the next tap is swallowed.
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    lockRef.current = false;
    const prev = history[history.length - 1];
    setBoard(prev.board);
    setLastMove(prev.lastMove);
    setDropIdx(-1);
    setTurn(prev.turn);
    setHistory(history.slice(0, -1));
    setHintCol(-1);
  };

  const advanceGenRef = useRef(0);
  const newRound = useCallback((forMode: Mode) => {
    advanceGenRef.current += 1;
    roundRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    const empty = new Array<Disc>(C4_COLS * C4_ROWS).fill(0);
    setBoard(empty);
    setAiTurn(false);
    setHintCol(-1);
    setHoverCol(-1);
    setHistory([]);
    setLastMove(-1);
    setDropIdx(-1);
    lockRef.current = false;
    const starter = nextStarterRef.current;
    nextStarterRef.current = starter === 1 ? 2 : 1;
    setTurn(starter);
    if (forMode === 'solo' && starter === 2) scheduleAi(empty);
  }, [scheduleAi]);

  const changeMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    modeRef.current = m;
    nextStarterRef.current = 1;
    newRound(m);
  };
  const changeDiff = (d: C4Diff) => {
    if (d === diff) return;
    setDiff(d);
    diffRef.current = d;
    if (boardRef.current.some((v) => v !== 0) && !roundOver) newRound('solo');
  };
  // Stored mode landing mid-round must not flip the game type (see TTT).
  useEffect(() => {
    if (modeRef.current === mode) return;
    if (boardRef.current.some((v) => v !== 0)) { setMode(modeRef.current); return; }
    modeRef.current = mode;
    nextStarterRef.current = 1;
    newRound(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    const gen = advanceGenRef.current;
    try { await advance(); if (advanceGenRef.current === gen) newRound(modeRef.current); } finally { advancingRef.current = false; }
  };

  const status = p1Line
    ? duo ? 'Player 1 connects four!' : 'Four in a row — you win!'
    : p2Line ? duo ? 'Player 2 connects four!' : 'AI connects four'
    : full ? "Board full — it's a draw"
    : duo ? `Player ${turn}'s turn — tap a column`
    : aiTurn ? 'AI is dropping...' : 'Tap a column to drop';
  const turnColor = winLine ? V.gold : discColor(duo ? turn : aiTurn ? 2 : 1);
  const floatCol = hoverCol >= 0 ? hoverCol : hintCol >= 0 ? hintCol : PROOF ? 5 : 3;

  return (
    <View style={[styles.wrap, { justifyContent: 'flex-start' }]}>
      {/* Board wrapper: falling disc overlaps the top frame (render 09),
          score/mode/difficulty are quiet overlay chips straddling the
          frame edges — no layout rows above the board, so it sits high. */}
      <View style={{ position: 'relative', marginTop: Math.round(discPx * 0.68), marginBottom: 12 }}>
        <View style={[styles.board, styles.c4Board, { borderWidth: 13, borderColor: '#0EA5A0', borderTopColor: '#A8F5EA', borderBottomWidth: 18, borderBottomColor: '#075E66', borderRadius: 36, paddingHorizontal: 6, paddingVertical: 8 }]}>
          <LinearGradient pointerEvents="none" colors={['#FFF8E6', '#FFEDC8', '#FFDFA8']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
            style={{ position: 'absolute', left: 6, right: 6, top: 6, bottom: 6, borderRadius: 27, borderWidth: 3.5, borderColor: 'rgba(255,201,60,0.98)', borderTopColor: 'rgba(255,243,176,0.98)', borderBottomColor: 'rgba(185,126,16,0.9)' }} />
          {(['left', 'right'] as const).map((side) => (['top', 'bottom'] as const).map((tb) => (
            <View key={`${side}-${tb}`} pointerEvents="none"
              style={{ position: 'absolute', [side]: 7, [tb]: 7, width: 15, height: 15, borderRadius: 8, backgroundColor: '#FFC93C', borderWidth: 2, borderColor: '#B97E10', borderTopColor: '#FFF3B0', zIndex: 3, overflow: 'hidden' }}>
              <View pointerEvents="none" style={{ position: 'absolute', left: 2, top: 1, width: 5, height: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)' }} />
            </View>
          )))}
          <BoardTexture radius={27} tint="rgba(18,181,165,0.10)" />
          <BoardSheen />
          {/* frame gloss: bright top streak + side light on the teal frame */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 30, right: 30, top: 3, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 3 }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 2, top: 26, bottom: 26, width: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.6)', zIndex: 3 }} />
          <View pointerEvents="none" style={{ position: 'absolute', right: 2, top: 26, bottom: 26, width: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)', zIndex: 3 }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 26, right: 26, bottom: 2, height: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.4)', zIndex: 3 }} />
          {Array.from({ length: C4_COLS }, (_v, col) => {
            const fullCol = c4DropRow(board, col) < 0;
            return (
              <Pressable
                key={col}
                accessibilityRole="button"
                accessibilityLabel={`Drop in column ${col + 1}${fullCol ? ', full' : ''}`}
                onPress={() => drop(col)}
                onPressIn={() => setHoverCol(col)}
                onPressOut={() => setHoverCol(-1)}
                disabled={aiTurn || roundOver}
              >
                <View>
                  {Array.from({ length: C4_ROWS }, (_w, row) => {
                    const i = c4Idx(row, col);
                    return (
                      <DiscView
                        key={i}
                        disc={board[i]}
                        row={row}
                        cellW={cellW}
                        cellH={cellH}
                        animateDrop={i === dropIdx}
                        highlighted={winLine !== null && winLine.includes(i)}
                        ghost={!aiTurn && !roundOver && col === hoverCol && row === c4DropRow(board, col)}
                        ghostDisc={duo ? turn : 1}
                      />
                    );
                  })}
                </View>
              </Pressable>
            );
          })}
        </View>
        {/* Next disc falling into its column, overlapping the frame with a
            translucent trail (render 09): hover/hint column, proof column
            6, else centre. Colour = side to move. */}
        {!roundOver ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 19 + floatCol * cellW + (cellW - discPx) / 2, top: -discPx * 0.82, width: discPx, alignItems: 'center', zIndex: 6 }}>
            <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.55)', 'rgba(255,255,255,0.08)']}
              locations={[0, 0.45, 1]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
              style={{ position: 'absolute', top: discPx * 0.5, width: discPx * 0.72, height: discPx * 0.85, borderRadius: 999 }} />
            <View style={{ shadowColor: 'rgba(90,40,0,0.55)', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 5, elevation: 6 }}>
              <Image source={(duo ? turn : aiTurn ? 2 : 1) === 2 ? SPR.discRed : SPR.discYellow} resizeMode="contain"
                style={{ width: discPx, height: discPx }} />
            </View>
          </View>
        ) : null}
        {/* Reset tally: tiny chip on the top-left frame corner (its label
            carries no ad placement, so a quiet custom chip is safe) */}
        <Pressable
          accessibilityRole="button" accessibilityLabel="Reset tally"
          hitSlop={6}
          onPress={() => {
            if (duo) setDuoTally({ w: 0, d: 0, l: 0 }); else setTally({ w: 0, d: 0, l: 0 });
            nextStarterRef.current = 1;
            newRound(mode);
          }}
          style={{ position: 'absolute', top: -11, left: 6, zIndex: 7 }}
        >
          <View style={{ backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9, borderWidth: 1.5, borderColor: 'rgba(255,201,60,0.9)', borderBottomWidth: 3, borderBottomColor: 'rgba(185,126,16,0.5)', overflow: 'hidden', ...shadow }}>
            <Text numberOfLines={1} style={{ fontFamily: FONT, color: V.muted, fontSize: 10 }}>Reset tally</Text>
          </View>
        </Pressable>
        {/* Score chip straddling the bottom-left frame edge */}
        <View style={{ position: 'absolute', bottom: -11, left: 6, zIndex: 5, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9, borderWidth: 1.5, borderColor: 'rgba(255,201,60,0.9)', borderBottomWidth: 3, borderBottomColor: 'rgba(185,126,16,0.5)', overflow: 'hidden', ...shadow }}>
          <Image source={SPR.discYellow} resizeMode="contain" style={{ width: 18, height: 18 }} />
          <Text style={{ fontFamily: FONT2, color: V.ink, fontSize: 13 }}>{duo ? duoT.w : soloTally.w}</Text>
          <Image source={SPR.discRed} resizeMode="contain" style={{ width: 18, height: 18 }} />
          <Text style={{ fontFamily: FONT2, color: V.ink, fontSize: 13 }}>{duo ? duoT.l : soloTally.l}</Text>
          <Text style={{ fontFamily: FONT, color: V.muted, fontSize: 9 }}>D</Text>
          <Text style={{ fontFamily: FONT2, color: V.ink, fontSize: 13 }}>{duo ? duoT.d : soloTally.d}</Text>
        </View>
        {/* Mode + difficulty straddling the bottom-right frame edge */}
        <View style={{ position: 'absolute', bottom: -11, right: 6, zIndex: 5, flexDirection: 'row', gap: 4 }}>
          <Segmented value={mode} onChange={changeMode} options={[
            { value: 'solo', label: 'AI', a11y: 'Vs AI' }, { value: 'duo', label: '2P', a11y: '2 Players' },
          ]} />
          {!duo ? (
            <Segmented value={diff} onChange={changeDiff} options={[
              { value: 'easy', label: 'E', a11y: 'Easy' },
              { value: 'medium', label: 'M', a11y: 'Medium' },
              { value: 'hard', label: 'H', a11y: 'Hard' },
            ]} />
          ) : null}
        </View>
      </View>

      <TurnBar color={turnColor} text={status} />
      <View style={{ flex: 1 }} />
      {/* Render bottom row: big glossy Hint / Undo / Next pills (labels
          unchanged, so Btn's label-based ad placements are preserved);
          pinned to the bottom by the spacer above. */}
      <Row>
        {!duo ? <Btn label="Hint" disabled={aiTurn || roundOver} onPress={() => setHintCol(c4HintMove(board))} /> : null}
        <Btn label="Undo" disabled={aiTurn || roundOver || history.length === 0} onPress={undo} />
        {winLine && (duo || p1Line) ? (
          <Btn label="Next Level" gold onPress={nextLevel} />
        ) : (
          <Btn label="New Round" gold onPress={() => newRound(mode)} />
        )}
      </Row>
      {winLine && (duo || p1Line) ? (
        <Row>
          <Btn label="New Round" small onPress={() => newRound(mode)} />
        </Row>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'space-between', alignItems: 'center', alignSelf: 'stretch', position: 'relative', gap: 5, paddingVertical: 0 },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  board: {
    backgroundColor: V.board, borderWidth: 3, borderColor: V.boardEdge,
    borderTopColor: 'rgba(255,255,255,0.95)', borderBottomWidth: 6, borderBottomColor: '#0B8C96',
    borderRadius: 25, padding: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow,
  },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 12, alignItems: 'center', zIndex: 6 },

  turnBar: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: '#FFFFFF', borderWidth: 1.5, borderBottomWidth: 3, borderRadius: 999,
    paddingVertical: 5, paddingHorizontal: 14, overflow: 'hidden', ...shadow,
  },
  turnDot: { width: 11, height: 11, borderRadius: 7, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' },
  turnText: { fontFamily: FONT, color: V.ink, fontSize: 14 },

  padRow: { flexDirection: 'row', gap: 7 },
  compactRow: { flexDirection: 'row', gap: 5, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', alignSelf: 'stretch' },
  segmented: {
    flexDirection: 'row', alignItems: 'center', gap: 2, padding: 2, borderRadius: 999,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', borderBottomWidth: 3.5, borderBottomColor: 'rgba(11,74,87,0.4)',
    overflow: 'hidden', ...shadow,
  },
  segment: { borderRadius: 999, paddingVertical: 3, paddingHorizontal: 7, overflow: 'hidden' },
  segmentActive: { borderWidth: 1.5, borderColor: '#FFF3C4' },
  miniChipText: { fontFamily: FONT, color: '#FFFFFF', fontSize: 11, textShadowColor: 'rgba(4,40,48,0.3)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  statStrip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1,
    borderRadius: 999, paddingVertical: 2, paddingHorizontal: 8,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', borderBottomWidth: 3.5, borderBottomColor: 'rgba(185,126,16,0.45)',
    overflow: 'hidden', ...shadow,
  },
  statLabel: { fontFamily: FONT, color: V.muted, fontSize: 9, letterSpacing: 0.4, textTransform: 'uppercase' },
  statValue: { fontFamily: FONT2, color: V.ink, fontSize: 13 },
  statDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: V.gold, marginHorizontal: 2 },
  duoPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 18, paddingVertical: 6, paddingHorizontal: 14,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', borderBottomWidth: 4,
    overflow: 'hidden', ...shadow,
  },
  duoBadge: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 22, textShadowColor: 'rgba(4,40,48,0.35)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 1 },
  duoPillValue: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 20, textShadowColor: 'rgba(4,40,48,0.3)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 1 },
  duoPillLarge: { flex: 1, justifyContent: 'center', borderRadius: 22, paddingVertical: 9, paddingHorizontal: 18, borderBottomWidth: 6 },
  duoPillValueLarge: { fontSize: 32 },
  swipeHint: { fontFamily: FONT, color: V.muted, fontSize: 12, marginTop: 1 },
  padBtn: {
    backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#BFE9DF', borderTopColor: '#FFFFFF',
    borderBottomWidth: 3.5, borderBottomColor: '#9FD8CC', borderRadius: 999,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow,
  },

  snakeFood: {
    backgroundColor: '#F43F2E', borderWidth: 2, borderColor: '#FFC4B8', borderBottomWidth: 3, borderBottomColor: 'rgba(160,30,20,0.55)',
    alignItems: 'center', justifyContent: 'center',
  },
  snakeFoodShine: { width: '34%', height: '34%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.8)', marginLeft: '-28%', marginTop: '-28%' },
  snakeEyes: { flexDirection: 'row', gap: 5 },
  snakeEyesCol: { flexDirection: 'column', gap: 5 },

  tile2048: { borderRadius: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow },
  tile2048Text: { fontFamily: FONT2 },

  memGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  memCard: { borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow },

  tttGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  tttCell: { borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow },

  c4Board: { flexDirection: 'row', paddingHorizontal: 6, paddingVertical: 8 },
  c4Slot: { alignItems: 'center', justifyContent: 'center' },
  c4Hole: { position: 'absolute', backgroundColor: '#FFFDF6', borderWidth: 2, borderColor: 'rgba(11,124,134,0.3)', borderTopWidth: 4, borderTopColor: 'rgba(11,124,134,0.42)', borderBottomWidth: 3, borderBottomColor: 'rgba(255,255,255,0.98)' },
  c4Disc: { alignItems: 'center', justifyContent: 'center' },
  c4DiscCore: {
    width: '56%', height: '56%', borderRadius: 999,
    borderWidth: 3, borderColor: 'rgba(255,255,255,0.6)',
  },
});
