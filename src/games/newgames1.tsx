import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, PanResponder, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2 } from '../theme';
import { Banner, Btn, Row, buzz, interstitialPlacementForLabel, playGameSound } from '../ui';
import { showInterstitialAdAsync } from '../ads';
import { setTension } from '../juice';
import { tierForLevel, useLevel, useMotivation } from '../progress';
import { Icon, RotateMark, TriMark, type MarkKind } from '../icons';
import { burst } from '../fx';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

const shadow = {
  shadowColor: '#7A5A2E', shadowOpacity: 0.20, shadowRadius: 8,
  shadowOffset: { width: 0, height: 4 }, elevation: 5,
} as const;

/**
 * One-screen sizing: `reserve` covers the app shell (header + padding,
 * ~128) plus this game's LevelBar / pills / message / buttons. Width is
 * capped by the shell (480 max, 16 padding each side). On 360x640 the
 * height term wins; on 393x852 the width term wins. No scrolling.
 */
function useAvail(reserve: number, cap = 432) {
  const { width, height } = useWindowDimensions();
  const w = Math.max(220, Math.min(cap, Math.min(width, 480) - 32));
  const h = Math.max(220, height - reserve);
  return { w, h, width, height, square: Math.min(w, h) };
}

const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(arr: T[]): T => arr[rnd(arr.length)];
function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Gradient that can take Animated opacity/transform (native driver). */
const AnimatedLinearGradient = Animated.createAnimatedComponent(LinearGradient);
/** 0->1 with a gentle overshoot, for pop-in scaling. */
const easeOutBack = (t: number) => { const u = clamp(t, 0, 1) - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; };
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---- shared illustrated-art helpers (visual only) ---- */

/** Soft diagonal sheen laid over a panel/board; parent must clip. */
function Sheen({ opacity = 0.16 }: { opacity?: number }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[`rgba(255,255,255,${opacity})`, 'rgba(255,255,255,0)', 'rgba(11,124,134,0.07)']}
      locations={[0, 0.42, 1]}
      start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
    />
  );
}

/** Tiny four-point sparkle drawn from two tapered bars. */
function Sparkle({ size, color = '#FFE9A8', style }: { size: number; color?: string; style?: object }) {
  const bar = { position: 'absolute' as const, backgroundColor: color, borderRadius: 999 };
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      <View style={{ ...bar, left: size * 0.42, top: 0, width: size * 0.16, height: size }} />
      <View style={{ ...bar, left: 0, top: size * 0.42, width: size, height: size * 0.16 }} />
      <View style={{
        position: 'absolute', left: size * 0.36, top: size * 0.36,
        width: size * 0.28, height: size * 0.28, borderRadius: 999, backgroundColor: '#FFFFFF',
      }} />
    </View>
  );
}

