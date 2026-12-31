import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT, FONT2, GRAD, gloss, shadow } from '../theme';
import { AnimatedPill, Banner, Btn, Pill, Row, loadBest, playGameSound, rnd, saveBest, shuffle } from '../ui';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { Mark, TriMark, type MarkKind } from '../icons';
import { BoardTexture, GlassShine, burst, celebrate } from '../fx';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/**
 * Vivid local palette. The app theme is moving brighter, so boards keep
 * their own saturated deep-sea surfaces: bright tiles/marks read clearly
 * on both a dark and a bright shell, and player colours stay distinct.
 */
const V = {
  board: '#0A3A56', boardEdge: '#1B7FA8', cell: '#11506E',
  empty: 'rgba(255,255,255,0.16)', cream: '#FFF7E0', ink: '#0B2B3A',
  cyan: '#22D3EE', teal: '#2DE1C2', green: '#3DDC84', gold: '#FFC93C',
  orange: '#FF8A3D', pink: '#FF5C8A', red: '#FF5A4E', purple: '#8B5CF6',
  blue: '#38BDF8', muted: '#BFE9F2',
};
const P1 = V.pink;   // Player 1 colour everywhere in 2-player modes
const P2 = V.cyan;   // Player 2 colour everywhere in 2-player modes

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

/**
 * Measured board slot (round-2 visual fix). Reserve arithmetic alone
 * under-counted the real chrome (header inset, pill/button heights, the
 * 9pt wrap gaps each flex spacer also attracts), so boards sized from
 * `useAvail` alone overflowed a 390x844 screen. Instead the board lives
 * in a flex:1 slot between the fixed chrome above and the pinned
 * controls below, and is sized from that slot's *measured* height: the
 * slot can only ever get the height actually left over, so the board
 * shrinks to fit and the controls can never be pushed off-screen (this
 * also holds with the "? How" panel open, which just makes the slot
 * shorter). `useAvail` numbers are only the pre-measure fallback.
 */
function useBoardSlot(fallbackW: number, fallbackH: number) {
  const [slot, setSlot] = useState({ w: 0, h: 0 });
  const onLayout = useCallback((e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width, height } = e.nativeEvent.layout;
    setSlot((prev) => (Math.abs(prev.w - width) < 0.5 && Math.abs(prev.h - height) < 0.5 ? prev : { w: width, h: height }));
  }, []);
  return { w: slot.w || fallbackW, h: slot.h || fallbackH, onLayout };
}

/** The flex:1 slot a board is centred in; replaces the old spacer pair
 *  (each spacer also cost two 9pt wrap gaps of phantom height). */
const boardSlotStyle = {
  flex: 1, alignSelf: 'stretch' as const, alignItems: 'center' as const, justifyContent: 'center' as const,
};

type Dir = 'up' | 'down' | 'left' | 'right';
const DELTA: Record<Dir, { x: number; y: number }> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

function useBest(key: string): [number, (v: number) => void] {
  const [best, setBest] = useState(0);
  const knownRef = useRef(0);
  useEffect(() => {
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
    saveBest(key, v);
  }, [key]);
  return [best, update];
}

/** State persisted to AsyncStorage (difficulty choices, tallies). */
function useStoredState<T,>(key: string, initial: T, validate?: (v: unknown) => boolean): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(key)
      .then((v) => { if (alive && v != null && !dirty.current) { try { const parsed: unknown = JSON.parse(v); if (!validate || validate(parsed)) setValue(parsed as T); } catch {} } })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [key]);
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
  }, [key, value, loaded]);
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
function useSwipe(onSwipe: (d: Dir) => void, onTap?: (x: number, y: number) => void, step = 12) {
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
        if (Math.max(ax, ay) < step) return;
        (g as any)._lx = g.dx; (g as any)._ly = g.dy; handled.current = true;
        cb.current(ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      },
      onPanResponderRelease: (e, g) => {
        if (e.nativeEvent.identifier !== touchId.current) return;
        touchId.current = null;
        if (handled.current) return;
        const ax = Math.abs(g.dx), ay = Math.abs(g.dy);
        if (Math.max(ax, ay) >= step) {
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
      <LinearGradient pointerEvents="none" colors={['rgba(120,225,255,0.20)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.24)']}
        locations={[0, 0.42, 1]} start={{ x: 0.1, y: 0 }} end={{ x: 0.8, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: radius }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 14, right: 14, top: 3, height: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)' }} />
    </>
  );
}

/** Small round-ish pressable with a spring squash, used for arrows. */
function PadButton({ dir, label, onPress, size = 52, square = false }: { dir: Dir; label: string; onPress: () => void; size?: number; square?: boolean }) {
  const s = useRef(new Animated.Value(1)).current;
  const firedAt = useRef(0);
  const spring = (to: number) =>
    Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 45, bounciness: 8 }).start();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label}
      // Fire on press-IN (waiting for release feels late); the flag makes
      // the following onPress a no-op so it can never double-fire, while
      // still covering a missed press-in. Game handler plays its own sound.
      onPress={() => { if (Date.now() - firedAt.current > 500) onPress(); }}
      onPressIn={() => { spring(0.86); firedAt.current = Date.now(); onPress(); }}
      onPressOut={() => spring(1)}
      hitSlop={4}
    >
      <Animated.View style={[styles.padBtn, { width: size, height: square ? size : size * 0.82, transform: [{ scale: s }] }]}>
        <LinearGradient pointerEvents="none" colors={GRAD.purple} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View pointerEvents="none" style={gloss} />
        <TriMark dir={dir} size={size * 0.4} color="#FFFFFF" />
      </Animated.View>
    </Pressable>
  );
}

function ArrowPad({ onDir }: { onDir: (d: Dir) => void }) {
  const { height } = useWindowDimensions();
  const size = height < 700 ? 44 : 54;
  return (
    <View style={styles.pad}>
      <PadButton dir="up" label="Move up" size={size} onPress={() => onDir('up')} />
      <View style={styles.padRow}>
        <PadButton dir="left" label="Move left" size={size} onPress={() => onDir('left')} />
        <PadButton dir="down" label="Move down" size={size} onPress={() => onDir('down')} />
        <PadButton dir="right" label="Move right" size={size} onPress={() => onDir('right')} />
      </View>
    </View>
  );
}

/**
 * Fixed-height in-flow status slot under a board. Banners used to float
 * over the board's bottom edge (covering play); now they sit in their own
 * row whose height never changes, so nothing shifts when one appears.
 */
