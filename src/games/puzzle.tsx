import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, buzz, playGameSound, rnd, saveBest, shuffle } from '../ui';
import { setTension } from '../juice';
import { tierForLevel, useLevel, useMotivation } from '../progress';
import { BoardTexture, burst } from '../fx';

/**
 * Height-aware one-screen layout. The app shell now reserves ~156px above
 * the game body (top padding + 84px title art + LEVEL/stars/score pill row
 * below it + body padding), so `avail` is the height a game may actually
 * use. The shell pills own level/stars/score: games below carry no duplicate
 * level/stat rows, only tiny integrated controls, and boards are sized from
 * BOTH bw and avail to fill that height with the action row anchored low.
 */
/** Proof-only seed (web screenshot harness): `proof=1` in the query OR the
    hash (hash routing hides it from location.search — that miss dealt a
    normal solitaire game in the round-1 shot). Seeded games start in a
    real mid-game state, skip resume loads and persistence writes, and
    normal play is untouched. */
function isProofSeed(): boolean {
  try {
    const loc = (globalThis as { window?: { location?: { search?: string; hash?: string } } }).window?.location;
    return /(?:^|[?&#])proof=1(?:&|$)/.test(`${loc?.search ?? ''}${loc?.hash ?? ''}`);
  } catch { return false; }
}

function useLayout() {
  const { width, height } = useWindowDimensions();
  const bw = Math.min(width - 16, 460);
  const avail = Math.max(430, height - 156);
  return { bw, avail, compact: avail < 600 };
}

/** Vivid local palette (brighter than the shared deep-teal panels). */
const V = {
  ink: '#0B3B4A', cyan: '#0891B2', cyanBright: '#0E9BB5', tealVivid: '#0AA79B', tealDeep: '#078271',
  blue: '#2563EB', purple: '#7C6CE0', green: '#12B76A', red: '#E83E5B', orange: '#E85D26',
  gold: '#FFB800', goldLine: '#E8B33D', boardBg: '#FFFFFF', keyBg: '#FFFFFF', keyBg2: '#078271',
  lavender: '#E9E4FF', lavenderMid: '#DCD2FF', mint: '#D9F6E8', sky: '#CDEFFF', creamTile: '#FFF7E0',
};
/** Sudoku number-pad cycle from the render: teal, orange, gold, purple. */
const PAD_COLORS = ['#0AA79B', '#FF7A45', '#FFB800', '#8B7CF0', '#0AA79B', '#FF7A45', '#FFB800', '#8B7CF0', '#0AA79B'];
const PAD_EDGES = ['#067A6E', '#D9531E', '#C98A00', '#6553D6', '#067A6E', '#D9531E', '#C98A00', '#6553D6', '#067A6E'];

/** Candy gloss: a soft white sheen across the top half of a piece. */
function Gloss({ radius = 12, strong }: { radius?: number; strong?: boolean }) {
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: 2, right: 2, top: 2, height: '46%',
      borderTopLeftRadius: radius, borderTopRightRadius: radius,
      borderBottomLeftRadius: radius * 1.6, borderBottomRightRadius: radius * 1.6,
      backgroundColor: strong ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.26)',
    }} />
  );
}

/** Tiny pill straddling a board's top edge: essential stats / difficulty
    cycle integrated into the board instead of a separate stat/control row
    under the shell's LEVEL/stars/score pills. Zero layout height. */
function EdgePill({ label, side, on, onPress }: {
  label: string; side: 'left' | 'right'; on?: boolean; onPress?: () => void;
}) {
  const style = {
    position: 'absolute' as const, top: -12, [side]: 10, zIndex: 6,
    backgroundColor: on ? '#078271' : 'rgba(255,255,255,0.92)',
    borderWidth: 1.4, borderColor: on ? '#055F52' : 'rgba(7,130,113,0.45)',
    borderBottomWidth: 2.5, borderBottomColor: on ? '#055F52' : 'rgba(7,130,113,0.5)',
    borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10,
  };
  const text = (
    <Text numberOfLines={1} style={{ fontFamily: FONT2, fontSize: 10.5, lineHeight: 13, color: on ? '#FFFFFF' : '#0B5563' }}>{label}</Text>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
      style={({ pressed }) => [style, pressed && { opacity: 0.75 }]}>{text}</Pressable>
  ) : (
    <View pointerEvents="none" style={style}>{text}</View>
  );
}