/** Small metallic screw head with a cross slot, for plates/frames. */
function Screw({ size = 7, style }: { size?: number; style?: object }) {
  return (
    <View pointerEvents="none" style={[{
      width: size, height: size, borderRadius: 999, overflow: 'hidden',
      backgroundColor: '#C7D8DC', borderWidth: 1, borderColor: 'rgba(6,50,58,0.45)',
      alignItems: 'center', justifyContent: 'center',
    }, style]}>
      <View style={{ position: 'absolute', width: size * 0.72, height: 1.4, backgroundColor: 'rgba(6,50,58,0.55)', transform: [{ rotate: '38deg' }] }} />
      <View style={{ position: 'absolute', left: size * 0.14, top: size * 0.1, width: size * 0.34, height: size * 0.22, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.9)' }} />
    </View>
  );
}

const wrap = { alignItems: 'center', alignSelf: 'stretch', position: 'relative', gap: 6, paddingVertical: 2 } as const;
const hintText = { fontFamily: FONT, color: C.muted, fontSize: 11.5, textAlign: 'center', paddingHorizontal: 6 } as const;
const msgSlot = { height: 27, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' } as const;
const msgText = { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center' } as const;

/**
 * Proof/screenshot seed (?proof=1 on web): each game below opens in a
 * real mid-game state staged like its bright render (Bolt stacks
 * nearly sorted, Pet Queens placed + X notes
 * with rivals + orbs) instead of a fresh/empty board. Mechanics,
 * ads, persistence untouched; native builds never set it. Evaluated
 * per mount (useState(isProofSeed)), NOT once at module load: the
 * screenshot harness can add ?proof=1 after the bundle has loaded
 * (SPA navigation from the hub), and a module-level const then stays
 * false forever — round-1 shots showed fresh/empty boards and the
 * load/save + award/advance are guarded so a proof run can neither
 * be overwritten by a resume/load nor pollute saved progress.
 */
function isProofSeed(): boolean {
  try {
    const loc = (globalThis as { location?: { search?: string; hash?: string; href?: string } }).location;
    const url = `${loc?.search ?? ''} ${loc?.hash ?? ''} ${loc?.href ?? ''}`;
    return /[?&#]proof=(?:1|true)\b/.test(url);
  } catch { return false; }
}

/** Compact one-line stats bar (replaces the tall Pill row so the
 *  board is the hero, like the renders). Same values. */
function StatBar({ items }: { items: { label: string; value: string | number }[] }) {
  return (
    <View style={{
      flexDirection: 'row', alignSelf: 'stretch', height: 27, borderRadius: 999,
      backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: 1.4, borderColor: 'rgba(18,181,165,0.45)',
      borderBottomWidth: 2.5, borderBottomColor: 'rgba(11,124,134,0.4)',
      alignItems: 'center', overflow: 'hidden',
      shadowColor: '#0B7C86', shadowOpacity: 0.18, shadowRadius: 5,
      shadowOffset: { width: 0, height: 2 }, elevation: 3,
    }}>
      {items.map((it, i) => (
        <View key={it.label} style={{
          flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
          borderLeftWidth: i === 0 ? 0 : 1, borderLeftColor: 'rgba(11,124,134,0.18)',
        }}>
          <Text style={{ fontFamily: FONT, fontSize: 10, letterSpacing: 0.6, color: C.muted }}>{it.label}</Text>
          <Text style={{ fontFamily: FONT, fontSize: 13.5, color: C.cream }}>{it.value}</Text>
        </View>
      ))}
    </View>
  );
}

/** Slim pill button with the exact Btn ad behaviour (placement is
 *  derived from the same label), for one-row compact controls. */
function SlimBtn({ label, gold, disabled, onPress }: {
  label: string; gold?: boolean; disabled?: boolean; onPress: () => void;
}) {
  const sc = useRef(new Animated.Value(1)).current;
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button" accessibilityLabel={label}
      onPress={() => {
        buzz(); onPress();
        const placement = interstitialPlacementForLabel(label);
        if (!placement) return;
        if (placement === 'interstitialPowers') {
          setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
        } else {
          void showInterstitialAdAsync(placement);
        }
      }}
      onPressIn={() => Animated.spring(sc, { toValue: 0.94, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(sc, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 10 }).start()}
      style={{ flex: 1 }}
    >
      <Animated.View style={{
        height: 44, borderRadius: 999, overflow: 'hidden',
        alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
        backgroundColor: gold ? '#FFC93C' : '#12B5A5',
        borderWidth: 2.2, borderColor: gold ? '#FFE9A8' : '#7FE8D8',
        borderBottomWidth: 4, borderBottomColor: gold ? '#B57E06' : '#0B7C86',
        opacity: disabled ? 0.45 : 1,
        shadowColor: '#0B7C86', shadowOpacity: 0.3, shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 }, elevation: 4,
        transform: [{ scale: sc }],
      }}>
        <LinearGradient pointerEvents="none"
          colors={gold ? ['#FFE9A8', '#FFC93C', '#E8A90C'] : ['#3ED6C8', '#12B5A5', '#0E9C8F']}
          start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View pointerEvents="none" style={{
          position: 'absolute', left: '8%', right: '8%', top: 3, height: 11,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.5)',
        }} />
        <Text numberOfLines={1} style={{
          fontFamily: FONT, fontSize: 14.5, color: gold ? '#7A5200' : '#FFFFFF',
          textShadowColor: gold ? 'transparent' : 'rgba(4,40,48,0.35)',
          textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
        }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

/* ================================================================== */
/* 1. BOLT SORT — nuts & bolts colour sort                             */
/* ================================================================== */

const NUT_CAP = 4; // nuts per bolt
/** Faceted enamel-over-metal palette: deep / body / light / rim per colour. */
const NUT_COLORS: { deep: string; dark: string; body: string; light: string; edge: string; mark: MarkKind }[] = [
  { deep: '#9E2B1E', dark: '#E04A38', body: '#FF6B57', light: '#FFA08F', edge: '#FFCDBD', mark: 'dot' },
  { deep: '#076B66', dark: '#0E9C8F', body: '#17C3B2', light: '#6FE8D8', edge: '#B8F5EC', mark: 'tri' },
  { deep: '#96690A', dark: '#E8A90C', body: '#FFC93C', light: '#FFDF7E', edge: '#FFF0B8', mark: 'star' },
  { deep: '#5B3FA8', dark: '#8B6FE8', body: '#B79CFF', light: '#D6C6FF', edge: '#EDE5FF', mark: 'square' },
  { deep: '#A81E63', dark: '#E84A96', body: '#FF7EB6', light: '#FFB3D4', edge: '#FFD9EA', mark: 'diamond' },
  { deep: '#0B6B45', dark: '#1DBE7E', body: '#3FE0A0', light: '#8FF2C6', edge: '#C9FBE4', mark: 'heart' },
  { deep: '#9A4A06', dark: '#E87E14', body: '#FF9F2E', light: '#FFC46B', edge: '#FFDFA8', mark: 'cross' },
  { deep: '#1E4FA8', dark: '#3E7BD9', body: '#5EA8FF', light: '#A8D2FF', edge: '#D6EBFF', mark: 'moon' },
  { deep: '#4A6B0B', dark: '#84CC16', body: '#A3E635', light: '#D9F99D', edge: '#ECFCCB', mark: 'sparkle' },
  { deep: '#701A75', dark: '#C026D3', body: '#E879F9', light: '#F5D0FE', edge: '#FAE8FF', mark: 'club' },
  { deep: '#3D5A73', dark: '#6E93B5', body: '#9CC4E4', light: '#C9E4F7', edge: '#E6F4FD', mark: 'spade' },
  { deep: '#7A3B1E', dark: '#B4653A', body: '#DE8A5A', light: '#F2BC96', edge: '#FBE0CC', mark: 'x' },
];

/**
 * Level scaling (tier 0..9, +1 tier every 3 levels): 4 colours / 6 bolts
 * at tier 0-1 (the render-15 hero layout: 3 + 3 big stacks), then 5, 6,
 * 7, 8, 9, 10, 11, up to 12 colours / 14 bolts at tier 9. Bolts are
 * always colours + 2 spares, laid out in two rows (max 7 per row), with
 * nut width derived from the row so 14 bolts fit.
 */
const boltColorsForTier = (tier: number) => Math.min(12, 4 + Math.floor((tier * 8) / 9));

const topGroup = (peg: number[]): { color: number; count: number } => {
  if (!peg.length) return { color: -1, count: 0 };
  const color = peg[peg.length - 1];
  let count = 0;
  for (let i = peg.length - 1; i >= 0 && peg[i] === color; i--) count++;
  return { color, count };
};
const isCompletePeg = (peg: number[]) => peg.length === NUT_CAP && peg.every((c) => c === peg[0]);
const isSolved = (pegs: number[][]) => pegs.every((p) => p.length === 0 || isCompletePeg(p));

/**
 * Generate by reverse moves from the solved state. Each scramble move
 * takes k top nuts of one colour onto a bolt whose top is a different
 * colour (or empty) — so the exact inverse is always a legal forward
 * move (see below) and the
 * puzzle is guaranteed solvable. Scramble until nearly every bolt is
 * mixed and none is already complete.
 */
function genBoltPuzzle(colors: number): number[][] {
  let best: number[][] | null = null;
  let bestScore = -Infinity;
  for (let attempt = 0; attempt < 60; attempt++) {
    const pegs: number[][] = Array.from({ length: colors }, (_, i) => [i, i, i, i]);
    pegs.push([], []); // two spare bolts
    let lastFrom = -1; let lastTo = -1;
    const targetMoves = colors * 16;
    for (let m = 0; m < targetMoves; m++) {
      const options: { from: number; to: number; k: number }[] = [];
      for (let from = 0; from < pegs.length; from++) {
        const g = topGroup(pegs[from]);
        if (!g.count) continue;
        for (let to = 0; to < pegs.length; to++) {
          if (to === from || pegs[to].length >= NUT_CAP) continue;
          if (from === lastTo && to === lastFrom) continue; // no immediate undo
          const destTop = pegs[to][pegs[to].length - 1];
          if (destTop === g.color) continue; // group must stay distinct for the inverse move
          const maxK = Math.min(g.count, NUT_CAP - pegs[to].length);
          // Any k works: the moved nuts form the destination's whole top
          // group (colour below differs), and the source afterwards has
          // space + k room with a same-colour or different top, so moving
          // exactly those k nuts back is always a legal forward move.
          for (let k = 1; k <= maxK; k++) options.push({ from, to, k });
        }
      }
      if (!options.length) break;
      const mv = pick(options);
      const nuts = pegs[mv.from].splice(pegs[mv.from].length - mv.k, mv.k);
      pegs[mv.to].push(...nuts);
      lastFrom = mv.from; lastTo = mv.to;
    }
    const mixed = pegs.filter((p) => p.length > 1 && new Set(p).size > 1).length;
    const complete = pegs.filter(isCompletePeg).length;
    if (!isSolved(pegs) && complete === 0 && mixed >= colors - 1) return shuffled(pegs);
    const score = mixed * 2 - complete * 3 - (isSolved(pegs) ? 10 : 0);
    if (score > bestScore) { bestScore = score; best = pegs.map((p) => [...p]); }
  }
  // Fallback is still a reverse-move scramble (just less mixed), never a
  // plain shuffle — so the puzzle is guaranteed solvable at every size.
  return shuffled(best ?? Array.from({ length: colors + 2 }, (_, i) => (i < colors ? [i, i, i, i] : [])));
}

/** Any move that could help? (Moving a pure stack to a spare bolt is legal but pointless.) */
function hasUsefulMove(pegs: number[][]): boolean {
  for (let from = 0; from < pegs.length; from++) {
    const g = topGroup(pegs[from]);
    if (!g.count || isCompletePeg(pegs[from])) continue;
    const pure = pegs[from].length === g.count;
    for (let to = 0; to < pegs.length; to++) {
      if (to === from || pegs[to].length >= NUT_CAP) continue;
      if (!pegs[to].length) { if (!pure) return true; }
      else if (pegs[to][pegs[to].length - 1] === g.color) return true;
    }
  }
  return false;
}

/** Glossy hex-nut sprites (PIL, assets/sprites/newgames): thick
 *  faceted prism, pale top face with centre hole + rim highlight on
 *  the stack's top nut, solid top on lower nuts, colour-mark badge
 *  on the front face. One pair per colour, index-aligned with
 *  NUT_COLORS. */
const NUT_SPRITES: [ReturnType<typeof require>, ReturnType<typeof require>][] = [
  [require('../../assets/sprites/newgames/nut-0.png'), require('../../assets/sprites/newgames/nut-0-solid.png')],
  [require('../../assets/sprites/newgames/nut-1.png'), require('../../assets/sprites/newgames/nut-1-solid.png')],
  [require('../../assets/sprites/newgames/nut-2.png'), require('../../assets/sprites/newgames/nut-2-solid.png')],
  [require('../../assets/sprites/newgames/nut-3.png'), require('../../assets/sprites/newgames/nut-3-solid.png')],
  [require('../../assets/sprites/newgames/nut-4.png'), require('../../assets/sprites/newgames/nut-4-solid.png')],
  [require('../../assets/sprites/newgames/nut-5.png'), require('../../assets/sprites/newgames/nut-5-solid.png')],
  [require('../../assets/sprites/newgames/nut-6.png'), require('../../assets/sprites/newgames/nut-6-solid.png')],
  [require('../../assets/sprites/newgames/nut-7.png'), require('../../assets/sprites/newgames/nut-7-solid.png')],
  [require('../../assets/sprites/newgames/nut-8.png'), require('../../assets/sprites/newgames/nut-8-solid.png')],
  [require('../../assets/sprites/newgames/nut-9.png'), require('../../assets/sprites/newgames/nut-9-solid.png')],
  [require('../../assets/sprites/newgames/nut-10.png'), require('../../assets/sprites/newgames/nut-10-solid.png')],
  [require('../../assets/sprites/newgames/nut-11.png'), require('../../assets/sprites/newgames/nut-11-solid.png')],
];
const BOLT_SPRITE = require('../../assets/sprites/newgames/bolt.png');
const WORKSHOP_SPRITE = require('../../assets/sprites/newgames/workshop-shelf.png');

function NutPiece({ color, w, h, top = false }: { color: number; w: number; h: number; top?: boolean }) {
  const bodyH = Math.max(16, h - 1);
  // Sprite is drawn a touch wider/taller than the slot so stacked
  // nuts overlap like render 15's chunky rings (slot geometry, drag
  // and flight math are unchanged).
  return (
    <Image
      source={NUT_SPRITES[color % NUT_SPRITES.length][top ? 0 : 1]}
      resizeMode="stretch"
      style={{ width: w * 1.02, height: bodyH * 1.18, marginTop: -bodyH * 0.09 }}
    />
  );
}

/** Render-15 bottom pill: white Hint/Undo, teal Next. Ad behaviour is
 *  identical to the shared Btn — the placement is derived from the
 *  same action label the old buttons carried (adLabel), buzz included. */
function BoltPill({ label, adLabel, icon, tone, disabled, onPress }: {
  label: string; adLabel: string; icon: 'hint' | 'undo' | 'next' | 'restart';
  tone: 'white' | 'teal'; disabled?: boolean; onPress: () => void;
}) {
  const s = useRef(new Animated.Value(1)).current;
  const teal = tone === 'teal';
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button" accessibilityLabel={label}
      onPress={() => {
        buzz(); onPress();
        const placement = interstitialPlacementForLabel(adLabel);
        if (!placement) return;
        if (placement === 'interstitialPowers') {
          setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
        } else {
          void showInterstitialAdAsync(placement);
        }
      }}
      onPressIn={() => Animated.spring(s, { toValue: 0.94, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 10 }).start()}
      style={{ flex: 1 }}
    >
      <Animated.View style={{
        height: 52, borderRadius: 999, overflow: 'hidden',
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
        backgroundColor: teal ? '#12B5A5' : '#FFFFFF',
        borderWidth: 2.5, borderColor: teal ? '#7FE8D8' : '#12B5A5',
        borderBottomWidth: 4.5, borderBottomColor: teal ? '#0B7C86' : '#0E9C8F',
        opacity: disabled ? 0.45 : 1,
        shadowColor: '#0B7C86', shadowOpacity: 0.3, shadowRadius: 7,
        shadowOffset: { width: 0, height: 4 }, elevation: 5,
        transform: [{ scale: s }],
      }}>
        <LinearGradient pointerEvents="none"
          colors={teal ? ['#3ED6C8', '#12B5A5', '#0E9C8F'] : ['#FFFFFF', '#FFF9EC', '#FFEFD2']}
          start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View pointerEvents="none" style={{
          position: 'absolute', left: '8%', right: '8%', top: 3, height: 13,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)',
        }} />
        {icon === 'hint' && (
          <View pointerEvents="none" style={{ width: 22, height: 26, alignItems: 'center' }}>
            <View style={{
              width: 20, height: 20, borderRadius: 999, backgroundColor: '#FFD93C',
              borderWidth: 1.6, borderColor: '#D99A06', overflow: 'hidden',
            }}>
              <View style={{ position: 'absolute', left: 3, top: 2, width: 7, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.9)' }} />
            </View>
            <View style={{ width: 9, height: 5, borderRadius: 2, backgroundColor: '#0E9C8F', marginTop: -2 }} />
          </View>
        )}
        {icon === 'undo' && <RotateMark dir="left" size={21} color="#0E9C8F" />}
        {icon === 'restart' && <RotateMark dir="right" size={15} color="#0E9C8F" />}
        <Text style={{
          fontFamily: FONT, fontSize: 17, color: teal ? '#FFFFFF' : '#0B7C86',
          textShadowColor: teal ? 'rgba(4,40,48,0.35)' : 'transparent',
          textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
        }}>{label}</Text>
        {icon === 'next' && (
          <View pointerEvents="none" style={{
            width: 26, height: 26, borderRadius: 999, borderWidth: 2.2, borderColor: '#FFFFFF',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <TriMark dir="right" size={12} color="#FFFFFF" />
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

type BoltFlight = {
  from: number; to: number; color: number; count: number;
  fromLen: number; toLen: number; startOverride: { x: number; y: number } | null;
  /** Lift index of the lowest flying nut, so a tap-flight starts exactly
   *  where the lifted nuts are drawn (no snap down to the rod). */
  liftBase: number;
};

export function BoltSortGame() {
  const [PROOF] = useState(isProofSeed);
  const { tier, award, advance } = useLevel('boltsort');
  const { noteSolve, celebrate, splash } = useMotivation();
  const avail = useAvail(132); // shell header only: stats/msg/restart are quiet overlays, board claims the height

  const [puzzleTier, setPuzzleTier] = useState(PROOF ? 3 : tier);
  const colors = boltColorsForTier(puzzleTier);
  // Proof seed: render-15 layout (red/teal/yellow over purple/pink/
  // green), real mid-sort state — the teal nut sits lifted on the red
  // stack, one drop from completing both.
  const [initial, setInitial] = useState<number[][]>(() => (PROOF
    ? [[0, 0, 0, 1], [1, 1, 1], [2, 2, 2, 2], [3, 3, 3, 3], [4, 4, 4, 4], [5, 5, 5, 5]]
    : genBoltPuzzle(boltColorsForTier(tier))));
  const [pegs, setPegs] = useState<number[][]>(initial);
  const [sel, setSel] = useState<number | null>(PROOF ? 0 : null);
  const [moves, setMoves] = useState(PROOF ? 11 : 0);
  const [history, setHistory] = useState<number[][][]>([]);
  const [won, setWon] = useState(false);
  const [msg, setMsg] = useState('Tap or drag a bolt’s top nuts onto a matching colour.');
  const [flight, setFlight] = useState<BoltFlight | null>(null);
  // Which bolt's group is in the finger (or gliding back after a missed
  // drop). Position/tilt live in Animated values, never in state, so a
  // drag doesn't re-render the whole board on every touch sample.
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const awardedColors = useRef<Set<number>>(new Set());
  const winAwarded = useRef(false);
  const advancingRef = useRef(false);
  const boardRef = useRef<View>(null);
  const boardPageRef = useRef({ x: 0, y: 0 });
  const grantRef = useRef<{ idx: number; x0: number; y0: number; ax: number; ay: number; moved: boolean } | null>(null);
  /* Animation values (all native-driver transform/opacity): one lift
   * value per bolt so deselect/switch animates down instead of
   * teleporting, one flight progress, and the drag position/tilt. */
  const liftAnims = useRef<Animated.Value[]>(Array.from({ length: 14 }, () => new Animated.Value(0))).current;
  const flightAnim = useRef(new Animated.Value(0)).current;
  const flightAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const dragPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const dragTilt = useRef(new Animated.Value(0)).current;
  const dragScale = useRef(new Animated.Value(1)).current;
  const dragSpread = useRef(new Animated.Value(0.82)).current; // stack spacing, ->1 on glide-back
  // Smoothed drag mirror (what is on screen) + raw finger target; a rAF
  // low-pass filter eases mirror -> target, killing touch-sample jitter.
  const dragMirror = useRef({ x: 0, y: 0, tilt: 0 });
  const dragTarget = useRef({ x: 0, y: 0, vx: 0, lastX: 0, lastT: 0 });
  const dragRafRef = useRef(0);
  const dragReturnRef = useRef<Animated.CompositeAnimation | null>(null);
  const pegsRef = useRef(pegs);
  pegsRef.current = pegs;
  const movesRef = useRef(0);
  movesRef.current = moves;
  const flightRef = useRef(false);

  const stopDragLoop = useCallback(() => {
    if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    dragRafRef.current = 0;
  }, []);

  const newPuzzle = useCallback((t: number) => {
    flightAnimRef.current?.stop(); // finished=false, so no commit fires
    dragReturnRef.current?.stop();
    stopDragLoop();
    flightRef.current = false;
    advancingRef.current = false;
    liftAnims.forEach((a) => a.setValue(0));
    const p = genBoltPuzzle(boltColorsForTier(t));
    setPuzzleTier(t);
    setInitial(p); setPegs(p); setSel(null); setMoves(0); setHistory([]);
    setWon(false); setFlight(null); setDragFrom(null);
    setMsg('Tap or drag a bolt’s top nuts onto a matching colour.');
    awardedColors.current = new Set(); winAwarded.current = false;
  }, [liftAnims, stopDragLoop]);

  // Level may load async after mount: if the player hasn't touched the
  // board yet and the real tier differs, deal a correctly-sized puzzle.
  useEffect(() => {
    if (!PROOF && tier !== puzzleTier && moves === 0 && history.length === 0 && !won) newPuzzle(tier);
  }, [tier, puzzleTier, moves, history.length, won, newPuzzle]);

  useEffect(() => () => {
    flightAnimRef.current?.stop();
    dragReturnRef.current?.stop();
    stopDragLoop();
  }, [stopDragLoop]);

  // Selected bolt's top group rises off the rod; every other bolt eases
  // back down, so deselecting/switching never teleports the nuts.
  useEffect(() => {
    liftAnims.forEach((a, i) => {
      Animated.timing(a, {
        toValue: sel === i ? 1 : 0, duration: sel === i ? 230 : 200,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    });
  }, [sel, liftAnims]);

  /** Solved -> Next Level: advance the persistent level, then deal a
   *  fresh puzzle at the new level's tier (more colours over time). */
  const nextLevel = useCallback(async () => {
    if (PROOF || advancingRef.current || flightRef.current) return; // proof: never advance saved level
    advancingRef.current = true;
    playGameSound('boltsort', 'flip');
    const level = await advance();
    newPuzzle(Math.min(9, Math.floor((level - 1) / 3)));
  }, [advance, newPuzzle, PROOF]);

  const restart = () => {
    if (flightRef.current) return;
    dragReturnRef.current?.stop(); dragReturnRef.current = null;
    stopDragLoop(); setDragFrom(null); grantRef.current = null;
    setPegs(initial); setSel(null); setMoves(0); setHistory([]); setWon(false);
    setMsg('Fresh start — same puzzle. You have got this!');
  };

  const undo = () => {
    if (flightRef.current || !history.length) return;
    dragReturnRef.current?.stop(); dragReturnRef.current = null;
    stopDragLoop(); setDragFrom(null); grantRef.current = null;
    setPegs(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setMoves((m) => Math.max(0, m - 1));
    setSel(null); setWon(false);
    setMsg('Undone. Try another route.');
  };

  /* ---- geometry (shared by rendering, flight and drag) ---- */
  // 6 bolts = the render-15 hero layout (3 + 3); denser boards split evenly.
  const perRow = pegs.length <= 6 ? 3 : Math.ceil(pegs.length / 2);
  const rows = [pegs.slice(0, perRow), pegs.slice(perRow)];
  const rowGap = perRow >= 6 ? 5 : perRow === 3 ? 14 : 8;
  // Render 15, no framed grid: the board bleeds edge-to-edge, a
  // workshop scenery band sits above the top row, each row stands on
  // its own shelf plank, and the screw tips stand tall (~1 nut) proud
  // of a full stack. Stats/msg/restart are quiet overlays in the
  // scenery band, so the height they used to take goes to bigger nuts.
  // On 393x852: ~100x54 nuts, 58pt exposed screw, 72pt scenery band.
  const boardW = avail.width; // full-bleed, no frame
  const topBand = perRow <= 3 ? clamp(Math.round(avail.height * 0.085), 44, 76) : 30;
  const shelfGap = perRow <= 3 ? 26 : 16; // plank + air between rows
  const headroom = perRow <= 3 ? 58 : 34; // tall exposed screw + lift-off
  const widthCap = clamp(Math.floor((Math.min(boardW, 500) - 12 - (perRow - 1) * rowGap) / perRow) - 10, 26, perRow <= 3 ? 104 : perRow <= 4 ? 86 : 62);
  // Height budget: board (band + 2 bays + shelf gap + bench lip) plus
  // the 52pt pill row must fit avail.h (screen minus shell header).
  const nutHFit = clamp(Math.floor((avail.h - 58 - topBand - shelfGap - 14 - 2 * headroom) / (2 * NUT_CAP)), 20, 62);
  const nutW = clamp(Math.min(widthCap, Math.floor(nutHFit / 0.54)), 26, 104);
  const nutH = clamp(Math.min(nutHFit, Math.floor(nutW * 0.62)), 20, 62);
  const bayW = nutW + 8;
  const bayH = nutH * NUT_CAP + headroom;
  const boardH = topBand + bayH * 2 + shelfGap + 14;
  const pegCenter = useCallback((idx: number, posFromBottom: number) => {
    const row = Math.floor(idx / perRow);
    const col = idx % perRow;
    const rowCount = row === 0 ? perRow : pegsRef.current.length - perRow;
    const rowW = rowCount * bayW + (rowCount - 1) * rowGap;
    // Coordinates are relative to the inner board view (inside the
    // gradient's 6px side padding, below the scenery band), where the
    // flight/drag overlays live.
    const startX = (boardW - 12 - rowW) / 2;
    return {
      x: startX + col * (bayW + rowGap) + bayW / 2,
      y: topBand + row * (bayH + shelfGap) + bayH - 10 - nutH * (posFromBottom + 0.5),
    };
  }, [perRow, bayW, rowGap, boardW, topBand, shelfGap, bayH, nutH]);

  const commitMove = useCallback((f: BoltFlight) => {
    const cur = pegsRef.current;
    const next = cur.map((p) => [...p]);
    const nuts = next[f.from].splice(next[f.from].length - f.count, f.count);
    next[f.to].push(...nuts);
    setHistory((h) => [...h, cur]);
    setPegs(next);
    setSel(null);
    setFlight(null);
    flightRef.current = false;
    const newMoves = movesRef.current + 1;
    setMoves(newMoves);
    if (isSolved(next)) {
      setWon(true);
      playGameSound('boltsort', 'win');
      celebrate('All sorted!');
      if (!winAwarded.current) {
        winAwarded.current = true;
        const par = colors * 8;
        if (!PROOF) award(20 + colors * 6 + clamp(par - newMoves, 0, 20));
      }
      setMsg(`Sorted in ${newMoves} moves! Next Level for a harder board.`);
    } else if (isCompletePeg(next[f.to])) {
      // Coloured sparkle at the finished bolt, fired BEFORE the success
      // sound so the central generic sparkle is throttled away — one
      // burst, in the sorted colour, not a duplicate.
      const def = NUT_COLORS[f.color];
      const c = pegCenter(f.to, NUT_CAP - 1);
      const bp = boardPageRef.current;
      const bx = bp.x ? bp.x + c.x : 6 + c.x;
      const by = bp.y ? bp.y + c.y : avail.height * 0.42;
      burst('sparkle', {
        x: clamp(bx / avail.width, 0.05, 0.95), y: clamp(by / avail.height, 0.05, 0.95),
        colors: [def.body, def.light, '#FFF9E6'], count: 22, power: 0.8,
      });
      playGameSound('boltsort', 'success');
      noteSolve();
      if (!awardedColors.current.has(f.color)) { awardedColors.current.add(f.color); if (!PROOF) award(4); }
      setMsg('One bolt finished! Keep going.');
    } else {
      playGameSound('boltsort', 'drop');
      setMsg(hasUsefulMove(next) ? '' : 'No useful moves left — Undo or Restart!');
    }
  }, [award, celebrate, colors, noteSolve, pegCenter, avail.width, avail.height, avail.w, PROOF]);

  /** Validate, then fly the top group along one continuous eased arc
   *  to the destination (native-driver progress; the board state only
   *  commits when the nuts land). Returns whether the move was legal. */
  const attemptMove = useCallback((
    from: number, to: number, startOverride: { x: number; y: number } | null, viaDrag: boolean,
  ): boolean => {
    const cur = pegsRef.current;
    const src = cur[from]; const dst = cur[to];
    const g = topGroup(src);
    const space = NUT_CAP - dst.length;
    const legal = space > 0 && (dst.length === 0 || dst[dst.length - 1] === g.color);
    if (!legal) {
      playGameSound('boltsort', 'error');
      if (!viaDrag && dst.length && !isCompletePeg(dst)) {
        setSel(to); setMsg('Nuts only stack on the same colour — switched bolts.');
      } else {
        setSel(from);
        setMsg(space <= 0 ? 'That bolt is full.' : 'Nuts only stack on the same colour or a spare bolt.');
      }
      return false;
    }
    const count = Math.min(g.count, space);
    const f: BoltFlight = {
      from, to, color: g.color, count,
      fromLen: src.length, toLen: dst.length, startOverride,
      liftBase: g.count - count,
    };
    flightRef.current = true;
    dragReturnRef.current?.stop();
    stopDragLoop();
    setSel(null);
    setDragFrom(null);
    setFlight(f);
    playGameSound('boltsort', 'move');
    const a = pegCenter(from, src.length - 1);
    const b = pegCenter(to, dst.length);
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const duration = clamp(500 + dist * 0.45, 520, 740);
    flightAnim.setValue(0);
    const anim = Animated.timing(flightAnim, {
      toValue: 1, duration, easing: Easing.linear, useNativeDriver: true,
    });
    flightAnimRef.current = anim;
    anim.start(({ finished }) => { if (finished) commitMove(f); });
    return true;
  }, [commitMove, pegCenter, flightAnim, stopDragLoop]);

  /** Glide a missed/illegal drop back onto its (still lifted) bolt
   *  instead of snapping the nuts home. */
  const returnDrag = useCallback((idx: number) => {
    stopDragLoop();
    const peg = pegsRef.current[idx];
    const g = topGroup(peg);
    const c = pegCenter(idx, Math.max(0, peg.length - g.count));
    const anim = Animated.parallel([
      Animated.timing(dragPos, {
        toValue: { x: c.x, y: c.y - 15 }, duration: 270,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(dragTilt, { toValue: 0, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: 1.07, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(dragSpread, { toValue: 1, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    dragReturnRef.current = anim;
    anim.start(({ finished }) => { if (finished) setDragFrom(null); });
  }, [dragPos, dragScale, dragSpread, dragTilt, pegCenter, stopDragLoop]);

  const cancelDragReturn = useCallback(() => {
    if (dragReturnRef.current) {
      dragReturnRef.current.stop();
      dragReturnRef.current = null;
      setDragFrom(null);
    }
  }, []);

  /** Hint: lift the source bolt of a useful move and name the target. */
  const hint = () => {
    if (won || flightRef.current) return;
    cancelDragReturn();
    const cur = pegsRef.current;
    // Prefer stacking onto a matching colour; else uncover to a spare.
    let best: { from: number; to: number } | null = null;
    for (let from = 0; from < cur.length && !best; from++) {
      const g = topGroup(cur[from]);
      if (!g.count || isCompletePeg(cur[from])) continue;
      for (let to = 0; to < cur.length; to++) {
        if (to === from || cur[to].length >= NUT_CAP) continue;
        if (cur[to].length && cur[to][cur[to].length - 1] === g.color) { best = { from, to }; break; }
      }
    }
    if (!best) {
      for (let from = 0; from < cur.length && !best; from++) {
        const g = topGroup(cur[from]);
        if (!g.count || isCompletePeg(cur[from]) || cur[from].length === g.count) continue;
        const to = cur.findIndex((peg, j) => j !== from && peg.length === 0);
        if (to >= 0) best = { from, to };
      }
    }
    if (!best) {
      playGameSound('boltsort', 'error');
      setMsg(hasUsefulMove(cur) ? 'No hint right now — try a spare bolt.' : 'No useful moves left — Undo or Restart!');
      return;
    }
    setSel(best.from);
    playGameSound('boltsort', 'tap');
    setMsg(`Hint: move bolt ${best.from + 1} onto bolt ${best.to + 1}.`);
  };

  const tapPeg = (i: number) => {
    if (won || flightRef.current) return;
    cancelDragReturn();
    if (sel === null) {
      if (!pegs[i].length) { playGameSound('boltsort', 'error'); setMsg('That bolt is empty — pick one with nuts.'); return; }
      if (isCompletePeg(pegs[i])) { playGameSound('boltsort', 'success'); setMsg('That bolt is finished and locked in.'); return; }
      setSel(i); playGameSound('boltsort', 'tap');
      return;
    }
    if (sel === i) { setSel(null); playGameSound('boltsort', 'tap'); return; }
    attemptMove(sel, i, null, false);
  };

  /* Drag smoothing loop: exponential low-pass from the finger target to
   * the on-screen mirror, frame-rate independent (tau ~38ms), so the
   * group glides at display rate between coarse touch samples. Tilt
   * follows smoothed horizontal velocity and relaxes when held still. */
  const startDragLoop = useCallback(() => {
    if (dragRafRef.current) return;
    let last = 0;
    const step = (now: number) => {
      const dt = last ? clamp(now - last, 1, 50) : 16.7;
      last = now;
      const k = 1 - Math.exp(-dt / 38);
      const m = dragMirror.current; const t = dragTarget.current;
      m.x += (t.x - m.x) * k;
      m.y += (t.y - m.y) * k;
      t.vx *= Math.exp(-dt / 90);
      const tiltTarget = clamp(t.vx * 0.016, -16, 16);
      m.tilt += (tiltTarget - m.tilt) * (1 - Math.exp(-dt / 70));
      dragPos.setValue({ x: m.x, y: m.y });
      dragTilt.setValue(m.tilt);
      dragRafRef.current = requestAnimationFrame(step);
    };
    dragRafRef.current = requestAnimationFrame(step);
  }, [dragPos, dragTilt]);

  /* Drag: press a bolt, slide the lifted group, release over a bolt.
   * A plain tap (no slide) falls through to tapPeg. */
  const pegResponder = (idx: number) => ({
    onStartShouldSetResponder: () => !flightRef.current && !won,
    onResponderGrant: (e: any) => {
      cancelDragReturn();
      // Anchor = lifted bottom-nut centre in board coords. Dragging is
      // anchor + finger delta, so it stays exact even if the measured
      // board origin goes stale (e.g. the How banner pushes the board
      // down without the inner view re-laying-out) — page-minus-origin
      // used to offset the nuts by the shift.
      const peg0 = pegsRef.current[idx];
      const anchor = pegCenter(idx, Math.max(0, peg0.length - topGroup(peg0).count));
      grantRef.current = {
        idx, x0: e.nativeEvent.pageX, y0: e.nativeEvent.pageY,
        ax: anchor.x, ay: anchor.y - 15, moved: false,
      };
      boardRef.current?.measure((_x, _y, _w, _h, px, py) => { boardPageRef.current = { x: px, y: py }; });
    },
    onResponderMove: (e: any) => {
      const g = grantRef.current;
      if (!g || g.idx !== idx) return;
      const dx = e.nativeEvent.pageX - g.x0;
      const dy = e.nativeEvent.pageY - g.y0;
      if (!g.moved && Math.hypot(dx, dy) < 14) return;
      const peg = pegsRef.current[idx];
      if (!peg.length || isCompletePeg(peg)) return;
      if (sel !== null && sel !== idx) return; // a tap-selection is active elsewhere
      const x = g.ax + dx;
      const y = g.ay + dy;
      const now = Date.now();
      if (!g.moved) {
        g.moved = true;
        if (sel !== idx) setSel(idx);
        // Start exactly under the finger: no fly-in from a stale spot.
        dragMirror.current = { x, y, tilt: 0 };
        dragTarget.current = { x, y, vx: 0, lastX: x, lastT: now };
        dragPos.setValue({ x, y });
        dragTilt.setValue(0);
        dragSpread.setValue(0.82);
        dragScale.setValue(1.02);
        Animated.spring(dragScale, { toValue: 1.09, speed: 22, bounciness: 5, useNativeDriver: true }).start();
        setDragFrom(idx);
        startDragLoop();
        return;
      }
      const t = dragTarget.current;
      const dt = Math.max(1, now - t.lastT);
      const instVx = ((x - t.lastX) / dt) * 1000;
      t.vx = t.vx * 0.65 + instVx * 0.35;
      t.x = x; t.y = y; t.lastX = x; t.lastT = now;
    },
    onResponderRelease: (e: any) => {
      const g = grantRef.current;
      grantRef.current = null;
      if (!g || !g.moved) { tapPeg(idx); return; }
      // Drop point = centre of the drawn group (bottom nut is at the
      // mirror, the rest stack above it), in board coords.
      const groupCount = topGroup(pegsRef.current[idx]).count;
      const dropX = dragMirror.current.x;
      const dropY = dragMirror.current.y - ((groupCount - 1) * nutH * 0.82) / 2;
      let best = -1; let bestDist = Infinity;
      pegsRef.current.forEach((_, j) => {
        const c = pegCenter(j, 1.5);
        const d = Math.hypot(c.x - dropX, (c.y - dropY) * 0.7);
        if (d < bestDist) { bestDist = d; best = j; }
      });
      // Fly from where the nuts are drawn, not the raw finger point.
      const start = { x: dragMirror.current.x, y: dragMirror.current.y };
      if (best >= 0 && best !== idx && bestDist < bayW * 1.15
        && attemptMove(idx, best, start, true)) {
        return; // legal: flight owns the nuts now
      }
      if (best === idx || bestDist >= bayW * 1.15) setSel(idx); // stay lifted
      returnDrag(idx); // missed or illegal: glide home, still selected
    },
    onResponderTerminate: () => {
      const g = grantRef.current;
      grantRef.current = null;
      if (g?.moved) returnDrag(idx);
    },
  });

  const sortedCount = pegs.filter(isCompletePeg).length;
  useEffect(() => { setTension(colors>1 && sortedCount===colors-1 ? 0.75 : 0); return () => setTension(0); }, [sortedCount, colors]);

  const renderPeg = (peg: number[], idx: number) => {
    const complete = isCompletePeg(peg);
    const selected = sel === idx;
    const g = topGroup(peg);
    const flyingFrom = flight && flight.from === idx ? flight.count : 0;
    const draggingFrom = dragFrom === idx ? g.count : 0;
    const liftAnim = liftAnims[idx] ?? liftAnims[0];
    const hiddenTop = Math.max(flyingFrom, draggingFrom);
    const slots = Array.from({ length: NUT_CAP }, (_, s) => peg[NUT_CAP - 1 - s]);
    const rodH = bayH - 14; // tall screw: tip stands ~1 nut proud of a full stack (render 15)
    const rodW = clamp(nutW * 0.34, 13, 34);
    return (
      <View
        key={idx}
        accessibilityRole="button"
        accessibilityLabel={`Bolt ${idx + 1}, ${peg.length} of ${NUT_CAP} nuts`}
        style={{ width: bayW, alignItems: 'center' }}
        {...pegResponder(idx)}
      >
        <View style={{
          width: bayW, height: bayH, alignItems: 'center', justifyContent: 'flex-end',
          paddingBottom: 10,
        }}>
          {(selected || complete) && (
            <View pointerEvents="none" style={{
              position: 'absolute', left: -2, right: -2, top: 14, bottom: 0, borderRadius: 999,
              backgroundColor: complete ? 'rgba(255,201,60,0.20)' : 'rgba(255,224,130,0.34)',
              borderWidth: 1.6, borderColor: complete ? 'rgba(232,169,12,0.65)' : 'rgba(255,176,32,0.8)',
            }} />
          )}
          <AnimatedLinearGradient
            pointerEvents="none"
            colors={['rgba(255,201,60,0.45)', 'rgba(255,201,60,0.06)']}
            style={{
              position: 'absolute', left: bayW * 0.2, right: bayW * 0.2,
              top: 0, bottom: 0, borderRadius: 16, opacity: liftAnim,
            }}
          />
          {/* BIG threaded bolt sprite: pointed tip, glossy thread */}
          <Image
            source={BOLT_SPRITE}
            resizeMode="stretch"
            style={{
              position: 'absolute', bottom: 8, left: (bayW - rodW) / 2,
              width: rodW, height: rodH, zIndex: 1,
            }}
          />
          {/* gold disc base + ground shadow */}
          <View pointerEvents="none" style={{
            position: 'absolute', bottom: -1, left: bayW / 2 - nutW * 0.57, width: nutW * 1.14, height: 15,
            borderRadius: 999, backgroundColor: 'rgba(90,55,20,0.30)', zIndex: 0,
          }} />
          <LinearGradient
            pointerEvents="none"
            colors={['#FFF0B8', '#FFC93C', '#D99A06', '#A87408']}
            locations={[0, 0.35, 0.75, 1]}
            start={{ x: 0, y: 0 }} end={{ x: 0.25, y: 1 }}
            style={{
              position: 'absolute', bottom: 2, left: bayW / 2 - nutW * 0.57, width: nutW * 1.14, height: 22,
              borderRadius: 999, borderWidth: 1.4, borderColor: 'rgba(150,105,10,0.75)',
              borderTopColor: '#FFF6CF', borderBottomWidth: 3.5, borderBottomColor: '#8A5F06',
              zIndex: 1, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden',
            }}
          >
            <View pointerEvents="none" style={{
              position: 'absolute', left: '7%', right: '7%', top: 1.5, height: 6,
              borderRadius: 999, backgroundColor: 'rgba(255,252,230,0.85)',
            }} />
            <Text numberOfLines={1} style={{
              fontFamily: FONT, fontSize: 8.5, lineHeight: 10, letterSpacing: 0.5,
              color: complete ? '#7A5200' : 'rgba(122,82,0,0.75)',
            }}>
              {complete ? 'DONE' : peg.length === 0 ? 'SPARE' : `${peg.length}/${NUT_CAP}`}
            </Text>
          </LinearGradient>
          {slots.map((color, s) => {
            const posFromBottom = NUT_CAP - 1 - s;
            if (color === undefined || posFromBottom >= peg.length - hiddenTop) {
              const isNext = color === undefined && posFromBottom === peg.length && !complete;
              return (
                <View key={s} style={{ height: nutH, width: nutW, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
                  {isNext && (
                    <View style={{
                      width: nutW * 0.66, height: nutH * 0.52, borderRadius: 999,
                      borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(11,124,134,0.4)',
                      backgroundColor: 'rgba(214,244,228,0.3)',
                    }} />
                  )}
                </View>
              );
            }
            // Top group always carries the bolt's lift transform (value
            // is 0 unless selected), so select/deselect/switch all ease.
            const inTopGroup = posFromBottom >= peg.length - g.count;
            const liftIndex = posFromBottom - (peg.length - g.count);
            return (
              <Animated.View key={s} style={{
                height: nutH, width: nutW, alignItems: 'center', justifyContent: 'center',
                zIndex: inTopGroup && selected ? 4 : 2,
                transform: inTopGroup ? [
                  { translateY: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -(15 + liftIndex * 2)] }) },
                  { scale: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }) },
                ] : [{ translateY: 0 }, { scale: 1 }],
                shadowColor: inTopGroup && selected ? C.gold : '#7A5A2E',
                shadowOpacity: inTopGroup && selected ? 0.65 : 0.35,
                shadowRadius: inTopGroup && selected ? 10 : 3,
                shadowOffset: { width: 0, height: inTopGroup && selected ? 7 : 2 },
                elevation: inTopGroup && selected ? 8 : 3,
              }}>
                <NutPiece color={color} w={nutW} h={nutH} top={posFromBottom === peg.length - hiddenTop - 1} />
                {complete && s === 0 && <Sparkle size={14} style={{ position: 'absolute', right: -3, top: -7 }} />}
                {inTopGroup && liftIndex === g.count - 1 && (
                  <Animated.View pointerEvents="none" style={{ position: 'absolute', right: -2, top: -6, opacity: liftAnim }}>
                    <Sparkle size={12} />
                  </Animated.View>
                )}
              </Animated.View>
            );
          })}
          {/* bolt tip emerging through the top nut's hole (the rod
              itself sits behind the stack); hidden while the top
              group is lifted/dragging/flying, when the hole is empty */}
          {peg.length > 0 && !selected && dragFrom !== idx && !(flight && flight.from === idx) && (
            <View pointerEvents="none" style={{
              position: 'absolute', zIndex: 3, overflow: 'hidden',
              left: (bayW - rodW) / 2, width: rodW,
              bottom: 10 + nutH * (peg.length - 0.5),
              height: Math.max(0, bayH - 10 - nutH * (peg.length - 0.5)),
            }}>
              <Image source={BOLT_SPRITE} resizeMode="stretch"
                style={{ width: rodW, height: rodH }} />
            </View>
          )}
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', top: 2, zIndex: 5,
            opacity: dragFrom === idx ? 0 : liftAnim,
            transform: [{ translateY: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [-5, 0] }) }],
          }}>
            <TriMark dir="down" size={13} color={C.gold} />
          </Animated.View>
        </View>
      </View>
    );
  };

  /* Flying group: one continuous eased arc per nut (no piecewise
   * lift/arc/drop joins where velocity used to hit zero and hitch, no
   * 360-degree flip). The path is sampled into interpolation keyframes
   * once; flightAnim then runs it on the native driver at display
   * rate with zero React re-renders. Bottom nut leads by a small stagger;
   * stack spacing eases from the drag spread to the rod spacing, and
   * the landing squash peaks just before touchdown and is back to
   * neutral exactly at commit, so the landed nuts don't pop. */
  const renderFlight = () => {
    if (!flight) return null;
    const SAMPLES = 28;
    return Array.from({ length: flight.count }, (_, i) => {
      const srcPos = flight.fromLen - flight.count + i;
      const dstPos = flight.toLen + i;
      const start = flight.startOverride
        ? { x: flight.startOverride.x, y: flight.startOverride.y - (flight.count - 1 - i) * nutH * 0.82 }
        : (() => {
            const c = pegCenter(flight.from, srcPos);
            return { x: c.x, y: c.y - (15 + (flight.liftBase + i) * 2) };
          })();
      const dest = pegCenter(flight.to, dstPos);
      const clearY = Math.min(
        pegCenter(flight.from, NUT_CAP - 1).y, pegCenter(flight.to, NUT_CAP - 1).y,
      ) - nutH * 1.15;
      const arcH = clamp((start.y + dest.y) / 2 - clearY, 42, 170);
      const dirSign = dest.x >= start.x ? 1 : -1;
      const srcBaseY = pegCenter(flight.from, 0).y + nutH * 0.55;
      const dstBaseY = pegCenter(flight.to, 0).y + nutH * 0.55;
      const input: number[] = [];
      const xs: number[] = []; const ys: number[] = [];
      const rots: string[] = []; const sxs: number[] = []; const sys: number[] = [];
      const shXs: number[] = []; const shYs: number[] = [];
      const shOp: number[] = []; const shScale: number[] = [];
      for (let k = 0; k <= SAMPLES; k++) {
        const t = k / SAMPLES;
        // Bottom nut leads; every nut reaches ti=1 exactly at t=1.
        const ti = clamp(t * (1 + (flight.count - 1) * 0.055) - i * 0.055, 0, 1);
        const e = easeInOutCubic(ti);
        const air = Math.pow(Math.sin(Math.PI * ti), 1.5); // zero slope at both ends
        const x = start.x + (dest.x - start.x) * e;
        const y = start.y + (dest.y - start.y) * e - arcH * air;
        const squash = ti > 0.9 ? Math.sin(((ti - 0.9) / 0.1) * Math.PI) : 0;
        const liftScale = (flight.startOverride ? 1.09 : 1.07) + (1 - (flight.startOverride ? 1.09 : 1.07)) * e;
        input.push(t);
        xs.push(x - nutW / 2); ys.push(y - nutH / 2);
        rots.push(`${dirSign * 13 * Math.sin(Math.PI * ti)}deg`);
        sxs.push((liftScale + air * 0.07) * (1 + squash * 0.09));
        sys.push((liftScale + air * 0.07) * (1 - squash * 0.13));
        shXs.push(x - nutW * 0.36);
        shYs.push(srcBaseY + (dstBaseY - srcBaseY) * e);
        shOp.push(0.3 - air * 0.16);
        shScale.push(1 - air * 0.3);
      }
      const interp = (outputRange: number[]) => flightAnim.interpolate({ inputRange: input, outputRange });
      return (
        <React.Fragment key={i}>
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: 0, top: 0,
            width: nutW * 0.72, height: 8, borderRadius: 999, zIndex: 18,
            backgroundColor: '#3D6B5E', opacity: interp(shOp),
            transform: [
              { translateX: interp(shXs) }, { translateY: interp(shYs) },
              { scaleX: interp(shScale) },
            ],
          }} />
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', left: 0, top: 0,
            width: nutW, height: nutH, alignItems: 'center', justifyContent: 'center', zIndex: 20 + i,
            transform: [
              { translateX: interp(xs) }, { translateY: interp(ys) },
              { rotate: flightAnim.interpolate({ inputRange: input, outputRange: rots }) },
              { scaleX: interp(sxs) }, { scaleY: interp(sys) },
            ],
            shadowColor: '#7A5A2E', shadowOpacity: 0.38, shadowRadius: 9,
            shadowOffset: { width: 0, height: 9 }, elevation: 10,
          }}>
            <NutPiece color={flight.color} w={nutW} h={nutH} top />
          </Animated.View>
        </React.Fragment>
      );
    });
  };

  const renderDrag = () => {
    if (dragFrom === null) return null;
    const peg = pegs[dragFrom];
    if (!peg) return null;
    const g = topGroup(peg);
    const count = Math.min(g.count, NUT_CAP);
    return Array.from({ length: count }, (_, i) => (
      <Animated.View key={i} pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0,
        width: nutW, height: nutH, alignItems: 'center', justifyContent: 'center', zIndex: 22 + i,
        transform: [
          { translateX: Animated.add(dragPos.x, -nutW / 2) },
          {
            translateY: Animated.add(
              Animated.add(dragPos.y, -nutH / 2),
              Animated.multiply(dragSpread, -(count - 1 - i) * nutH),
            ),
          },
          { rotate: dragTilt.interpolate({ inputRange: [-16, 16], outputRange: ['-16deg', '16deg'] }) },
          { scale: dragScale },
        ],
        shadowColor: '#7A5A2E', shadowOpacity: 0.4, shadowRadius: 10,
        shadowOffset: { width: 0, height: 12 }, elevation: 12,
      }}>
        <NutPiece color={g.color} w={nutW} h={nutH} top />
      </Animated.View>
    ));
  };

  return (
    <View style={wrap}>
      {/* No frame, no stats row (render 15): full-bleed workshop —
          pegboard/shelves scenery above, each row of tall pegs
          standing on its own shelf plank, bench below. Stats, the
          message and Restart are quiet overlays in the scenery band. */}
      <LinearGradient
        colors={['rgba(158,228,198,0.98)', 'rgba(196,242,220,0.96)', 'rgba(255,243,220,0.98)', 'rgba(255,231,190,0.99)']}
        locations={[0, 0.4, 0.7, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }}
        style={{ width: boardW, paddingHorizontal: 6, overflow: 'hidden' }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          {/* workshop scenery sprite: pegboard, wrenches, plant
              shelves, boxes, blueprint — tall, behind/above the top
              row so the room reads with depth, not a flat grid */}
          <Image
            source={WORKSHOP_SPRITE}
            resizeMode="stretch"
            style={{
              position: 'absolute', left: 0, right: 0, top: 0,
              width: boardW, height: Math.min(boardH * 0.6, 440), opacity: 0.97,
            }}
          />
          {/* window light falling across the bench */}
          <LinearGradient
            colors={['rgba(255,255,255,0.35)', 'rgba(255,255,255,0)', 'rgba(146,110,64,0.10)']}
            locations={[0, 0.45, 1]}
            start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
          {/* shelf planks under each row: thick wood front face,
              lit top edge, grain lines, brackets, drop shadow */}
          {[topBand + bayH - 5, topBand + bayH * 2 + shelfGap - 5].map((top, i) => (
            <View key={'plank' + i} style={{ position: 'absolute', left: -6, right: -6, top }}>
              <LinearGradient
                colors={['#F6D29A', '#E3AC62', '#B97E3C', '#96652A']}
                locations={[0, 0.28, 0.72, 1]}
                start={{ x: 0, y: 0 }} end={{ x: 0.15, y: 1 }}
                style={{
                  height: 17,
                  borderTopWidth: 2, borderTopColor: 'rgba(255,248,225,0.95)',
                  borderBottomWidth: 3, borderBottomColor: 'rgba(102,68,24,0.65)',
                  shadowColor: '#7A5A2E', shadowOpacity: 0.4, shadowRadius: 6,
                  shadowOffset: { width: 0, height: 5 }, elevation: 6,
                  overflow: 'hidden',
                }}
              >
                {[5, 10].map((gy) => (
                  <View key={gy} style={{
                    position: 'absolute', left: 0, right: 0, top: gy, height: 1.2,
                    backgroundColor: 'rgba(122,82,30,0.28)',
                  }} />
                ))}
                <View style={{
                  position: 'absolute', left: '6%', right: '6%', top: 1, height: 4,
                  borderRadius: 999, backgroundColor: 'rgba(255,252,235,0.75)',
                }} />
              </LinearGradient>
              {i === 0 && (['10%', '47%', '84%'] as const).map((left) => (
                <View key={left} style={{
                  position: 'absolute', left, top: 17, width: 10, height: 9,
                  backgroundColor: 'rgba(122,82,30,0.55)', borderBottomLeftRadius: 3, borderBottomRightRadius: 3,
                }} />
              ))}
            </View>
          ))}
        </View>
        <View
          ref={boardRef} collapsable={false}
          onLayout={() => boardRef.current?.measureInWindow((x, y) => { boardPageRef.current = { x, y }; })}
          style={{ height: boardH }}
        >
          <View style={{ paddingTop: topBand, gap: shelfGap }}>
            {rows.map((row, r) => (
              <View key={r} style={{ flexDirection: 'row', justifyContent: 'center', gap: rowGap }}>
                {row.map((peg, j) => renderPeg(peg, r * perRow + j))}
              </View>
            ))}
          </View>
          {renderFlight()}
          {renderDrag()}
        </View>
        {/* quiet overlays in the scenery band (were the stats row,
            message slot and Restart link below the board) */}
        <Pressable
          accessibilityRole="button" accessibilityLabel="Restart"
          onPress={() => {
            buzz(); restart();
            const placement = interstitialPlacementForLabel('Restart');
            if (placement) void showInterstitialAdAsync(placement);
          }}
          hitSlop={6}
          style={{
            position: 'absolute', top: 8, left: 12, zIndex: 30,
            paddingVertical: 4, paddingHorizontal: 11, borderRadius: 999,
            backgroundColor: 'rgba(255,255,255,0.82)',
            borderWidth: 1.2, borderColor: 'rgba(18,165,150,0.4)',
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 11.5, color: '#0B7C86' }}>Restart</Text>
        </Pressable>
        <View pointerEvents="none" style={{
          position: 'absolute', top: 8, right: 12, zIndex: 30,
          paddingVertical: 4, paddingHorizontal: 11, borderRadius: 999,
          backgroundColor: 'rgba(255,255,255,0.82)',
          borderWidth: 1.2, borderColor: 'rgba(18,165,150,0.4)',
        }}>
          <Text style={{ fontFamily: FONT, fontSize: 11.5, color: '#0B4A57' }}>
            {`Moves ${moves} · Sorted ${sortedCount}/${colors}`}
          </Text>
        </View>
        <View pointerEvents="none" style={{
          position: 'absolute', top: 40, left: 16, right: 16, zIndex: 30, alignItems: 'center',
        }}>
          {won ? <Banner text={`Sorted in ${moves} moves!`} /> : msg ? (
            <View style={{
              paddingVertical: 4, paddingHorizontal: 13, borderRadius: 999,
              backgroundColor: 'rgba(255,251,240,0.88)',
              borderWidth: 1.2, borderColor: 'rgba(217,154,6,0.4)',
            }}>
              <Text numberOfLines={2} style={{ fontFamily: FONT, fontSize: 12.5, color: C.cream, textAlign: 'center' }}>{msg}</Text>
            </View>
          ) : null}
        </View>
      </LinearGradient>
      {/* render-15 bottom pills */}
      <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch', paddingHorizontal: 2 }}>
        <BoltPill label="Hint" adLabel="Hint" icon="hint" tone="white" onPress={hint} />
        <BoltPill label="Undo" adLabel="Undo" icon="undo" tone="white" disabled={!history.length} onPress={undo} />
        <BoltPill
          label={won ? 'Next Level' : 'Next'}
          adLabel={won ? 'Next Level' : 'New puzzle'}
          icon="next" tone="teal"
          onPress={won ? nextLevel : () => newPuzzle(tier)}
        />
      </View>
      {splash}
    </View>
  );
}

/* ================================================================== */
/* 2. PET QUEENS — one pet per row / column / colour, never touching   */
/* ================================================================== */

/** Pastel region palettes (render 16): [light, base, deep] — all three
 * stops stay soft lavender/peach/pink/mint/sky/yellow so no cell reads
 * as a saturated orange/pink block; the gradient only adds gloss. */
const REGION_COLORS: [string, string, string][] = [
  ['#E9E0FC', '#D8C6F7', '#C9AEF0'], // lavender (cat)
  ['#FDEBD7', '#FBD9B8', '#F7C79B'], // peach (dog)
  ['#E2F7E8', '#C4EED2', '#A5E2B8'], // mint (bunny)
  ['#E1F2FD', '#C2E2FA', '#A3D2F5'], // sky (panda)
  ['#FDE3EE', '#FBC6DA', '#F7A8C4'], // pink (owl)
  ['#FEF6D8', '#FBEBA9', '#F7DC7E'], // yellow
  ['#DFF7F1', '#BEEDE3', '#9ADFD2'], // teal
  ['#FFE9E0', '#FFD2C2', '#FFBBA3'], // coral
  ['#F2FAD9', '#E2F2B8', '#CFE896'], // lime
  ['#FAF0DD', '#F0DFC0', '#E4CCA3'], // tan
];
/**
 * Level scaling (tier 0..9, +1 tier every 3 levels): board grows
 * 5x5 -> 6x6 -> 7x7 -> 8x8 -> 9x9 -> 10x10, stepping up at tiers
 * 1, 3, 5, 7 and 9 (levels 4, 10, 16, 22 and 28).
 */
const QUEENS_SIZES = [5, 6, 6, 7, 7, 8, 8, 9, 9, 10];
const queensSizeForTier = (tier: number) => QUEENS_SIZES[clamp(tier, 0, QUEENS_SIZES.length - 1)];

type QueensPuzzle = { n: number; regions: number[]; solution: number[] }; // solution[row] = col

/** Random placement: one per row/col, neighbouring rows never adjacent. */
function genQueensSolution(n: number): number[] | null {
  const cols: number[] = [];
  const used = new Set<number>();
  const bt = (row: number): boolean => {
    if (row === n) return true;
    for (const c of shuffled(Array.from({ length: n }, (_, i) => i))) {
      if (used.has(c)) continue;
      if (row > 0 && Math.abs(c - cols[row - 1]) <= 1) continue;
      cols.push(c); used.add(c);
      if (bt(row + 1)) return true;
      cols.pop(); used.delete(c);
    }
    return false;
  };
  return bt(0) ? [...cols] : null;
}

/**
 * Grow one connected colour region around each solution pet by random
 * flood-fill, so the generated solution is always valid. Region ids are
 * the seed's row, shuffled afterwards so colours give nothing away.
 */
function growRegions(n: number, solution: number[]): number[] {
  const regions = new Array<number>(n * n).fill(-1);
  const frontier: { cell: number; region: number }[] = [];
  const pushNeighbours = (cell: number, region: number) => {
    const r = Math.floor(cell / n); const c = cell % n;
    const nb = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
    for (const [rr, cc] of nb) {
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      if (regions[rr * n + cc] === -1) frontier.push({ cell: rr * n + cc, region });
    }
  };
  solution.forEach((c, r) => { regions[r * n + c] = r; });
  solution.forEach((c, r) => pushNeighbours(r * n + c, r));
  let assigned = n;
  while (assigned < n * n && frontier.length) {
    const i = rnd(frontier.length);
    const { cell, region } = frontier.splice(i, 1)[0];
    if (regions[cell] !== -1) continue;
    regions[cell] = region; assigned++;
    pushNeighbours(cell, region);
  }
  const perm = shuffled(Array.from({ length: n }, (_, i) => i));
  return regions.map((r) => perm[r]);
}

/**
 * Count solutions up to `limit` (exact below the limit). Bitmask
 * backtracking: used columns / regions are bit sets, and the previous
 * row's column masks out itself and its neighbours (no touching).
 * Fast enough to run thousands of times inside the annealer below,
 * even at 10x10.
 */
function countQueensSolutions(n: number, regions: number[], limit: number): number {
  const full = (1 << n) - 1;
  let count = 0;
  const bt = (row: number, usedCol: number, usedReg: number, prev: number) => {
    if (count >= limit) return;
    if (row === n) { count++; return; }
    let avail = full & ~usedCol;
    if (prev >= 0) avail &= ~((1 << prev) | ((1 << (prev - 1)) & full) | (1 << (prev + 1)));
    avail &= full;
    while (avail) {
      const bit = avail & -avail;
      avail ^= bit;
      const c = 31 - Math.clz32(bit);
      const regBit = 1 << regions[row * n + c];
      if (usedReg & regBit) continue;
      bt(row + 1, usedCol | bit, usedReg | regBit, c);
      if (count >= limit) return;
    }
  };
  bt(0, 0, 0, -1);
  return count;
}

const queensNeighbours = (n: number, cell: number): number[] => {
  const r = Math.floor(cell / n); const c = cell % n;
  const out: number[] = [];
  if (r > 0) out.push(cell - n);
  if (r < n - 1) out.push(cell + n);
  if (c > 0) out.push(cell - 1);
  if (c < n - 1) out.push(cell + 1);
  return out;
};

/** Would removing `cell` leave its region non-empty and connected? */
function queensDonorStaysConnected(n: number, regions: number[], cell: number): boolean {
  const g = regions[cell];
  let total = 0; let start = -1;
  regions.forEach((v, i) => { if (v === g && i !== cell) { total++; if (start < 0) start = i; } });
  if (!total) return false;
  const seen = new Set<number>([start]);
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop() as number;
    for (const j of queensNeighbours(n, cur)) {
      if (j !== cell && regions[j] === g && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
  }
  return seen.size === total;
}

/**
 * Simulated annealing on region borders to drive the solution count
 * to 1. A move recolours one border cell (never a solution cell) into
 * an adjacent region, only when the donor region stays connected — so
 * regions stay connected and the intended solution stays valid
 * throughout. Plain rejection sampling cannot do this at 9x9/10x10
 * (unique boards are ~1 in tens of thousands there); annealing from a
 * flood-grown board reaches a unique solution in most attempts.
 * Returns the best board seen and its (capped) solution count.
 */
function annealQueens(
  n: number, regions: number[], solution: number[], iters: number, deadline: number,
): { regions: number[]; count: number } {
  const CAP = 48;
  const solCells = new Set(solution.map((c, r) => r * n + c));
  let cur = countQueensSolutions(n, regions, CAP);
  let best = cur;
  let bestRegions = [...regions];
  for (let i = 0; i < iters && cur > 1; i++) {
    if (i % 256 === 255 && Date.now() > deadline) break;
    const cell = rnd(n * n);
    if (solCells.has(cell)) continue;
    const neigh = [...new Set(queensNeighbours(n, cell).map((j) => regions[j]))]
      .filter((g) => g !== regions[cell]);
    if (!neigh.length) continue;
    const g = neigh[rnd(neigh.length)];
    if (!queensDonorStaysConnected(n, regions, cell)) continue;
    const old = regions[cell];
    regions[cell] = g;
    const cnt = countQueensSolutions(n, regions, CAP);
    const temp = 2.5 * (1 - i / iters) + 0.05;
    if (cnt <= cur || Math.random() < Math.exp(-(cnt - cur) / temp)) {
      cur = cnt;
      if (cnt < best) { best = cnt; bestRegions = [...regions]; }
    } else {
      regions[cell] = old;
    }
  }
  return { regions: bestRegions, count: best };
}

/**
 * Generate a uniquely-solvable puzzle at any size 5x5..10x10: flood-grow
 * regions around a valid placement, then anneal borders until exactly
 * one solution remains, retrying fresh boards within a time budget
 * that grows with board size (bounded jank on any phone; small boards
 * finish in a few ms). The fallback is the fewest-solutions board seen
 * — still solvable via the intended placement — and is only reached if
 * the whole budget expires without a unique board.
 */
function genQueensPuzzle(n: number): QueensPuzzle {
  const budget = n >= 10 ? 1200 : n === 9 ? 700 : n === 8 ? 450 : n === 7 ? 350 : 250;
  const iters = n >= 10 ? 2800 : n === 9 ? 2400 : n === 8 ? 2000 : 1400;
  const deadline = Date.now() + budget;
  let fallback: QueensPuzzle | null = null;
  let fallbackCount = Infinity;
  for (;;) {
    const solution = genQueensSolution(n);
    if (solution) {
      const grown = growRegions(n, solution);
      const { regions, count } = annealQueens(n, grown, solution, iters, deadline);
      if (count === 1) return { n, regions, solution };
      if (count < fallbackCount) { fallbackCount = count; fallback = { n, regions, solution }; }
    }
    if (Date.now() > deadline) break;
  }
  // genQueensSolution essentially never fails for n>=5; guard anyway.
  return fallback ?? { n, regions: Array.from({ length: n * n }, (_, i) => Math.floor(i / n)), solution: Array.from({ length: n }, (_, i) => i) };
}

/** Cells holding a pet that breaks a rule (row/col/region/touching). */
function queensConflicts(n: number, regions: number[], cells: number[]): Set<number> {
  const pets: number[] = [];
  cells.forEach((v, i) => { if (v === 2) pets.push(i); });
  const bad = new Set<number>();
  for (let a = 0; a < pets.length; a++) {
    for (let b = a + 1; b < pets.length; b++) {
      const ra = Math.floor(pets[a] / n); const ca = pets[a] % n;
      const rb = Math.floor(pets[b] / n); const cb = pets[b] % n;
      if (ra === rb || ca === cb || regions[pets[a]] === regions[pets[b]]
        || (Math.abs(ra - rb) <= 1 && Math.abs(ca - cb) <= 1)) {
        bad.add(pets[a]); bad.add(pets[b]);
      }
    }
  }
  return bad;
}

/** Cute crowned pet sprites (PIL, assets/sprites/newgames):
 *  cat / dog / bunny / panda / owl / fox, index-aligned with
 *  the region palette order, so a region's queen is
 *  always the same species. Crown + heart gem baked in. */
const PET_SPRITES = [
  require('../../assets/sprites/gen-arcade/pet-cat.png'),
  require('../../assets/sprites/gen-arcade/pet-dog.png'),
  require('../../assets/sprites/gen-arcade/pet-bunny.png'),
  require('../../assets/sprites/gen-arcade/pet-panda.png'),
  require('../../assets/sprites/gen-arcade/pet-owl.png'),
  require('../../assets/sprites/gen-arcade/pet-fox.png'),
];

function PetFace({ size, tinted, variant = 0 }: { size: number; tinted?: boolean; variant?: number }) {
  const S = size; const H = S * 1.22;
  return (
    <View style={{ width: S, height: H }}>
      <Image
        source={PET_SPRITES[variant % PET_SPRITES.length]}
        resizeMode="contain"
        style={{ width: S, height: H }}
      />
      {tinted && (
        <>
          <View pointerEvents="none" style={{
            position: 'absolute', left: S * 0.08, right: S * 0.08, top: H * 0.06, bottom: 0,
            borderRadius: 999, backgroundColor: 'rgba(255,70,60,0.16)',
          }} />
          {[-1, 1].map((side) => (
            <View key={side} pointerEvents="none" style={{
              position: 'absolute', top: H * 0.315,
              left: S * 0.5 + side * S * 0.165 - S * 0.085,
              width: S * 0.17, height: Math.max(2.2, S * 0.045), borderRadius: 999,
              backgroundColor: '#B3261E',
              transform: [{ rotate: side < 0 ? '24deg' : '-24deg' }],
            }} />
          ))}
        </>
      )}
      <Sparkle size={S * 0.15} style={{ position: 'absolute', right: S * 0.05, top: H * 0.03 }} />
    </View>
  );
}

/**
 * Hint tokens, same pattern as Sudoku/Matching Numbers: 3 free hints
 * per puzzle, then each hint spends 1 token from the shared balance
 * (earned in the hub via the rewarded-ad claim). Stored as a plain
 * number; tolerate a JSON-encoded one.
 */
const HINT_TOKENS_KEY = 'ac-hint-tokens';
const QUEENS_FREE_HINTS = 3;
async function loadHintTokens(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(HINT_TOKENS_KEY);
    if (raw == null) return 0;
    let v: unknown = raw;
    try { v = JSON.parse(raw); } catch { /* plain number string */ }
    const num = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
  } catch { return 0; }
}

/* ---- Pet Queens mark animations (native driver, transform/opacity) ----
 * Marks used to pop in/out instantly and the conflict ring appeared
 * with no motion. Now: pets drop in with a spring settle, X notes pop
 * with a twist, a pet that starts clashing shakes once and its ring
 * pulses while the clash lasts, removed pets shrink/fade out as a
 * ghost, and on a win the queens bounce in a row stagger. */

function QueensXMark({ cell }: { cell: number }) {
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, speed: 26, bounciness: 9, useNativeDriver: true }).start();
  }, [enter]);
  return (
    <Animated.View style={{
      width: cell * 0.80, height: cell * 0.80, borderRadius: 999,
      alignItems: 'center', justifyContent: 'center',
      shadowOffset: { width: 0, height: 2 }, elevation: 2,
      opacity: enter.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
      transform: [
        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) },
        { rotate: enter.interpolate({ inputRange: [0, 1], outputRange: ['-28deg', '0deg'] }) },
      ],
    }}>
      {[45, -45].map((deg) => (
        <View key={deg} style={{
          position: 'absolute', width: cell * 0.62, height: Math.max(5.5, cell * 0.155),
          borderRadius: 999, backgroundColor: 'rgba(105,85,140,0.52)',
          borderBottomWidth: 1.6, borderBottomColor: 'rgba(255,255,255,0.55)',
          borderTopWidth: 1.2, borderTopColor: 'rgba(255,255,255,0.65)',
          transform: [{ rotate: `${deg}deg` }],
        }} />
      ))}
      <View style={{ width: cell * 0.09, height: cell * 0.09, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.75)' }} />
    </Animated.View>
  );
}

function QueensPetMark({ cell, reg, bad, hinted, won, row }: {
  cell: number; reg: number; bad: boolean; hinted: boolean; won: boolean; row: number;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const bounce = useRef(new Animated.Value(0)).current;
  const wasBad = useRef(false);

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, speed: 20, bounciness: 8, useNativeDriver: true }).start();
  }, [enter]);

  // Shake once when a clash starts (including placing into a clash);
  // the ring then pulses for as long as the clash lasts.
  useEffect(() => {
    if (bad && !wasBad.current) {
      shake.setValue(0);
      Animated.sequence([
        Animated.delay(90),
        Animated.timing(shake, { toValue: -1, duration: 42, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 1, duration: 62, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -0.55, duration: 52, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 58, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]).start();
    }
    wasBad.current = bad;
    if (!bad) { pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 460, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 460, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bad, pulse, shake]);

  useEffect(() => {
    if (!won) { bounce.setValue(0); return; }
    const anim = Animated.sequence([
      Animated.delay(row * 70),
      Animated.timing(bounce, { toValue: 1, duration: 190, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(bounce, { toValue: 0, duration: 260, easing: Easing.bounce, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [won, row, bounce]);

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.09] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });
  return (
    <Animated.View style={{
      width: cell * 1.52, height: cell * 1.86, marginTop: -cell * 0.52, zIndex: 6,
      opacity: enter.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-cell * 0.07, cell * 0.07] }) },
        {
          translateY: Animated.add(
            enter.interpolate({ inputRange: [0, 1], outputRange: [-cell * 0.38, 0] }),
            bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -cell * 0.2] }),
          ),
        },
        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) },
      ],
    }}>
      {(bad || hinted) && (
        <Animated.View style={{
          position: 'absolute', left: -2, right: -2, top: -2, bottom: -2, borderRadius: 999,
          borderWidth: 3, borderColor: bad ? '#E5484D' : '#D99A06',
          backgroundColor: bad ? 'rgba(255,80,70,0.16)' : 'rgba(255,201,60,0.22)',
          shadowColor: bad ? '#E5484D' : '#D99A06', shadowOpacity: 0.7, shadowRadius: 7,
          shadowOffset: { width: 0, height: 0 }, elevation: 5,
          opacity: bad ? ringOpacity : 1,
          transform: [{ scale: bad ? ringScale : 1 }],
        }} />
      )}
      <PetFace size={cell * 1.52} tinted={bad} variant={reg} />
      {bad && (
        <Animated.View style={{
          position: 'absolute', right: -1, top: -1, width: Math.max(13, cell * 0.3), height: Math.max(13, cell * 0.3),
          borderRadius: 999, backgroundColor: C.red, borderWidth: 1.6, borderColor: '#FFFFFF',
          alignItems: 'center', justifyContent: 'center',
          transform: [{ scale: ringScale }],
        }}>
          <Text style={{ fontFamily: FONT, fontSize: Math.max(9, cell * 0.2), color: '#FFFFFF' }}>!</Text>
        </Animated.View>
      )}
      {hinted && !bad && (
        <Sparkle size={cell * 0.3} style={{ position: 'absolute', left: -2, top: -2 }} />
      )}
      {won && <Sparkle size={cell * 0.34} color="#FFC93C" style={{ position: 'absolute', right: 0, bottom: cell * 0.08 }} />}
    </Animated.View>
  );
}