function StatusSlot({ text, tone, hint, height = 46 }: { text?: string; tone?: 'gold' | 'red' | 'teal'; hint?: string; height?: number }) {
  return (
    <View style={{ height, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' }}>
      {text ? <Banner key={text} text={text} tone={tone} />
        : hint ? <Text style={{ fontFamily: FONT, fontSize: 14, color: V.muted }}>{hint}</Text> : null}
    </View>
  );
}

/* Snake steering choice (Jad): a proper D-pad cross OR a joystick in the
 * middle of the control area, persisted. Both call the same steer() the
 * board swipe uses, so sim/look are untouched. Release teal/gold/purple
 * identity, matching PadButton. */
type SnakeControls = 'dpad' | 'joystick';

function SnakeDPad({ size, onDir }: { size: number; onDir: (d: Dir) => void }) {
  const b = Math.floor((size - 12) / 3); // square buttons, 6pt gaps
  const cell = (node: React.ReactNode, key: string) => (
    <View key={key} style={{ width: b, height: b, alignItems: 'center', justifyContent: 'center' }}>{node}</View>
  );
  const btn = (dir: Dir, label: string) => (
    <View style={{ width: b, height: b, alignItems: 'center', justifyContent: 'center' }}>
      <PadButton dir={dir} label={label} size={b} square onPress={() => onDir(dir)} />
    </View>
  );
  return (
    <View accessibilityLabel="Directional pad" style={{ width: size, height: size, gap: 6 }}>
      <View style={styles.padRow}>{cell(null, 'tl')}{btn('up', 'Steer up')}{cell(null, 'tr')}</View>
      <View style={styles.padRow}>
        {btn('left', 'Steer left')}
        {cell(
          <View pointerEvents="none" style={{
            width: b * 0.52, height: b * 0.52, borderRadius: 999,
            backgroundColor: V.board, borderWidth: 2, borderColor: V.gold,
            borderBottomWidth: 4, borderBottomColor: 'rgba(2,26,38,0.75)',
          }} />,
          'hub')}
        {btn('right', 'Steer right')}
      </View>
      <View style={styles.padRow}>{cell(null, 'bl')}{btn('down', 'Steer down')}{cell(null, 'br')}</View>
    </View>
  );
}

/** Joystick: drag the knob; steering fires when the drag enters a new
 *  direction sector (dead zone in the middle), knob springs home on
 *  release. Knob position is an Animated value — no re-render per move. */
function SnakeJoystick({ size, onDir }: { size: number; onDir: (d: Dir) => void }) {
  const knob = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const sector = useRef<Dir | null>(null);
  const onDirRef = useRef(onDir);
  onDirRef.current = onDir;
  const maxR = size * 0.30;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_e, g) => { sector.current = null; handle(g.dx, g.dy); },
    onPanResponderMove: (_e, g) => handle(g.dx, g.dy),
    onPanResponderRelease: release,
    onPanResponderTerminate: release,
  })).current;
  function handle(dx: number, dy: number) {
    const dist = Math.hypot(dx, dy);
    const cl = dist > maxR ? maxR / dist : 1;
    knob.setValue({ x: dx * cl, y: dy * cl });
    if (dist < size * 0.11) { sector.current = null; return; } // dead zone
    const dir: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    if (dir !== sector.current) { sector.current = dir; onDirRef.current(dir); }
  }
  function release() {
    sector.current = null;
    Animated.spring(knob, { toValue: { x: 0, y: 0 }, useNativeDriver: true, speed: 26, bounciness: 12 }).start();
  }
  const knobSize = size * 0.42;
  return (
    <View
      accessibilityLabel="Joystick: drag to steer"
      {...pan.panHandlers}
      style={{
        width: size, height: size, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        backgroundColor: V.board, borderWidth: 2.5, borderColor: V.boardEdge,
        borderTopColor: 'rgba(170,240,255,0.85)', borderBottomWidth: 6, borderBottomColor: 'rgba(2,26,38,0.75)',
        overflow: 'visible', ...shadow,
      }}
    >
      <LinearGradient pointerEvents="none" colors={GRAD.deep} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 999 }} />
      {(['up', 'down', 'left', 'right'] as Dir[]).map((d) => (
        <View key={d} pointerEvents="none" style={{
          position: 'absolute',
          ...(d === 'up' ? { top: 7 } : d === 'down' ? { bottom: 7 } : d === 'left' ? { left: 7 } : { right: 7 }),
          ...(d === 'up' || d === 'down' ? { left: '50%', marginLeft: -9 } : { top: '50%', marginTop: -9 }),
        }}>
          <TriMark dir={d} size={18} color="rgba(255,201,60,0.55)" />
        </View>
      ))}
      <Animated.View pointerEvents="none" style={{
        width: knobSize, height: knobSize, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        overflow: 'hidden', backgroundColor: V.gold, borderWidth: 2.5, borderColor: '#FFF3C4',
        borderBottomWidth: 6, borderBottomColor: '#9A6A06',
        transform: knob.getTranslateTransform(), ...shadow,
      }}>
        <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View pointerEvents="none" style={gloss} />
        <View pointerEvents="none" style={{
          width: knobSize * 0.34, height: knobSize * 0.34, borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 2, borderColor: 'rgba(154,106,6,0.5)',
        }} />
      </Animated.View>
    </View>
  );
}

/** Obvious D-pad / Joystick choice, persisted across sessions. */
function SnakeControlToggle({ value, onChange }: { value: SnakeControls; onChange: (v: SnakeControls) => void }) {
  const opt = (v: SnakeControls, label: string) => {
    const active = value === v;
    return (
      <Pressable key={v} accessibilityRole="button" accessibilityLabel={`${label} controls`}
        accessibilityState={{ selected: active }} hitSlop={4}
        onPress={() => { if (!active) { playGameSound('snake', 'flip'); onChange(v); } }}>
        <View style={{
          paddingVertical: 5, paddingHorizontal: 18, borderRadius: 999, overflow: 'hidden',
          backgroundColor: active ? V.gold : 'transparent',
        }}>
          {active ? <LinearGradient pointerEvents="none" colors={GRAD.gold}
            start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} /> : null}
          <Text style={{ fontFamily: FONT, fontSize: 15, color: active ? V.ink : V.muted }}>{label}</Text>
        </View>
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ fontFamily: FONT, fontSize: 13, color: V.muted }}>Controls</Text>
      <View style={{
        flexDirection: 'row', backgroundColor: V.board, borderRadius: 999, borderWidth: 2,
        borderColor: V.boardEdge, borderTopColor: 'rgba(170,240,255,0.85)',
        borderBottomWidth: 4, borderBottomColor: 'rgba(2,26,38,0.75)',
        padding: 3, gap: 3, ...shadow,
      }}>
        {opt('dpad', 'D-Pad')}
        {opt('joystick', 'Joystick')}
      </View>
    </View>
  );
}