/** Full-width action button, always >=48px tall (shared Btn small is ~37px). */
function ActionBtn({ label, onPress, tone = 'cyan', disabled, wide, icon }: {
  label: string; onPress: () => void; tone?: 'cyan' | 'gold' | 'red' | 'purple' | 'quiet'; disabled?: boolean; wide?: boolean;
  icon?: React.ReactNode;
}) {
  const bg = tone === 'quiet' ? '#FFF9EA' : tone === 'gold' ? V.gold : tone === 'red' ? V.red : tone === 'purple' ? V.purple : V.keyBg2;
  const edge = tone === 'quiet' ? '#D8C9A3' : tone === 'gold' ? '#C98A00' : tone === 'red' ? '#B91C3C' : tone === 'purple' ? '#5B4BC4' : '#055F52';
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={() => { buzz(); onPress(); }} hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [styles.actionBtn, { backgroundColor: bg, borderBottomColor: edge }, wide && { flex: 1.7 }, disabled && { opacity: 0.4 }, pressed && { transform: [{ scale: 0.96 }], opacity: 0.85 }]}>
      <Gloss radius={22} strong />
      {icon}
      <Text style={[styles.actionBtnText, (tone === 'gold' || tone === 'quiet') && { color: tone === 'quiet' ? '#0B5563' : V.ink }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** Quiet tiny selectable chip (difficulty / small toggles): a slim muted
    pill that hugs its label; hitSlop keeps the touch target ~44px. */
function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on }}
      onPress={onPress} hitSlop={{ top: 9, bottom: 9, left: 2, right: 2 }}
      style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.75 }]}>
      <Text style={[styles.chipText, on && { color: '#FFFFFF' }]} numberOfLines={1}>{label}</Text>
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
function RevealFlash({ delay = 0, color = 'rgba(255,201,60,0.5)', radius = 4 }: {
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
const disc = (size: number, left: number, top: number, color: string, d = 0.44) => ({
  position: 'absolute' as const, left: left * size, top: top * size,
  width: d * size, height: d * size, borderRadius: (d / 2) * size, backgroundColor: color,
});
const triUp = (size: number, left: number, top: number, halfW: number, h: number, color: string) => ({
  position: 'absolute' as const, left: left * size, top: top * size, width: 0, height: 0,
  borderLeftWidth: halfW * size, borderRightWidth: halfW * size, borderBottomWidth: h * size,
  borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
});
const triDown = (size: number, left: number, top: number, halfW: number, h: number, color: string) => ({
  position: 'absolute' as const, left: left * size, top: top * size, width: 0, height: 0,
  borderLeftWidth: halfW * size, borderRightWidth: halfW * size, borderTopWidth: h * size,
  borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: color,
});
const stemShape = (size: number, color: string) => ({
  position: 'absolute' as const, left: 0.39 * size, bottom: 0, width: 0.22 * size, height: 0,
  borderLeftWidth: 0.06 * size, borderRightWidth: 0.06 * size, borderBottomWidth: 0.24 * size,
  borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
});

/** Card suit drawn with Views: 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
function SuitMark({ suit, size, color }: { suit: number; size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      {suit === 2 ? (
        // Tall upright diamond (two triangles), like a real card pip —
        // a rotated square read as a sideways rectangle at card size.
        <>
          <View style={triUp(size, 0.2, 0.04, 0.3, 0.46, color)} />
          <View style={triDown(size, 0.2, 0.5, 0.3, 0.46, color)} />
        </>
      ) : suit === 1 ? (
        // Round-3: slimmer lobes + a narrower, longer point — the old
        // 0.52 discs merged into one wide blob with no heart notch.
        <>
          <View style={disc(size, 0.05, 0.07, color)} />
          <View style={disc(size, 0.51, 0.07, color)} />
          <View style={triDown(size, 0.11, 0.34, 0.39, 0.6, color)} />
        </>
      ) : suit === 0 ? (
        <>
          <View style={triUp(size, 0.14, 0.02, 0.36, 0.6, color)} />
          <View style={disc(size, 0.07, 0.4, color, 0.42)} />
          <View style={disc(size, 0.51, 0.4, color, 0.42)} />
          <View style={stemShape(size, color)} />
        </>
      ) : (
        <>
          <View style={disc(size, 0.28, 0.0, color)} />
          <View style={disc(size, 0.03, 0.36, color)} />
          <View style={disc(size, 0.53, 0.36, color)} />
          <View style={stemShape(size, color)} />
        </>
      )}
    </View>
  );
}

function FlagMark({ size, color }: { size: number; color: string }) {
  return (
    <View pointerEvents="none" style={markBox(size)}>
      <View style={{ position: 'absolute', left: 0.18 * size, top: 0.04 * size, width: Math.max(2, 0.11 * size), height: 0.92 * size, borderRadius: 2, backgroundColor: '#92400E' }} />
      <View style={{ position: 'absolute', left: 0.1 * size, top: 0, width: 0.18 * size, height: 0.18 * size, borderRadius: 0.09 * size, backgroundColor: '#FFC93C' }} />
      <View style={{ position: 'absolute', left: 0.02 * size, bottom: 0, width: 0.44 * size, height: 0.14 * size, borderRadius: 0.07 * size, backgroundColor: '#B7793C' }} />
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
      <View style={{
        position: 'absolute', left: 0.34 * size, top: 0.3 * size, width: 0.18 * size, height: 0.18 * size,
        borderRadius: 0.09 * size, backgroundColor: 'rgba(255,255,255,0.85)',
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

/** Proof-only seed: the render's own clue pattern (the classic
    53..7.... / 6..195... grid), densified with extra solution givens
    so the board reads full like the render instead of sparse, centre
    cell left empty for the gold selection highlight. Adding givens to
    a unique-solution puzzle keeps it valid and unique. Normal starts
    and New Game deal makeSudoku() untouched. */
function proofSudoku() {
  const solution = [
    5,3,4,6,7,8,9,1,2, 6,7,2,1,9,5,3,4,8, 1,9,8,3,4,2,5,6,7,
    8,5,9,7,6,1,4,2,3, 4,2,6,8,5,3,7,9,1, 7,1,3,9,2,4,8,5,6,
    9,6,1,5,3,7,2,8,4, 2,8,7,4,1,9,6,3,5, 3,4,5,2,8,6,1,7,9,
  ];
  const clues = [
    5,3,0,0,7,0,0,0,0, 6,0,0,1,9,5,0,0,0, 0,9,8,0,0,0,0,6,0,
    8,0,0,0,6,0,0,0,3, 4,0,0,8,0,3,0,0,1, 7,0,0,0,2,0,0,0,6,
    0,6,0,0,0,0,2,8,0, 0,0,0,4,1,9,0,0,5, 0,0,0,0,8,0,0,7,9,
  ];
  // Extra givens (solution digits) scattered like a mid-game board;
  // centre (index 40) stays empty under the selection highlight.
  [2, 5, 7, 10, 14, 18, 24, 28, 33, 38, 44, 48, 59, 63, 66, 71, 73, 76, 79].forEach((i) => { clues[i] = solution[i]; });
  return { solution, board: clues, given: clues.map((v) => v !== 0) };
}

export function SudokuGame() {
  const { bw, avail, compact } = useLayout();
  const [proofSeed] = useState(isProofSeed);
  const lvl = useLevel('sudoku');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  // Tier is snapshotted when a puzzle starts: levelling up mid-puzzle must
  // not change the givens under the player. Higher tier = slowly fewer givens.
  const [tierSnap, setTierSnap] = useState(0);
  const rewardedRef = useRef<Set<number>>(new Set());
  const removeFor = (d: SudokuDiff, tier: number) => Math.min(54, SUDOKU_REMOVE[d] + tier);
  const [diff, setDiff] = useState<SudokuDiff>('Medium');
  const [game, setGame] = useState(() => (proofSeed ? proofSudoku() : makeSudoku(SUDOKU_REMOVE.Medium)));
  const [board, setBoard] = useState<number[]>(game.board);
  const [notes, setNotes] = useState<number[][]>(() => Array.from({ length: 81 }, () => []));
  const [notesMode, setNotesMode] = useState(false);
  const [hints, setHints] = useState(0);
  const [secs, setSecs] = useState(0);
  const [sel, setSel] = useState(proofSeed ? 40 : -1); // proof: gold centre cell, like the render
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
  const wonRef = useRef(false);
  const pushHistory = () => setHistory((h) => [...h.slice(-99), { board, notes }]);
  const undo = () => {
    if (hintBusyRef.current) return; // token spend in flight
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
    if (!proofSeed && !restoredRef.current && lvl.tier > 0 && tierSnap === 0 && pristine) newGame(diff, lvl.tier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const lost = !won && mistakes >= 5;
  const over = won || lost;

  // Restore an unfinished puzzle (and the hint-token balance) on mount.
  useEffect(() => {
    // Proof: never resume a saved puzzle over the seeded shot.
    if (proofSeed) { setHydrated(true); return; }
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
    if (!hydrated || proofSeed) return; // proof writes must not pollute/clear the save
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
      if (!proofSeed) { // proof seed never pays XP or overwrites the best score
        lvl.award(30 + tierSnap * 3 + (diff === 'Hard' ? 20 : diff === 'Medium' ? 10 : 0));
        const base = diff === 'Hard' ? 1600 : diff === 'Medium' ? 1200 : 800;
        saveBest('sudoku', Math.max(100, base - mistakes * 50 - hints * 75 - Math.floor(secs / 10)));
      }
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
    setHintMsg('');
    // A digit already placed 9 times is complete; placing it again can only
    // create a conflict (and farm mistakes), so refuse it.
    if (d !== 0 && board[sel] !== d && board.filter((v) => v === d).length >= 9) { buzz('error'); playGameSound('sudoku', 'error'); return; }
    if (notesMode && d !== 0) {
      if (board[sel] !== 0) return;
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
      if (!rewardedRef.current.has(sel)) { rewardedRef.current.add(sel); if (!proofSeed) lvl.award(2); }
    } else { buzz('light'); playGameSound('sudoku', 'tap'); }
  };

  const useHint = async () => {
    dirtyRef.current = true;
    if (over || hintBusyRef.current) return;
    // Reveal the selected cell if it is empty/wrong, else the first empty/wrong cell.
    let i = sel >= 0 && !game.given[sel] && board[sel] !== game.solution[sel] ? sel : -1;
    if (i < 0) i = board.findIndex((v, j) => !game.given[j] && v !== game.solution[j]);
    if (i < 0) return;
    if (hints >= SUDOKU_FREE_HINTS) {
      // Free hints exhausted: spend 1 coin hint token (fresh read, so a
      // hub-shop purchase is honoured), else point at the shop.
      hintBusyRef.current = true;
      const tokens = await loadHintTokens();
      setHintTokens(tokens);
      if (tokens <= 0) {
        hintBusyRef.current = false;
        buzz('error'); playGameSound('sudoku', 'error');
        setHintMsg('No free hints left — buy hint tokens in the hub shop.');
        return;
      }
      await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
      setHintTokens(tokens - 1);
      hintBusyRef.current = false;
    }
    setHintMsg('');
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
  };

  // Hero board (render 05): no LevelBar/stat rows under the shell pills,
  // so cells stretch to fill avail (slim control row + pad + actions
  // reserve ~176px); width still caps on narrow phones.
  const cellH = Math.max(30, Math.min(64, Math.floor((avail - 176) / 9)));
  const cell = Math.max(26, Math.min(52, Math.floor((bw - 8) / 9), cellH + 4));
  const selVal = sel >= 0 ? board[sel] : 0;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <View style={[styles.root, { width: bw, gap: compact ? 6 : 8, flex: 1 }]}>
      {/* One slim row replaces the stat strip + difficulty row (render
          has neither): stats as quiet text, difficulty cycles on tap,
          Note + Erase stay one tap away. Hint lives in the bottom row. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, width: '100%' }}>
        <Text numberOfLines={1} style={{ flex: 1, fontFamily: FONT2, fontSize: 11.5, color: '#0B5563', paddingLeft: 4 }}>
          {`TIME ${clock}  ·  MISTAKES ${mistakes}/5  ·  LEFT ${81 - filled}`}
        </Text>
        <Chip label={`${diff === 'Medium' ? 'Med' : diff} ›`} on onPress={() => newGame(diff === 'Easy' ? 'Medium' : diff === 'Medium' ? 'Hard' : 'Easy')} />
        <Chip label="Note" on={notesMode} onPress={() => setNotesMode((n) => !n)} />
        <Chip label="Erase" onPress={() => place(0)} />
      </View>
      <View style={{ position: 'relative' }}>
      <View style={[styles.sudokuBoard, { width: cell * 9 + 8, height: cellH * 9 + 8 }]}>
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
                height: cellH,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: bad ? '#FECDD3' : isSel ? '#FFC93C' : same ? V.lavenderMid : peer ? '#E7E0FF' : (Math.floor(r / 3) + Math.floor(c / 3)) % 2 ? '#FFF3D6' : '#FFF9EC',
                borderRightWidth: c === 8 ? 0 : c % 3 === 2 ? 2.5 : 0.75,
                borderBottomWidth: r === 8 ? 0 : r % 3 === 2 ? 2.5 : 0.75,
                borderColor: (c%3===2||r%3===2)?V.goldLine:'#D9D2F5',
              }}>
              {isSel ? (
                <EnterAnim scaleFrom={0.88} fromY={0} style={{ position: 'absolute', left: 1, top: 1, right: 1, bottom: 1 }}>
                  <View style={{ flex: 1, borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.22)' }} />
                </EnterAnim>
              ) : null}
              {same && !isSel ? <View pointerEvents="none" style={{ position: 'absolute', left: 2, top: 2, right: 2, bottom: 2, borderWidth: 2, borderColor: V.purple, borderRadius: 7 }} /> : null}
              {v !== 0 ? (
                <Pop dep={lpPeer && lp ? `${i}-${v}-${lp.stamp}` : `${i}-${v}`} delay={popDelay}
                  scaleFrom={lp && lp.i === i ? 0.4 : lpPeer ? 0.84 : 0.55}
                  shake={!!lp && lp.i === i && lp.wrong}>
                  <Text
                    style={{
                      fontFamily: game.given[i] ? FONT2 : FONT,
                      fontSize: cell * 0.64,
                      color: bad ? '#BE123C' : isSel ? V.ink : game.given[i] ? '#0B5563' : V.purple,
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
                        color: isSel ? V.ink : notes[i].includes(d) ? V.purple : 'transparent',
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
      {!over && hintMsg ? (
        <View pointerEvents="none" style={{
          position: 'absolute', left: 8, right: 8, bottom: 132, zIndex: 7, alignItems: 'center',
        }}>
          <Text numberOfLines={1} style={{
            fontFamily: FONT2, fontSize: 12, color: '#0B5563', overflow: 'hidden',
            backgroundColor: 'rgba(255,249,234,0.95)', borderRadius: 999, borderWidth: 1.4,
            borderColor: V.goldLine, paddingVertical: 5, paddingHorizontal: 14,
          }}>{hintMsg}</Text>
        </View>
      ) : null}
      <View style={styles.padRow}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
          const count = board.filter((v) => v === d).length;
          const done = count >= 9;
          return (
            <Pressable
              key={d} accessibilityRole="button" accessibilityLabel={`Place ${d}, ${Math.max(0, 9 - count)} left`}
              onPress={() => place(d)} hitSlop={{ top: 4, bottom: 4 }}
              style={({ pressed }) => [styles.padKey, { backgroundColor: PAD_COLORS[d - 1], borderBottomColor: PAD_EDGES[d - 1] }, selVal === d && { borderWidth: 3, borderColor: '#FFFFFF' }, done && { opacity: 0.35 }, pressed && { transform: [{ scale: 0.93 }] }]}>
              <Gloss radius={14} strong />
              <Text style={[styles.padKeyText, d === 3 || d === 7 ? { color: V.ink } : null]}>{d}</Text>
              {done
                ? <CheckMark size={11} color={d === 3 || d === 7 ? V.ink : '#FFFFFF'} />
                : <Text style={[styles.padKeySub, d === 3 || d === 7 ? { color: V.ink } : null]}>{Math.max(0, 9 - count)}</Text>}
            </Pressable>
          );
        })}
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
          <>
            <ActionBtn label={hints < SUDOKU_FREE_HINTS ? `Hint · ${SUDOKU_FREE_HINTS - hints}` : `Hint · ${hintTokens}`} tone="quiet" icon={<SolBtnIcon kind="hint" />} onPress={useHint} />
            <ActionBtn label="Undo" tone="quiet" icon={<SolBtnIcon kind="undo" />} onPress={undo} />
            <ActionBtn label="Next Round" icon={<SolBtnIcon kind="new" />} onPress={() => { playGameSound('sudoku', 'tap'); newGame(); }} />
          </>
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
const MINE_COLORS = ['', '#2563EB', '#16A34A', '#DC2626', '#7C3AED', '#D97706', '#DB2777', '#0891B2', '#334155'];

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

/** Proof seed: a real Easy field mid-clear — 41/71 safe tiles revealed
    (flood openings + numbered frontier), 3 mines correctly flagged. */
function proofMines(): MCell[] {
  const rows = 9, cols = 9;
  const mineAt = new Set([[0,1],[0,5],[1,7],[2,3],[3,6],[4,8],[5,2],[6,7],[7,4],[8,8]].map(([r,c]) => r*cols+c));
  const cells: MCell[] = Array.from({ length: rows*cols }, (_, i) => ({ mine: mineAt.has(i), rev: false, flag: false, n: 0 }));
  for (let i = 0; i < cells.length; i++) cells[i].n = neighbors(i, rows, cols).filter((j) => cells[j].mine).length;
  [[0,5],[2,3],[5,2]].forEach(([r,c]) => { cells[r*cols+c].flag = true; });
  [[8,0],[4,4],[0,8],[3,0]].forEach(([r,c]) => flood(cells, r*cols+c, rows, cols));
  return cells;
}

/** Drawn glyphs for the render's round bottom buttons (no emoji):
    bulb, undo arc, next arrow. Flag reuses FlagMark. */
function MineBtnIcon({ kind }: { kind: 'hint' | 'undo' | 'next' }) {
  if (kind === 'hint') return (
    <View pointerEvents="none" style={{ width: 30, height: 34, alignItems: 'center' }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFD94D', borderWidth: 2, borderColor: '#E8B33D' }} />
      <View style={{ width: 13, height: 7, marginTop: -2, borderRadius: 3, backgroundColor: '#078271' }} />
    </View>
  );
  if (kind === 'undo') return (
    <View pointerEvents="none" style={{ width: 34, height: 30, position: 'relative' }}>
      <View style={{
        position: 'absolute', left: 6, top: 3, width: 25, height: 25, borderRadius: 13,
        borderWidth: 5, borderColor: '#0AA79B', borderTopColor: 'transparent',
        transform: [{ rotate: '40deg' }],
      }} />
      <View style={{
        position: 'absolute', left: -1, top: 0, width: 0, height: 0,
        borderTopWidth: 8, borderBottomWidth: 8, borderRightWidth: 13,
        borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: '#0AA79B',
      }} />
    </View>
  );
  return (
    <View pointerEvents="none" style={{ width: 36, height: 28, position: 'relative' }}>
      <View style={{ position: 'absolute', left: 0, top: 9, width: 22, height: 10, borderRadius: 5, backgroundColor: '#0AA79B' }} />
      <View style={{
        position: 'absolute', right: 0, top: 1, width: 0, height: 0,
        borderTopWidth: 13, borderBottomWidth: 13, borderLeftWidth: 18,
        borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#0AA79B',
      }} />
    </View>
  );
}

/** Render 06 bottom row: four wide round icon buttons (Hint / Undo /
    Next / Flag) — cream with a teal rim, Flag filled teal + gold rim
    while flag mode is on, exactly like the render. */
function MineRoundBtn({ label, onPress, disabled, active, badge, children }: {
  label: string; onPress: () => void; disabled?: boolean; active?: boolean;
  badge?: string; children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      onPress={() => { buzz(); onPress(); }} hitSlop={{ top: 4, bottom: 4 }}
      style={({ pressed }) => [{
        flex: 1, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center',
        backgroundColor: active ? '#0AA79B' : '#FFFBF0',
        borderWidth: 2.5, borderColor: active ? '#E8B33D' : '#3ED6A5',
        borderBottomWidth: 5, borderBottomColor: active ? '#C98A00' : '#0B7C5E',
        ...shadow,
      }, disabled && { opacity: 0.38 }, pressed && { transform: [{ scale: 0.95 }], opacity: 0.88 }]}>
      <Gloss radius={31} strong />
      {children}
      {badge ? (
        <View pointerEvents="none" style={{
          position: 'absolute', right: 7, top: 5, minWidth: 20, height: 20, borderRadius: 10,
          alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5,
          backgroundColor: '#078271', borderWidth: 1.4, borderColor: '#FFFFFF',
        }}>
          <Text style={{ fontFamily: FONT2, fontSize: 10.5, lineHeight: 13, color: '#FFFFFF' }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Tiny translucent stat overlay inside the board's top corners —
    essential numbers without a stat row or loud edge pills. */
function MineStatOverlay({ label, side, onPress }: { label: string; side: 'left' | 'right'; onPress?: () => void }) {
  const style = {
    position: 'absolute' as const, top: 7, [side]: 9, zIndex: 6,
    backgroundColor: 'rgba(255,251,240,0.68)', borderRadius: 999,
    paddingVertical: 2, paddingHorizontal: 8,
  };
  const text = (
    <Text numberOfLines={1} style={{ fontFamily: FONT2, fontSize: 9.5, lineHeight: 12, color: 'rgba(11,85,99,0.82)' }}>{label}</Text>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
      style={({ pressed }) => [style, pressed && { opacity: 0.7 }]}>{text}</Pressable>
  ) : (
    <View pointerEvents="none" style={style}>{text}</View>
  );
}

export function MinesweeperGame() {
  const { bw, avail, compact } = useLayout();
  const lvl = useLevel('mines');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [proofSeed] = useState(isProofSeed);
  const [diff, setDiff] = useState<MineDiff>('Easy');
  // Tier snapshotted per field (a mid-game level-up must not resize the
  // board): slowly more mines, +1 column from tier 4, +1 row from tier 7.
  const [tierSnap, setTierSnap] = useState(0);
  const awardedTilesRef = useRef(proofSeed ? 4 : 0); // proof tiles already cleared: no XP on mount/next dig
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
    proofSeed ? proofMines() : Array.from({ length: 81 }, () => ({ mine: false, rev: false, flag: false, n: 0 })),
  );
  const [started, setStarted] = useState(proofSeed);
  const [over, setOver] = useState<'win' | 'lose' | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [secs, setSecs] = useState(proofSeed ? 37 : 0);
  const [hintIdx, setHintIdx] = useState(-1);
  const [hints, setHints] = useState(0);
  const [boomIdx, setBoomIdx] = useState(-1);
  // Undo snapshots (render's undo button): board + started flag before
  // each dig/flag. XP stays on its high-water mark, so undo + redo
  // cannot farm it; undo is locked once the field ends.
  const [undoStack, setUndoStack] = useState<{ cells: MCell[]; started: boolean }[]>([]);
  const [revealFrom, setRevealFrom] = useState(-1); // cascade origin (animation only)
  const longPressRef = useRef<{ i: number; t: number }>({ i: -1, t: 0 });

  useEffect(() => {
    if (!started || over) return;
    const t = setInterval(() => setSecs((s) => Math.min(999, s + 1)), 1000);
    return () => clearInterval(t);
  }, [started, over]);

  useEffect(() => {
    if (!proofSeed && lvl.tier > 0 && tierSnap === 0 && !started && cells.every((c) => !c.flag && !c.rev)) newGame(diff, lvl.tier);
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
    setUndoStack([]);
    setRevealFrom(-1);
  };

  const pushUndo = () =>
    setUndoStack((s) => [...s.slice(-49), { cells: cells.map((c) => ({ ...c })), started }]);
  const undo = () => {
    if (over || !undoStack.length) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setCells(last.cells.map((c) => ({ ...c })));
    setStarted(last.started);
    setBoomIdx(-1);
    setHintIdx(-1);
    setRevealFrom(-1);
    buzz('light');
    playGameSound('mines', 'tap');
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
    pushUndo();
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
    pushUndo(); // snapshot the pre-dig board (closure cells) for Undo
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

  // Hero board (render 06): full 393 width with a slimmer frame, and
  // boxier tiles (1.38x, not 1.52x) that still stretch tall enough
  // for the board to claim the height the quiet chrome leaves.
  // At 393x852 Easy: 42x58 cells, board 390x534.
  const cell = Math.max(22, Math.min(56, Math.floor((bw + 16 - 12) / cfg.cols))); // board reclaims shell padding, fills width
  const cellH = Math.max(cell, Math.min(Math.round(cell * 1.38), Math.floor((avail - 118) / cfg.rows)));
  return (
    <View style={[styles.root, { width: bw + 16, gap: compact ? 6 : 8, flex: 1 }]}>
      <View style={{ position: 'relative', marginTop: 4 }}>
      <View style={[styles.mineBoard, {
        width: cell * cfg.cols + 12, height: cellH * cfg.rows + 12,
        backgroundColor: '#FFEFC9', borderWidth: 6, borderColor: '#3ED6A5',
        borderTopColor: '#BFF7DC', borderBottomWidth: 10, borderBottomColor: '#0B7C5E',
        borderRadius: 30,
      }]}>
        {/* Essential stats + difficulty quieted into tiny translucent
            overlays inside the board's top corners — no stat row, no
            loud edge pills under the shell's LEVEL/stars/score. */}
        <MineStatOverlay side="left" label={`Mines ${cfg.mines - flags} · ${secs}s · ${revealed}/${safeTotal}`} />
        <MineStatOverlay side="right"
          label={`${diff === 'Medium' ? 'Med' : diff} ${cfg.cols}×${cfg.rows}·${cfg.mines} ›`}
          onPress={() => {
            const next: MineDiff = diff === 'Easy' ? 'Medium' : diff === 'Medium' ? 'Hard' : 'Easy';
            playGameSound('mines', 'tap'); newGame(next);
          }} />
        <BoardTexture radius={24} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 4, right: 4, top: 4, bottom: 4, borderRadius: 23, borderWidth: 3, borderColor: 'rgba(255,201,60,0.9)', borderTopColor: 'rgba(255,243,196,0.98)', borderBottomColor: 'rgba(185,126,16,0.85)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 30, right: 30, top: 3, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)', zIndex: 3 }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 3, top: 30, bottom: 30, width: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.65)', zIndex: 3 }} />
        {[[6, 8], [93, 12], [10, 92], [90, 88], [52, 5]].map(([lx, ty], i) => (
          <View key={i} pointerEvents="none" style={{ position: 'absolute', left: `${lx}%`, top: `${ty}%`, width: 9, height: 9, borderRadius: 2, backgroundColor: i % 2 ? 'rgba(18,181,165,0.45)' : 'rgba(255,183,0,0.6)', transform: [{ rotate: '45deg' }], zIndex: 3 }} />
        ))}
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
            onPress={() => {
              // Pressable can still fire onPress on release after a long
              // press: without this, long-pressing to LIFT a flag then
              // dug the tile (possibly a mine) on release.
              if (longPressRef.current.i === i && Date.now() - longPressRef.current.t < 400) return;
              tap(i);
            }}
            onLongPress={() => { longPressRef.current = { i, t: Date.now() }; toggleFlag(i); }}
            delayLongPress={250}
            style={({ pressed }) => ({
              width: cell,
              height: cellH,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed && !c.rev ? 0.75 : 1,
              transform: pressed && !c.rev ? [{ scale: 0.92 }] : undefined,
            })}>
            <View pointerEvents="none" style={{
              position: 'absolute', left: 1.5, top: 1.5, right: 1.5, bottom: 1.5,
              borderRadius: Math.max(7, cell * 0.26), overflow: 'hidden',
              backgroundColor: i === boomIdx ? '#F43F5E' : c.rev ? (c.mine ? '#FFD6D6' : '#FFFBF0') : (Math.floor(i / cfg.cols) + (i % cfg.cols)) % 2 ? '#7FE3B0' : '#FFE1A0',
              borderWidth: i === hintIdx ? 3 : 1.5,
              borderColor: i === hintIdx ? V.gold : c.rev ? '#DFF5E9' : 'rgba(255,255,255,0.9)',
              borderBottomWidth: c.rev ? 2 : 4.5,
              borderBottomColor: i === hintIdx ? '#C98A00' : c.rev ? '#CDEBDA' : (Math.floor(i / cfg.cols) + (i % cfg.cols)) % 2 ? '#2FA36B' : '#D9A83C',
            }}>
              {!c.rev ? <Gloss radius={Math.max(7, cell * 0.26)} strong /> : null}
              {!c.rev && !c.flag ? (
                <>
                  {/* sparkle pattern so an untouched field never reads blank */}
                  <View pointerEvents="none" style={{ position: 'absolute', left: '42%', top: '42%', width: '17%', height: '13%', borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.62)', transform: [{ rotate: '45deg' }] }} />
                  <View pointerEvents="none" style={{ position: 'absolute', right: '16%', top: '14%', width: '12%', height: '9%', borderRadius: 999, backgroundColor: 'rgba(255,183,0,0.55)' }} />
                  <View pointerEvents="none" style={{ position: 'absolute', left: 3, right: 3, top: 3, bottom: 3, borderRadius: Math.max(5, cell * 0.2), borderWidth: 1.3, borderColor: 'rgba(255,255,255,0.55)', borderBottomColor: 'rgba(11,90,70,0.22)' }} />
                  <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '26%', backgroundColor: 'rgba(11,90,70,0.13)' }} />
                </>
              ) : null}
            </View>
            {c.rev ? <RevealFlash delay={cascade} color={c.mine ? 'rgba(251,113,133,0.6)' : undefined} /> : null}
            {i === hintIdx ? <RevealFlash color="rgba(251,191,36,0.65)" /> : null}
            {over === 'lose' && c.flag && !c.mine ? (
              <Pop dep={`x${i}`} delay={cascade}><XMark size={cell * 0.5} color="#DC2626" /></Pop>
            ) : c.flag && !c.rev ? (
              <Pop dep={`f${i}`} delay={over === 'win' ? cascade : 0}><FlagMark size={cell * 0.8} color="#E11D48" /></Pop>
            ) : c.rev && c.mine ? (
              <Pop dep={`m${i}`} delay={i === boomIdx ? 0 : cascade}><MineMark size={cell * 0.82} color={i === boomIdx ? '#FFFFFF' : '#1F2937'} /></Pop>
            ) : c.rev && c.n > 0 ? (
              <Pop dep={`n${i}`} delay={cascade}><Text style={{ fontFamily: FONT2, fontSize: cell * 0.68, color: MINE_COLORS[c.n] }}>{c.n}</Text></Pop>
            ) : null}
          </Pressable>
          );
        })}
      </View>
      {over === 'win' ? <Overlay text={`Field cleared in ${secs}s!`} tone="gold" /> : null}
      {over === 'lose' ? <Overlay text="Boom! That was a mine." tone="red" /> : null}
      </View>
      {!over && hintIdx >= 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 8, right: 8, bottom: 78, zIndex: 7, alignItems: 'center' }}>
          <Text numberOfLines={1} style={{
            fontFamily: FONT2, fontSize: 12, color: '#0B5563', overflow: 'hidden',
            backgroundColor: 'rgba(255,249,234,0.95)', borderRadius: 999, borderWidth: 1.4,
            borderColor: V.goldLine, paddingVertical: 5, paddingHorizontal: 14,
          }}>The gold-ringed tile is safe to dig</Text>
        </View>
      ) : null}
      <View style={{ flex: 1, minHeight: 4 }} />
      {/* Render 06 bottom row: four round icon buttons — Hint (badge =
          hints left), Undo, Next, Flag (filled teal while on). Next
          advances: next level on a win, retry on a loss, a fresh
          field mid-game, so New Game stays one tap away. */}
      <View style={[styles.actionRow, { height: 66, gap: 10, paddingHorizontal: 2 }]}>
        <MineRoundBtn label={`Hint, ${MINE_HINTS_MAX - hints} left`} badge={`${MINE_HINTS_MAX - hints}`}
          disabled={!!over || hints >= MINE_HINTS_MAX} onPress={useHint}>
          <MineBtnIcon kind="hint" />
        </MineRoundBtn>
        <MineRoundBtn label="Undo" disabled={!!over || !undoStack.length} onPress={undo}>
          <MineBtnIcon kind="undo" />
        </MineRoundBtn>
        <MineRoundBtn
          label={over === 'win' ? 'Next Level' : over === 'lose' ? 'Retry' : 'New Game'}
          disabled={adv.busy}
          onPress={() => {
            if (over === 'win') nextLevel();
            else if (over === 'lose') retry();
            else { playGameSound('mines', 'tap'); newGame(); }
          }}>
          <MineBtnIcon kind="next" />
        </MineRoundBtn>
        <MineRoundBtn label={flagMode ? 'Flag mode on' : 'Flag mode off'} active={flagMode}
          disabled={!!over} onPress={() => setFlagMode((f) => !f)}>
          <FlagMark size={36} color="#E11D48" />
        </MineRoundBtn>
      </View>
      {splash}
    </View>
  );
}

/* ---------------- Solitaire (Klondike) ---------------- */

type Card = { id: number; suit: number; rank: number; up: boolean };
type Sel = { src: 'waste' | 'tab' | 'found'; col: number; idx: number } | null;
type DragHover = { kind: 'found' | 'tab'; col: number; valid: boolean } | null;
type DragInfo = { sel: NonNullable<Sel>; cards: Card[]; origin: { x: number; y: number }; offUp: number; w: number; h: number };
type FlyInfo = { sel: NonNullable<Sel>; cards: Card[]; from: { x: number; y: number }; offUp: number; w: number; h: number };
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

/* Independent sprite assets (PIL-generated, transparent PNG): ornate
   teal/gold fleur card back + crowned court figure, wired per card. */
const CARD_BACK_SPRITE = require('../../assets/sprites/solitaire/card-back.png');
/* Illustrated court faces (generated sheet, magenta-keyed + sliced):
   ornate K/Q/J portraits, red row for hearts/diamonds, teal-black row
   for spades/clubs. Corner rank+suit are drawn live over the plate,
   so no dynamic text is baked into the sprites. */
const COURT_SPRITES: Record<string, number> = {
  '13-red': require('../../assets/sprites/gen-puzzle/court-k-red.png'),
  '12-red': require('../../assets/sprites/gen-puzzle/court-q-red.png'),
  '11-red': require('../../assets/sprites/gen-puzzle/court-j-red.png'),
  '13-black': require('../../assets/sprites/gen-puzzle/court-k-black.png'),
  '12-black': require('../../assets/sprites/gen-puzzle/court-q-black.png'),
  '11-black': require('../../assets/sprites/gen-puzzle/court-j-black.png'),
};

/** Proof-only seed: web URL `proof=1` deals a REAL playable mid-game
    state resembling the render (aces home, tableau partially revealed
    in valid descending/alternating sequences, K-hearts on the waste,
    9 cards left in stock). Normal start is untouched; New Game in a
    proof session deals a normal game. No overlay, all 52 cards real. */
function proofSolitaire(): SolState {
  const mk = (suit: number, rank: number, up: boolean): Card => ({ id: suit * 13 + rank, suit, rank, up });
  const down = (list: [number, number][]) => list.map(([suit, rank]) => mk(suit, rank, false));
  const up = (list: [number, number][]) => list.map(([suit, rank]) => mk(suit, rank, true));
  const found = [0, 1, 2, 3].map((suit) => [mk(suit, 1, true)]);
  // Column lengths match the render (2,3,6,6,7,7,7) with valid
  // descending/alternating face-up sequences, so piles end at varied
  // heights like the render instead of one flat row.
  const tab: Card[][] = [
    [...down([[3, 2]]), ...up([[0, 7]])],
    [...down([[0, 3]]), ...up([[3, 9], [1, 8]])],
    [...down([[2, 2], [2, 3], [2, 4]]), ...up([[3, 10], [1, 9], [0, 8]])],
    [...down([[1, 2], [1, 3], [1, 4]]), ...up([[0, 9], [2, 8], [3, 7]])],
    [...down([[2, 5], [3, 4], [3, 3]]), ...up([[0, 10], [2, 9], [3, 8], [1, 7]])],
    [...down([[0, 2], [0, 4], [3, 5], [0, 6], [3, 11]]), ...up([[3, 6], [1, 5]])],
    [...down([[0, 11], [2, 11], [3, 12], [0, 12], [3, 13]]), ...up([[1, 6], [0, 5]])],
  ];
  const waste = [mk(1, 13, true)]; // K of hearts, the render's hero card
  const used = new Set([...found.flat(), ...tab.flat(), ...waste].map((c) => c.id));
  const stock: Card[] = [];
  for (let suit = 0; suit < 4; suit++)
    for (let rank = 1; rank <= 13; rank++)
      if (!used.has(suit * 13 + rank)) stock.push(mk(suit, rank, false));
  return { stock, waste, tab, found, moves: 18 };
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

/** Drawn glyphs for the bottom pills (no emoji): bulb, undo arc, play. */
function SolBtnIcon({ kind }: { kind: 'hint' | 'undo' | 'new' }) {
  if (kind === 'hint') return (
    <View pointerEvents="none" style={{ width: 18, height: 20, alignItems: 'center' }}>
      <View style={{ width: 15, height: 15, borderRadius: 8, backgroundColor: '#FFD94D', borderWidth: 1.6, borderColor: '#FFF3C4' }} />
      <View style={{ width: 8, height: 5, marginTop: -1, borderRadius: 2, backgroundColor: '#E8B33D' }} />
    </View>
  );
  if (kind === 'undo') return (
    <View pointerEvents="none" style={{ width: 20, height: 18, position: 'relative' }}>
      <View style={{
        position: 'absolute', left: 3, top: 2, width: 15, height: 15, borderRadius: 8,
        borderWidth: 3, borderColor: '#FFFFFF', borderTopColor: 'transparent',
        transform: [{ rotate: '40deg' }],
      }} />
      <View style={{
        position: 'absolute', left: -1, top: 0, width: 0, height: 0,
        borderTopWidth: 5, borderBottomWidth: 5, borderRightWidth: 8,
        borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: '#FFFFFF',
      }} />
    </View>
  );
  return (
    <View pointerEvents="none" style={{
      width: 0, height: 0, borderTopWidth: 7, borderBottomWidth: 7, borderLeftWidth: 12,
      borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#FFFFFF',
    }} />
  );
}

/** Tiny quiet AUTO / Draw chip: translucent overlay in the gap band's
    right corner, never a fourth element in the render's pill row. */
function SolMiniChip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on }}
      onPress={onPress} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
      style={({ pressed }) => [{
        width: 44, height: 20, borderRadius: 999, alignItems: 'center', justifyContent: 'center',
        backgroundColor: on ? 'rgba(7,130,113,0.82)' : 'rgba(255,255,255,0.55)',
        borderWidth: 1, borderColor: on ? 'rgba(5,95,82,0.7)' : 'rgba(7,130,113,0.32)',
      }, pressed && { opacity: 0.7 }]}>
      <Text style={{ fontFamily: FONT2, fontSize: 9.5, lineHeight: 12, color: on ? '#FFFFFF' : 'rgba(11,85,99,0.85)' }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function SolitaireGame() {
  const { bw, avail } = useLayout();
  const lvl = useLevel('solitaire');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  // Tier snapshotted per deal: higher tiers deal Draw 3 more often and raise
  // the foundation target that pays a bonus.
  const [tierSnap, setTierSnap] = useState(0);
  const [proofSeed] = useState(isProofSeed);
  // Proof aces are already home: seed the XP high-water mark so the
  // screenshot state pays no foundation XP on mount.
  const maxFoundRef = useRef(proofSeed ? 4 : 0);
  const targetPaidRef = useRef(false);
  const suggestedDraw = (tier: number): 1 | 3 => (tier >= 6 ? 3 : tier >= 3 && rnd(2) === 0 ? 3 : 1);
  const target = Math.min(52, 26 + tierSnap * 3);
  const [st, setSt] = useState<SolState>(() => (proofSeed ? proofSolitaire() : dealSolitaire()));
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
  const geometryRef = useRef({ offUp: 42, offDown: 22, cardW: 53, cardH: 102, stockW: 73, stockH: 115, foundW: 73, foundH: 115, wasteW: 80, wasteH: 126 });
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
      ? pile.reduce((a, c) => a + (c.up ? geometryRef.current.offUp : geometryRef.current.offDown), 0)
      : 0;
    const to = { x: rect.x - rootPageRef.current.x, y: rect.y - rootPageRef.current.y + topOff };
    flyRef.current = true;
    flyPos.setValue({ x: 0, y: 0 });
    flyArc.setValue(0);
    const g = geometryRef.current;
    setFly({
      sel: src, cards, from: { ...origin }, offUp: g.offUp,
      w: src.src === 'waste' ? g.wasteW : src.src === 'found' ? g.foundW : g.cardW,
      h: src.src === 'waste' ? g.wasteH : src.src === 'found' ? g.foundH : g.cardH,
    });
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
  const wonRef = useRef(false);

  const foundCount = st.found.reduce((a, p) => a + p.length, 0);
  const won = foundCount === 52;
  /** Sparkle at a foundation slot (top row, aces are slots 2-5 of 5). Fired
      before the success sound so it replaces the central generic sparkle. */
  const foundationBurst = (f: number, count = 16) =>
    burst('sparkle', { x: 0.04 + 0.92 * ((f + 1.5) / 5), y: 0.3, count, power: 0.65 });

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
    if (!proofSeed && lvl.tier > 0 && tierSnap === 0 && st.moves === 0) newGame(undefined, lvl.tier);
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
      setHintMsg('');
      buzz('success');
      // AUTO cascade sparkle over the foundations; a cascade that wins is
      // left to the win sound's celebrate, not duplicated here.
      if (cur.found.reduce((a, p) => a + p.length, 0) < 52)
        burst('sparkle', { x: 0.72, y: 0.24, count: 26, power: 0.9 });
      playGameSound('solitaire', 'success');
    } else { buzz('error'); playGameSound('solitaire', 'error'); }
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

  // Layout (render 10): the tableau is the hero. Stock + 4 foundations
  // sit at render scale (~1.18x a tableau card, not 1.4x) with wide
  // render-like spacing between them; the waste floats tilted in a
  // shallow band below (the render's flying K, overlapping the
  // tableau's top edge); tableau cards run the full 393 width at a
  // boxier 1.62x ratio and the fan spacing scales up (caps 38/76) so
  // columns fill the height instead of leaving a pale empty middle.
  // At 393x852: solW 391, tableau 54x87, stock/aces 64x91,
  // waste hero 72x102 in a 78px band, tableau ~405px tall.
  const solW = bw + 14; // reclaim the shell's side padding, near full-bleed
  const gap = 8;
  const cardW = Math.floor((solW - 6 * 2) / 7);
  const cardH = Math.round(cardW * 1.62);
  const stockW = Math.round(cardW * 1.18);
  const foundW = stockW;
  const stockH = Math.round(stockW * 1.42);
  const foundH = stockH;
  const wasteW = Math.round(stockW * 1.12);
  const wasteH = Math.round(wasteW * 1.42);
  const gapBandH = wasteH - 24; // hero waste overlaps band + tableau edge a touch
  const breathMin = 4;
  // Reserved: root top pad 6 + root gaps ~30 + top row + gap band +
  // fixed hint slot 20 + bottom pill row 54.
  const tabAvail = Math.max(cardH + 40, avail - (46 + stockH + gapBandH + 20 + 54)); // +spacer/bottom pad
  const baseDown = 26;
  const baseUp = 50;
  let offDown = baseDown;
  let offUp = baseUp;
  const pileFan = (pile: Card[], d: number, u: number) =>
    pile.slice(0, -1).reduce((a, c) => a + (c.up ? u : d), 0);
  const longestFan = Math.max(0, ...st.tab.map((p) => pileFan(p, offDown, offUp)));
  if (longestFan > 0 && cardH + longestFan < tabAvail) {
    // Fan fills toward the tableau height, capped so strips stay card
    // strips (face-up cap still shows rank+suit+centre, never detached).
    const scale = (tabAvail - cardH) / longestFan;
    offDown = Math.min(38, Math.round(baseDown * scale));
    offUp = Math.min(76, Math.round(baseUp * scale));
  } else if (cardH + longestFan > tabAvail && longestFan > 0) {
    // Compress fan strips proportionally on very long piles (floors keep
    // rank/suit readable); cardH itself never shrinks.
    const ratio = Math.max(0, (tabAvail - cardH) / longestFan);
    offDown = Math.max(10, Math.floor(baseDown * ratio));
    offUp = Math.max(24, Math.floor(baseUp * ratio));
  }
  const colHeight = (pile: Card[]) =>
    pile.length === 0 ? cardH : cardH + pile.slice(0, -1).reduce((a, c) => a + (c.up ? offUp : offDown), 0);
  const tabH = Math.max(cardH, ...st.tab.map(colHeight));
  geometryRef.current = { offUp, offDown, cardW, cardH, stockW, stockH, foundW, foundH, wasteW, wasteH };

  const isSelected = (src: string, col: number, idx: number) =>
    !!sel && sel.src === src && sel.col === col && idx >= sel.idx;

  const renderCard = (card: Card, selected: boolean, onPress?: () => void, w: number = cardW, h: number = cardH) => {
    const red = isRed(card);
    const ink = red ? '#DE1F2D' : '#191919';
    // Corner index like the render: rank over a small suit, top-left
    // and rotated bottom-right. Sized off card width so stock/waste/
    // foundation scale the same way; the whole index fits inside the
    // face-up fan strip, so a buried card still reads rank+suit.
    // Round-3: normal pip sizes — round-2's 0.28w corner / 0.52-0.64w
    // centre suits were huge blobs swallowing the card face.
    const rankFont = card.rank === 10 ? w * 0.27 : w * 0.34;
    const corner = (pos: object) => (
      <View pointerEvents="none" style={[{ position: 'absolute', alignItems: 'center' }, pos]}>
        <Text style={[styles.cardRank, { color: ink, fontSize: rankFont, lineHeight: rankFont * 1.02 }]}>{RANKS[card.rank]}</Text>
        <SuitMark suit={card.suit} size={w * 0.2} color={ink} />
      </View>
    );
    const court = card.rank > 10;
    const inner = card.up ? (
      <View pointerEvents="none" style={[styles.cardFace, { width: w, height: h }, selected && styles.cardSel]}>
        {corner({ left: 3, top: 2 })}
        {court ? (
          // Court cards: full ornate illustrated portrait (K/Q/J by
          // rank, red/black by suit colour) filling a gold-framed
          // plate, like the render's hero king.
          <View style={{
            position: 'absolute', left: w * 0.1, top: h * 0.07, width: w * 0.8, height: h * 0.86,
            backgroundColor: '#FFF7E0', borderWidth: 1.6, borderColor: V.goldLine, borderRadius: 6,
            overflow: 'hidden',
          }}>
            <Image source={COURT_SPRITES[`${card.rank}-${red ? 'red' : 'black'}`]} style={{ width: '100%', height: '100%' }} resizeMode="stretch" fadeDuration={0} />
          </View>
        ) : (
          // One centre suit at normal card-pip size (aces a touch
          // larger, like the render), clear of both corner indices.
          <View style={{
            position: 'absolute',
            left: (w - w * (card.rank === 1 ? 0.46 : 0.4)) / 2,
            top: h * (card.rank === 1 ? 0.36 : 0.4),
          }}>
            <SuitMark suit={card.suit} size={w * (card.rank === 1 ? 0.46 : 0.4)} color={ink} />
          </View>
        )}
        {corner({ right: 3, bottom: 2, transform: [{ rotate: '180deg' }] })}
      </View>
    ) : (
      // Ornate teal/gold fleur card-back sprite (independent asset);
      // its medallion peak shows in the face-down tableau strip.
      <View pointerEvents="none" style={[{ width: w, height: h, borderRadius: 9, overflow: 'hidden' }, selected && styles.cardSel]}>
        <Image source={CARD_BACK_SPRITE} style={{ width: w, height: h }} resizeMode="stretch" fadeDuration={0} />
        <Gloss radius={8} />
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
      to = { x: r.x - d.rootPage.x - origin.x, y: r.y - d.rootPage.y + topOff - origin.y };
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
        setDrag({
          sel: d.sel, cards: d.cards, origin: d.originLocal, offUp,
          w: d.sel.src === 'waste' ? wasteW : d.sel.src === 'found' ? foundW : cardW,
          h: d.sel.src === 'waste' ? wasteH : d.sel.src === 'found' ? foundH : cardH,
        });
        buzz('light');
      } else {
        dragPos.setValue({ x: gs.dx, y: gs.dy });
      }
      const h = hoverAt(d.originPage.x + gs.dx + cardW / 2, d.originPage.y + gs.dy + cardH / 2, d.cards, d.sel);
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
      finishDrag(hoverAt(d.originPage.x + gs.dx + cardW / 2, d.originPage.y + gs.dy + cardH / 2, d.cards, d.sel), d);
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
  const renderDraggable = (src: NonNullable<Sel>, card: Card, tapFn: () => void, w: number = cardW, h: number = cardH) => {
    const key = keyOf(src);
    const art = renderCard(card, isSelected(src.src, src.col, src.idx), undefined, w, h);
    return (
      <View
        key={card.id}
        ref={nodeRefCb(key)} collapsable={false}
        onLayout={() => measureNode(key)}
        accessible accessibilityRole="button" onAccessibilityTap={tapFn}
        accessibilityLabel={`${RANKS[card.rank]} of ${SUIT_NAMES[card.suit]}`}
        style={{ width: w, height: h, opacity: isDragged(src.src, src.col, src.idx) ? 0 : 1 }}
        {...getPan(key)}>
        {art}
      </View>
    );
  };
  /** Faint ring on every legal target while dragging; strong green/red on
      the hovered one. */
  const targetHighlight = (kind: 'found' | 'tab', col: number, top = 0, w: number = cardW, h: number = cardH) => {
    if (!drag || isSource(kind, col, drag.sel)) return null;
    const isHover = !!hover && hover.kind === kind && hover.col === col;
    if (!isHover && !targetValid(kind, col, drag.cards, drag.sel)) return null;
    return (
      <View pointerEvents="none" style={{
        position: 'absolute', left: -2, top: top - 2, width: w + 4, height: h + 4,
        borderRadius: 9, borderWidth: isHover ? 3 : 2, zIndex: 4,
        borderColor: isHover ? (hover.valid ? V.green : V.red) : 'rgba(34,197,94,0.55)',
        backgroundColor: isHover ? (hover.valid ? 'rgba(34,197,94,0.18)' : 'rgba(244,63,94,0.18)') : 'transparent',
      }} />
    );
  };

  const wasteTop = st.waste[st.waste.length - 1];
  // Render K sits centre-right (left ~44% of width), tilted clockwise,
  // overlapping the gap band's top edge — not detached at the far right.
  const wasteLeft = Math.round(solW * 0.44);

  return (
    <View ref={rootRef} onLayout={measureTargets} style={[styles.root, { width: solW, gap: 6, flex: 1, paddingTop: 6 }]}>
      {/* Mint wash over the scenery's huge empty teal circle: soft
          render-like backdrop (cream blobs + sparkle dots) so the
          cards, not the circle, are the hero. */}
      <View pointerEvents="none" style={{
        position: 'absolute', left: -8, right: -8, top: -8, bottom: -16,
        borderRadius: 30, backgroundColor: 'rgba(206,243,226,0.92)', overflow: 'hidden',
      }}>
        <View style={{ position: 'absolute', left: -70, top: 90, width: 230, height: 230, borderRadius: 115, backgroundColor: 'rgba(255,248,220,0.55)' }} />
        <View style={{ position: 'absolute', right: -80, top: 300, width: 260, height: 260, borderRadius: 130, backgroundColor: 'rgba(186,236,220,0.6)' }} />
        <View style={{ position: 'absolute', left: -50, bottom: -70, width: 240, height: 240, borderRadius: 120, backgroundColor: 'rgba(255,244,205,0.5)' }} />
        {[[36, 150], [330, 190], [70, 430], [350, 520], [180, 120], [300, 640]].map(([x, y], i) => (
          <View key={i} style={{
            position: 'absolute', left: x, top: y, width: 7, height: 7,
            backgroundColor: 'rgba(232,179,61,0.75)', transform: [{ rotate: '45deg' }],
          }} />
        ))}
      </View>
      {/* Top row: stock + 4 foundations (render), large slots directly
          under the shell pills. The waste card floats hero-size in
          the gap band below, not cramped in here. */}
      <View style={{ flexDirection: 'row', gap, width: solW, height: foundH, flexShrink: 0, justifyContent: 'space-between', position: 'relative' }}>
        {won ? <Overlay text="You win! Every card home." tone="gold" /> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={st.stock.length ? 'Draw from stock' : 'Recycle waste into stock'} onPress={drawStock}
          style={{ width: stockW, height: stockH, position: 'relative' }}>
          {st.stock.length ? (
            // Stacked deck like the render: offset backs peek right/
            // down behind the top card, inside a dashed hero outline.
            // No keyed entrance: remounting faded/shrank the pile.
            <View pointerEvents="none" style={{
              width: stockW, height: stockH, position: 'relative',
              borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.85)', borderRadius: 12,
            }}>
              {st.stock.length > 2 ? (
                <View style={{ position: 'absolute', left: 5, top: 5, opacity: 0.75 }}>
                  {renderCard(st.stock[st.stock.length - 1], false, undefined, stockW - 8, stockH - 8)}
                </View>
              ) : null}
              {st.stock.length > 1 ? (
                <View style={{ position: 'absolute', left: 2.5, top: 2.5, opacity: 0.9 }}>
                  {renderCard(st.stock[st.stock.length - 1], false, undefined, stockW - 5, stockH - 5)}
                </View>
              ) : null}
              <View style={{ position: 'absolute', left: 0, top: 0 }}>
                {renderCard(st.stock[st.stock.length - 1], false, undefined, stockW - 2, stockH - 2)}
              </View>
            </View>
          ) : (
            <View pointerEvents="none" style={[styles.cardSlot, { width: stockW, height: stockH }]}>
              <RecycleMark size={stockW * 0.44} color={V.tealDeep} />
            </View>
          )}
        </Pressable>
        {st.found.map((pile, f) => {
          const top = pile[pile.length - 1];
          return (
            <View key={f} ref={(v) => { foundRefs.current[f] = v; }} onLayout={measureTargets}
              style={{ width: foundW, height: foundH, position: 'relative' }}>
              {top ? (
                renderDraggable({ src: 'found', col: f, idx: pile.length - 1 }, top, () => tapFoundation(f), foundW, foundH)
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={`Foundation ${SUIT_NAMES[f]}`} onPress={() => tapFoundation(f)}>
                  <View pointerEvents="none" style={[styles.cardSlot, { width: foundW, height: foundH }]}>
                    {/* Empty foundation reads as a ghost Ace, same proportions
                        as a real card face: corner index + medium centre suit. */}
                    <View style={{ position: 'absolute', left: 3, top: 1, flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                      <Text style={{
                        fontFamily: FONT2, fontSize: foundW * 0.34, lineHeight: foundW * 0.34,
                        color: f === 1 || f === 2 ? 'rgba(222,31,45,0.55)' : 'rgba(25,25,25,0.45)',
                      }}>A</Text>
                      <SuitMark suit={f} size={foundW * 0.2} color={f === 1 || f === 2 ? 'rgba(222,31,45,0.55)' : 'rgba(25,25,25,0.45)'} />
                    </View>
                    <View style={{ position: 'absolute', left: (foundW - foundW * 0.44) / 2, top: foundH * 0.4 }}>
                      <SuitMark suit={f} size={foundW * 0.44} color={f === 1 || f === 2 ? 'rgba(222,31,45,0.4)' : 'rgba(25,25,25,0.32)'} />
                    </View>
                  </View>
                </Pressable>
              )}
              {targetHighlight('found', f, 0, foundW, foundH)}
            </View>
          );
        })}
      </View>

      {/* Gap band (render): clear space under stock/aces where the
          waste card floats hero-size and tilted — the render's K —
          before the tableau starts lower down. Fixed height so
          drawing never shifts the tableau. */}
      <View style={{ width: solW, height: gapBandH, flexShrink: 0, position: 'relative', zIndex: 5 }}>
        <View style={{ position: 'absolute', left: wasteLeft, top: -14, width: wasteW, height: wasteH, transform: [{ rotate: '9deg' }], zIndex: 5 }}>
          {wasteTop ? (
            <>
              {/* Last drawn cards peek a few px behind the waste top,
                  behind the hero waste card; only the top card is tappable. */}
              {st.waste.slice(-3, -1).map((c, k, arr) => {
                const offset = -(arr.length - k) * 7;
                const drawnAt = drawnIds.indexOf(c.id);
                return (
                  <GlideX key={c.id} offset={offset}
                    fromX={drawnAt >= 0 ? -wasteLeft : offset + 7}
                    delay={drawnAt >= 0 ? drawnAt * 90 : 0}>
                    <FlipCard up width={wasteW} height={wasteH} mountFlip={drawnAt >= 0}
                      delay={drawnAt >= 0 ? drawnAt * 90 + 60 : 0}
                      back={renderCard({ ...c, up: false }, false, undefined, wasteW, wasteH)}
                      front={renderCard(c, false, undefined, wasteW, wasteH)} />
                  </GlideX>
                );
              })}
              <EnterAnim key={wasteTop.id} animate={drawnIds.includes(wasteTop.id)}
                fade={false} fromX={-wasteLeft} fromY={-gapBandH} scaleFrom={0.97}
                delay={Math.max(0, drawnIds.length - 1) * 90}>
                <FlipCard up width={wasteW} height={wasteH}
                  mountFlip={drawnIds.includes(wasteTop.id)}
                  delay={Math.max(0, drawnIds.length - 1) * 90 + 60}
                  onFlipDone={() => setDrawnIds([])}
                  back={renderCard({ ...wasteTop, up: false }, false, undefined, wasteW, wasteH)}
                  front={renderDraggable({ src: 'waste', col: 0, idx: st.waste.length - 1 }, wasteTop, () =>
                    tapCard({ src: 'waste', col: 0, idx: st.waste.length - 1 }, wasteTop), wasteW, wasteH)} />
              </EnterAnim>
            </>
          ) : (
            <View />
          )}
        </View>
        {/* AUTO / Draw quieted into a tiny translucent overlay at the
            band's right edge — the bottom row stays the render's
            three Hint/Undo/New pills at full width. */}
        {!won ? (
          <View style={{ position: 'absolute', right: 2, top: 2, gap: 4, zIndex: 6 }}>
            <SolMiniChip label="AUTO" onPress={auto} />
            <SolMiniChip label={`Draw ${drawMode}`} on={drawMode === 3} onPress={() => { playGameSound('solitaire', 'flip'); newGame(drawMode === 1 ? 3 : 1); }} />
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 2, width: solW, height: tabH, flexShrink: 0, justifyContent: 'center', position: 'relative' }}>
        {st.tab.map((pile, col) => {
          let y = 0;
          const tops = pile.map((c) => {
            const t = y;
            y += c.up ? offUp : offDown;
            return t;
          });
          return (
            <View key={col} ref={(v) => { tabRefs.current[col] = v; }} onLayout={measureTargets}
              style={{ width: cardW, height: tabH, flexShrink: 0, position: 'relative' }}>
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

      {/* Any leftover height sits BELOW the piles (render: varied pile
          ends, then air, then pills) — never as an empty middle band
          between the waste King and the tableau. */}
      <View style={{ flex: 1, minHeight: breathMin }} />
      {/* Fixed-height hint slot: appearing/disappearing text never shifts
          the tableau or the anchored pills. */}
      <View style={{ height: 20, justifyContent: 'center' }}>
        <Text style={[styles.hint, { color: '#0B5563', fontFamily: FONT2 }]} numberOfLines={1}>
          {won ? 'Every card home! Tap Next Level to keep going'
            : hintMsg || (drag ? 'Drop on a green target' : sel ? 'Now tap a column or foundation' : '')}
        </Text>
      </View>
      <View style={styles.actionRow}>
        {won ? (
          <>
            <ActionBtn label="Next Level" tone="gold" wide disabled={adv.busy} onPress={nextLevel} />
            <ActionBtn label="New Game" onPress={() => { playGameSound('solitaire', 'tap'); newGame(); }} />
          </>
        ) : (
          <View style={[styles.actionRow, { alignItems: 'center' }]}>
            {/* Render bottom row: three full-width Hint/Undo/New pills.
                AUTO and Draw live in the gap-band overlay above. */}
            <ActionBtn label="Hint" icon={<SolBtnIcon kind="hint" />} onPress={useHint} />
            <ActionBtn label="Undo" icon={<SolBtnIcon kind="undo" />} disabled={!history.length} onPress={undo} />
            <ActionBtn label="New" icon={<SolBtnIcon kind="new" />} onPress={() => { playGameSound('solitaire', 'tap'); newGame(); }} />
          </View>
        )}
      </View>
      {splash}
      {fly ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: fly.from.x, top: fly.from.y, width: fly.w,
          height: fly.h + (fly.cards.length - 1) * fly.offUp, zIndex: 59, elevation: 11, opacity: 0.98,
          transform: [
            { translateX: flyPos.x },
            { translateY: flyPos.y },
            { translateY: flyArc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -18, 0] }) },
            { scale: flyArc.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] }) },
          ],
        }}>
          {fly.cards.map((c, i) => (
            <View key={c.id} pointerEvents="none" style={{ position: 'absolute', left: 0, top: i * fly.offUp, width: fly.w, height: fly.h }}>
              {renderCard(c, false, undefined, fly.w, fly.h)}
            </View>
          ))}
        </Animated.View>
      ) : null}
      {drag ? (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: drag.origin.x, top: drag.origin.y, width: drag.w,
          height: drag.h + (drag.cards.length - 1) * drag.offUp, zIndex: 60, elevation: 12, opacity: 0.98,
          transform: [{ translateX: dragPos.x }, { translateY: dragPos.y }, { scale: dragScale }],
        }}>
          {drag.cards.map((c, i) => (
            <View key={c.id} pointerEvents="none" style={{ position: 'absolute', left: 0, top: i * drag.offUp, width: drag.w, height: drag.h }}>
              {renderCard(c, false, undefined, drag.w, drag.h)}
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
function WordTile({ tile, ch, state, index, bounce, settled }: {
  tile: number; ch: string; state?: LetterState; index: number; bounce?: boolean;
  /** Proof-seeded rows render already scored: no flip, letter + colour
      visible from the first frame (round-2 proof caught column 4
      edge-on/blank mid-flip in every seeded row). */
  settled?: boolean;
}) {
  const flip = useRef(new Animated.Value(settled ? 1 : 0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  const [revealed, setRevealed] = useState(!!settled);
  useEffect(() => {
    if (settled) { flip.stopAnimation(); flip.setValue(1); setRevealed(true); return; }
    if (!state) { flip.stopAnimation(); setRevealed(false); flip.setValue(0); return; }
    const delay = index * 150;
    let anim: Animated.CompositeAnimation | null = null;
    const t1 = setTimeout(() => {
      anim = Animated.timing(flip, { toValue: 1, duration: 460, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
      anim.start(({ finished }) => { if (finished) flip.setValue(1); });
    }, delay);
    const t2 = setTimeout(() => setRevealed(true), delay + 230);
    // Stop the timing too: clearing only the timeouts let a flip started
    // before New Game keep running on the fresh empty tile.
    return () => { clearTimeout(t1); clearTimeout(t2); anim?.stop(); };
  }, [state, index, flip, settled]);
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
    ? (state === 'hit' ? '#12B76A' : state === 'near' ? '#FFB800' : '#A8B3C2')
    : '#FFF7E0';
  return (
    <Animated.View style={{
      width: tile, height: tile, borderRadius: 15, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      backgroundColor: bg, borderWidth: 2, borderBottomWidth: 5,
      borderColor: revealed && state ? (state === 'hit' ? '#0E9F5A' : state === 'near' ? '#E8A100' : '#94A3B8') : ch ? V.goldLine : '#B9A8F5',
      borderBottomColor: revealed && state ? (state === 'hit' ? '#077A43' : state === 'near' ? '#B97A00' : '#7C8DA6') : ch ? '#C98A00' : '#9B86E8',
      transform: [
        { perspective: 650 },
        { translateY: hop },
        { rotateX: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '88deg', '0deg'] }) },
        { scale: flip.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.94, 1] }) },
      ],
    }}>
      <Gloss radius={12} strong={!!(revealed && state)} />
      {ch ? (
        <Pop dep={`${index}-${ch}`} scaleFrom={0.55}>
          <Text style={{
            fontFamily: FONT2, fontSize: tile * 0.58,
            color: revealed && state ? '#FFFFFF' : V.ink,
          }}>{ch}</Text>
        </Pop>
      ) : null}
    </Animated.View>
  );
}

export function WordGame() {
  const { bw, avail, compact } = useLayout();
  const [proofSeed] = useState(isProofSeed);
  const lvl = useLevel('word');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [tierSnap, setTierSnap] = useState(0);
  // Proof guesses already discovered these: seed the XP high-water marks.
  const knownHitRef = useRef<Set<number>>(new Set(proofSeed ? [0, 1, 2, 3, 4] : []));
  const knownNearRef = useRef<Set<string>>(new Set(proofSeed ? ['N'] : []));
  const [diff, setDiff] = useState<WordDiff>('Normal');
  const maxTries = WORD_TRIES[diff];
  // Proof: PLANE with CRANE/STORM/PLANT scored (hit/near/miss mix).
  const [target, setTarget] = useState(() => (proofSeed ? 'PLANE' : WORDS[rnd(WORDS.length)]));
  const [guesses, setGuesses] = useState<string[]>(() => (proofSeed ? ['CRANE', 'STORM', 'PLANT'] : []));
  const [current, setCurrent] = useState('');
  const [message, setMessage] = useState('');
  const [hintText, setHintText] = useState<string | null>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const shakeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => { setTension(guesses.length===maxTries-1 ? 0.9 : 0); return () => setTension(0); }, [guesses.length, maxTries]);
  const won = guesses.length > 0 && guesses[guesses.length - 1] === target;
  const lost = !won && guesses.length >= maxTries;
  const over = won || lost;

  // Keyboard colours and the result overlay used to update in the same
  // commit as the guess, spoiling/covering the staggered tile flip.
  // Hold both until the flip (4*150ms stagger + 460ms) has played.
  const [keysShown, setKeysShown] = useState(proofSeed ? 3 : 0); // proof keyboard colours show at once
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
    if (!proofSeed && lvl.tier > 0 && tierSnap === 0 && guesses.length === 0 && current === '') newGame(diff, lvl.tier);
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
    setMessage('');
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
        setMessage(''); // tries left already reads in the stat strip
        buzz('light');
        playGameSound('word', newHit ? 'success' : 'move');
      }
      return;
    }
    if (current.length < 5) { playGameSound('word', 'tap'); setCurrent((c) => c + k); }
  };

  // Bigger tiles/keys fill the height the removed stat + difficulty
  // rows freed; difficulty/try ride the board edge instead.
  const keyH = compact ? 40 : 46;
  const tile = Math.max(
    25,
    Math.min(66, Math.floor((bw - 44) / 5), Math.floor((avail - (compact ? 324 : 336)) / maxTries)),
  );
  const tileBg = (s?: LetterState) => (s === 'hit' ? '#12B76A' : s === 'near' ? '#FFB800' : s === 'miss' ? '#A8B3C2' : '#FFF9EA');

  return (
    <View style={[styles.root, { width: bw, gap: compact ? 6 : 8, flex: 1 }]}>

      {/* No overflow clip here: the winning row bounces above the board and
          the current row shakes sideways; BoardTexture self-clips instead. */}
      <View style={{ gap: 6, position: 'relative', marginTop: 12, borderRadius: 20, padding: 10, backgroundColor: 'rgba(255,255,255,0.55)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)' }}>
        <BoardTexture radius={16} />
        <EdgePill side="left" label={`Try ${Math.min(guesses.length + (over ? 0 : 1), maxTries)}/${maxTries}${hintText ? ` · ${hintText}` : ''}`} />
        <EdgePill side="right" on label={`${diff} ›`}
          onPress={() => {
            const next: WordDiff = diff === 'Easy' ? 'Normal' : diff === 'Normal' ? 'Hard' : 'Easy';
            playGameSound('word', 'tap'); newGame(next);
          }} />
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
                    settled={proofSeed && row < 3}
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

      {/* Fixed slim message slot: text appearing never shifts the keys. */}
      <View style={{ height: 18, justifyContent: 'center' }}>
        {message ? <Text style={[styles.hint, { color: '#0B5563', fontFamily: FONT2 }]} numberOfLines={1}>{message}</Text> : null}
      </View>

      <View style={{ gap: 5, width: bw, padding: 8, borderRadius: 20, backgroundColor: '#FFF8E8', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.95)', borderBottomWidth: 4, borderBottomColor: 'rgba(11,85,99,0.22)' }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
            {r === 2 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Enter guess" onPress={() => pressKey('ENTER')} hitSlop={{ top: 3, bottom: 3 }}
                style={({ pressed }) => [styles.key, styles.keyWide, { height: keyH, backgroundColor: '#FFF9EA', borderColor: V.goldLine, borderBottomColor: '#D8C9A3' }, pressed && { transform: [{ scale: 0.94 }] }]}>
                <Text style={[styles.keyText, { fontSize: 12, color: '#0B5563' }]}>ENTER</Text>
              </Pressable>
            ) : null}
            {rowStr.split('').map((k, ki) => {
              const s = keyStates[k];
              return (
                <Pressable
                  key={k}
                  accessibilityRole="button" accessibilityLabel={`Letter ${k}`}
                  onPress={() => pressKey(k)} hitSlop={{ top: 3, bottom: 3 }}
                  style={({ pressed }) => [styles.key, { height: keyH, backgroundColor: s ? tileBg(s) : '#FFF9EA', borderColor: s ? tileBg(s) : '#E4DCC8', borderBottomColor: s === 'hit' ? '#077A43' : s === 'near' ? '#B97A00' : s === 'miss' ? '#7C8DA6' : '#D8C9A3' }, pressed && { transform: [{ scale: 0.92 }] }]}>
                  <Gloss radius={11} strong={!!s} />
                  <Pop dep={`${k}-${s ?? 'x'}`} delay={ki * 10} scaleFrom={0.6}>
                    <Text style={[styles.keyText, s ? { color: '#FFFFFF' } : null]}>{k}</Text>
                  </Pop>
                </Pressable>
              );
            })}
            {r === 2 ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Delete letter" onPress={() => pressKey('DEL')} hitSlop={{ top: 3, bottom: 3 }}
                style={({ pressed }) => [styles.key, styles.keyWide, { height: keyH, backgroundColor: '#FFF9EA', borderColor: '#F2A9BC', borderBottomColor: '#D8C9A3' }, pressed && { transform: [{ scale: 0.94 }] }]}>
                <Text style={[styles.keyText, { fontSize: 12, color: '#BE123C' }]}>DEL</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      <View style={{ flex: 1, minHeight: 2 }} />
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
        <ActionBtn
          label="Hint"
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
  const choices = pool.length > 1 && exclude ? pool.filter(([w]) => w !== exclude) : pool;
  return choices[rnd(choices.length)];
}

/** OLD classic hangman (Jad): NO fox. A jointed wooden guy builds part
 *  by part per wrong guess — 1 head, 2 body, 3 left arm, 4 right arm,
 *  5 left leg, 6 right leg — hanging from a full wooden gallows that is
 *  present from the start, in the bright theme. Parts are mapped from
 *  the miss budget so the man is complete exactly on the final miss on
 *  Easy (8), Normal (6) and Hard (4) alike. */
function hangmanParts(wrong: number, maxWrong: number, lost: boolean): number {
  if (wrong <= 0) return 0;
  if (lost) return 6;
  return Math.min(5, Math.ceil((wrong / maxWrong) * 6));
}

function WoodenMan({ parts, mood, cx, top, scale }: {
  parts: number; mood: 'happy' | 'worried' | 'sad' | 'won'; cx: number; top: number; scale: number;
}) {
  const wood = '#D99A55', woodL = '#F0BE82', woodD = '#9A6526';
  const limb = (x: number, y: number, len: number, deg: number, wdt = 17) => (
    <View style={{
      position: 'absolute', left: x - wdt / 2, top: y, width: wdt, height: len, borderRadius: wdt / 2,
      backgroundColor: wood, borderWidth: 2.5, borderColor: woodD, overflow: 'hidden',
      transformOrigin: '50% 0%', transform: [{ rotate: `${deg}deg` }],
    }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 2, top: 3, bottom: 3, width: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.5)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: wdt - 6, top: 6, bottom: 6, width: 2, borderRadius: 1, backgroundColor: 'rgba(122,74,20,0.45)' }} />
    </View>
  );
  const joint = (x: number, y: number, d = 19) => (
    <View style={{
      position: 'absolute', left: x - d / 2, top: y - d / 2, width: d, height: d, borderRadius: d / 2,
      backgroundColor: woodL, borderWidth: 2.5, borderColor: woodD, zIndex: 3,
    }}>
      <View style={{ position: 'absolute', left: d / 2 - 3, top: d / 2 - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: woodD }} />
    </View>
  );
  const headD = 62, headY = top, neckY = top + headD - 4;
  const torsoY = neckY + 10, torsoH = 72, hipY = torsoY + torsoH;
  const shoulderY = torsoY + 16;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 3 }}>
      {/* 5/6: legs (behind torso bottom) */}
      {parts >= 5 ? <EnterAnim fromY={14} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>{limb(cx - 15, hipY - 6, 68, 17, 19)}{joint(cx - 15, hipY - 2)}</EnterAnim> : null}
      {parts >= 6 ? <EnterAnim fromY={14} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>{limb(cx + 15, hipY - 6, 68, -17, 19)}{joint(cx + 15, hipY - 2)}</EnterAnim> : null}
      {/* feet */}
      {parts >= 5 ? <View style={{ position: 'absolute', left: cx - 15 - 24 - 14, top: hipY + 56, width: 34, height: 15, borderRadius: 7, backgroundColor: '#E85D4D', borderWidth: 2.5, borderColor: '#B93A2E' }} /> : null}
      {parts >= 6 ? <View style={{ position: 'absolute', left: cx + 15 + 24 - 14, top: hipY + 56, width: 34, height: 15, borderRadius: 7, backgroundColor: '#E85D4D', borderWidth: 2.5, borderColor: '#B93A2E' }} /> : null}
      {/* 2: body — painted teal wooden torso with grain + gold buttons */}
      {parts >= 2 ? (
        <EnterAnim fromY={16} style={{ position: 'absolute', left: cx - 34, top: torsoY, width: 68, height: torsoH }}>
          <View style={{
            width: 68, height: torsoH, borderRadius: 24, backgroundColor: '#0AA79B',
            borderWidth: 3, borderColor: '#07776E', overflow: 'hidden',
          }}>
            <View pointerEvents="none" style={{ position: 'absolute', left: 7, top: 5, bottom: 5, width: 9, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.4)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 18, backgroundColor: '#FFC93C', borderTopWidth: 3, borderTopColor: '#D99A06' }} />
            {[18, 38].map((y) => (
              <View key={y} style={{ position: 'absolute', left: 29, top: y, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFC93C', borderWidth: 2, borderColor: '#C98A00' }} />
            ))}
          </View>
        </EnterAnim>
      ) : null}
      {/* 3/4: arms */}
      {parts >= 3 ? <EnterAnim fromX={-14} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>{limb(cx - 32, shoulderY, 64, 42)}{joint(cx - 32, shoulderY + 2)}</EnterAnim> : null}
      {parts >= 4 ? <EnterAnim fromX={14} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>{limb(cx + 32, shoulderY, 64, -42)}{joint(cx + 32, shoulderY + 2)}</EnterAnim> : null}
      {/* hands */}
      {parts >= 3 ? joint(cx - 32 - 43, shoulderY + 48, 21) : null}
      {parts >= 4 ? joint(cx + 32 + 43, shoulderY + 48, 21) : null}
      {/* neck peg */}
      {parts >= 2 ? <View style={{ position: 'absolute', left: cx - 8, top: neckY - 2, width: 16, height: 18, borderRadius: 5, backgroundColor: wood, borderWidth: 2.5, borderColor: woodD }} /> : null}
      {/* 1: head — round wooden head, painted face */}
      {parts >= 1 ? (
        <EnterAnim fromY={-16} style={{ position: 'absolute', left: cx - headD / 2, top: headY, width: headD, height: headD }}>
          <View style={{
            width: headD, height: headD, borderRadius: headD / 2, backgroundColor: woodL,
            borderWidth: 3.5, borderColor: woodD, overflow: 'hidden',
          }}>
            <View pointerEvents="none" style={{ position: 'absolute', left: 9, top: 6, width: 22, height: 12, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.65)', transform: [{ rotate: '-18deg' }] }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 8, right: 10, top: 14, height: 2, borderRadius: 1, backgroundColor: 'rgba(154,101,38,0.4)', transform: [{ rotate: '-6deg' }] }} />
            {/* hair tuft */}
            <View style={{ position: 'absolute', left: 21, top: -2, width: 20, height: 14, borderRadius: 8, backgroundColor: '#8A5A24' }} />
            {/* eyes */}
            {mood === 'sad' ? [14, 36].map((x) => (
              <View key={x} style={{ position: 'absolute', left: x, top: 30, width: 13, height: 13 }}>
                <View style={{ position: 'absolute', left: 0, top: 5, width: 13, height: 3.5, borderRadius: 2, backgroundColor: '#4A2E10', transform: [{ rotate: '45deg' }] }} />
                <View style={{ position: 'absolute', left: 0, top: 5, width: 13, height: 3.5, borderRadius: 2, backgroundColor: '#4A2E10', transform: [{ rotate: '-45deg' }] }} />
              </View>
            )) : [17, 37].map((x) => (
              <View key={x} style={{ position: 'absolute', left: x, top: 29, width: 9, height: 12, borderRadius: 5, backgroundColor: '#33200C' }}>
                <View style={{ position: 'absolute', left: 2, top: 2, width: 3, height: 3, borderRadius: 2, backgroundColor: '#FFFFFF' }} />
              </View>
            ))}
            {/* brows when worried */}
            {mood === 'worried' ? (
              <>
                <View style={{ position: 'absolute', left: 17, top: 23, width: 15, height: 4, borderRadius: 2, backgroundColor: '#6B4315', transform: [{ rotate: '22deg' }] }} />
                <View style={{ position: 'absolute', right: 17, top: 23, width: 15, height: 4, borderRadius: 2, backgroundColor: '#6B4315', transform: [{ rotate: '-22deg' }] }} />
              </>
            ) : null}
            {/* nose + cheeks */}
            <View style={{ position: 'absolute', left: 27, top: 34, width: 8, height: 8, borderRadius: 4, backgroundColor: wood, borderWidth: 1.5, borderColor: woodD }} />
            <View style={{ position: 'absolute', left: 10, top: 38, width: 13, height: 8, borderRadius: 5, backgroundColor: 'rgba(255,125,156,0.75)' }} />
            <View style={{ position: 'absolute', right: 10, top: 38, width: 13, height: 8, borderRadius: 5, backgroundColor: 'rgba(255,125,156,0.75)' }} />
            {/* mouth */}
            {mood === 'sad' || mood === 'worried' ? (
              <View style={{ position: 'absolute', left: 21, top: 48, width: 20, height: 11, borderTopWidth: 3.5, borderTopColor: '#6B4315', borderRadius: 10 }} />
            ) : (
              <View style={{ position: 'absolute', left: 21, top: 42, width: 20, height: 12, borderBottomWidth: 3.5, borderBottomColor: '#6B4315', borderRadius: 10 }} />
            )}
          </View>
        </EnterAnim>
      ) : null}
      {/* party hat on a win */}
      {mood === 'won' && parts >= 1 ? (
        <View style={{ position: 'absolute', left: cx - 21, top: headY - 42, transform: [{ rotate: '10deg' }] }}>
          <View style={{
            width: 0, height: 0, borderLeftWidth: 21, borderRightWidth: 21, borderBottomWidth: 46,
            borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: '#0AA79B',
          }} />
          <View style={{ position: 'absolute', left: -13, top: 26, width: 26, height: 7, borderRadius: 4, backgroundColor: '#FFC93C' }} />
          <View style={{ position: 'absolute', left: -8, top: -13, width: 16, height: 16, borderRadius: 8, backgroundColor: '#FF7D9C' }} />
        </View>
      ) : null}
      {scale ? null : null}
    </View>
  );
}