/** A just-removed pet shrinking/fading out over its cell. */
function QueensGhost({ cell, reg, onDone }: { cell: number; reg: number; onDone: () => void }) {
  const exit = useRef(new Animated.Value(0)).current;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const anim = Animated.timing(exit, {
      toValue: 1, duration: 210, easing: Easing.in(Easing.quad), useNativeDriver: true,
    });
    anim.start(({ finished }) => { if (finished) doneRef.current(); });
    return () => anim.stop();
  }, [exit]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', left: -cell * 0.26, top: -cell * 0.48,
      width: cell * 1.52, height: cell * 1.86, zIndex: 6,
      opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [0.95, 0] }),
      transform: [
        { translateY: exit.interpolate({ inputRange: [0, 1], outputRange: [0, cell * 0.16] }) },
        { scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) },
      ],
    }}>
      <PetFace size={cell * 1.52} variant={reg} />
    </Animated.View>
  );
}

export function PetQueensGame() {
  const [PROOF] = useState(isProofSeed);
  const { tier, award, advance } = useLevel('petqueens');
  const { celebrate, splash } = useMotivation();
  const avail = useAvail(290); // compact one-row controls; LevelBar gone (shell pills)

  // Proof seed: render-16 board — 6x6, cat/dog/bunny/panda/owl/fox
  // placed on their solution cells, X notes everywhere else (real
  // cell state: tap to cycle, Undo/Check/Hint all still work).
  const [puzzle, setPuzzle] = useState<QueensPuzzle>(() => (PROOF ? {
    n: 6,
    solution: [1, 4, 0, 3, 5, 2],
    regions: [
      0, 0, 0, 1, 1, 1,
      0, 0, 1, 1, 1, 4,
      2, 2, 3, 3, 1, 4,
      2, 2, 3, 3, 4, 4,
      5, 5, 5, 3, 4, 4,
      5, 5, 5, 5, 4, 4,
    ],
  } : genQueensPuzzle(queensSizeForTier(tier))));
  const [puzzleTier, setPuzzleTier] = useState(PROOF ? 1 : tier);
  const [cells, setCells] = useState<number[]>(() => (PROOF
    ? puzzle.solution.reduce<number[]>((acc, c, r) => { acc[r * puzzle.n + c] = 2; return acc; },
        new Array(puzzle.n * puzzle.n).fill(1))
    : new Array(puzzle.n * puzzle.n).fill(0)));
  const [hinted, setHinted] = useState<Set<number>>(new Set());
  const [hintsUsed, setHintsUsed] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [won, setWon] = useState(PROOF); // proof board is solved: render-16 Hint/Undo/Next, no Check/Clear
  const [msg, setMsg] = useState('Tap a square: X note, then pet, then clear.');
  const winAwarded = useRef(PROOF); // proof: never award
  const advancingRef = useRef(false);
  const touched = useRef(false);
  const [hintTokens, setHintTokens] = useState(0);
  const [ghosts, setGhosts] = useState<{ cell: number; key: number }[]>([]);
  // Undo snapshots (cells + hint markers) for the render's Undo pill.
  const [history, setHistory] = useState<{ cells: number[]; hinted: number[] }[]>([]);
  const ghostKey = useRef(0);
  const hintBusyRef = useRef(false);
  const boardFrameRef = useRef<View>(null);
  const boardOriginRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (PROOF) return; // proof: no load may overwrite the staged board/tokens
    let alive = true;
    loadHintTokens().then((v) => { if (alive) setHintTokens(v); });
    return () => { alive = false; };
  }, [PROOF]);

  const n = puzzle.n;
  const petCount = cells.filter((v) => v === 2).length;
  useEffect(() => { setTension(petCount===n-1 ? 0.75 : 0); return () => setTension(0); }, [petCount, n]);
  const conflicts = useMemo(() => queensConflicts(n, puzzle.regions, cells), [n, puzzle, cells]);
  const hintsLeft = Math.max(0, QUEENS_FREE_HINTS - hintsUsed);

  const newPuzzle = useCallback((t: number) => {
    const p = genQueensPuzzle(queensSizeForTier(t));
    setPuzzle(p); setPuzzleTier(t);
    setCells(new Array(p.n * p.n).fill(0));
    setGhosts([]); setHistory([]);
    setHinted(new Set()); setHintsUsed(0); setMistakes(0); setWon(false);
    setMsg('Tap a square: X note, then pet, then clear.');
    winAwarded.current = false; touched.current = false; advancingRef.current = false;
  }, []);

  /** Solved -> Next Level: advance the persistent level, then deal a
   *  fresh puzzle at the new level's tier (bigger board over time).
   *  The win award may already have levelled up; advance() then tops up
   *  to exactly one level total instead of adding a second. */
  const nextLevel = useCallback(async () => {
    if (PROOF || advancingRef.current) return; // proof: never advance saved level
    advancingRef.current = true;
    playGameSound('petqueens', 'flip');
    const level = await advance();
    newPuzzle(tierForLevel(level));
  }, [advance, newPuzzle, PROOF]);

  useEffect(() => {
    if (!PROOF && tier !== puzzleTier && !touched.current && !won) newPuzzle(tier);
  }, [tier, puzzleTier, won, newPuzzle, PROOF]);

  const checkWin = useCallback((nextCells: number[], viaCheck: boolean) => {
    const pets = nextCells.filter((v) => v === 2).length;
    const bad = queensConflicts(n, puzzle.regions, nextCells);
    if (pets === n && bad.size === 0) {
      setWon(true);
      playGameSound('petqueens', 'win');
      celebrate('Purrfect!');
      if (!winAwarded.current) {
        winAwarded.current = true;
        if (!PROOF) award(Math.max(12, n * 9 - hintsUsed * 6 - mistakes * 2));
      }
      setMsg('Every pet has her own row, column and colour!');
      return true;
    }
    if (viaCheck) {
      setMistakes((m) => m + 1);
      playGameSound('petqueens', 'error');
      setMsg(bad.size > 0
        ? 'The ringed pets are clashing — same row, column, colour, or touching.'
        : `${pets}/${n} pets placed. ${n - pets} still hiding!`);
    }
    return false;
  }, [n, puzzle, award, hintsUsed, mistakes, PROOF]);

  /** Tiny positioned burst at a cell. Fired before the success sound so
   *  the central generic sparkle is throttled away (no duplicate); a
   *  conflicting queen gets smoke instead — there is no error sound on
   *  placement, only 'success', so this also stops a clash sparkling. */
  const petFx = (i: number, kind: 'sparkle' | 'smoke') => {
    const r = Math.floor(i / n); const c = i % n;
    const approx = Math.min(avail.w, avail.h) - 8;
    const o = boardOriginRef.current;
    const left = o.x ? o.x : (avail.width - approx) / 2;
    const top = o.y ? o.y : avail.height * 0.44 - approx / 2;
    const palette = REGION_COLORS[puzzle.regions[i] % REGION_COLORS.length];
    burst(kind, {
      x: clamp((left + ((c + 0.5) / n) * approx) / avail.width, 0.05, 0.95),
      y: clamp((top + ((r + 0.5) / n) * approx) / avail.height, 0.05, 0.95),
      colors: kind === 'sparkle' ? [palette[1], palette[0], '#FFF9E6'] : undefined,
      count: 10, power: 0.5,
    });
  };

  const snapshot = () =>
    setHistory((h) => [...h.slice(-99), { cells: [...cells], hinted: [...hinted] }]);
  const undo = () => {
    if (hintBusyRef.current || !history.length) return;
    const prev = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setCells(prev.cells);
    setHinted(new Set(prev.hinted));
    setWon(false);
    touched.current = true;
    playGameSound('petqueens', 'tap');
    setMsg('Undone. Fresh eyes!');
  };

  const tapCell = (i: number) => {
    if (won || hintBusyRef.current) return; // hint is placing a pet; don't race it
    touched.current = true;
    snapshot();
    const next = [...cells];
    next[i] = (next[i] + 1) % 3; // empty -> X -> pet -> empty
    if (cells[i] === 2 && next[i] === 0) {
      const key = ++ghostKey.current;
      setGhosts((g) => [...g.filter((x) => x.cell !== i), { cell: i, key }]);
    }
    setCells(next);
    if (next[i] === 2) {
      const bad = queensConflicts(n, puzzle.regions, next);
      const winning = next.filter((v) => v === 2).length === n && bad.size === 0;
      // Winning placement is covered by the central win confetti.
      if (!winning) petFx(i, bad.has(i) ? 'smoke' : 'sparkle');
      playGameSound('petqueens', 'success');
      checkWin(next, false);
    } else {
      playGameSound('petqueens', 'tap');
    }
  };

  const hint = async () => {
    if (won || hintBusyRef.current) return;
    // Candidates first: spending a token and THEN discovering every
    // solution pet is already placed (extra wrong pets on board) used
    // to eat the token for no hint.
    const rowsWithPet = new Set<number>();
    cells.forEach((v, i) => { if (v === 2) rowsWithPet.add(Math.floor(i / n)); });
    const candidates = puzzle.solution
      .map((c, r) => r * n + c)
      .filter((i) => cells[i] !== 2)
      .sort((a, b) => Number(rowsWithPet.has(Math.floor(a / n))) - Number(rowsWithPet.has(Math.floor(b / n))));
    if (!candidates.length) { setMsg('All the right pets are already placed!'); return; }
    // Busy for the whole hint (free ones too): a fast double-tap used
    // to place two hints for one count, and taps during the async
    // token read were overwritten by the stale board copy.
    hintBusyRef.current = true;
    try {
      if (hintsLeft <= 0) {
        // Free hints exhausted: spend 1 hint token (fresh read, so a hub
        // rewarded-ad claim is honoured), else point at the hub.
        const tokens = PROOF ? 0 : await loadHintTokens(); // proof: no load/save
        setHintTokens(tokens);
        if (tokens <= 0) {
          playGameSound('petqueens', 'error');
          setMsg('No free hints left — get hint tokens in the hub.');
          return;
        }
        if (!PROOF) await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
        setHintTokens(tokens - 1);
      }
      const cell = pick(candidates.slice(0, Math.max(1, Math.ceil(candidates.length / 2))));
      snapshot();
      const next = [...cells];
      next[cell] = 2;
      setCells(next);
      setHinted(new Set(hinted).add(cell));
      setHintsUsed(hintsUsed + 1);
      touched.current = true;
      if (!(next.filter((v) => v === 2).length === n
        && queensConflicts(n, puzzle.regions, next).size === 0)) petFx(cell, 'sparkle');
      playGameSound('petqueens', 'success');
      setMsg(`A queen belongs in row ${Math.floor(cell / n) + 1}.`);
      checkWin(next, false);
    } finally {
      hintBusyRef.current = false;
    }
  };

  const clear = () => {
    snapshot();
    setGhosts(cells.flatMap((v, i) => (v === 2 ? [{ cell: i, key: ++ghostKey.current }] : [])));
    setCells(new Array(n * n).fill(0));
    setHinted(new Set()); setWon(false);
    setMsg('Board cleared. Fresh eyes!');
  };

  // The board frame has a 2px border inside its width, so cells must
  // fit board - 4 or the last column wraps under the board (clipped).
  // Size the frame to the exact cell grid so no dark strip remains.
  const boardAvail = Math.floor(Math.min(avail.w + 20, avail.h)); // bleed into shell padding: bigger board
  const cell = Math.floor((boardAvail - 20) / n); // room for the thick gold frame
  const board = cell * n + 2;

  return (
    <View style={wrap}>
      <StatBar items={[
        { label: 'PETS', value: `${petCount}/${n}` },
        { label: 'HINTS', value: hintsLeft },
        { label: 'CHECKS', value: mistakes },
      ]} />
      <LinearGradient
        colors={['#FFE9A8', '#F5C542', '#FFF3C4', '#E8B33C']}
        locations={[0, 0.35, 0.75, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{
          width: board + 19, height: board + 19, padding: 7, borderRadius: 26,
          borderWidth: 2.5, borderColor: '#E8B33C', borderBottomColor: '#B97E10',
          shadowColor: '#B97E10', shadowOpacity: 0.3, shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 }, elevation: 9,
        }}
      >
        <View
          ref={boardFrameRef}
          onLayout={() => boardFrameRef.current?.measureInWindow((x, y) => { boardOriginRef.current = { x, y }; })}
          style={{
            width: board, height: board, flexDirection: 'row', flexWrap: 'wrap',
            borderRadius: 19, overflow: 'visible',
          }}
        >
          {/* white gap backdrop; overflow visible so crowns spill over the frame */}
          <View pointerEvents="none" style={{
            position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 19,
            backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#FFFFFF',
          }} />
          {cells.map((v, i) => {
            const r = Math.floor(i / n); const c = i % n;
            const reg = puzzle.regions[i];
            const palette = REGION_COLORS[reg % REGION_COLORS.length];
            const bad = conflicts.has(i);
            return (
              <Pressable
                key={i}
                onPress={() => tapCell(i)}
                style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}
              >
                {/* pastel cushion tile, white gap between tiles (render 16) */}
                <LinearGradient
                  pointerEvents="none"
                  colors={palette}
                  locations={[0, 0.5, 1]}
                  start={{ x: 0.1, y: 0 }} end={{ x: 0.85, y: 1 }}
                  style={{
                    position: 'absolute', left: 1.5, right: 1.5, top: 1.5, bottom: 1.5,
                    borderRadius: Math.max(8, cell * 0.16), overflow: 'hidden',
                    borderWidth: 1.2, borderColor: 'rgba(255,255,255,0.9)',
                    borderBottomWidth: 3, borderBottomColor: 'rgba(122,85,120,0.16)',
                  }}
                >
                  {/* cushion gloss: bright top sheen + soft gloss blob,
                      gentle bottom shade (render 16 cells) */}
                  <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '38%', backgroundColor: 'rgba(255,255,255,0.28)' }} />
                  <View style={{
                    position: 'absolute', left: '7%', top: '4%', width: '54%', height: '24%',
                    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-12deg' }],
                  }} />
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '16%', backgroundColor: 'rgba(122,85,120,0.08)' }} />
                </LinearGradient>

                {v === 1 && <QueensXMark cell={cell} />}
                {v === 2 && (
                  <QueensPetMark
                    cell={cell} reg={reg} bad={bad}
                    hinted={hinted.has(i)} won={won} row={r}
                  />
                )}
                {ghosts.filter((g) => g.cell === i).map((g) => (
                  <QueensGhost
                    key={g.key} cell={cell} reg={reg}
                    onDone={() => setGhosts((all) => all.filter((x) => x.key !== g.key))}
                  />
                ))}
              </Pressable>
            );
          })}
        </View>
      </LinearGradient>
      <View style={msgSlot}>
        {won ? <Banner text="Purrfect — all queens placed!" /> : <Text style={msgText}>{msg}</Text>}
      </View>
      {/* Compact one-row controls (render-16 Hint/Undo/Next plus
          Check/Clear). Labels are unchanged, so ad placements are
          identical. Next deals a fresh puzzle mid-game (the old New)
          and advances the level once won. */}
      <View style={{ flexDirection: 'row', gap: 7, alignSelf: 'stretch', paddingHorizontal: 2 }}>
        <SlimBtn label={hintsLeft > 0 ? `Hint (${hintsLeft})` : `Hint·${hintTokens}`} onPress={hint} />
        <SlimBtn label="Undo" disabled={!history.length} onPress={undo} />
        <SlimBtn label="Next" onPress={won ? nextLevel : () => newPuzzle(tier)} />
        {!won && <SlimBtn gold label="Check" onPress={() => checkWin(cells, true)} />}
        {!won && <SlimBtn label="Clear" onPress={clear} />}
      </View>
      <Text style={hintText}>One pet per row, column & colour — never touching.</Text>
      {splash}
    </View>
  );
}