/** Difficulty selector chips: selected chip is gold, the rest are panel. */
function DiffChips<T extends string>({
  options, value, onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <Row>
      {options.map((o) => (
        <Btn key={o.value} label={o.label} small gold={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </Row>
  );
}

type Mode = 'solo' | 'duo';
/** Solo / pass-and-play toggle shared by Memory, TicTacToe, Connect4. */
function ModeToggle({ mode, soloLabel, onChange }: { mode: Mode; soloLabel: string; onChange: (m: Mode) => void }) {
  return (
    <Row>
      <Btn label={soloLabel} small gold={mode === 'solo'} onPress={() => onChange('solo')} />
      <Btn label="2 Players" small gold={mode === 'duo'} onPress={() => onChange('duo')} />
    </Row>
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

// (OverlayBanner removed: banners now sit in the in-flow StatusSlot so
// nothing covers the board.)

/* ------------------------------------------------------------------ */
/* Snake — fixed-timestep sim, rAF-interpolated render (no jump/flash) */
/* ------------------------------------------------------------------ */

const S_COLS = 16;
const S_ROWS = 16;
type Pt = { x: number; y: number };

function snakeFood(snake: Pt[]): Pt {
  const taken = new Set(snake.map((s) => s.y * S_COLS + s.x));
  const empty: Pt[] = [];
  for (let y = 0; y < S_ROWS; y++) for (let x = 0; x < S_COLS; x++) if (!taken.has(y * S_COLS + x)) empty.push({ x, y });
  return empty.length ? empty[rnd(empty.length)] : { x: -1, y: -1 };
}
const freshSnake = (): Pt[] => [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];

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
export function interpSnakePts(prev: Pt[], curr: Pt[], alpha: number): Pt[] {
  const a = Math.max(0, Math.min(1, alpha));
  return curr.map((c, i) => {
    const p = prev[Math.min(i, prev.length - 1)] ?? c;
    return { x: p.x + (c.x - p.x) * a, y: p.y + (c.y - p.y) * a };
  });
}
// snake-logic:end

/** Rendered size of segment i of `count` (head slightly larger, tail tapers). */
function snakeSegSize(i: number, count: number, cell: number): number {
  const taper = i > count - 4 ? (count - i) / 4 : 1;
  return Math.max(6, (cell - 2) * (i === 0 ? 1.04 : 0.72 + 0.28 * taper));
}

export function SnakeGame() {
  const { tier, award, advance } = useLevel('snake');
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { width: winW, height: winH } = useWindowDimensions();
  // Jad (2026-12-31): bigger board, bigger gaming. The board now takes
  // the full slot width (366pt at 390 wide: gameBody pads 12pt a side)
  // with fractional cells instead of flooring to whole points, a slimmer
  // 5pt frame, a 38pt status row and a compact 118pt controller, so the
  // board — not the chrome — owns the screen. Board + status share the
  // measured slot between the chips and the pinned toggle/controller,
  // so on a short screen the board (not the D-pad) shrinks and controls
  // stay fully on-screen. At 390x844 web: slot ~451 high, width caps
  // the board at outer=366, cell=(366-10)/16=22.25 (was outer 336,
  // cell 20). Fallbacks below are pre-measure only.
  const slot = useBoardSlot(Math.min(winW, 480) - 24, Math.max(300, winH - 393));
  const cell = Math.max(4, (Math.min(slot.w, slot.h - 38) - 10) / S_COLS);
  const boardPx = cell * S_COLS;
  const outer = boardPx + 10;
  const controlSize = winH < 700 ? 104 : 118; // D-pad and joystick share it

  // Segment positions live in Animated.ValueXYs painted from the rAF loop
  // (transform only, native side) — NOT React state. The old design set
  // state every frame and positioned segments with left/top, so the whole
  // screen (LevelBar, pills, chips, pad) re-rendered + re-laid-out 60x/s;
  // dropped frames there are exactly the "jumpy" motion Jad saw. React now
  // re-renders Snake only on eat/turn/status changes; segCount is the only
  // per-segment state and changes only when the snake grows/shrinks.
  const [segCount, setSegCount] = useState(() => freshSnake().length);
  const segValsRef = useRef<Animated.ValueXY[] | null>(null);
  if (!segValsRef.current) {
    const start = freshSnake();
    segValsRef.current = start.map((pt, i) => {
      const off = (cell - snakeSegSize(i, start.length, cell)) / 2;
      return new Animated.ValueXY({ x: pt.x * cell + off, y: pt.y * cell + off });
    });
  }
  const cellRef = useRef(cell);
  cellRef.current = cell;
  /** Paint interpolated points onto the segment Animated values (no setState). */
  const paintSegments = useCallback((pts: Pt[]) => {
    const vals = segValsRef.current!;
    const c = cellRef.current;
    for (let i = 0; i < pts.length; i++) {
      const off = (c - snakeSegSize(i, pts.length, c)) / 2;
      const x = pts[i].x * c + off, y = pts[i].y * c + off;
      if (vals[i]) vals[i].setValue({ x, y });
      else vals[i] = new Animated.ValueXY({ x, y }); // just-grown tail, born at its lerped spot
    }
  }, []);
  const [food, setFood] = useState<Pt>(() => snakeFood(freshSnake()));
  const [score, setScore] = useState(0);
  const [status, setStatus] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready');
  const [won, setWon] = useState(false);
  const [dirUi, setDirUi] = useState<Dir>('right');
  const [diff, setDiff] = useStoredState<SnakeDiff>('ac-snake-diff', 'classic', oneOf('chill', 'classic', 'turbo'));
  const [controls, setControls] = useStoredState<SnakeControls>('ac-snake-controls', 'dpad', oneOf('dpad', 'joystick'));
  const [best, updateBest] = useBest(diff === 'classic' ? 'snake' : `snake-${diff}`);
  const [eatFx, setEatFx] = useState<{ x: number; y: number; key: number } | null>(null);

  const shake = useRef(new Animated.Value(0)).current;
  const winAwardedRef = useRef(false);
  // Level goal: reach this score to clear the level (board-clear also
  // wins). Locked at reset so mid-run tier changes can't move the target.
  const [goal, setGoal] = useState(() => 150 + tier * 50);
  useEffect(() => { setTension(status==='playing' && goal-score<=20 && score<goal ? 0.8 : 0); return () => setTension(0); }, [score, goal, status]);
  const goalRef = useRef(goal);
  const goalClearedRef = useRef(false);

  const snakeRef = useRef<Pt[]>(freshSnake()); // current sim cells
  const prevRef = useRef<Pt[]>(snakeRef.current); // sim cells one step ago
  const foodRef = useRef(food);
  const dirRef = useRef<Dir>('right');
  const queueRef = useRef<Dir[]>([]);
  const scoreRef = useRef(0);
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
  const outerRef = useRef(outer);
  outerRef.current = outer;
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
    const head = snakeRef.current[0];
    const d = DELTA[dirRef.current];
    const nh = { x: head.x + d.x, y: head.y + d.y };
    const eats = nh.x === foodRef.current.x && nh.y === foodRef.current.y;
    const body = eats ? snakeRef.current : snakeRef.current.slice(0, -1);
    const hitWall = nh.x < 0 || nh.y < 0 || nh.x >= S_COLS || nh.y >= S_ROWS;
    const hitSelf = body.some((s) => s.x === nh.x && s.y === nh.y);
    if (hitWall || hitSelf) {
      statusRef.current = 'over';
      setStatus('over');
      playGameSound('snake', 'error');
      updateBest(scoreRef.current);
      shake.setValue(0);
      Animated.sequence([
        Animated.timing(shake, { toValue: -7, duration: 45, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 7, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -4, duration: 60, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
      ]).start();
      return false;
    }
    const grown = [nh, ...body];
    snakeRef.current = grown;
    if (eats) {
      // Birth the new tail's Animated value at the old tail cell BEFORE the
      // segCount render, so it lerps out of the tail instead of popping in.
      const vals = segValsRef.current!;
      const tail = prevRef.current[prevRef.current.length - 1] ?? nh;
      const c = cellRef.current;
      const off = (c - snakeSegSize(grown.length - 1, grown.length, c)) / 2;
      if (vals[grown.length - 1]) vals[grown.length - 1].setValue({ x: tail.x * c + off, y: tail.y * c + off });
      else vals[grown.length - 1] = new Animated.ValueXY({ x: tail.x * c + off, y: tail.y * c + off });
      setSegCount(grown.length);
      scoreRef.current += 10;
      setScore(scoreRef.current);
      updateBest(scoreRef.current);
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
    setDirUi('right');
    statusRef.current = play ? 'playing' : 'ready';
    setStatus(statusRef.current);
  }, [paintSegments]);

  const steer = useCallback((d: Dir) => {
    if (statusRef.current === 'over' || statusRef.current === 'paused') return;
    const q = queueSnakeDir(queueRef.current, dirRef.current, d);
    const accepted = q !== queueRef.current;
    if (accepted) {
      if (queueRef.current.length === 0) setDirUi(d); // eyes turn now: swipe registers instantly
      queueRef.current = q;
      playGameSound('snake', 'move');
    }
    // From ready, only an accepted turn (or straight ahead) starts the
    // run — pressing the illegal reverse must not launch the snake.
    if (statusRef.current === 'ready' && (accepted || d === dirRef.current)) {
      accRef.current = 0;
      statusRef.current = 'playing';
      setStatus('playing');
    }
  }, []);

  /** Tap a side of the board to steer that way; tapping behind you turns
   *  toward the nearer perpendicular side instead of doing nothing.
   *  x/y are board-local points derived from page coords (see pan). */
  const tapSteer = useCallback((x: number, y: number) => {
    const c = outerRef.current / 2;
    const dx = x - c, dy = y - c;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < outerRef.current * 0.12) return; // dead zone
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

  const dim = status === 'over' && !won;
  return (
    <View style={[styles.wrap, { gap: 5 }]}>
      <LevelBar gameId="snake" />
      <Row>
        <AnimatedPill label="SCORE" value={`${score}/${goal}`} />
        <AnimatedPill label="BEST" value={Math.max(best, score)} />
        <AnimatedPill label="LENGTH" value={segCount} />
      </Row>
      <DiffChips
        options={[{ value: 'chill', label: 'Chill' }, { value: 'classic', label: 'Classic' }, { value: 'turbo', label: 'Turbo' }]}
        value={diff}
        onChange={changeDiff}
      />
      {/* Board + status row centred in the measured slot between the
          chips and the pinned toggle/controls. */}
      <View style={boardSlotStyle} onLayout={slot.onLayout}>
      <View style={{ width: outer, height: outer }}>
        <View
          ref={boardViewRef}
          onLayout={measureBoard}
          style={{ width: outer, height: outer }}
          {...pan.panHandlers}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.board, { width: outer, height: outer, padding: 5, transform: [{ translateX: shake }] }]}
          >
            <BoardTexture radius={25} />
            <BoardSheen />
            <View style={{ width: boardPx, height: boardPx }}>
              <SnakeChecker cell={cell} />
              {food.x >= 0 ? (
                <SnakeFoodView key={`${food.x}-${food.y}`} x={food.x} y={food.y} cell={cell} />
              ) : null}
              {/* tail first so the head draws on top; colour by segment
                  index (stable per segment) — colouring by cell parity
                  made every segment flip shade each step. Position comes
                  from the Animated value (transform), never left/top. */}
              {Array.from({ length: segCount }, (_v, k) => segCount - 1 - k).map((i) => {
                const head = i === 0;
                const size = snakeSegSize(i, segCount, cell);
                const val = segValsRef.current![i];
                if (!val) return null;
                return (
                  <Animated.View
                    key={i}
                    pointerEvents="none"
                    style={{
                      position: 'absolute', left: 0, top: 0,
                      width: size, height: size,
                      borderRadius: head ? size / 2.15 : size / 2.55,
                      backgroundColor: head ? V.gold : i % 2 === 0 ? V.teal : V.green,
                      borderWidth: head ? 2 : 1, borderColor: head ? '#FFF3C4' : 'rgba(255,255,255,0.4)',
                      borderBottomWidth: head ? 3 : 2, borderBottomColor: 'rgba(4,60,50,0.45)',
                      opacity: dim ? 0.55 : 1,
                      alignItems: 'center', justifyContent: 'center',
                      transform: val.getTranslateTransform(),
                    }}
                  >
                    {head ? <SnakeEyes dir={dirUi} /> : null}
                  </Animated.View>
                );
              })}
              {eatFx ? <EatFx key={eatFx.key} x={eatFx.x} y={eatFx.y} cell={cell} /> : null}
            </View>
          </Animated.View>
        </View>
      </View>
      <StatusSlot
        height={38}
        text={status === 'over' ? (won ? `Level cleared — score ${score}!` : `Game over — score ${score}`)
          : status === 'paused' ? 'Paused'
          : status === 'ready' ? `Steer or swipe · reach ${goal}` : undefined}
        tone={status === 'over' ? (won ? 'gold' : 'red') : 'teal'}
      />
      </View>
      <SnakeControlToggle value={controls} onChange={setControls} />
      {/* Chosen controller in the middle, action buttons flanking it —
          pinned to the bottom, nothing covers the board. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, alignSelf: 'stretch', paddingHorizontal: 6 }}>
        <View style={{ flex: 1, alignItems: 'center', gap: 10 }}>
          <Btn label="New Game" small onPress={() => reset(false)} />
        </View>
        {controls === 'dpad'
          ? <SnakeDPad size={controlSize} onDir={steer} />
          : <SnakeJoystick size={controlSize} onDir={steer} />}
        <View style={{ flex: 1, alignItems: 'center', gap: 10 }}>
          {status === 'over' && won ? (
            <>
              <Btn label="Next Level" gold small onPress={nextLevel} />
              {segCount < S_COLS * S_ROWS ? <Btn label="Keep Playing" small onPress={keepPlaying} /> : null}
            </>
          ) : status === 'playing' ? (
            <Btn label="Pause" small onPress={pause} />
          ) : status === 'paused' ? (
            <Btn label="Resume" small gold onPress={resume} />
          ) : (
            <Btn label={status === 'over' ? 'Play Again' : 'Start'} small gold onPress={() => reset(true)} />
          )}
        </View>
      </View>
    </View>
  );
}

/** Static checkerboard (32 translucent 2x2 blocks), memoised on cell
 *  size only — never re-renders during play. */
const SnakeChecker = React.memo(function SnakeChecker({ cell }: { cell: number }) {
  const blocks: React.ReactNode[] = [];
  for (let y = 0; y < S_ROWS / 2; y++) {
    for (let x = 0; x < S_COLS / 2; x++) {
      if ((x + y) % 2 === 0) continue;
      blocks.push(
        <View
          key={`${x}-${y}`}
          pointerEvents="none"
          style={{
            position: 'absolute', left: x * cell * 2, top: y * cell * 2,
            width: cell * 2, height: cell * 2, backgroundColor: 'rgba(255,255,255,0.07)',
          }}
        />,
      );
    }
  }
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
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: x * cell + 2, top: y * cell + 2,
        width: cell - 4, height: cell - 4, borderRadius: (cell - 4) / 2,
        transform: [{ scale: Animated.multiply(pop, pulse) }],
      }}
    >
      <View style={[styles.snakeFood, { width: cell - 4, height: cell - 4, borderRadius: (cell - 4) / 2 }]}>
        <View style={styles.snakeFoodShine} />
      </View>
    </Animated.View>
  );
}

/** Head eyes glide toward the steering direction (spring), not teleport. */
function SnakeEyes({ dir }: { dir: Dir }) {
  const off = useRef(new Animated.ValueXY({ x: 3, y: 0 })).current;
  useEffect(() => {
    Animated.spring(off, {
      toValue: { x: dir === 'right' ? 3 : dir === 'left' ? -3 : 0, y: dir === 'down' ? 3 : dir === 'up' ? -3 : 0 },
      useNativeDriver: true, speed: 34, bounciness: 9,
    }).start();
  }, [dir, off]);
  return (
    <Animated.View
      style={[
        styles.snakeEyes,
        dir === 'left' || dir === 'right' ? styles.snakeEyesCol : null,
        { transform: off.getTranslateTransform() },
      ]}
    >
      <View style={styles.snakeEye} />
      <View style={styles.snakeEye} />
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
      <Text style={{ fontFamily: FONT2, fontSize: Math.max(13, cell * 0.72), color: V.gold }}>+10</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* 2048 — tiles keep identity, slide, then merge-pop; input buffered   */
/* ------------------------------------------------------------------ */

const TILE_COLORS: Record<number, { bg: string; fg: string; edge: string }> = {
  2: { bg: '#22B8E6', fg: '#FFFFFF', edge: '#8FE3FF' },
  4: { bg: '#1FD1A5', fg: '#FFFFFF', edge: '#8FF5DC' },
  8: { bg: '#2DE17B', fg: V.ink, edge: '#A5F7C5' },
  16: { bg: '#8FE63D', fg: V.ink, edge: '#D2FA9E' },
  32: { bg: '#FFC93C', fg: V.ink, edge: '#FFE9A8' },
  64: { bg: '#FF9E2C', fg: V.ink, edge: '#FFD29E' },
  128: { bg: '#FF7A45', fg: '#FFFFFF', edge: '#FFBFA3' },
  256: { bg: '#FF5A4E', fg: '#FFFFFF', edge: '#FFABA3' },
  512: { bg: '#FF5C8A', fg: '#FFFFFF', edge: '#FFB3CC' },
  1024: { bg: '#C65CF6', fg: '#FFFFFF', edge: '#E3B3FF' },
  2048: { bg: '#FFD970', fg: V.ink, edge: '#FFF3C4' },
};
const tileStyle = (v: number) => TILE_COLORS[v] ?? { bg: '#8B5CF6', fg: '#FFFFFF', edge: '#C4B0FF' };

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

const TileView = React.memo(function TileView({ tile, cell, step, pad, prog }: {
  tile: Tile; cell: number; step: number; pad: number; prog: Animated.Value;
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
  const tx = prog.interpolate({ inputRange: [0, 1], outputRange: [0, (tile.c - tile.fc) * step] });
  const ty = prog.interpolate({ inputRange: [0, 1], outputRange: [0, (tile.r - tile.fr) * step] });
  const digits = String(tile.v).length;
  return (
    <Animated.View
      style={[
        styles.tile2048,
        {
          position: 'absolute', width: cell, height: cell,
          left: pad + tile.fc * step, top: pad + tile.fr * step,
          backgroundColor: col.bg, borderColor: col.edge, borderWidth: 2,
          // No shadow/elevation on ordinary tiles: up to 16 shadowed views
          // sliding at once is the main Android jank source. Depth comes
          // from the gradient + bottom edge; only 2048+ keeps a glow.
          borderBottomWidth: 4, borderBottomColor: 'rgba(4,40,52,0.35)',
          ...(tile.v >= 2048 ? {
            shadowColor: '#FFB800', shadowOpacity: 0.75, shadowRadius: 14,
            shadowOffset: { width: 0, height: 4 }, elevation: 8,
          } : null),
          zIndex: tile.gone ? 1 : tile.spawn ? 3 : 2,
          opacity: tile.spawn
            ? scale.interpolate({ inputRange: [0.4, 0.85, 1], outputRange: [0, 1, 1] })
            : 1,
          transform: [{ translateX: tx }, { translateY: ty }, { scale }],
        },
      ]}
    >
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.38)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.16)']}
        locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <Text style={[styles.tile2048Text, { color: col.fg, fontSize: cell * (digits >= 5 ? 0.3 : digits === 4 ? 0.36 : digits === 3 ? 0.44 : 0.52) }]}>
        {tile.v}
      </Text>
    </Animated.View>
  );
});

/** Static empty-cell grid, memoised so moves never re-render it. */
const Cells2048 = React.memo(function Cells2048({ cell, step, pad }: { cell: number; step: number; pad: number }) {
  return (
    <>
      {Array.from({ length: 16 }, (_v, i) => (
        <View
          key={i}
          style={{
            position: 'absolute', width: cell, height: cell, borderRadius: 16, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.14)', borderBottomColor: 'rgba(0,0,0,0.3)',
            left: pad + (i % 4) * step, top: pad + Math.floor(i / 4) * step,
            backgroundColor: V.empty,
          }}
        />
      ))}
    </>
  );
});

export function Game2048() {
  const { tier, award, advance } = useLevel('2048');
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { noteSolve, splash } = useMotivation();
  const { height } = useWindowDimensions();
  const avail = useAvail(height < 700 ? 404 : 420); // +LevelBar row + status slot
  const outer = avail.square;
  const pad = 10;
  const gap = Math.max(6, Math.round(outer * 0.022));
  const cell = Math.floor((outer - pad * 2 - gap * 3) / 4);
  const step = cell + gap;
  const boardPx = pad * 2 + cell * 4 + gap * 3;

  const idRef = useRef(1);
  // deal=true: tiles grow in staggered (new game / undo / resume) instead
  // of the whole board teleporting to its new state in one frame.
  const tilesFrom = useCallback((board: number[], deal = false): Tile[] =>
    board.flatMap((v, i) => (v === 0 ? [] : [{
      id: idRef.current++, v, r: Math.floor(i / 4), c: i % 4, fr: Math.floor(i / 4), fc: i % 4,
      ...(deal ? { spawn: true, delay: Math.min(i, 8) * 35 } : null),
    }])), []);

  const [board, setBoard] = useState<number[]>(fresh2048);
  const [tiles, setTiles] = useState<Tile[]>(() => tilesFrom(board, true));
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const [showWin, setShowWin] = useState(false);
  const [won, setWon] = useState(false); // reached 2048 this run (Next Level stays available)
  const [locked, setLocked] = useState(false);
  const [gainFx, setGainFx] = useState<{ n: number; key: number } | null>(null);
  const [best, updateBest] = useBest('2048');
  const wonRef = useRef(false);
  const [history, setHistory] = useState<Snap2048[]>([]);
  const [hint, setHint] = useState<Dir | null>(null);
  const stateRef = useRef({ board, score, over });
  stateRef.current = { board, score, over };
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;
  const lockRef = useRef(false);
  const bufferRef = useRef<Dir[]>([]);          // up to 2 queued moves while sliding (FIFO)
  const genRef = useRef(0);                     // invalidates stale animation callbacks
  const prog = useRef(new Animated.Value(1)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const dirtyRef = useRef(false);               // user acted before saved game loaded
  const xpWatermarkRef = useRef(0);             // highest score XP was paid for this run
  const winAwardedRef = useRef(false);          // 2048 bonus paid once per run (undo can't re-farm it)
  const [hydrated, setHydrated] = useState(false);

  // Resume an unfinished game (incl. undo history) across app restarts.
  useEffect(() => {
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
          setWon(wonRef.current);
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
    if (!hydrated) return;
    // Debounced: one write per settled position, not two per move
    // (history changes at slide start, board/score at slide end).
    const id = setTimeout(() => {
      AsyncStorage.setItem('ac-2048-game', JSON.stringify({ board, score, won: wonRef.current, history: history.slice(-20) })).catch(() => {});
    }, 350);
    return () => clearTimeout(id);
  }, [board, score, history, hydrated]);

  const advanceGenRef = useRef(0);
  const reset = useCallback((tierOverride?: number) => {
    advanceGenRef.current += 1;
    dirtyRef.current = true;
    genRef.current += 1;
    prog.stopAnimation();
    prog.setValue(1);
    lockRef.current = false;
    bufferRef.current = [];
    setLocked(false);
    wonRef.current = false;
    setWon(false);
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
    if (lockRef.current) { if (bufferRef.current.length < 2) bufferRef.current.push(dir); return; } // queue, don't drop or double-apply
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
    Animated.timing(prog, { toValue: 1, duration: 115, easing: Easing.out(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => {
        if (!finished || genRef.current !== gen) return;
        lockRef.current = false;
        setLocked(false);
        const isOver = !canMove2048(nextBoard);
        stateRef.current = { board: nextBoard, score: newScore, over: isOver };
        setTiles(final);
        setBoard(nextBoard);
        setScore(newScore);
        updateBest(newScore);
        if (!wonRef.current && nextBoard.some((v) => v >= 2048)) {
          wonRef.current = true;
          setWon(true);
          setShowWin(true);
          celebrate({ count: 30 }); // the 2048 tile itself, on top of the win sound's central confetti
          playGameSound('2048', 'win');
          if (!winAwardedRef.current) { winAwardedRef.current = true; award(40); }
        }
        if (isOver) { setOver(true); playGameSound('2048', 'error'); }
        const buffered = bufferRef.current.shift();
        if (buffered && !isOver) doMoveRef.current(buffered);
        else if (isOver) bufferRef.current = [];
      });
  }, [prog, shake, updateBest, award, noteSolve]);
  doMoveRef.current = doMove;

  const undo = () => {
    if (lockRef.current || history.length === 0) return;
    dirtyRef.current = true;
    bufferRef.current = [];
    const h = history[history.length - 1];
    setHistory(history.slice(0, -1));
    wonRef.current = h.won;               // undoing past 2048 re-arms the win banner
    setWon(h.won);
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
  const pan = useSwipe(doMove, undefined, 44); // 44pt per fire: one drag = one move, repeat swipes queue
  const top = Math.max(...board);
  const boardChrome = useMemo(() => (
    <>
      <BoardTexture radius={25} />
      <BoardSheen />
    </>
  ), []);

  return (
    <View style={styles.wrap}>
      <LevelBar gameId="2048" />
      <Row>
        <AnimatedPill label="SCORE" value={score} />
        <AnimatedPill label="BEST" value={Math.max(best, score)} />
        <AnimatedPill label="TOP TILE" value={top} />
      </Row>

      <View style={{ flex: 1 }} />
      <View style={{ width: boardPx, height: boardPx }}>
        <Animated.View
          style={[styles.board, { width: boardPx, height: boardPx, transform: [{ translateX: shake }] }]}
          {...pan}
        >
          {boardChrome}
          <Cells2048 cell={cell} step={step} pad={pad} />
          {tiles.map((t) => (
            <TileView key={t.id} tile={t} cell={cell} step={step} pad={pad} prog={prog} />
          ))}
          {gainFx ? <GainFx key={gainFx.key} n={gainFx.n} /> : null}
        </Animated.View>
      </View>
      <StatusSlot
        text={over ? `No moves left — score ${score}`
          : showWin ? 'You made 2048! Keep going'
          : hint ? `Hint: swipe ${DIR_WORD[hint]}` : undefined}
        tone={over ? 'red' : hint && !showWin ? 'teal' : 'gold'}
        hint="Swipe to slide · merge matching tiles"
      />
      <View style={{ flex: 1 }} />
      <ArrowPad onDir={doMove} />
      <Row>
        {won ? <Btn label="Next Level" gold onPress={nextLevel} /> : null}
        {showWin && !over ? <Btn label="Continue" small onPress={() => setShowWin(false)} /> : null}
        <Btn label="Hint" small disabled={over || locked} onPress={() => setHint(hint2048(stateRef.current.board))} />
        <Btn label="Undo" small disabled={!history.length || locked} onPress={undo} />
        <Btn label="New Game" small gold={!won} onPress={() => reset()} />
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
      <Text style={{ fontFamily: FONT2, fontSize: 24, color: V.gold }}>+{n}</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Memory — solo, or pass-and-play: match to keep your turn            */
/* ------------------------------------------------------------------ */

const MEM_MARKS: MarkKind[] = ['diamond', 'dot', 'tri', 'square', 'star', 'cross', 'sparkle', 'hex', 'heart', 'sun', 'moon', 'spade'];
const MEM_NAMES = ['diamond', 'dot', 'triangle', 'square', 'star', 'cross', 'sparkle', 'hexagon', 'heart', 'sun', 'moon', 'spade'];
const MEM_COLORS = ['#FF9E2C', '#FF5C8A', '#22D3EE', '#8B5CF6', '#FFC93C', '#2DE17B', '#C65CF6', '#FF5A4E', '#FF5C8A', '#FF9E2C', '#38BDF8', '#2DE1C2'];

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

/**
 * True 3D flip: two faces (backfaceVisibility hidden) rotateY 0->180deg
 * with in-out cubic easing on the native driver. The old scaleX squash
 * (linear to 0, swap face, bouncy spring back past full width) read as a
 * jump. Cards also deal in staggered on a new game, peek flips cascade
 * across the grid, and a match swells-then-settles once the flip lands.
 */
const MemoryCardView = React.memo(function MemoryCardView({ card, size, peek, index, onFlip }: {
  card: MemCard; size: number; peek: boolean; index: number; onFlip: (id: number) => void;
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
    ? (card.owner === 1 ? '#FFE0EB' : card.owner === 2 ? '#D8F6FF' : '#FFF3C4')
    : V.cream;
  const faceBase = {
    position: 'absolute' as const, left: 0, top: 0, width: size, height: size,
    backfaceVisibility: 'hidden' as const,
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={faceUp ? `Card ${MEM_NAMES[card.sym]}` : 'Hidden card'}
      onPress={() => onFlip(card.id)} disabled={faceUp}
    >
      <Animated.View
        style={{
          width: size, height: size,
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
            // Calm identical backs: deep teal + one small gold diamond +
            // thin gold inner ring. Every back is the same, so nothing
            // about a card can be read from its back.
            backgroundColor: '#0A4A57', borderColor: V.boardEdge, borderWidth: 2,
            borderBottomWidth: 4, borderBottomColor: 'rgba(2,26,38,0.75)',
            transform: [{ perspective: 800 }, { rotateY: flipA.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }],
          }]}
        >
          <LinearGradient pointerEvents="none" colors={['rgba(120,225,255,0.18)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.22)']}
            locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
          <View pointerEvents="none" style={{
            position: 'absolute', left: 5, right: 5, top: 5, bottom: 5, borderRadius: 14,
            borderWidth: 1.5, borderColor: 'rgba(255,201,60,0.55)',
          }} />
          <Mark kind="diamond" size={size * 0.34} color={V.gold} />
        </Animated.View>
        {/* front face */}
        <Animated.View
          style={[styles.memCard, faceBase, {
            backgroundColor: faceBg,
            borderColor: card.matched ? ownerColor : MEM_COLORS[card.sym],
            borderWidth: card.matched ? 3 : 2,
            borderBottomWidth: 4, borderBottomColor: 'rgba(4,40,52,0.30)',
            transform: [{ perspective: 800 }, { rotateY: flipA.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] }) }],
          }]}
        >
          <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.34)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.14)']}
            locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
          <Mark kind={MEM_MARKS[card.sym]} size={size * 0.46} color={MEM_COLORS[card.sym]} bg={faceBg} />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

export function MemoryGame() {
  const { tier, award, advance } = useLevel('memory');
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const { noteSolve, splash } = useMotivation();
  const avail = useAvail(418); // pre-measure fallback only
  const slot = useBoardSlot(avail.w, avail.h);
  const [level, setLevel] = useStoredState<MemLevel>('ac-memory-level', 'classic', oneOf('easy', 'classic', 'hard'));
  const [mode, setMode] = useStoredState<Mode>('ac-memory-mode', 'solo', oneOf('solo', 'duo'));
  const [pairCount, setPairCount] = useState(8); // pairs in the current deal
  const cols = pairCount > 8 ? 6 : 4;
  const rows = Math.ceil((pairCount * 2) / cols);
  const gap = 8;
  // Frame chrome: padding 10/side + border 2.5/side horizontally (25),
  // padding 10/side + border 2.5 top / 5 bottom vertically (27.5). The
  // old maths forgot the border, so the content box was 5pt too narrow
  // and the last column wrapped to a new row (3-wide grid overflowing
  // the bottom at 390x844). Cell is now min(width term, measured-slot
  // height term); no minimum-size floor may override the fit.
  // Classic at 390x844: slot ~454 tall, cell=min((358-25-24)/4,
  // (454-27.5-24)/4)=min(77,100)=77; grid 357 x 359.5, centred.
  const cell = Math.max(1, Math.floor(Math.min(
    (Math.min(avail.w, slot.w) - 25 - gap * (cols - 1)) / cols,
    (slot.h - 27.5 - gap * (rows - 1)) / rows,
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
  const [duoTally, setDuoTally] = useStoredState('ac-memory-tally2p', { p1: 0, p2: 0, d: 0 });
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
      <LevelBar gameId="memory" />
      {duo ? (
        <Row>
          <AnimatedPill label="PLAYER 1" value={duoScore.p1} />
          <AnimatedPill label="PLAYER 2" value={duoScore.p2} />
          <AnimatedPill label="ROUNDS" value={`${saneDuo(duoTally).p1}-${saneDuo(duoTally).p2}`} />
        </Row>
      ) : (
        <Row>
          <AnimatedPill label="MOVES" value={moves} />
          <AnimatedPill label="PAIRS" value={`${pairs}/${pairCount}`} />
          <Pill label="TIME" value={fmtTime(secs)} />
        </Row>
      )}
      <ModeToggle mode={mode} soloLabel="Solo" onChange={(m) => { userDealChange.current = true; setMode(m); }} />
      <DiffChips
        options={[
          { value: 'easy', label: `Easy · ${memPairs('easy', tier)}` },
          { value: 'classic', label: `Classic · ${memPairs('classic', tier)}` },
          { value: 'hard', label: `Hard · ${memPairs('hard', tier)}` },
        ]}
        value={level}
        onChange={(l) => { userDealChange.current = true; setLevel(l); }}
      />

      <View style={boardSlotStyle} onLayout={slot.onLayout}>
      <View style={[styles.memGrid, {
        // Explicit width AND height, border included, so exactly `cols`
        // cards fit per row and the frame can never grow past the slot.
        width: cell * cols + gap * (cols - 1) + 25,
        height: cell * rows + gap * (rows - 1) + 27.5,
        padding: 10, alignContent: 'center',
        backgroundColor: V.board, borderWidth: 2.5, borderColor: V.boardEdge,
        borderTopColor: 'rgba(170,240,255,0.85)', borderBottomWidth: 5,
        borderBottomColor: 'rgba(2,26,38,0.75)', borderRadius: 25,
      }]}>
        {/* No overflow:'hidden' here: matched cards pop to 1.13 scale and
            edge cards would clip. BoardTexture clips itself to its radius. */}
        <BoardTexture radius={25} />
        {cards.map((card, i) => (
          <MemoryCardView key={`${gameId}-${card.id}`} card={card} size={cell} peek={peek} index={i} onFlip={flip} />
        ))}
      </View>
      </View>
      <TurnBar color={won ? V.gold : duo ? (turn === 1 ? P1 : P2) : V.teal} text={status} />
      <Row>
        {!duo ? <Btn label={`Peek (${peeksLeft})`} small disabled={peeksLeft <= 0 || peek || won} onPress={doPeek} /> : null}
        {won ? (
          <Btn label="Next Level" gold onPress={nextLevel} />
        ) : null}
        <Btn label="New Game" small gold={!won} onPress={() => reset(memPairs(level, tier))} />
        {duo ? <Btn label="Reset Rounds" small onPress={() => { setDuoTally({ p1: 0, p2: 0, d: 0 }); reset(memPairs(level, tier)); }} /> : null}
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
const TttCell = React.memo(function TttCell({ mark, cell, inLine, hinted, isLast, popKey, disabled, label, onPress }: {
  mark: Mark; cell: number; inLine: boolean; hinted: boolean; isLast: boolean;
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
          width: cell, height: cell, backgroundColor: V.cell, borderColor: V.boardEdge, borderWidth: 2,
          transform: [{ scale: press }],
        }]}
      >
        <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.26)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.18)']}
          locations={[0, 0.45, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <GlassShine radius={21} />
        <Animated.View pointerEvents="none" style={[ring, { backgroundColor: V.gold, opacity: winA }]} />
        <Animated.View pointerEvents="none" style={[ring, { borderWidth: 2, borderColor: 'rgba(255,255,255,0.65)', opacity: lastA }]} />
        <Animated.View pointerEvents="none" style={[ring, { borderWidth: 3.5, borderColor: V.teal, opacity: hintA }]} />
        {mark !== '' ? (
          <Pop popKey={popKey}>
            <Text style={[styles.tttMark, { fontSize: cell * 0.56, color: inLine ? V.ink : mark === 'X' ? V.teal : P1 }]}>
              {mark}
            </Text>
          </Pop>
        ) : null}
      </Animated.View>
    </Pressable>
  );
});

export function TicTacToeGame() {
  const { tier, award, advance } = useLevel('tictac');
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const avail = useAvail(426); // pre-measure fallback only
  const slot = useBoardSlot(avail.w, avail.h);
  // Frame chrome: gaps 16 + padding 8/side + border 2.5/side = 37 wide,
  // gaps 16 + padding 16 + border 2.5 top / 5 bottom = 39.5 tall. The
  // old width (3*cell+32) forgot the border, leaving the content box
  // 5pt too narrow, so cells wrapped 2-per-row and the board ran off
  // the bottom at 390x844. Cell is min(width term, measured-slot
  // height term) and used for both dimensions: true squares.
  // At 390x844: slot ~454 tall, cell=min((358-37)/3,(454-39.5)/3)
  // =min(107,138)=107; grid 358 x 360.5, centred, controls visible.
  const cell = Math.max(1, Math.floor(Math.min(
    (Math.min(avail.w, slot.w) - 37) / 3,
    (slot.h - 39.5) / 3,
  )));

  const [board, setBoard] = useState<Mark[]>(() => new Array<Mark>(9).fill(''));
  const [mode, setMode] = useStoredState<Mode>('ac-ttt-mode', 'solo', oneOf('solo', 'duo'));
  const [tally, setTally] = useStoredState('ac-ttt-tally', { w: 0, d: 0, l: 0 });
  const [duoTally, setDuoTally] = useStoredState('ac-ttt-tally2p', { w: 0, d: 0, l: 0 }); // w=X rounds, l=O rounds
  const [diff, setDiff] = useStoredState<TttDiff>('ac-ttt-diff', 'medium', oneOf('easy', 'medium', 'hard'));
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [aiTurn, setAiTurn] = useState(false);
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [lastMove, setLastMove] = useState(-1);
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
        burst('stars', { count: 24, power: 1, colors: [V.gold, w.mark === 'X' ? V.teal : P1, V.cream] });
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
  const turnColor = win ? V.gold : (duo ? turn : aiTurn ? 'O' : 'X') === 'X' ? V.teal : P1;

  return (
    <View style={styles.wrap}>
      <LevelBar gameId="tictac" />
      {duo ? (
        <Row>
          <AnimatedPill label="P1 (X)" value={duoT.w} />
          <AnimatedPill label="DRAWS" value={duoT.d} />
          <AnimatedPill label="P2 (O)" value={duoT.l} />
        </Row>
      ) : (
        <Row>
          <AnimatedPill label="WINS" value={soloTally.w} />
          <AnimatedPill label="DRAWS" value={soloTally.d} />
          <AnimatedPill label="LOSSES" value={soloTally.l} />
        </Row>
      )}
      <ModeToggle mode={mode} soloLabel="Vs AI" onChange={changeMode} />
      {!duo ? (
        <DiffChips
          options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]}
          value={diff}
          onChange={changeDiff}
        />
      ) : null}

      <View style={boardSlotStyle} onLayout={slot.onLayout}>
      <View style={[styles.tttGrid, {
        // Explicit width AND height, border included: exactly 3 square
        // cells per row, frame never taller than the measured slot.
        width: cell * 3 + 37, height: cell * 3 + 39.5,
        padding: 8, alignContent: 'center', borderRadius: 25, overflow: 'hidden',
        backgroundColor: V.board, borderWidth: 2.5, borderColor: V.boardEdge,
        borderTopColor: 'rgba(170,240,255,0.85)', borderBottomWidth: 5, borderBottomColor: 'rgba(2,26,38,0.75)',
      }]}>
        <BoardTexture radius={25} />
        {board.map((mark, i) => (
          <TttCell
            key={i}
            mark={mark}
            cell={cell}
            inLine={win !== null && win.line.includes(i)}
            hinted={i === hint}
            isLast={i === lastMove}
            popKey={`${roundRef.current}-${i}-${mark}`}
            disabled={mark !== '' || aiTurn || roundOver}
            label={`Square ${i + 1}${mark ? `, ${mark}` : ', empty'}`}
            onPress={() => play(i)}
          />
        ))}
      </View>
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
const DiscView = React.memo(function DiscView({ disc, animateDrop, row, cell, highlighted, ghost, ghostColor }: {
  disc: Disc; animateDrop: boolean; row: number; cell: number;
  highlighted: boolean; ghost?: boolean; ghostColor?: string;
}) {
  const discPx = cell - 7;
  const ty = useRef(new Animated.Value(animateDrop ? -(row + 1) * cell : 0)).current;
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
    ty.setValue(-(row + 1) * cell);
    Animated.sequence([
      Animated.timing(ty, {
        toValue: 0, duration: 130 + row * 48,
        easing: Easing.in(Easing.quad), useNativeDriver: true, // gravity: speeds up as it falls
      }),
      Animated.timing(ty, {
        toValue: -cell * 0.09, duration: 75,
        easing: Easing.out(Easing.quad), useNativeDriver: true, // one small rebound
      }),
      Animated.spring(ty, { toValue: 0, useNativeDriver: true, speed: 30, bounciness: 8 }),
    ]).start();
  }, [animateDrop, row, cell, ty]);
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
    <View style={[styles.c4Slot, { width: cell, height: cell }]}>
      <View style={[styles.c4Hole, { width: discPx, height: discPx, borderRadius: discPx / 2 }]} />
      {disc === 0 && ghost ? (
        <Animated.View style={[styles.c4Disc, {
          position: 'absolute', width: discPx, height: discPx, borderRadius: discPx / 2,
          backgroundColor: ghostColor ?? V.gold,
          opacity: ghostA.interpolate({ inputRange: [0, 1], outputRange: [0, 0.38] }),
          transform: [{ scale: ghostA.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }) }],
        }]} />
      ) : null}
      {disc !== 0 ? (
        <Animated.View
          style={[
            styles.c4Disc,
            {
              width: discPx, height: discPx, borderRadius: discPx / 2,
              backgroundColor: discColor(disc),
              borderColor: highlighted ? '#FFFFFF' : disc === 1 ? '#FFE9A8' : '#FFB3A7',
              borderWidth: highlighted ? 3.5 : 2,
              transform: [{ translateY: ty }, { scale: pulse }],
            },
          ]}
        >
          <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.42)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.2)']}
            locations={[0, 0.45, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
            style={[styles.fill, { borderRadius: discPx / 2 }]} />
          <View style={styles.c4DiscCore} />
        </Animated.View>
      ) : null}
    </View>
  );
});

/** Column arrow: springs bigger on hover, pulses on hint (was size teleport 11<->15). */
function C4Arrow({ active, pulse, fullCol, color }: { active: boolean; pulse: boolean; fullCol: boolean; color: string }) {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (pulse && !fullCol) {
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(a, { toValue: 1.45, duration: 400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(a, { toValue: 1.15, duration: 400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]));
      loop.start();
      return () => loop.stop();
    }
    Animated.spring(a, { toValue: active && !fullCol ? 1.35 : 1, useNativeDriver: true, speed: 32, bounciness: 11 }).start();
  }, [active, pulse, fullCol, a]);
  return (
    <View style={{ height: 18, alignItems: 'center', justifyContent: 'center', opacity: fullCol ? 0.25 : 1 }}>
      <Animated.View style={{ transform: [{ scale: a }] }}>
        <TriMark dir="down" size={11} color={active && !fullCol ? color : V.muted} />
      </Animated.View>
    </View>
  );
}

export function Connect4Game() {
  const { tier, award, advance } = useLevel('connect4');
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const avail = useAvail(426); // +LevelBar row
  const cell = Math.max(34, Math.floor(Math.min((avail.w - 16) / C4_COLS, (avail.h - 30) / C4_ROWS)));

  const [board, setBoard] = useState<Disc[]>(() => new Array<Disc>(C4_COLS * C4_ROWS).fill(0));
  const [mode, setMode] = useStoredState<Mode>('ac-c4-mode', 'solo', oneOf('solo', 'duo'));
  const [tally, setTally] = useStoredState('ac-c4-tally', { w: 0, d: 0, l: 0 });
  const [duoTally, setDuoTally] = useStoredState('ac-c4-tally2p', { w: 0, d: 0, l: 0 }); // w=P1, l=P2
  const [diff, setDiff] = useStoredState<C4Diff>('ac-c4-diff', 'medium', oneOf('easy', 'medium', 'hard'));
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [aiTurn, setAiTurn] = useState(false);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [lastMove, setLastMove] = useState(-1);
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

  return (
    <View style={styles.wrap}>
      <LevelBar gameId="connect4" />
      {duo ? (
        <Row>
          <AnimatedPill label="P1 WINS" value={duoT.w} />
          <AnimatedPill label="DRAWS" value={duoT.d} />
          <AnimatedPill label="P2 WINS" value={duoT.l} />
        </Row>
      ) : (
        <Row>
          <AnimatedPill label="WINS" value={soloTally.w} />
          <AnimatedPill label="DRAWS" value={soloTally.d} />
          <AnimatedPill label="LOSSES" value={soloTally.l} />
        </Row>
      )}
      <ModeToggle mode={mode} soloLabel="Vs AI" onChange={changeMode} />
      {!duo ? (
        <DiffChips
          options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]}
          value={diff}
          onChange={changeDiff}
        />
      ) : null}

      <View style={{ flex: 1 }} />
      <View style={[styles.board, styles.c4Board]}>
        <BoardTexture radius={25} />
        <BoardSheen />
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
                <C4Arrow
                  active={col === hoverCol || col === hintCol}
                  pulse={col === hintCol}
                  fullCol={fullCol}
                  color={turnColor}
                />
                {Array.from({ length: C4_ROWS }, (_w, row) => {
                  const i = c4Idx(row, col);
                  return (
                    <DiscView
                      key={i}
                      disc={board[i]}
                      row={row}
                      cell={cell}
                      animateDrop={i === dropIdx}
                      highlighted={winLine !== null && winLine.includes(i)}
                      ghost={!aiTurn && !roundOver && col === hoverCol && row === c4DropRow(board, col)}
                      ghostColor={discColor(duo ? turn : 1)}
                    />
                  );
                })}
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flex: 1 }} />
      <TurnBar color={turnColor} text={status} />
      <Row>
        {!duo ? <Btn label="Hint" small disabled={aiTurn || roundOver} onPress={() => setHintCol(c4HintMove(board))} /> : null}
        <Btn label="Undo" small disabled={aiTurn || roundOver || history.length === 0} onPress={undo} />
        {winLine && (duo || p1Line) ? (
          <Btn label="Next Level" gold onPress={nextLevel} />
        ) : null}
        <Btn label="New Round" small gold={!(winLine && (duo || p1Line))} onPress={() => newRound(mode)} />
        <Btn
          label="Reset Tally"
          small
          onPress={() => {
            if (duo) setDuoTally({ w: 0, d: 0, l: 0 }); else setTally({ w: 0, d: 0, l: 0 });
            nextStarterRef.current = 1;
            newRound(mode);
          }}
        />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', alignSelf: 'stretch', position: 'relative', gap: 9, paddingVertical: 4 },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  board: {
    backgroundColor: V.board, borderWidth: 2.5, borderColor: V.boardEdge,
    borderTopColor: 'rgba(170,240,255,0.85)', borderBottomWidth: 5, borderBottomColor: 'rgba(2,26,38,0.75)',
    borderRadius: 25, padding: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow,
  },

  turnBar: {
    flexDirection: 'row', alignItems: 'center', gap: 9,
    backgroundColor: V.board, borderWidth: 2, borderBottomWidth: 4, borderRadius: 999,
    paddingVertical: 8, paddingHorizontal: 16, overflow: 'hidden', ...shadow,
  },
  turnDot: { width: 13, height: 13, borderRadius: 7, borderWidth: 2, borderColor: 'rgba(255,255,255,0.75)' },
  turnText: { fontFamily: FONT, color: V.cream, fontSize: 16 },

  pad: { alignItems: 'center', gap: 6 },
  padRow: { flexDirection: 'row', gap: 6 },
  padBtn: {
    backgroundColor: V.purple, borderWidth: 2, borderColor: '#E2D6FF', borderTopColor: 'rgba(255,255,255,0.85)',
    borderBottomWidth: 4, borderBottomColor: '#4A2E8F', borderRadius: 17,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow,
  },

  snakeFood: {
    backgroundColor: V.red, borderWidth: 2, borderColor: '#FFB3A7',
    alignItems: 'center', justifyContent: 'center',
  },
  snakeFoodShine: { width: '34%', height: '34%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.8)', marginLeft: '-28%', marginTop: '-28%' },
  snakeEye: { width: 4, height: 4, borderRadius: 2, backgroundColor: V.ink },
  snakeEyes: { flexDirection: 'row', gap: 5 },
  snakeEyesCol: { flexDirection: 'column', gap: 5 },

  tile2048: { borderRadius: 17, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tile2048Text: { fontFamily: FONT2 },

  memGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  memCard: { borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, // no per-card shadow: 24 flipping shadowed views jank; bottom edge gives depth

  tttGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  tttCell: { borderRadius: 21, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', ...shadow },
  tttMark: { fontFamily: FONT2 },

  c4Board: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 6 },
  c4Slot: { alignItems: 'center', justifyContent: 'center' },
  c4Hole: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.4)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.16)', borderBottomColor: 'rgba(255,255,255,0.3)' },
  c4Disc: { alignItems: 'center', justifyContent: 'center' },
  c4DiscCore: {
    width: '46%', height: '46%', borderRadius: 999,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)',
  },
});