/** Full wooden gallows, always present (old classic), bright theme. */
function Gallows({ w, h, manCx, beamY }: { w: number; h: number; manCx: number; beamY: number }) {
  const wood = '#B7793C', woodD = '#8A5A24';
  const postX = Math.max(30, manCx - 132);
  const baseY = h - 46;
  const plank = (style: object) => (
    <View style={[{ borderRadius: 7, backgroundColor: wood, borderWidth: 2.5, borderColor: woodD, overflow: 'hidden' }, style]}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 3, right: 3, top: 2, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.45)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 6, right: 10, bottom: 4, height: 2, borderRadius: 1, backgroundColor: 'rgba(90,50,10,0.4)' }} />
    </View>
  );
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, zIndex: 2 }}>
      {/* base platform */}
      <View style={{ position: 'absolute', left: postX - 34, top: baseY, width: 150, height: 17 }}>{plank({ width: 150, height: 17 })}</View>
      {/* upright post */}
      <View style={{ position: 'absolute', left: postX, top: beamY, width: 17, height: baseY - beamY + 8 }}>{plank({ width: 17, height: baseY - beamY + 8 })}</View>
      {/* top beam over the man */}
      <View style={{ position: 'absolute', left: postX - 10, top: beamY - 16, width: manCx - postX + 44, height: 17 }}>{plank({ width: manCx - postX + 44, height: 17 })}</View>
      {/* diagonal brace */}
      <View style={{ position: 'absolute', left: postX + 14, top: beamY + 18, width: 12, height: 78, transform: [{ rotate: '42deg' }] }}>
        {plank({ width: 12, height: 78 })}
      </View>
      {/* rope from beam to the man's head */}
      <View style={{ position: 'absolute', left: manCx - 3.5, top: beamY + 1, width: 7, height: 34, borderRadius: 4, backgroundColor: '#E8B33D', borderWidth: 1.5, borderColor: '#B97F06' }} />
      <View style={{ position: 'absolute', left: manCx - 11, top: beamY + 30, width: 22, height: 14, borderRadius: 8, borderWidth: 5, borderColor: '#E8B33D' }} />
      {/* gold joint */}
      <View style={{ position: 'absolute', left: postX - 1, top: beamY - 18, width: 19, height: 19, borderRadius: 10, backgroundColor: '#F2C14E', borderWidth: 2, borderColor: '#C98A00' }} />
    </View>
  );
}

export function HangmanGame() {
  const { bw, avail, compact } = useLayout();
  const [proofSeed] = useState(isProofSeed);
  const lvl = useLevel('hangman');
  const adv = useAdvance(lvl);
  const { noteSolve, splash } = useMotivation();
  const [tierSnap, setTierSnap] = useState(0);
  const [diff, setDiff] = useState<HangDiff>('Normal');
  const maxWrong = HANG_WRONG[diff];
  // Proof: TREASURE showing _REA_URE; &wrong=N (0-6) seeds N misses so
  // every wooden-man stage can be screenshot-proved. Web proof only.
  const proofWrong = (() => {
    if (!proofSeed) return 4;
    try {
      const loc: any = (globalThis as any).location;
      const m = /[?&#]wrong=(\d)/.exec(`${loc?.search ?? ''}${loc?.hash ?? ''}`);
      return m ? Math.max(0, Math.min(6, Number(m[1]))) : 4;
    } catch { return 4; }
  })();
  const proofGuessed = proofWrong === 0 ? [] : ['R', 'E', 'A', 'U', ...['O', 'I', 'N', 'L', 'P', 'M'].slice(0, proofWrong)];
  const [entry, setEntry] = useState<[string, string]>(() =>
    proofSeed ? ['TREASURE', 'Adventure'] : HANGMAN_WORDS[rnd(HANGMAN_WORDS.length)]);
  const [guessed, setGuessed] = useState<string[]>(() => (proofSeed ? proofGuessed : []));
  const [hintUsed, setHintUsed] = useState(false);
  const scoredRef = useRef(false);
  const guessedRef = useRef<string[]>(proofSeed ? proofGuessed : []);
  const overRef = useRef(false);
  const hintRef = useRef(false);
  const streakRef = useRef(0); // consecutive correct letters, for the streak burst
  const word = entry[0];
  const wrong = guessed.filter((g) => !word.includes(g)).length;
  const won = word.split('').every((ch) => guessed.includes(ch));
  const lost = !won && wrong >= maxWrong; // a solved word can never also lose
  const over = won || lost;
  const parts = hangmanParts(wrong, maxWrong, lost);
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
    if (!proofSeed && lvl.tier > 0 && tierSnap === 0) {
      if (guessedRef.current.length === 0) newGame(diff, lvl.tier);
      else setTierSnap(lvl.tier);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvl.tier]);
  const newGame = (d: HangDiff = diff, tier: number = lvl.tier) => {
    const e = pickHangman(tier, word);
    setTierSnap(tier);
    setDiff(d);
    setEntry(e);
    setGuessed([]);
    guessedRef.current = [];
    overRef.current = false;
    hintRef.current = false;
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

  const sway = useRef(new Animated.Value(0)).current;
  const prevStageRef = useRef(0);
  useEffect(() => {
    if (wrong <= prevStageRef.current) { prevStageRef.current = wrong; return; }
    prevStageRef.current = wrong;
    sway.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(sway, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.spring(sway, { toValue: 0, stiffness: 90, damping: 7, mass: 1.1, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [wrong, sway]);
  const keyH = compact ? 40 : 48;
  // Gallows scene is the hero, height-aware so short phones shrink
  // the scene instead of losing the keyboard.
  const sceneH = Math.max(190, Math.min(392, avail - (compact ? 306 : 318)));
  const manCx = bw / 2 + 46;
  const beamY = 54;
  const manTop = beamY + 38; // head top, under the rope loop
  const mood = won ? 'won' : lost ? 'sad' : wrong >= Math.ceil(maxWrong / 2) ? 'worried' : 'happy';
  const tileW = Math.min(56, Math.floor((bw - (word.length - 1) * 4) / word.length));

  return (
    <View style={[styles.root, { width: bw, gap: 6, flex: 1 }]}>

      {/* Wooden man on the gallows under bunting + hearts, drawn with Views.
          Wrong guesses add his parts: head, body, arms, legs. */}
      <View style={{ width: bw, height: sceneH, position: 'relative', borderRadius: 22, backgroundColor: '#BDEBFF', overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)' }}>
        <BoardTexture radius={22} />
        {/* Quiet small overlay: category + wrong count + difficulty
            cycle, floating on the scene corner instead of the old
            category strip + difficulty chip rows. */}
        <View style={{
          position: 'absolute', left: 8, top: 46, zIndex: 4, flexDirection: 'row', alignItems: 'center', gap: 6,
          backgroundColor: 'rgba(255,255,255,0.78)', borderRadius: 999, borderWidth: 1.2,
          borderColor: 'rgba(255,255,255,0.95)', paddingVertical: 3, paddingLeft: 10, paddingRight: 4,
        }}>
          <Text numberOfLines={1} style={{ fontFamily: FONT2, fontSize: 10.5, color: '#0B5563' }}>
            {entry[1]}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Difficulty ${diff}, tap to change`}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            onPress={() => {
              const next: HangDiff = diff === 'Easy' ? 'Normal' : diff === 'Normal' ? 'Hard' : 'Easy';
              playGameSound('hangman', 'tap'); newGame(next, tierSnap);
            }}
            style={({ pressed }) => [{
              backgroundColor: '#078271', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9,
            }, pressed && { opacity: 0.75 }]}>
            <Text numberOfLines={1} style={{ fontFamily: FONT2, fontSize: 10.5, color: '#FFFFFF' }}>{`${diff} ›`}</Text>
          </Pressable>
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, top: 34, width: 72, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', opacity: 0.95 }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: 38, top: 24, width: 42, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF', opacity: 0.95 }} />
        <View pointerEvents="none" style={{ position: 'absolute', right: 20, top: 52, width: 60, height: 20, borderRadius: 10, backgroundColor: '#FFFFFF', opacity: 0.85 }} />
        {/* hills */}
        <View pointerEvents="none" style={{ position: 'absolute', left: -56, bottom: -58, width: 210, height: 118, borderRadius: 100, backgroundColor: '#9FE3BC' }} />
        <View pointerEvents="none" style={{ position: 'absolute', right: -62, bottom: -64, width: 230, height: 128, borderRadius: 110, backgroundColor: '#7ED6A5' }} />
        {/* bunting poles + bows */}
        {[8, bw - 14].map((left) => (
          <View key={left} pointerEvents="none" style={{ position: 'absolute', left, top: 58, width: 7, height: sceneH * 0.48, borderRadius: 3, backgroundColor: '#B7793C' }}>
            <View style={{ position: 'absolute', left: -9, top: -4, width: 0, height: 0, borderTopWidth: 7, borderBottomWidth: 7, borderRightWidth: 11, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: '#0AA79B' }} />
            <View style={{ position: 'absolute', left: 4, top: -4, width: 0, height: 0, borderTopWidth: 7, borderBottomWidth: 7, borderLeftWidth: 11, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: '#0AA79B' }} />
          </View>
        ))}
        {/* sagging bunting rising to the hearts */}
        {Array.from({ length: 10 }, (_, i) => {
          const t = i / 9;
          const col = ['#FF9F68', '#7ED6A5', '#FFF3DC'][i % 3];
          return (
            <View key={i} pointerEvents="none" style={{
              position: 'absolute', left: 14 + t * (bw - 52), top: 66 - Math.sin(t * Math.PI) * 18,
              width: 0, height: 0, borderLeftWidth: 13, borderRightWidth: 13, borderTopWidth: 23,
              borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: col,
              transform: [{ rotate: `${(0.5 - t) * 26}deg` }],
            }} />
          );
        })}
        {/* hearts = chances left, glossy pink with a white outline.
            Round-3: smaller and tight to the top so the whole row
            stays visible clear above the gallows beam. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 6, flexDirection: 'row', justifyContent: 'center', gap: 7, zIndex: 3 }}>
          {Array.from({ length: maxWrong }, (_, i) => {
            const alive = i < maxWrong - wrong;
            return (
              <Pop key={i} dep={`${i}-${alive}`} scaleFrom={0.4}>
                <View style={{ width: 32, height: 32 }}>
                  <View style={{ position: 'absolute', left: -2.5, top: -2.5 }}><SuitMark suit={1} size={37} color="#FFFFFF" /></View>
                  <SuitMark suit={1} size={32} color={alive ? '#F43F8E' : 'rgba(255,255,255,0.55)'} />
                  {alive ? <View style={{ position: 'absolute', left: 6, top: 5, width: 8, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.85)' }} /> : (
                    <>
                      <View style={{ position: 'absolute', left: 7, top: 14, width: 18, height: 4, borderRadius: 2, backgroundColor: '#E83E5B', transform: [{ rotate: '45deg' }] }} />
                      <View style={{ position: 'absolute', left: 7, top: 14, width: 18, height: 4, borderRadius: 2, backgroundColor: '#E83E5B', transform: [{ rotate: '-45deg' }] }} />
                    </>
                  )}
                </View>
              </Pop>
            );
          })}
        </View>
        {/* Elliptical ground platform under the gallows: wide flat
            ovals stacked teal base / gold band / cream cap, each
            narrower than the one below, with a pale top-surface
            ellipse inset on the cap so it reads as a round podium
            seen from slightly above — not round-2's stepped bars. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: bw / 2 - 152, bottom: 6, width: 304, height: 34, borderRadius: 17, backgroundColor: '#0AA79B' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: bw / 2 - 146, bottom: 16, width: 292, height: 34, borderRadius: 17, backgroundColor: '#F2C14E' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: bw / 2 - 140, bottom: 26, width: 280, height: 38, borderRadius: 19, backgroundColor: '#FFF3DC' }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: bw / 2 - 128, bottom: 38, width: 256, height: 28, borderRadius: 14, backgroundColor: '#FFFBF0' }} />
        {/* soft contact shadow grounding the gallows */}
        <View pointerEvents="none" style={{ position: 'absolute', left: bw / 2 - 72, bottom: 44, width: 144, height: 18, borderRadius: 9, backgroundColor: 'rgba(11,85,99,0.18)' }} />
        {/* flowers on the grass */}
        {['#FF8FAB', '#FFD93C', '#FFFFFF', '#FF8FAB', '#FFFFFF', '#FFD93C'].map((col, i) => (
          <View key={i} pointerEvents="none" style={{ position: 'absolute', left: 18 + i * ((bw - 44) / 5), bottom: 10 + (i % 2) * 8, width: 8, height: 8, borderRadius: 4, backgroundColor: col }} />
        ))}
        {/* the wooden man, parts per wrong guess, swaying on each miss */}
        <Animated.View style={{
          position: 'absolute', left: 0, top: 0, right: 0, bottom: 0,
          transformOrigin: `${manCx}px ${beamY}px`,
          transform: [{ rotate: sway.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '2.4deg'] }) }],
        }}>
          <WoodenMan parts={parts} mood={mood} cx={manCx} top={manTop} scale={1} />
        </Animated.View>
        <Gallows w={bw} h={sceneH} manCx={manCx} beamY={beamY} />
        {/* stage indicator: misses spent / total, on the pedestal front */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: 0, right: 0, bottom: 5, zIndex: 5,
          flexDirection: 'row', justifyContent: 'center',
        }}>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 5,
            backgroundColor: 'rgba(11,59,74,0.88)', borderRadius: 999,
            borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)',
            paddingVertical: 4, paddingHorizontal: 10,
          }}>
            <Text numberOfLines={1} style={{ fontFamily: FONT2, fontSize: 10.5, color: '#FFFFFF' }}>
              {won ? 'You win!' : lost ? 'Out of guesses!' : wrong === 0 ? 'Guess the word' : `Parts ${parts}/6`}
            </Text>
            {Array.from({ length: maxWrong }, (_, i) => (
              <View key={i} style={{
                width: 13, height: 7, borderRadius: 4,
                backgroundColor: i < wrong ? '#E83E5B' : 'rgba(255,255,255,0.35)',
                borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)',
              }} />
            ))}
          </View>
        </View>
        {won ? <Overlay text={`You win! The word was ${word}`} tone="gold" /> : null}
        {lost ? <Overlay text={`The word was ${word}`} tone="red" /> : null}
      </View>

      {/* Word blanks: chunky cream letter tiles */}
      <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', justifyContent: 'center', maxWidth: bw }}>
        {word.split('').map((ch, i) => {
          const show = guessed.includes(ch) || lost;
          const missed = lost && !guessed.includes(ch);
          return (
            <View key={i} style={{
              width: tileW, height: 62, justifyContent: 'center', alignItems: 'center', overflow: 'hidden',
              backgroundColor: show && !missed ? '#E6FFFA' : '#FFF7E0',
              borderWidth: 2, borderColor: show ? V.goldLine : '#F2D492',
              borderBottomWidth: 5, borderBottomColor: show && !missed ? '#0AA79B' : '#E8B33D',
              borderRadius: 13,
            }}>
              <Gloss radius={12} strong />
              {show ? (
                <Pop dep={`${word}-${i}-${ch}`} delay={i * 70} flip>
                  <Text style={{ fontFamily: FONT2, fontSize: Math.min(40, tileW * 0.78), color: missed ? '#E11D48' : '#0B5563' }}>{ch}</Text>
                </Pop>
              ) : (
                <View style={{ width: tileW * 0.52, height: 6, borderRadius: 3, backgroundColor: '#0B5563', marginTop: 28 }} />
              )}
            </View>
          );
        })}
      </View>

      <View style={{ gap: 5, width: bw, padding: 8, borderRadius: 20, backgroundColor: '#FFF8E8', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.95)', borderBottomWidth: 4, borderBottomColor: 'rgba(11,85,99,0.22)' }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4, justifyContent: 'center' }}>
            {rowStr.split('').map((k) => {
              const used = guessed.includes(k);
              const good = used && word.includes(k);
              return (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  accessibilityLabel={good ? `Letter ${k}, correct` : used ? `Letter ${k}, wrong` : `Letter ${k}`}
                  accessibilityState={{ disabled: used || over, selected: good }}
                  disabled={used || over}
                  onPress={() => guess(k)} hitSlop={{ top: 3, bottom: 3 }}
                  style={({ pressed }) => [styles.key, { height: keyH, backgroundColor: good ? V.tealVivid : used ? '#FFE4E6' : '#FFFBF0', borderColor: good ? V.goldLine : used ? '#FECDD3' : '#E4DCC8', borderBottomColor: good ? '#C98A00' : used ? '#F2A9BC' : '#D8C9A3', borderWidth: good ? 2.5 : 1.5 }, pressed && { transform: [{ scale: 0.92 }] }]}>
                  <Gloss radius={11} strong={good} />
                  <Pop dep={`${k}-${used ? (good ? 'g' : 'b') : 'x'}`} scaleFrom={0.6}>
                    <Text style={[styles.keyText, good ? { color: '#FFFFFF' } : used ? { color: '#BE123C' } : null]}>{k}</Text>
                  </Pop>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={{ flex: 1, minHeight: 2 }} />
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
            <ActionBtn label="Hint" disabled={hintUsed || tierSnap >= 7} onPress={useHint} />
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
  root: { alignSelf: 'center', alignItems: 'center', gap: 8, paddingVertical: 2, position: 'relative' },
  hint: { fontFamily: FONT, color: C.cream, fontSize: 12.5, textAlign: 'center', paddingHorizontal: 8 },
  statStrip: {
    flexDirection: 'row', width: '100%', alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.78)', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.95)',
    borderBottomWidth: 3, borderBottomColor: 'rgba(11,85,99,0.25)', borderRadius: 999,
    paddingVertical: 4, paddingHorizontal: 6, ...shadow,
  },
  statCell: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  statCellDiv: { borderLeftWidth: 1.5, borderLeftColor: 'rgba(11,85,99,0.16)' },
  statLabel: { fontFamily: FONT, color: '#5B7C8C', fontSize: 9, letterSpacing: 0.6 },
  statValue: { fontFamily: FONT2, color: '#0B5563', fontSize: 15 },
  chipRow: { flexDirection: 'row', gap: 5, justifyContent: 'center', alignItems: 'center', width: '100%' },
  chip: {
    minHeight: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.62)',
    borderWidth: 1,
    borderBottomWidth: 2,
    borderColor: 'rgba(7,130,113,0.38)',
    borderBottomColor: 'rgba(7,130,113,0.45)',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 3,
  },
  chipOn: { backgroundColor: '#078271', borderColor: '#078271', borderBottomColor: '#055F52' },
  chipText: { fontFamily: FONT2, color: '#38606E', fontSize: 11.5, lineHeight: 14 },
  actionRow: { flexDirection: 'row', gap: 8, width: '100%' },
  actionBtn: {
    flex: 1,
    minHeight: 54,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 2,
    borderBottomWidth: 5,
    borderColor: '#E8B33D',
    paddingHorizontal: 4,
    ...shadow,
  },
  actionBtnText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 15 },
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 5,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12,
  },
  sudokuBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#FFF9EC',
    borderWidth: 4,
    borderColor: '#E8B33D',
    borderRadius: 20,
    overflow: 'hidden',
    ...shadow,
  },
  padRow: { flexDirection: 'row', gap: 5, width: '100%', justifyContent: 'center' },
  padKey: {
    flex: 1,
    height: 68,
    backgroundColor: '#0AA79B',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.65)',
    borderRadius: 15,
    borderBottomWidth: 5,
    borderBottomColor: 'rgba(11,59,74,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...shadow,
  },
  padKeyText: { fontFamily: FONT2, color: '#FFFFFF', fontSize: 33, lineHeight: 36 },
  padKeySub: { fontFamily: FONT, color: '#FFFFFF', fontSize: 9 },
  mineBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: '#A9E8C8',
    borderWidth: 5,
    borderColor: '#5FD3A5',
    borderRadius: 22,
    overflow: 'hidden',
    ...shadow,
  },
  cardFace: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1.2,
    borderBottomWidth: 2.5,
    borderColor: '#D7E3E0',
    borderBottomColor: '#B9CFC9',
    overflow: 'hidden',
    ...shadow,
  },
  cardBack: {
    backgroundColor: '#079B8C',
    borderRadius: 9,
    borderWidth: 2.5,
    borderBottomWidth: 4,
    borderColor: '#FFFFFF',
    borderBottomColor: '#E8B33D',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  cardSel: { borderColor: '#E8B33D', borderWidth: 3, backgroundColor: '#FFF3C4' },
  cardRank: { fontFamily: FONT2, lineHeight: 20 },
  cardSlot: {
    borderRadius: 10,
    borderWidth: 2.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(7,130,113,0.55)',
    backgroundColor: '#FFF8E8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotText: { fontFamily: FONT2, color: 'rgba(7,130,113,0.5)', fontSize: 20 },
  key: {
    flex: 1,
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
    borderColor: '#D8D2F2',
    backgroundColor: '#FFFFFF',
    ...shadow,
  },
  keyWide: { flex: 1.6 },
  keyText: { fontFamily: FONT2, color: '#0B5563', fontSize: 19 },
});
