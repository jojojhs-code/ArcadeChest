import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2 } from '../theme';
import { Banner, Btn, Pill, Row, playGameSound } from '../ui';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { Icon, Mark, TriMark, type MarkKind } from '../icons';
import { BoardTexture, GlassShine, burst } from '../fx';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

const shadow = {
  shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 8,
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

/** 0->1 with a gentle overshoot, for pop-in scaling. */
const easeOutBack = (t: number) => { const u = clamp(t, 0, 1) - 1; return 1 + 2.2 * u * u * u + 1.2 * u * u; };
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---- shared illustrated-art helpers (visual only) ---- */

/** Soft diagonal sheen laid over a panel/board; parent must clip. */
function Sheen({ opacity = 0.16 }: { opacity?: number }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[`rgba(255,255,255,${opacity})`, 'rgba(255,255,255,0)', 'rgba(0,0,0,0.14)']}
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

const wrap = { alignItems: 'center', alignSelf: 'stretch', position: 'relative', gap: 8, paddingVertical: 4 } as const;
/** Bolt/Pet Queens claim the full game-body height; equal spacers
 *  centre the board between the top pills and the bottom controls
 *  (in flow, pinned) instead of pinning it to the top. */
const wrapCenter = { ...wrap, flex: 1 } as const;
const flexSpacer = { flex: 1 } as const;
const hintText = { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center', paddingHorizontal: 6 } as const;
const msgSlot = { height: 38, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' } as const;
const msgText = { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center' } as const;

/* ================================================================== */
/* 1. BOLT SORT — nuts & bolts colour sort                             */
/* ================================================================== */

const NUT_CAP = 4; // nuts per bolt
/** Faceted enamel-over-metal palette: deep / body / light / rim per colour. */
const NUT_COLORS: { deep: string; dark: string; body: string; light: string; edge: string; mark: MarkKind }[] = [
  { deep: '#8F1D12', dark: '#D63A2A', body: '#FF5A4E', light: '#FF9A8A', edge: '#FFC4B8', mark: 'dot' },
  { deep: '#8A4A00', dark: '#E07B0C', body: '#FF9F2E', light: '#FFC46B', edge: '#FFDFA8', mark: 'tri' },
  { deep: '#8A6D00', dark: '#E0B400', body: '#FFD93C', light: '#FFEC8A', edge: '#FFF3B0', mark: 'star' },
  { deep: '#0B5C33', dark: '#1DA85E', body: '#3DDC84', light: '#8BF0B4', edge: '#BFF7D4', mark: 'square' },
  { deep: '#065E6E', dark: '#0EA5C4', body: '#22D3EE', light: '#7DEAF7', edge: '#BDF3FB', mark: 'diamond' },
  { deep: '#1E3A8A', dark: '#335FE0', body: '#4D7CFE', light: '#93B4FF', edge: '#C4D6FF', mark: 'heart' },
  { deep: '#47168F', dark: '#7A3BE0', body: '#9B5CFF', light: '#C29AFF', edge: '#DEC9FF', mark: 'cross' },
  { deep: '#8F1450', dark: '#E03A8C', body: '#FF5CAA', light: '#FF9CCB', edge: '#FFCFE4', mark: 'moon' },
  { deep: '#3F6212', dark: '#65A30D', body: '#A3E635', light: '#D9F99D', edge: '#ECFCCB', mark: 'sparkle' },
  { deep: '#701A75', dark: '#C026D3', body: '#E879F9', light: '#F5D0FE', edge: '#FAE8FF', mark: 'club' },
  { deep: '#334155', dark: '#64748B', body: '#94A3B8', light: '#CBD5E1', edge: '#E2E8F0', mark: 'spade' },
  { deep: '#5C3317', dark: '#96502A', body: '#C2703D', light: '#E8A87C', edge: '#F5D3B3', mark: 'x' },
];

/**
 * Level scaling (tier 0..9, +1 tier every 3 levels): 4 colours / 6 bolts
 * at tier 0-1, then 5, 6, 7, 8, 9, 10, 11, up to 12 colours / 14 bolts
 * at tier 9 — one colour slower than the old 5-colour start, so the
 * first levels teach the move before the board gets dense. Bolts are
 * always colours + 2 spares, laid out in two rows (max 7 per row),
 * with nut width derived from the row so 14 bolts fit.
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
 * Generate by reverse moves from the solved state. A scramble move is
 * only allowed when its exact inverse is a legal forward move: k top
 * nuts onto a bolt whose top is a different colour (or empty), AND
 * either k is part of the top group (so the source still shows that
 * colour on top for the return trip) or the source is a pure stack
 * that empties completely. The old generator also moved a whole top
 * group off a mixed bolt, leaving a different colour on the source —
 * the inverse was then illegal and ~1-3% of 7-9 colour puzzles were
 * provably unsolvable (BFS solver, audit 2026-12-31). With the
 * restriction, undoing the scramble in reverse always solves it.
 * Scramble until nearly every bolt is mixed and none is complete.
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
          // Only reversible k: part of the group (source top stays this
          // colour) or the whole pure stack (source empties). Moving a
          // whole group off a mixed bolt strands the inverse move.
          for (let k = 1; k <= maxK; k++) {
            if (k < g.count || pegs[from].length === k) options.push({ from, to, k });
          }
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

/** One slim enamel nut: rounded pill body, thin facet seams, small
 *  threaded centre hole carrying the colour mark. Deliberately much
 *  lighter than the old chunky hex block. */
function NutPiece({ color, w, h }: { color: number; w: number; h: number }) {
  const def = NUT_COLORS[color];
  const bodyH = Math.max(14, h - 5);
  const hole = clamp(bodyH * 0.58, 11, 20);
  return (
    <View style={{ width: w, height: bodyH }}>
      <LinearGradient
        colors={[def.dark, def.light, def.body, def.body, def.dark]}
        locations={[0, 0.28, 0.52, 0.8, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.4 }}
        style={{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
          borderRadius: bodyH / 2, overflow: 'hidden',
          borderWidth: 1.2, borderColor: def.deep,
          borderTopColor: def.edge, borderBottomColor: def.deep,
        }}
      >
        <View style={{ position: 'absolute', left: '22%', top: 0, bottom: 0, width: 1.2, backgroundColor: 'rgba(0,0,0,0.16)' }} />
        <View style={{ position: 'absolute', right: '22%', top: 0, bottom: 0, width: 1.2, backgroundColor: 'rgba(0,0,0,0.18)' }} />
        <View style={{
          position: 'absolute', left: '12%', top: 1.5, width: '36%', height: '32%',
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-6deg' }],
        }} />
        <LinearGradient
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.26)']}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' }}
        />
      </LinearGradient>
      <View style={{
        position: 'absolute', left: w / 2 - hole / 2, top: bodyH / 2 - hole / 2,
        width: hole, height: hole, borderRadius: 999,
        backgroundColor: def.deep, borderWidth: 1.2, borderColor: 'rgba(0,0,0,0.4)',
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      }}>
        <View style={{
          position: 'absolute', left: '10%', top: '5%', width: '48%', height: '32%',
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)',
        }} />
        <Mark kind={def.mark} size={Math.max(6, hole * 0.54)} color="#FFF9E6" bg={def.deep} />
      </View>
    </View>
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
  const { tier, award, advance } = useLevel('boltsort');
  const { noteSolve, celebrate, splash } = useMotivation();
  const avail = useAvail(252); // shell header only; panel budget below claims the rest

  const [puzzleTier, setPuzzleTier] = useState(tier);
  const colors = boltColorsForTier(puzzleTier);
  const [initial, setInitial] = useState<number[][]>(() => genBoltPuzzle(boltColorsForTier(tier)));
  const [pegs, setPegs] = useState<number[][]>(initial);
  const [sel, setSel] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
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
  const dragSpread = useRef(new Animated.Value(0.86)).current; // stack spacing, ->1 on glide-back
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
    if (tier !== puzzleTier && moves === 0 && history.length === 0 && !won) newPuzzle(tier);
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
    if (advancingRef.current || flightRef.current) return;
    advancingRef.current = true;
    playGameSound('boltsort', 'flip');
    const level = await advance();
    newPuzzle(Math.min(9, Math.floor((level - 1) / 3)));
  }, [advance, newPuzzle]);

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
  // Calm plain panel (release teal/gold): one flat panel covers the
  // play area — no board texture/glass shine/per-bolt boxes competing
  // with the nuts. Restart + Moves/Sorted + message sit in flow at
  // the panel top, bolts get real side padding and even spacing, and
  // leftover height is spread into row spacing + panel padding (then
  // equal flex spacers centre the panel) so dense boards balance
  // top-to-bottom instead of huddling over an empty bottom half.
  const perRow = Math.ceil(pegs.length / 2);
  const rows = [pegs.slice(0, perRow), pegs.slice(perRow)];
  const panelW = Math.min(avail.width - 24, 496); // shell pads 12 each side
  const sidePad = perRow <= 4 ? 16 : perRow === 5 ? 12 : perRow === 6 ? 10 : 8;
  const rowGap = perRow <= 4 ? 14 : perRow === 5 ? 10 : perRow === 6 ? 7 : 5;
  const innerW = panelW - sidePad * 2;
  const bayW = Math.floor((innerW - (perRow - 1) * rowGap) / perRow);
  const headroom = 20; // lift-off room above a full stack
  const baseZone = 25; // count-label pill under the stack
  const msgH = avail.h < 430 ? 30 : 40; // short screens give the nuts the height
  const chromeH = 10 + 42 + 4 + msgH; // panel top pad + Restart/Moves row + message slot
  const shelfMin = 24;
  const bottomPadMin = 14;
  // Panel budget: screen minus shell header (avail.h) minus LevelBar,
  // bottom controls, hint and wrap gaps, with a little spacer slack.
  const panelBudget = avail.h - 24;
  const nutHFit = clamp(
    Math.floor((panelBudget - chromeH - shelfMin - bottomPadMin - 2 * (headroom + baseZone)) / (2 * NUT_CAP)),
    17, 40,
  );
  const nutWCap = Math.min(bayW - 6, 60);
  const nutH = clamp(Math.min(Math.floor(nutWCap * 0.62), nutHFit), 17, 36);
  const nutW = clamp(Math.min(nutWCap, Math.ceil(nutH / 0.54)), 24, 60);
  const bayH = headroom + nutH * NUT_CAP + baseZone;
  // Spread some leftover height inside the panel, capped so rows
  // never drift far apart; the rest goes to the centring spacers.
  const extraRaw = panelBudget - (chromeH + bayH * 2 + shelfMin + bottomPadMin);
  const extra = clamp(extraRaw, 0, 96);
  const shelfExtra = Math.min(28, Math.round(extra * 0.4));
  const shelfGap = shelfMin + shelfExtra; // simple shelf line + air between rows
  const topExtra = Math.min(28, Math.round((extra - shelfExtra) * 0.5));
  const bottomPad = bottomPadMin + Math.min(16, Math.max(0, extra - shelfExtra - topExtra));
  const boardH = topExtra + bayH * 2 + shelfGap;
  const pegCenter = useCallback((idx: number, posFromBottom: number) => {
    const row = Math.floor(idx / perRow);
    const col = idx % perRow;
    const rowCount = row === 0 ? perRow : pegsRef.current.length - perRow;
    const rowW = rowCount * bayW + (rowCount - 1) * rowGap;
    // Coordinates are relative to the inner board view (inside the
    // panel's side padding, below the chrome rows), where the
    // flight/drag overlays live.
    const startX = (innerW - rowW) / 2;
    return {
      x: startX + col * (bayW + rowGap) + bayW / 2,
      y: topExtra + row * (bayH + shelfGap) + bayH - baseZone - nutH * (posFromBottom + 0.5),
    };
  }, [perRow, bayW, rowGap, innerW, topExtra, shelfGap, bayH, nutH]);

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
        award(20 + colors * 6 + clamp(par - newMoves, 0, 20));
      }
      setMsg(`Sorted in ${newMoves} moves! Next Level for a harder board.`);
    } else if (isCompletePeg(next[f.to])) {
      // Coloured sparkle at the finished bolt, fired BEFORE the success
      // sound so the central generic sparkle is throttled away — one
      // burst, in the sorted colour, not a duplicate.
      const def = NUT_COLORS[f.color];
      const c = pegCenter(f.to, NUT_CAP - 1);
      const bp = boardPageRef.current;
      const bx = bp.x ? bp.x + c.x : (avail.width - panelW) / 2 + sidePad + c.x;
      const by = bp.y ? bp.y + c.y : avail.height * 0.42;
      burst('sparkle', {
        x: clamp(bx / avail.width, 0.05, 0.95), y: clamp(by / avail.height, 0.05, 0.95),
        colors: [def.body, def.light, '#FFF9E6'], count: 22, power: 0.8,
      });
      playGameSound('boltsort', 'success');
      noteSolve();
      if (!awardedColors.current.has(f.color)) { awardedColors.current.add(f.color); award(4); }
      setMsg('One bolt finished! Keep going.');
    } else {
      playGameSound('boltsort', 'drop');
      setMsg(hasUsefulMove(next) ? '' : 'No useful moves left — Undo or Restart!');
    }
  }, [award, celebrate, colors, noteSolve, pegCenter, avail.width, avail.height, panelW, sidePad]);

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
    const duration = clamp(430 + dist * 0.35, 440, 620);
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
        toValue: { x: c.x, y: c.y - 12 }, duration: 270,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(dragTilt, { toValue: 0, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: 1.04, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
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
      const tiltTarget = clamp(t.vx * 0.012, -11, 11);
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
        ax: anchor.x, ay: anchor.y - 12, moved: false,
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
        dragSpread.setValue(0.86);
        dragScale.setValue(1.02);
        Animated.spring(dragScale, { toValue: 1.05, speed: 22, bounciness: 5, useNativeDriver: true }).start();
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
      const dropY = dragMirror.current.y - ((groupCount - 1) * nutH * 0.86) / 2;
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
    const rodH = nutH * NUT_CAP + 12; // tip ~half a nut proud of a full stack
    return (
      <View
        key={idx}
        accessibilityRole="button"
        accessibilityLabel={`Bolt ${idx + 1}, ${peg.length} of ${NUT_CAP} nuts`}
        style={{ width: bayW, height: bayH, alignItems: 'center' }}
        {...pegResponder(idx)}
      >
        {/* calm bay: no box at rest, soft gold wash only when this
            bolt is selected or finished */}
        {(selected || complete) && (
          <View pointerEvents="none" style={{
            position: 'absolute', left: Math.max(0, (bayW - 76) / 2), right: Math.max(0, (bayW - 76) / 2), top: 2, bottom: baseZone - 4,
            borderRadius: 18,
            backgroundColor: complete ? 'rgba(255,201,60,0.12)' : 'rgba(255,224,130,0.13)',
            borderWidth: 1.4,
            borderColor: complete ? 'rgba(255,201,60,0.65)' : 'rgba(255,224,130,0.8)',
          }} />
        )}
        {/* slim threaded rod */}
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: baseZone + 2, left: (bayW - 5) / 2, width: 5, height: rodH, zIndex: 1,
        }}>
          <LinearGradient
            colors={['#47626B', '#C9DEE4', '#F4FBFC', '#8FB3BC', '#3D565F']}
            locations={[0, 0.32, 0.5, 0.74, 1]}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 3, bottom: 0, borderRadius: 3 }}
          />
          {Array.from({ length: Math.floor(rodH / 11) }, (_, t) => (
            <View key={t} style={{
              position: 'absolute', left: -1, top: 6 + t * 11, width: 7, height: 1.4, borderRadius: 1,
              backgroundColor: 'rgba(38,66,74,0.45)', transform: [{ rotate: '-18deg' }],
            }} />
          ))}
          <View style={{
            position: 'absolute', top: 0, left: 0, width: 5, height: 5, borderRadius: 999,
            backgroundColor: '#EAF4F6', borderWidth: 1, borderColor: '#7FA3AD',
          }} />
        </View>
        <LinearGradient
          pointerEvents="none"
          colors={['#E8F4F6', '#8FB3BC', '#4E6A72']}
          start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
          style={{
            position: 'absolute', bottom: baseZone - 1, left: bayW / 2 - nutW * 0.27,
            width: nutW * 0.54, height: 6,
            borderRadius: 999, borderWidth: 1, borderColor: 'rgba(6,50,58,0.45)', zIndex: 1,
          }}
        />
        <View style={{ position: 'absolute', left: 0, right: 0, top: headroom, alignItems: 'center' }}>
          {slots.map((color, s) => {
            const posFromBottom = NUT_CAP - 1 - s;
            if (color === undefined || posFromBottom >= peg.length - hiddenTop) {
              const isNext = color === undefined && posFromBottom === peg.length && !complete;
              return (
                <View key={s} style={{ height: nutH, width: nutW, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
                  {isNext && (
                    <View style={{
                      width: nutW * 0.72, height: Math.max(9, nutH - 10), borderRadius: 999,
                      borderWidth: 1.3, borderStyle: 'dashed',
                      borderColor: 'rgba(255,255,255,0.28)',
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
                  { translateY: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -(12 + liftIndex * 1.5)] }) },
                  { scale: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) },
                ] : [{ translateY: 0 }, { scale: 1 }],
                shadowColor: inTopGroup && selected ? C.gold : '#000',
                shadowOpacity: inTopGroup && selected ? 0.5 : 0.22,
                shadowRadius: inTopGroup && selected ? 7 : 2,
                shadowOffset: { width: 0, height: inTopGroup && selected ? 5 : 1 },
                elevation: inTopGroup && selected ? 5 : 1,
              }}>
                <NutPiece color={color} w={nutW} h={nutH} />
                {complete && s === 0 && <Sparkle size={13} style={{ position: 'absolute', right: -2, top: -6 }} />}
              </Animated.View>
            );
          })}
        </View>
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', top: 0, zIndex: 5,
          opacity: dragFrom === idx ? 0 : liftAnim,
          transform: [{ translateY: liftAnim.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) }],
        }}>
          <TriMark dir="down" size={12} color={C.gold} />
        </Animated.View>
        {/* readable base label: full bay width, never below 10pt */}
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: 2, width: Math.min(64, Math.max(40, bayW - 4)), height: 19,
          borderRadius: 999, alignItems: 'center', justifyContent: 'center',
          backgroundColor: complete ? C.gold : peg.length === 0 ? 'rgba(20,216,196,0.16)' : 'rgba(255,255,255,0.07)',
          borderWidth: 1,
          borderColor: complete ? '#FFF3B0' : peg.length === 0 ? 'rgba(20,216,196,0.55)' : 'rgba(255,255,255,0.16)',
        }}>
          <Text numberOfLines={1} style={{
            fontFamily: FONT, fontSize: 10, letterSpacing: 0.5,
            color: complete ? C.ink : peg.length === 0 ? '#7DEAF7' : C.muted,
          }}>
            {complete ? 'DONE' : peg.length === 0 ? 'SPARE' : `${peg.length}/${NUT_CAP}`}
          </Text>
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
        ? { x: flight.startOverride.x, y: flight.startOverride.y - (flight.count - 1 - i) * nutH * 0.86 }
        : (() => {
            const c = pegCenter(flight.from, srcPos);
            return { x: c.x, y: c.y - (12 + (flight.liftBase + i) * 1.5) };
          })();
      const dest = pegCenter(flight.to, dstPos);
      const clearY = Math.min(
        pegCenter(flight.from, NUT_CAP - 1).y, pegCenter(flight.to, NUT_CAP - 1).y,
      ) - nutH * 1.15;
      const arcH = clamp((start.y + dest.y) / 2 - clearY, 34, 130);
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
        const liftScale = (flight.startOverride ? 1.05 : 1.04) + (1 - (flight.startOverride ? 1.05 : 1.04)) * e;
        input.push(t);
        xs.push(x - nutW / 2); ys.push(y - nutH / 2);
        rots.push(`${dirSign * 9 * Math.sin(Math.PI * ti)}deg`);
        sxs.push((liftScale + air * 0.04) * (1 + squash * 0.06));
        sys.push((liftScale + air * 0.04) * (1 - squash * 0.09));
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
            backgroundColor: '#000', opacity: interp(shOp),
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
            shadowColor: '#000', shadowOpacity: 0.42, shadowRadius: 7,
            shadowOffset: { width: 0, height: 9 }, elevation: 10,
          }}>
            <NutPiece color={flight.color} w={nutW} h={nutH} />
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
          { rotate: dragTilt.interpolate({ inputRange: [-11, 11], outputRange: ['-11deg', '11deg'] }) },
          { scale: dragScale },
        ],
        shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 8,
        shadowOffset: { width: 0, height: 12 }, elevation: 12,
      }}>
        <NutPiece color={g.color} w={nutW} h={nutH} />
      </Animated.View>
    ));
  };

  return (
    <View style={wrapCenter}>
      <LevelBar gameId="boltsort" />
      <View style={flexSpacer} />
      {/* One calm plain panel (release teal/gold): Restart, Moves/
          Sorted and the message sit in flow at the panel top — the
          same Btn/Pill labels as before, so ad placements are
          unchanged — and each row stands on one simple shelf line. */}
      <LinearGradient
        colors={['#0B4A57', '#07333D', '#05262E']}
        start={{ x: 0, y: 0 }} end={{ x: 0.25, y: 1 }}
        style={{
          width: panelW, paddingHorizontal: sidePad, paddingTop: 10,
          paddingBottom: bottomPad, borderRadius: 26, overflow: 'hidden',
          borderWidth: 1.5, borderColor: 'rgba(255,224,130,0.4)',
          borderTopColor: 'rgba(255,243,176,0.6)', borderBottomColor: 'rgba(0,0,0,0.5)',
          shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 }, elevation: 8,
        }}
      >
        <Sheen opacity={0.07} />
        <View style={{
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          height: 42, gap: 8,
        }}>
          <Btn small label="Restart" onPress={restart} />
          <Pill label="MOVES" value={moves} />
          <Pill label="SORTED" value={`${sortedCount}/${colors}`} />
        </View>
        <View style={{ height: msgH, marginTop: 4, alignItems: 'center', justifyContent: 'center' }}>
          {won ? <Banner text={`Sorted in ${moves} moves!`} />
            : msg ? <Text numberOfLines={2} style={[msgText, { fontSize: 14 }]}>{msg}</Text> : null}
        </View>
        <View
          ref={boardRef} collapsable={false}
          onLayout={() => boardRef.current?.measureInWindow((x, y) => { boardPageRef.current = { x, y }; })}
          style={{ height: boardH }}
        >
          {[topExtra + bayH + 3, topExtra + bayH * 2 + shelfGap + 3].map((top, i) => (
            <View key={'shelf' + i} pointerEvents="none" style={{
              position: 'absolute', left: -4, right: -4, top, height: 5, borderRadius: 999,
              backgroundColor: 'rgba(255,224,130,0.20)',
              borderTopWidth: 1, borderTopColor: 'rgba(255,243,176,0.35)',
            }} />
          ))}
          <View style={{ paddingTop: topExtra, gap: shelfGap }}>
            {rows.map((row, r) => (
              <View key={r} style={{ flexDirection: 'row', justifyContent: 'center', gap: rowGap }}>
                {row.map((peg, j) => renderPeg(peg, r * perRow + j))}
              </View>
            ))}
          </View>
          {renderFlight()}
          {renderDrag()}
        </View>
      </LinearGradient>
      <View style={flexSpacer} />
      <Row>
        <Btn small label="Undo" onPress={undo} disabled={!history.length} />
        {won ? (
          <>
            <Btn small label="New" onPress={() => newPuzzle(tier)} />
            <Btn small gold label="Next Level" onPress={nextLevel} />
          </>
        ) : (
          <Btn small gold label="New puzzle" onPress={() => newPuzzle(tier)} />
        )}
      </Row>
      <Text style={hintText}>{'Top nuts lift together — tap a destination or drag them there.'}</Text>
      {splash}
    </View>
  );
}

/* ================================================================== */
/* 2. PET QUEENS — one pet per row / column / colour, never touching   */
/* ================================================================== */

/** Jewel-pastel region palettes: [light, base, deep] for gradient cells. */
const REGION_COLORS: [string, string, string][] = [
  ['#FFD3E0', '#FF9FBC', '#E56B93'],
  ['#FFE3B8', '#FFBE78', '#E08F3E'],
  ['#FFF3B0', '#FFE066', '#D9AE1F'],
  ['#C9F5D8', '#8FE3AC', '#3FAE6A'],
  ['#BFF2E8', '#6FDCC9', '#25A58E'],
  ['#C4E2FF', '#82BFFF', '#3E7BD9'],
  ['#E2D6FF', '#B79CFF', '#7A55D9'],
  ['#FFCDBD', '#FF9D8A', '#DE5F45'],
  ['#ECFCCB', '#C6F07A', '#84CC16'],
  ['#F0DCC4', '#D2A679', '#A9713F'],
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

/** Ten queen coats, matched loosely to the region palette. */
const PET_FURS = [
  { light: '#FFF6E8', fur: '#FFE3C2', dark: '#E8B07D', ear: '#FF9FBC', collar: '#E56B93' },
  { light: '#FFF1DE', fur: '#FFC98A', dark: '#DE8F3E', ear: '#FFB3A7', collar: '#0EA5C4' },
  { light: '#FFFBEA', fur: '#FFE98A', dark: '#D9AE1F', ear: '#FFC46B', collar: '#7A55D9' },
  { light: '#F2FFF5', fur: '#C9F5D8', dark: '#6FBF8A', ear: '#FFB3C7', collar: '#E03A8C' },
  { light: '#EFFFFB', fur: '#A8EBCF', dark: '#4FBFA8', ear: '#FFC9D6', collar: '#D99A06' },
  { light: '#EFF6FF', fur: '#BFD9F2', dark: '#7FA8D9', ear: '#FFB3C7', collar: '#E56B93' },
  { light: '#F7F1FF', fur: '#DCCBFF', dark: '#A582E8', ear: '#FFC9D6', collar: '#25A58E' },
  { light: '#FFF3EC', fur: '#F2C4A7', dark: '#C47F57', ear: '#FF9D8A', collar: '#3E7BD9' },
  { light: '#FBFFF0', fur: '#E4F5B8', dark: '#A8C256', ear: '#FFB3C7', collar: '#E56B93' },
  { light: '#FFF8F0', fur: '#E8C39A', dark: '#B07D4F', ear: '#FF9D8A', collar: '#25A58E' },
];

/**
 * A crowned cat queen drawn entirely from layered Views: gradient fur,
 * inner ears, forehead stripes, glossy lashed eyes, blush, whiskers,
 * muzzle, gold crown with gems, collar and bell, curled tail.
 */
function PetFace({ size, tinted, variant = 0 }: { size: number; tinted?: boolean; variant?: number }) {
  const S = size;
  const coat = PET_FURS[variant % PET_FURS.length];
  const ink = '#3D2B33';
  const detailed = S >= 40;
  const eye = (side: 1 | -1) => (
    <View key={side} style={{
      position: 'absolute', top: S * 0.44,
      left: side < 0 ? S * 0.30 : S * 0.59,
      width: S * 0.115, height: S * 0.155,
    }}>
      {/* eyelash flick */}
      <View style={{
        position: 'absolute', top: -S * 0.012,
        [side < 0 ? 'left' : 'right']: -S * 0.035,
        width: S * 0.07, height: Math.max(1.6, S * 0.032), borderRadius: 999,
        backgroundColor: ink, transform: [{ rotate: side < 0 ? '-32deg' : '32deg' }],
      }} />
      <LinearGradient
        colors={['#4A3040', '#1E1218']}
        start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }}
        style={{ width: '100%', height: '100%', borderRadius: 999, overflow: 'hidden' }}
      >
        <View style={{
          position: 'absolute', left: '16%', top: '10%', width: '42%', height: '34%',
          borderRadius: 999, backgroundColor: '#FFFFFF',
        }} />
        <View style={{
          position: 'absolute', right: '14%', bottom: '12%', width: '24%', height: '20%',
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.85)',
        }} />
      </LinearGradient>
      {tinted && (
        <View style={{
          position: 'absolute', top: -S * 0.07, left: -S * 0.02, width: S * 0.16,
          height: Math.max(2, S * 0.04), borderRadius: 999, backgroundColor: '#B3261E',
          transform: [{ rotate: side < 0 ? '24deg' : '-24deg' }],
        }} />
      )}
    </View>
  );
  const ear = (side: 1 | -1) => (
    <View key={side} style={{
      position: 'absolute', top: S * 0.10,
      [side < 0 ? 'left' : 'right']: S * 0.135,
      width: S * 0.30, height: S * 0.30,
      transform: [{ rotate: side < 0 ? '-14deg' : '14deg' }],
    }}>
      <View style={{
        position: 'absolute', left: '12%', top: '12%', width: '76%', height: '76%',
        borderRadius: S * 0.05, backgroundColor: coat.fur,
        borderWidth: 2, borderColor: ink, transform: [{ rotate: '45deg' }],
      }} />
      <View style={{
        position: 'absolute', left: '30%', top: '30%', width: '40%', height: '40%',
        borderRadius: S * 0.03, backgroundColor: coat.ear,
        borderWidth: 1, borderColor: 'rgba(61,43,51,0.35)', transform: [{ rotate: '45deg' }],
      }} />
      <View style={{
        position: 'absolute', left: '42%', top: '38%', width: '16%', height: '16%',
        borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)',
      }} />
    </View>
  );
  const whiskers = (side: 1 | -1) => [0, 1].map((i) => (
    <View key={`${side}-${i}`} style={{
      position: 'absolute', top: S * (0.60 + i * 0.055),
      [side < 0 ? 'left' : 'right']: S * 0.015,
      width: S * 0.20, height: Math.max(1.2, S * 0.026), borderRadius: 999,
      backgroundColor: 'rgba(61,43,51,0.42)',
      transform: [{ rotate: `${side * (i === 0 ? -10 : 9)}deg` }],
    }} />
  ));

  return (
    <View style={{ width: S, height: S }}>
      {/* ground shadow */}
      <View style={{
        position: 'absolute', left: S * 0.19, bottom: S * 0.005, width: S * 0.62, height: S * 0.12,
        borderRadius: 999, backgroundColor: 'rgba(61,43,51,0.20)',
      }} />
      {/* curled tail */}
      <View style={{
        position: 'absolute', right: S * 0.005, bottom: S * 0.05, width: S * 0.34, height: S * 0.34,
        borderRadius: 999, borderWidth: Math.max(3, S * 0.075), borderColor: coat.dark,
        borderTopColor: coat.fur, transform: [{ rotate: '24deg' }],
      }} />
      {ear(-1)}{ear(1)}

      {/* head */}
      <LinearGradient
        colors={[coat.light, coat.fur, coat.dark]}
        locations={[0, 0.55, 1]}
        start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{
          position: 'absolute', left: S * 0.14, top: S * 0.20, width: S * 0.72, height: S * 0.66,
          borderRadius: S * 0.36, borderWidth: 2, borderColor: ink, overflow: 'hidden',
        }}
      >
        {/* forehead stripes */}
        {[-1, 0, 1].map((i) => (
          <View key={i} style={{
            position: 'absolute', top: S * 0.015, left: S * 0.325 + i * S * 0.085,
            width: Math.max(2, S * 0.038), height: S * (i === 0 ? 0.11 : 0.085),
            borderRadius: 999, backgroundColor: coat.dark, opacity: 0.65,
            transform: [{ rotate: `${i * 14}deg` }],
          }} />
        ))}
        {/* top gloss */}
        <View style={{
          position: 'absolute', left: '12%', top: '5%', width: '42%', height: '20%',
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-14deg' }],
        }} />
        {/* muzzle */}
        <View style={{
          position: 'absolute', left: S * 0.15, bottom: S * 0.015, width: S * 0.42, height: S * 0.30,
          borderRadius: 999, backgroundColor: 'rgba(255,252,245,0.92)',
        }} />
      </LinearGradient>
      {/* cheek fluff */}
      {[-1, 1].map((side) => (
        <View key={side} style={{
          position: 'absolute', top: S * 0.66,
          [side < 0 ? 'left' : 'right']: S * 0.085,
          width: S * 0.20, height: S * 0.20, borderRadius: 999,
          backgroundColor: coat.fur, borderWidth: 2, borderColor: ink,
          borderTopColor: 'transparent',
          [side < 0 ? 'borderRightColor' : 'borderLeftColor']: 'transparent',
        }} />
      ))}

      {/* blush */}
      {[-1, 1].map((side) => (
        <View key={side} style={{
          position: 'absolute', top: S * 0.585,
          [side < 0 ? 'left' : 'right']: S * 0.175,
          width: S * 0.16, height: S * 0.085, borderRadius: 999,
          backgroundColor: tinted ? 'rgba(255,80,70,0.55)' : 'rgba(255,120,160,0.5)',
          transform: [{ rotate: side < 0 ? '-10deg' : '10deg' }],
        }} />
      ))}
      {eye(-1)}{eye(1)}
      {detailed && whiskers(-1)}
      {detailed && whiskers(1)}

      {/* nose + mouth */}
      <View style={{
        position: 'absolute', left: S * 0.445, top: S * 0.605, width: S * 0.11, height: S * 0.075,
        borderRadius: 999, backgroundColor: '#FF6B9D', borderWidth: 1, borderColor: 'rgba(122,40,70,0.55)',
        overflow: 'hidden',
      }}>
        <View style={{ position: 'absolute', left: '14%', top: '8%', width: '44%', height: '36%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.75)' }} />
      </View>
      {[-1, 1].map((side) => (
        <View key={side} style={{
          position: 'absolute', top: S * 0.655,
          left: side < 0 ? S * 0.385 : S * 0.50,
          width: S * 0.115, height: S * 0.115, borderRadius: 999,
          borderWidth: Math.max(1.6, S * 0.034), borderColor: '#7A4350',
          borderTopColor: 'transparent',
          [side < 0 ? 'borderLeftColor' : 'borderRightColor']: 'transparent',
          transform: [{ rotate: side < 0 ? '-18deg' : '18deg' }],
        }} />
      ))}

      {/* collar + bell */}
      <LinearGradient
        colors={[coat.collar, coat.collar]}
        style={{
          position: 'absolute', left: S * 0.30, bottom: S * 0.055, width: S * 0.40, height: S * 0.085,
          borderRadius: 999, borderWidth: 1.4, borderColor: 'rgba(61,43,51,0.55)', overflow: 'hidden',
        }}
      >
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '45%', backgroundColor: 'rgba(255,255,255,0.35)' }} />
      </LinearGradient>
      <View style={{
        position: 'absolute', left: S * 0.445, bottom: S * 0.008, width: S * 0.11, height: S * 0.11,
        borderRadius: 999, overflow: 'hidden', borderWidth: 1.2, borderColor: '#8A6A10',
      }}>
        <LinearGradient colors={['#FFE9A8', '#FFC93C', '#D99A06']} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View style={{ position: 'absolute', left: '12%', top: '10%', width: '36%', height: '28%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.85)' }} />
        <View style={{ position: 'absolute', left: '18%', right: '18%', bottom: '24%', height: Math.max(1.2, S * 0.024), borderRadius: 999, backgroundColor: 'rgba(138,106,16,0.8)' }} />
      </View>

      {/* tilted gold crown with gems */}
      <View style={{
        position: 'absolute', left: S * 0.285, top: -S * 0.015, width: S * 0.43, height: S * 0.30,
        transform: [{ rotate: '-8deg' }],
        shadowColor: '#8A6A10', shadowOpacity: 0.45, shadowRadius: 3,
        shadowOffset: { width: 0, height: 2 }, elevation: 4,
      }}>
        {[-1, 0, 1].map((i) => (
          <View key={i} style={{
            position: 'absolute', bottom: S * 0.085,
            left: S * 0.155 + i * S * 0.125,
            width: S * (i === 0 ? 0.17 : 0.14), height: S * (i === 0 ? 0.17 : 0.14),
            borderRadius: S * 0.025, backgroundColor: i === 0 ? '#FFD93C' : '#FFC93C',
            borderWidth: 1.6, borderColor: '#B57E06', transform: [{ rotate: '45deg' }],
          }} />
        ))}
        {[-1, 0, 1].map((i) => (
          <View key={`tip${i}`} style={{
            position: 'absolute', bottom: S * (i === 0 ? 0.245 : 0.205),
            left: S * 0.215 + i * S * 0.125, width: S * 0.045, height: S * 0.045,
            borderRadius: 999, backgroundColor: '#FFF3B0', borderWidth: 1, borderColor: '#B57E06',
          }} />
        ))}
        <LinearGradient
          colors={['#FFE9A8', '#FFC93C', '#D99A06']}
          start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }}
          style={{
            position: 'absolute', left: 0, right: 0, bottom: 0, height: S * 0.115,
            borderRadius: S * 0.04, borderWidth: 1.6, borderColor: '#B57E06',
            borderBottomColor: '#8A6A10', overflow: 'hidden',
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S * 0.07,
          }}
        >
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '42%', backgroundColor: 'rgba(255,255,255,0.45)' }} />
          {['#14D8C4', '#FF4D6D', '#14D8C4'].map((gem, i) => (
            <View key={i} style={{
              width: S * (i === 1 ? 0.065 : 0.05), height: S * (i === 1 ? 0.065 : 0.05),
              borderRadius: 999, backgroundColor: gem, borderWidth: 1, borderColor: 'rgba(61,43,51,0.45)',
            }} />
          ))}
        </LinearGradient>
      </View>
      <Sparkle size={S * 0.16} style={{ position: 'absolute', right: S * 0.06, top: S * 0.02 }} />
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
      width: cell * 0.58, height: cell * 0.58, borderRadius: 999,
      backgroundColor: 'rgba(255,252,245,0.38)', borderWidth: 1.4,
      borderColor: 'rgba(74,46,63,0.20)',
      alignItems: 'center', justifyContent: 'center',
      shadowColor: '#4A2E3F', shadowOpacity: 0.25, shadowRadius: 3,
      shadowOffset: { width: 0, height: 2 }, elevation: 2,
      opacity: enter.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
      transform: [
        { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) },
        { rotate: enter.interpolate({ inputRange: [0, 1], outputRange: ['-28deg', '0deg'] }) },
      ],
    }}>
      {[45, -45].map((deg) => (
        <View key={deg} style={{
          position: 'absolute', width: cell * 0.4, height: Math.max(3.5, cell * 0.095),
          borderRadius: 999, backgroundColor: 'rgba(74,46,63,0.72)',
          borderTopWidth: 1.2, borderTopColor: 'rgba(255,255,255,0.55)',
          transform: [{ rotate: `${deg}deg` }],
        }} />
      ))}
      <View style={{ width: cell * 0.09, height: cell * 0.09, borderRadius: 999, backgroundColor: 'rgba(255,252,245,0.9)' }} />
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
      width: cell * 0.92, height: cell * 0.92,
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
          borderWidth: 3, borderColor: bad ? C.red : C.gold,
          backgroundColor: bad ? 'rgba(255,80,70,0.14)' : 'rgba(255,201,60,0.16)',
          shadowColor: bad ? C.red : C.gold, shadowOpacity: 0.8, shadowRadius: 7,
          shadowOffset: { width: 0, height: 0 }, elevation: 5,
          opacity: bad ? ringOpacity : 1,
          transform: [{ scale: bad ? ringScale : 1 }],
        }} />
      )}
      <PetFace size={cell * 0.92} tinted={bad} variant={reg} />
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
      {won && <Sparkle size={cell * 0.34} color="#FFFFFF" style={{ position: 'absolute', right: 0, bottom: cell * 0.08 }} />}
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
      position: 'absolute', left: cell * 0.04, top: cell * 0.04,
      width: cell * 0.92, height: cell * 0.92,
      opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [0.95, 0] }),
      transform: [
        { translateY: exit.interpolate({ inputRange: [0, 1], outputRange: [0, cell * 0.16] }) },
        { scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) },
      ],
    }}>
      <PetFace size={cell * 0.92} variant={reg} />
    </Animated.View>
  );
}

export function PetQueensGame() {
  const { tier, award, advance } = useLevel('petqueens');
  const { celebrate, splash } = useMotivation();
  const avail = useAvail(376);

  const [puzzle, setPuzzle] = useState<QueensPuzzle>(() => genQueensPuzzle(queensSizeForTier(tier)));
  const [puzzleTier, setPuzzleTier] = useState(tier);
  const [cells, setCells] = useState<number[]>(() => new Array(puzzle.n * puzzle.n).fill(0));
  const [hinted, setHinted] = useState<Set<number>>(new Set());
  const [hintsUsed, setHintsUsed] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [won, setWon] = useState(false);
  const [msg, setMsg] = useState('Tap a square: X note, then pet, then clear.');
  const winAwarded = useRef(false);
  const advancingRef = useRef(false);
  const touched = useRef(false);
  const [hintTokens, setHintTokens] = useState(0);
  const [ghosts, setGhosts] = useState<{ cell: number; key: number }[]>([]);
  const ghostKey = useRef(0);
  const hintBusyRef = useRef(false);
  const boardFrameRef = useRef<View>(null);
  const boardOriginRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    let alive = true;
    loadHintTokens().then((v) => { if (alive) setHintTokens(v); });
    return () => { alive = false; };
  }, []);

  const n = puzzle.n;
  const petCount = cells.filter((v) => v === 2).length;
  useEffect(() => { setTension(petCount===n-1 ? 0.75 : 0); return () => setTension(0); }, [petCount, n]);
  const conflicts = useMemo(() => queensConflicts(n, puzzle.regions, cells), [n, puzzle, cells]);
  const hintsLeft = Math.max(0, QUEENS_FREE_HINTS - hintsUsed);

  const newPuzzle = useCallback((t: number) => {
    const p = genQueensPuzzle(queensSizeForTier(t));
    setPuzzle(p); setPuzzleTier(t);
    setCells(new Array(p.n * p.n).fill(0));
    setGhosts([]);
    setHinted(new Set()); setHintsUsed(0); setMistakes(0); setWon(false);
    setMsg('Tap a square: X note, then pet, then clear.');
    winAwarded.current = false; touched.current = false; advancingRef.current = false;
  }, []);

  /** Solved -> Next Level: advance the persistent level, then deal a
   *  fresh puzzle at the new level's tier (bigger board over time).
   *  The win award may already have levelled up; advance() then tops up
   *  to exactly one level total instead of adding a second. */
  const nextLevel = useCallback(async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    playGameSound('petqueens', 'flip');
    const level = await advance();
    newPuzzle(tierForLevel(level));
  }, [advance, newPuzzle]);

  useEffect(() => {
    if (tier !== puzzleTier && !touched.current && !won) newPuzzle(tier);
  }, [tier, puzzleTier, won, newPuzzle]);

  const checkWin = useCallback((nextCells: number[], viaCheck: boolean) => {
    const pets = nextCells.filter((v) => v === 2).length;
    const bad = queensConflicts(n, puzzle.regions, nextCells);
    if (pets === n && bad.size === 0) {
      setWon(true);
      playGameSound('petqueens', 'win');
      celebrate('Purrfect!');
      if (!winAwarded.current) {
        winAwarded.current = true;
        award(Math.max(12, n * 9 - hintsUsed * 6 - mistakes * 2));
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
  }, [n, puzzle, award, hintsUsed, mistakes]);

  /** Tiny positioned burst at a cell. Fired before the success sound so
   *  the central generic sparkle is throttled away (no duplicate); a
   *  conflicting queen gets smoke instead — there is no error sound on
   *  placement, only 'success', so this also stops a clash sparkling. */
  const petFx = (i: number, kind: 'sparkle' | 'smoke') => {
    const r = Math.floor(i / n); const c = i % n;
    const approx = Math.floor((Math.min(avail.width - 24, avail.h) - 16) / n) * n;
    const o = boardOriginRef.current;
    const left = o.x ? o.x + 2 : (avail.width - approx) / 2;
    const top = o.y ? o.y + 2 : avail.height * 0.44 - approx / 2;
    const palette = REGION_COLORS[puzzle.regions[i] % REGION_COLORS.length];
    burst(kind, {
      x: clamp((left + ((c + 0.5) / n) * approx) / avail.width, 0.05, 0.95),
      y: clamp((top + ((r + 0.5) / n) * approx) / avail.height, 0.05, 0.95),
      colors: kind === 'sparkle' ? [palette[1], palette[0], '#FFF9E6'] : undefined,
      count: 10, power: 0.5,
    });
  };

  const tapCell = (i: number) => {
    if (won || hintBusyRef.current) return; // hint is placing a pet; don't race it
    touched.current = true;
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
    // Rank by clashes with pets already placed first (a hint that
    // lands ringed red reads as wrong, even when the pet itself is
    // right and the clash is the player's other pet), then rows
    // still empty.
    const clashCount = (i: number) => {
      const trial = [...cells]; trial[i] = 2;
      return queensConflicts(n, puzzle.regions, trial).has(i) ? 1 : 0;
    };
    const candidates = puzzle.solution
      .map((c, r) => r * n + c)
      .filter((i) => cells[i] !== 2)
      .sort((a, b) => (clashCount(a) - clashCount(b))
        || (Number(rowsWithPet.has(Math.floor(a / n))) - Number(rowsWithPet.has(Math.floor(b / n)))));
    if (!candidates.length) { setMsg('All the right pets are already placed!'); return; }
    // Busy for the whole hint (free ones too): a fast double-tap used
    // to place two hints for one count, and taps during the async
    // token read were overwritten by the stale board copy.
    hintBusyRef.current = true;
    try {
      if (hintsLeft <= 0) {
        // Free hints exhausted: spend 1 hint token (fresh read, so a hub
        // rewarded-ad claim is honoured), else point at the hub.
        const tokens = await loadHintTokens();
        setHintTokens(tokens);
        if (tokens <= 0) {
          playGameSound('petqueens', 'error');
          setMsg('No free hints left — get hint tokens in the hub.');
          return;
        }
        await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
        setHintTokens(tokens - 1);
      }
      const cell = pick(candidates.slice(0, Math.min(3, candidates.length)));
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
    setGhosts(cells.flatMap((v, i) => (v === 2 ? [{ cell: i, key: ++ghostKey.current }] : [])));
    setCells(new Array(n * n).fill(0));
    setHinted(new Set()); setWon(false);
    setMsg('Board cleared. Fresh eyes!');
  };

  // Exact grid geometry: grid = cell*n, frame adds its 2px border on
  // each side, outer panel adds 4px padding + 2px border on each
  // side. The old sizes left the content box 4px narrower than the
  // frame, so the board sat off-centre with the last column riding
  // over the gold border (the column bug class).
  const boardAvail = Math.floor(Math.min(avail.width - 24, avail.h));
  const cell = Math.floor((boardAvail - 16) / n);
  const board = cell * n; // grid only; frame/panel added in render
  const thick = '#4A2E3F';
  const thin = 'rgba(74,46,63,0.20)';

  return (
    <View style={wrapCenter}>
      <LevelBar gameId="petqueens" />
      <Row>
        <Pill label="PETS" value={`${petCount}/${n}`} />
        <Pill label="HINTS" value={hintsLeft} />
        <Pill label="CHECKS" value={mistakes} />
      </Row>
      <View style={flexSpacer} />
      <LinearGradient
        colors={['#FFE9A8', '#D99A06', '#0A4A57', '#06323A']}
        locations={[0, 0.35, 0.75, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{
          width: board + 16, height: board + 16, padding: 4, borderRadius: 23,
          borderWidth: 2, borderColor: 'rgba(255,243,176,0.85)', borderBottomColor: 'rgba(0,0,0,0.6)',
          shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 }, elevation: 9,
        }}
      >
        <View
          ref={boardFrameRef}
          onLayout={() => boardFrameRef.current?.measureInWindow((x, y) => { boardOriginRef.current = { x, y }; })}
          style={{
            width: board + 4, height: board + 4, flexDirection: 'row', flexWrap: 'wrap',
            borderRadius: 17, overflow: 'hidden', borderWidth: 2, borderColor: '#4A2E3F',
            backgroundColor: '#4A2E3F',
          }}
        >
          <BoardTexture radius={17} />
          {cells.map((v, i) => {
            const r = Math.floor(i / n); const c = i % n;
            const reg = puzzle.regions[i];
            const palette = REGION_COLORS[reg % REGION_COLORS.length];
            const edge = (rr: number, cc: number) =>
              (rr < 0 || cc < 0 || rr >= n || cc >= n || puzzle.regions[rr * n + cc] !== reg);
            const bad = conflicts.has(i);
            const motif = reg % 4;
            return (
              <Pressable
                key={i}
                onPress={() => tapCell(i)}
                style={{
                  width: cell, height: cell, alignItems: 'center', justifyContent: 'center',
                  borderTopWidth: edge(r - 1, c) ? 2.6 : 0.7, borderTopColor: edge(r - 1, c) ? thick : thin,
                  borderLeftWidth: edge(r, c - 1) ? 2.6 : 0.7, borderLeftColor: edge(r, c - 1) ? thick : thin,
                  borderBottomWidth: edge(r + 1, c) ? 2.6 : 0.7, borderBottomColor: edge(r + 1, c) ? thick : thin,
                  borderRightWidth: edge(r, c + 1) ? 2.6 : 0.7, borderRightColor: edge(r, c + 1) ? thick : thin,
                }}
              >
                {/* gradient tile with per-region pattern + bevel */}
                <LinearGradient
                  pointerEvents="none"
                  colors={palette}
                  locations={[0, 0.55, 1]}
                  start={(r + c) % 2 === 0 ? { x: 0, y: 0 } : { x: 1, y: 0 }}
                  end={(r + c) % 2 === 0 ? { x: 0.9, y: 1 } : { x: 0.1, y: 1 }}
                  style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden' }}
                >
                  {motif === 0 && (
                    <>
                      <View style={{ position: 'absolute', left: cell * 0.14, top: cell * 0.14, width: cell * 0.13, height: cell * 0.13, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.38)' }} />
                      <View style={{ position: 'absolute', right: cell * 0.14, bottom: cell * 0.14, width: cell * 0.13, height: cell * 0.13, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.30)' }} />
                      <View style={{ position: 'absolute', right: cell * 0.2, top: cell * 0.18, width: cell * 0.07, height: cell * 0.07, borderRadius: 999, backgroundColor: 'rgba(74,46,63,0.16)' }} />
                    </>
                  )}
                  {motif === 1 && (
                    <View style={{
                      position: 'absolute', left: cell * 0.24, top: cell * 0.24, width: cell * 0.52, height: cell * 0.52,
                      borderWidth: 1.6, borderColor: 'rgba(255,255,255,0.34)', borderRadius: cell * 0.08,
                      transform: [{ rotate: '45deg' }],
                    }} />
                  )}
                  {motif === 2 && [0, 1].map((k) => (
                    <View key={k} style={{
                      position: 'absolute', left: -cell * 0.3, top: cell * (0.24 + k * 0.42),
                      width: cell * 1.6, height: cell * 0.13,
                      backgroundColor: k === 0 ? 'rgba(255,255,255,0.26)' : 'rgba(74,46,63,0.10)',
                      transform: [{ rotate: '-24deg' }],
                    }} />
                  ))}
                  {motif === 3 && (
                    <>
                      <View style={{
                        position: 'absolute', right: -cell * 0.18, top: -cell * 0.18, width: cell * 0.56, height: cell * 0.56,
                        borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,255,255,0.34)',
                      }} />
                      <View style={{
                        position: 'absolute', left: -cell * 0.14, bottom: -cell * 0.14, width: cell * 0.42, height: cell * 0.42,
                        borderRadius: 999, borderWidth: 1.6, borderColor: 'rgba(74,46,63,0.14)',
                      }} />
                    </>
                  )}
                  {/* cushion bevel */}
                  <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 2.5, backgroundColor: 'rgba(255,255,255,0.5)' }} />
                  <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2.5, backgroundColor: 'rgba(255,255,255,0.32)' }} />
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(74,46,63,0.22)' }} />
                  <View style={{
                    position: 'absolute', left: '8%', top: '4%', width: '46%', height: '22%',
                    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.30)', transform: [{ rotate: '-12deg' }],
                  }} />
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
          <GlassShine radius={17} />
        </View>
        {/* corner gems on the frame */}
        {[
          { left: -3, top: -3, color: '#FF4D6D' }, { right: -3, top: -3, color: '#14D8C4' },
          { left: -3, bottom: -3, color: '#14D8C4' }, { right: -3, bottom: -3, color: '#FF4D6D' },
        ].map((gem, i) => (
          <View key={i} pointerEvents="none" style={{
            position: 'absolute', left: gem.left, right: gem.right, top: gem.top, bottom: gem.bottom,
            width: 13, height: 13, borderRadius: 3, backgroundColor: gem.color,
            borderWidth: 1.6, borderColor: '#FFF3B0', transform: [{ rotate: '45deg' }],
            shadowColor: gem.color, shadowOpacity: 0.8, shadowRadius: 5,
            shadowOffset: { width: 0, height: 0 }, elevation: 5,
          }}>
            <View style={{ position: 'absolute', left: 1.5, top: 1.5, width: 4, height: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.9)' }} />
          </View>
        ))}
      </LinearGradient>
      <View style={flexSpacer} />
      <View style={msgSlot}>
        {won ? <Banner text="Purrfect — all queens placed!" /> : <Text style={msgText}>{msg}</Text>}
      </View>
      {won ? (
        <Row>
          <Btn gold label="Next Level" onPress={nextLevel} />
          <Btn small label="New" onPress={() => newPuzzle(tier)} />
        </Row>
      ) : (
        <Row>
          <Btn small label={hintsLeft > 0 ? `Hint (${hintsLeft})` : `Hint·${hintTokens}`} onPress={hint} />
          <Btn small gold label="Check" onPress={() => checkWin(cells, true)} />
          <Btn small label="Clear" onPress={clear} />
          <Btn small label="New" onPress={() => newPuzzle(tier)} />
        </Row>
      )}
      <Text style={hintText}>One pet per row, column & colour — never touching.</Text>
      {splash}
    </View>
  );
}

/* ================================================================== */
/* 3. ARENA SNAKE — smooth arena snake vs AI rivals                    */
/*                                                                     */
/* Sim lives entirely in refs: fixed 120Hz timestep accumulated from */
/* rAF timestamps (display rate never changes game speed), render     */
/* interpolates prev->curr points + camera at display rate (<=60fps). */
/* Touch uses pageX/pageY minus the measured board origin — never     */
/* locationX/Y, which are relative to the deepest touched child      */
/* (segment/orb) and made steering jump wildly on device (build 5).   */
/* Build 6 root causes of "not working" on device: (1) the per-frame  */
/* render tree was hundreds of shadowed/elevated gradient views       */
/* (every segment/orb) re-laid-out via left/top at 60fps, so frames   */
/* collapsed and steering felt dead; (2) a >=15ms render gate skipped */
/* whole 60Hz frames on timestamp jitter (~30fps judder); (3) grid/   */
/* tick/joystick art lacked pointerEvents="none" and a second finger  */
/* could hijack/freeze the joystick identifier. Fixes: all art under  */
/* one pointerEvents="none" layer, plain transform-only segment/orb   */
/* views with stable orb keys, no per-frame shadows, render gate      */
/* 11ms, steering from gestureState dx/dy (origin-independent) with   */
/* the joystick touch looked up by identifier in touches[].           */
/* ================================================================== */

type Pt = { x: number; y: number };
type Orb = { id: number; x: number; y: number; r: number; value: number; color: string; light?: string; born?: number };
let orbSeq = 0; // stable React keys: index keys remounted every orb after one was eaten
type ArenaSnake = {
  id: number; name: string; color: string; stripe: string;
  light: string; dark: string; belly: string;
  pts: Pt[]; angle: number; targetAngle: number;
  length: number; alive: boolean; respawnAt: number;
  thinkAt: number; wander: number; boostUntil: number; bornAt: number;
  protectedUntil: number; // respawn ghost window: no kills either way
};

const ARENA_R = 700;          // circular arena radius (world units)
const VIEW_W = 620;           // world units across the viewport (see rivals/orbs sooner; snake reads less bulky)
const SEG = 10;               // spacing between body points
/** Orb gems: [core, light] pairs for gradient + halo rendering. */
const ORB_COLORS: [string, string][] = [
  ['#FFD93C', '#FFF3B0'], ['#FF5CAA', '#FFCFE4'], ['#3DDC84', '#BFF7D4'],
  ['#22D3EE', '#BDF3FB'], ['#FF9F2E', '#FFDFA8'], ['#B79CFF', '#E2D6FF'],
];
/** Full shaded coat per snake: body / stripe / light rim / dark rim / belly. */
const AI_DEFS = [
  { name: 'Ruby', color: '#FF5A4E', stripe: '#FF8A7A', light: '#FFC4B8', dark: '#B3261E', belly: '#FFE3C2' },
  { name: 'Violet', color: '#9B5CFF', stripe: '#C09AFF', light: '#DEC9FF', dark: '#5B21B6', belly: '#EDE9FE' },
  { name: 'Sunny', color: '#FFB020', stripe: '#FFD166', light: '#FFE9A8', dark: '#B45309', belly: '#FFF3D6' },
  { name: 'Coral', color: '#FF7A59', stripe: '#FFA98F', light: '#FFD3C2', dark: '#C2410C', belly: '#FFE8D6' },
  { name: 'Sky', color: '#38BDF8', stripe: '#7DD3FC', light: '#BAE6FD', dark: '#0369A1', belly: '#E0F2FE' },
  { name: 'Mint', color: '#2FE6A8', stripe: '#7CF2C8', light: '#BBF7D0', dark: '#047857', belly: '#ECFDF5' },
  { name: 'Berry', color: '#E94FA1', stripe: '#F58AC4', light: '#FBCFE8', dark: '#9D174D', belly: '#FCE7F3' },
  { name: 'Lime', color: '#A3E635', stripe: '#C6F07A', light: '#ECFCCB', dark: '#4D7C0F', belly: '#F7FEE7' },
  { name: 'Indigo', color: '#6366F1', stripe: '#A5B4FC', light: '#E0E7FF', dark: '#3730A3', belly: '#EEF2FF' },
  { name: 'Cocoa', color: '#B07D4F', stripe: '#D2A679', light: '#F0DCC4', dark: '#6B4423', belly: '#FBF3E4' },
];

/**
 * Level scaling (tier 0..9, +1 tier every 3 levels). Rivals grow
 * 4 -> 10, spawn longer, and pull away from the player's speed:
 *   tier:      0    1    2    3    4    5    6    7    8    9
 *   rivals:    4    4    5    6    6    7    8    8    9   10
 *   AI spawn: 15-28 length at tier 0, +2/tier -> 33-46 at tier 9
 *   AI speed: 138 u/s at tier 0 -> 210 u/s at tier 9
 *             (player 138 -> 192 u/s over the same tiers)
 * Capped at 10 rivals and culled/bbox-rejected in sim + render, so
 * the extra snakes stay performance-safe.
 */
const arenaAiCount = (tier: number) => Math.min(AI_DEFS.length, 4 + Math.floor((tier * 2) / 3));
const arenaAiSpawnLength = (tier: number) => 15 + rnd(14) + tier * 2;
const arenaAiRespawnLength = (tier: number) => 15 + rnd(10) + Math.floor(tier * 1.5);
const PLAYER_DEF = { name: 'You', color: '#14D8C4', stripe: '#4FF0DC', light: '#A7F3EA', dark: '#0B7C74', belly: '#FFF3D6' };

const dist2 = (a: Pt, b: Pt) => { const dx = a.x - b.x; const dy = a.y - b.y; return dx * dx + dy * dy; };
const snakeRadius = (s: ArenaSnake) => 11 + Math.min(8, s.length / 16);
function angleTurn(from: number, to: number, maxStep: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + clamp(d, -maxStep, maxStep);
}
function randomArenaPoint(margin = 60): Pt {
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * (ARENA_R - margin);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}
function makeSnake(id: number, def: { name: string; color: string; stripe: string; light: string; dark: string; belly: string }, head: Pt, angle: number, length: number): ArenaSnake {
  const pts: Pt[] = [];
  for (let i = 0; i < Math.floor(length); i++) {
    pts.push({ x: head.x - Math.cos(angle) * SEG * i, y: head.y - Math.sin(angle) * SEG * i });
  }
  return {
    id, name: def.name, color: def.color, stripe: def.stripe,
    light: def.light, dark: def.dark, belly: def.belly, pts,
    angle, targetAngle: angle, length, alive: true, respawnAt: 0,
    thinkAt: Math.random() * 0.2, wander: angle, boostUntil: 0, bornAt: -10, protectedUntil: 0,
  };
}

type ArenaWorld = {
  time: number; snakes: ArenaSnake[]; orbs: Orb[];
  kills: number; dropTimer: number; milestone: number;
};

function makeWorld(tier: number): ArenaWorld {
  const snakes: ArenaSnake[] = [makeSnake(0, PLAYER_DEF, { x: 0, y: 0 }, -Math.PI / 2, 16)];
  const aiCount = arenaAiCount(tier);
  for (let i = 0; i < aiCount; i++) {
    const a = (i / aiCount) * Math.PI * 2 + Math.random() * 0.6;
    const r = 360 + Math.random() * 180;
    const head = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    snakes.push(makeSnake(i + 1, AI_DEFS[i], head, a + Math.PI / 2, arenaAiSpawnLength(tier)));
  }
  const orbs: Orb[] = Array.from({ length: 110 + tier * 4 }, () => {
    const p = randomArenaPoint(40);
    const [color, light] = pick(ORB_COLORS);
    return { id: ++orbSeq, ...p, r: 4.5 + Math.random() * 3, value: 0.8, color, light };
  });
  return { time: 0, snakes, orbs, kills: 0, dropTimer: 0, milestone: 0 };
}

// arena-logic:start
/**
 * Pure steering/interpolation logic (extracted & unit-tested by
 * tools/test_snake_logic.js — keep this block free of RN imports).
 * joySteer: relative joystick vector -> heading. 10pt dead zone so a
 * resting thumb doesn't spin the snake; pushing past 54pt also boosts,
 * so boost works one-handed without a second finger on the button.
 */
export function joySteer(dx: number, dy: number): { angle: number; mag: number; boost: boolean } | null {
  const mag = Math.hypot(dx, dy);
  if (mag < 10) return null;
  return { angle: Math.atan2(dy, dx), mag, boost: mag > 54 };
}
/** Shortest-path angle lerp (render interpolation of headings). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.max(0, Math.min(1, t));
}
/** Render points between previous and current sim points. */
export function interpArenaPts(prev: Pt[], curr: Pt[], alpha: number): Pt[] {
  const a = Math.max(0, Math.min(1, alpha));
  return curr.map((c, i) => {
    const q = prev[Math.min(i, prev.length - 1)] ?? c;
    return { x: q.x + (c.x - q.x) * a, y: q.y + (c.y - q.y) * a };
  });
}
// arena-logic:end

const MemoLevelBar = React.memo(LevelBar);

export function ArenaSnakeGame() {
  const { tier, award, advance } = useLevel('arenasnake');
  const { noteSolve, splash } = useMotivation();
  const avail = useAvail(368);
  const board = Math.floor(avail.square);
  const scale = board / VIEW_W;

  const worldRef = useRef<ArenaWorld>(makeWorld(tier));
  const worldTierRef = useRef(tier);
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const [status, setStatus] = useState<'ready' | 'playing' | 'paused' | 'over' | 'won'>('ready');
  const statusRef = useRef(status);
  const [, setFrame] = useState(0);
  const [msg, setMsg] = useState('Drag to steer. Eat orbs, grow long, and don’t hit a rival!');
  const [best, setBest] = useState(0);
  const [boosting, setBoosting] = useState(false);
  const boostRef = useRef(false);
  const btnBoostRef = useRef(false); // BOOST button held
  const joyBoostRef = useRef(false); // joystick pushed past boost radius
  const syncBoost = useCallback(() => {
    const on = btnBoostRef.current || joyBoostRef.current;
    boostRef.current = on;
    setBoosting((b) => (b === on ? b : on));
  }, []);
  const joyRef = useRef<{ id: string; sx: number; sy: number; cx: number; cy: number } | null>(null);
  // Measured page-space board origin; touch = pageX/pageY - origin.
  const boardViewRef = useRef<View>(null);
  const boardOriginRef = useRef({ x: 0, y: 0 });
  const measureBoard = useCallback(() => {
    boardViewRef.current?.measureInWindow((x, y) => { boardOriginRef.current = { x, y }; });
  }, []);
  // Render interpolation: points/headings before this frame's sim steps.
  const prevPtsRef = useRef<Record<number, Pt[]>>({});
  const prevAngleRef = useRef<Record<number, number>>({});
  const alphaRef = useRef(1);
  // Smoothed camera (lerps toward the interpolated head; null = snap)
  // and smoothed joystick knob, so neither tracks raw per-frame jitter.
  const camRef = useRef<Pt | null>(null);
  const knobRef = useRef<Pt | null>(null);
  const renderBufRef = useRef<Record<number, Pt[]>>({});
  // Level goal: reach this length to clear the level. Locked at reset.
  const [goal, setGoal] = useState(() => 44 + tier * 3);
  const goalRef = useRef(goal);
  const goalClearedRef = useRef(false);
  const awardRef = useRef(award);
  awardRef.current = award;
  const deathAwarded = useRef(false);
  const lastEatSound = useRef(0);
  const boardRef = useRef(board);
  boardRef.current = board;

  const setStatusBoth = (s: typeof status) => { statusRef.current = s; setStatus(s); };

  const reset = useCallback((play: boolean, tierOverride?: number) => {
    const t = tierOverride ?? tierRef.current;
    worldRef.current = makeWorld(t);
    worldTierRef.current = t;
    deathAwarded.current = false;
    goalClearedRef.current = false;
    goalRef.current = 44 + t * 3;
    setGoal(goalRef.current);
    btnBoostRef.current = false; joyBoostRef.current = false;
    boostRef.current = false; setBoosting(false);
    joyRef.current = null;
    prevPtsRef.current = {}; prevAngleRef.current = {}; alphaRef.current = 1;
    camRef.current = null; knobRef.current = null; renderBufRef.current = {};
    setMsg(`Drag to steer · reach length ${goalRef.current} to clear the level!`);
    setStatusBoth(play ? 'playing' : 'ready');
    setFrame((f) => f + 1);
  }, []);

  // Level may load async after mount: rebuild the not-yet-started arena
  // at the real tier so the rival count/lengths shown are correct.
  useEffect(() => {
    if (status === 'ready' && worldTierRef.current !== tier) reset(false);
  }, [tier, status, reset]);

  /* ---------------- simulation ---------------- */

  /** Positioned burst at a world point (camera-relative). Fired before
   *  the eat/success sound so the central generic burst is throttled
   *  away — one small burst at the action, not a duplicate. burst()
   *  itself throttles small kinds to ~1/650ms, so the sim can call this
   *  on every eat without flooding the render loop. */
  const arenaFx = useCallback((
    p: Pt, kind: 'stars' | 'sparkle', colors: string[], count: number, power: number,
  ) => {
    const cam = camRef.current ?? p;
    const b = boardRef.current;
    const o = boardOriginRef.current;
    const sc = b / VIEW_W;
    const px = (o.x || (avail.width - b) / 2) + b / 2 + (p.x - cam.x) * sc;
    const py = (o.y || avail.height * 0.44 - b / 2) + b / 2 + (p.y - cam.y) * sc;
    burst(kind, {
      x: clamp(px / avail.width, 0.04, 0.96), y: clamp(py / avail.height, 0.04, 0.96),
      colors, count, power,
    });
  }, [avail.width, avail.height]);

  const killSnake = useCallback((w: ArenaWorld, s: ArenaSnake, killer: ArenaSnake | null) => {
    if (!s.alive) return;
    s.alive = false;
    // Body becomes a trail of rich orbs for whoever is nearby.
    for (let i = 0; i < s.pts.length; i += 2) {
      w.orbs.push({ id: ++orbSeq, x: s.pts[i].x, y: s.pts[i].y, r: 7, value: 1.5, color: s.color, light: s.light, born: w.time });
    }
    if (w.orbs.length > 240) w.orbs.splice(0, w.orbs.length - 240);
    if (s.id === 0) {
      btnBoostRef.current = false; joyBoostRef.current = false; boostRef.current = false; setBoosting(false);
      joyRef.current = null; alphaRef.current = 1;
      const score = Math.floor(Math.max(0, s.length - 16) * 12) + w.kills * 60;
      setBest((b) => Math.max(b, score));
      if (!deathAwarded.current) {
        deathAwarded.current = true;
        awardRef.current(Math.min(70, 8 + Math.floor(score / 18) + w.kills * 6));
      }
      playGameSound('arenasnake', 'error');
      setMsg(killer ? `${killer.name} got you! Final score ${score}.` : `You hit the arena wall! Final score ${score}.`);
      setStatusBoth('over');
    } else {
      s.respawnAt = w.time + 2.5;
      if (killer && killer.id === 0) {
        w.kills++;
        awardRef.current(4);
        arenaFx(s.pts[0], 'sparkle', [s.color, s.light, '#FFF9E6'], 20, 0.9);
        playGameSound('arenasnake', 'success');
        noteSolve();
        setMsg(`${s.name} crashed into you! Scoop up the orbs!`);
      }
    }
  }, [noteSolve, arenaFx]);

  const aiThink = useCallback((w: ArenaWorld, s: ArenaSnake) => {
    const head = s.pts[0];
    const fromCenter = Math.hypot(head.x, head.y);
    // 1) Wall: head back toward the middle, angled like a tangent.
    if (fromCenter > ARENA_R - 170) {
      s.targetAngle = Math.atan2(-head.y, -head.x) + (s.id % 2 === 0 ? 0.55 : -0.55);
      return;
    }
    // 2) Body avoidance: probe ahead and to both sides.
    const probe = (ang: number, d: number): Pt => ({ x: head.x + Math.cos(ang) * d, y: head.y + Math.sin(ang) * d });
    const blocked = (p: Pt) => {
      for (const o of w.snakes) {
        if (!o.alive) continue;
        // Bbox reject: no body point can be within 36 of the probe if the
        // head is farther than the whole body length + 36 away.
        const reach = o.pts.length * SEG + 36;
        if (Math.abs(o.pts[0].x - p.x) > reach || Math.abs(o.pts[0].y - p.y) > reach) continue;
        const start = o === s ? 7 : 0;
        for (let i = start; i < o.pts.length; i++) {
          if (dist2(p, o.pts[i]) < 36 * 36) return true;
        }
      }
      return Math.hypot(p.x, p.y) > ARENA_R - 30;
    };
    if (blocked(probe(s.angle, 78)) || blocked(probe(s.angle, 46))) {
      const left = s.angle - 0.85; const right = s.angle + 0.85;
      const leftOk = !blocked(probe(left, 70));
      const rightOk = !blocked(probe(right, 70));
      s.targetAngle = leftOk && !rightOk ? left : rightOk && !leftOk ? right : (Math.random() < 0.5 ? left : right);
      return;
    }
    // 3) Seek the nearest orb in range, else wander.
    let bestOrb: Orb | null = null; let bestD = 320 * 320;
    for (const o of w.orbs) {
      const d = dist2(head, o);
      if (d < bestD) { bestD = d; bestOrb = o; }
    }
    if (bestOrb) {
      s.targetAngle = Math.atan2(bestOrb.y - head.y, bestOrb.x - head.x);
      if (s.length > 42 && bestD > 200 * 200 && Math.random() < 0.25) s.boostUntil = w.time + 0.7;
    } else {
      if (Math.random() < 0.35) s.wander = s.angle + (Math.random() - 0.5) * 1.6;
      s.targetAngle = s.wander;
    }
  }, []);

  const step = useCallback((dt: number) => {
    const w = worldRef.current;
    const t = tierRef.current;
    w.time += dt;
    const baseSpeed = 138 + t * 6;

    for (const s of w.snakes) {
      if (!s.alive) {
        if (s.id !== 0 && w.time >= s.respawnAt) {
          // Safe spawn: try ring candidates and take the one farthest
          // from every living body (sampled), then ghost for 1.6s —
          // respawning on top of a rival used to kill instantly.
          let bestA = Math.random() * Math.PI * 2; let bestD = -1;
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2 + Math.random() * 0.4;
            const hx = Math.cos(a) * (ARENA_R - 190); const hy = Math.sin(a) * (ARENA_R - 190);
            let minD = Infinity;
            for (const o of w.snakes) {
              if (!o.alive || o === s) continue;
              for (let i = 0; i < o.pts.length; i += 4) {
                const d = dist2({ x: hx, y: hy }, o.pts[i]);
                if (d < minD) minD = d;
              }
            }
            if (minD > bestD) { bestD = minD; bestA = a; }
          }
          const head = { x: Math.cos(bestA) * (ARENA_R - 190), y: Math.sin(bestA) * (ARENA_R - 190) };
          const fresh = makeSnake(s.id, s, head, bestA + Math.PI / 2, arenaAiRespawnLength(t));
          Object.assign(s, fresh);
          s.bornAt = w.time; // visual scale-in
          s.protectedUntil = w.time + 1.6;
        }
        continue;
      }
      if (s.id !== 0 && w.time >= s.thinkAt) {
        // Rivals react a little faster at high tiers (0.14s -> ~0.09s).
        s.thinkAt = w.time + Math.max(0.085, 0.14 - t * 0.006) + Math.random() * 0.06;
        aiThink(w, s);
      }
      const isPlayer = s.id === 0;
      const boostingNow = s.length > 15 && (isPlayer ? boostRef.current : w.time < s.boostUntil);
      if (boostingNow) {
        s.length = Math.max(14, s.length - 2.4 * dt);
        if (isPlayer) {
          w.dropTimer -= dt;
          if (w.dropTimer <= 0) {
            w.dropTimer = 0.38;
            const tail = s.pts[s.pts.length - 1];
            w.orbs.push({ id: ++orbSeq, x: tail.x, y: tail.y, r: 5.5, value: 0.8, color: PLAYER_DEF.color, light: PLAYER_DEF.light, born: w.time });
          }
        }
      }
      // Player 138+6/tier u/s; rivals get +2/tier on top (138 -> 210).
      const speed = (baseSpeed + (isPlayer ? 0 : t * 2)) * (boostingNow ? 1.72 : 1);
      s.angle = angleTurn(s.angle, s.targetAngle, (isPlayer ? 5.6 : 3.5 + t * 0.06) * dt);
      const head = s.pts[0];
      head.x += Math.cos(s.angle) * speed * dt;
      head.y += Math.sin(s.angle) * speed * dt;
      // Chain: every following point keeps SEG distance from the one ahead.
      for (let i = 1; i < s.pts.length; i++) {
        const prev = s.pts[i - 1]; const cur = s.pts[i];
        const dx = cur.x - prev.x; const dy = cur.y - prev.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        cur.x = prev.x + (dx / d) * SEG;
        cur.y = prev.y + (dy / d) * SEG;
      }
      const want = Math.max(9, Math.floor(s.length));
      while (s.pts.length < want) s.pts.push({ ...s.pts[s.pts.length - 1] });
      while (s.pts.length > want) s.pts.pop();
    }

    // Eating.
    for (const s of w.snakes) {
      if (!s.alive) continue;
      const head = s.pts[0];
      const reach = snakeRadius(s) + 6;
      for (let i = w.orbs.length - 1; i >= 0; i--) {
        const o = w.orbs[i];
        if (Math.abs(o.x - head.x) > reach + o.r || Math.abs(o.y - head.y) > reach + o.r) continue;
        if (dist2(head, o) < (reach + o.r) * (reach + o.r)) {
          s.length += o.value;
          w.orbs.splice(i, 1);
          if (o.value < 1.2) { // ordinary orbs respawn; death/boost orbs are one-offs
            const p = randomArenaPoint(40);
            const [color, light] = pick(ORB_COLORS);
            w.orbs.push({ id: ++orbSeq, ...p, r: 4.5 + Math.random() * 3, value: 0.8, color, light, born: w.time });
          }
          if (s.id === 0) {
            const mile = Math.floor(s.length / 30);
            if (mile > w.milestone) {
              // Grew big: bigger gold/teal sparkle. Delayed past the
              // 650ms small-burst throttle so a just-fired eat burst
              // can't swallow it; head stays near board centre.
              w.milestone = mile;
              noteSolve();
              setMsg(`Length ${Math.floor(s.length)}! The rivals are getting nervous...`);
              setTimeout(() => {
                if (statusRef.current === 'playing') {
                  burst('sparkle', {
                    x: 0.5, y: 0.44, colors: ['#FFC93C', '#4FF0DC', '#FFF9E6'],
                    count: 24, power: 1,
                  });
                }
              }, 700);
            } else {
              // Small stars in the orb's colour at the head (burst()
              // throttles, so orb clusters don't flood the screen).
              arenaFx(head, 'stars', [o.color, o.light ?? o.color], 10, 0.55);
            }
            if (w.time - lastEatSound.current > 0.09) { // orb clusters shouldn't machine-gun the sound
              lastEatSound.current = w.time;
              playGameSound('arenasnake', 'eat');
            }
          }
        }
      }
    }

    // Collisions: wall, rival bodies, head-on (longer snake wins).
    for (const s of w.snakes) {
      if (!s.alive) continue;
      const head = s.pts[0];
      if (Math.hypot(head.x, head.y) > ARENA_R - snakeRadius(s) * 0.5) {
        killSnake(w, s, null);
        continue;
      }
      for (const o of w.snakes) {
        if (o === s || !o.alive || !s.alive) continue;
        if (w.time < s.protectedUntil || w.time < o.protectedUntil) continue;
        const rr = snakeRadius(s) + snakeRadius(o) - 5;
        // Bbox reject before the per-segment scan (keeps 10 long rivals cheap).
        const reach = o.pts.length * SEG + rr;
        if (Math.abs(o.pts[0].x - head.x) > reach || Math.abs(o.pts[0].y - head.y) > reach) continue;
        if (dist2(head, o.pts[0]) < rr * rr) {
          if (s.length < o.length - 2) killSnake(w, s, o);
          else if (o.length < s.length - 2) killSnake(w, o, s);
          else if (s.id !== 0) killSnake(w, s, o); // tie: rival yields
          break;
        }
        let hit = false;
        for (let i = 3; i < o.pts.length; i++) {
          if (dist2(head, o.pts[i]) < rr * rr) { hit = true; break; }
        }
        if (hit) { killSnake(w, s, o); break; }
      }
    }

    // Level goal reached: clear the level (Next Level / Keep Playing).
    const player = w.snakes[0];
    if (player.alive && !goalClearedRef.current && player.length >= goalRef.current) {
      goalClearedRef.current = true;
      btnBoostRef.current = false; joyBoostRef.current = false; boostRef.current = false; setBoosting(false);
      joyRef.current = null; alphaRef.current = 1;
      awardRef.current(25);
      playGameSound('arenasnake', 'win');
      noteSolve();
      setMsg(`Length ${Math.floor(player.length)} — level cleared!`);
      setStatusBoth('won');
    }
  }, [aiThink, killSnake, noteSolve, arenaFx]);

  useEffect(() => {
    if (status !== 'playing') return;
    let raf = 0;
    let last = 0;
    let lastRender = 0;
    let acc = 0; // ms toward the next fixed sim step
    const STEP_MS = 1000 / 120;
    const loop = (now: number) => {
      if (statusRef.current !== 'playing') return;
      if (!last) { last = now; lastRender = 0; }
      const frameMs = Math.min(100, Math.max(0, now - last));
      acc += frameMs; // clamp stalls, no spiral
      last = now;
      // Snapshot pre-step points/headings for render interpolation,
      // into reused buffers (allocating fresh point arrays for every
      // snake every frame was a GC-pause source of visible hitches).
      for (const sn of worldRef.current.snakes) {
        let buf = prevPtsRef.current[sn.id];
        if (!buf) { buf = []; prevPtsRef.current[sn.id] = buf; }
        buf.length = sn.pts.length;
        for (let i = 0; i < sn.pts.length; i++) {
          if (buf[i]) { buf[i].x = sn.pts[i].x; buf[i].y = sn.pts[i].y; }
          else buf[i] = { x: sn.pts[i].x, y: sn.pts[i].y };
        }
        prevAngleRef.current[sn.id] = sn.angle;
      }
      let steps = 0;
      while (acc >= STEP_MS && steps < 12 && statusRef.current === 'playing') {
        step(STEP_MS / 1000);
        acc -= STEP_MS;
        steps++;
      }
      if (steps === 12 && acc >= STEP_MS) acc %= STEP_MS; // drop backlog, keep phase
      // prev snapshot is `steps` steps behind curr; alpha lands the
      // render exactly one step behind sim time, continuous across frames.
      alphaRef.current = statusRef.current !== 'playing' ? 1
        : steps === 0 ? 1 : ((steps - 1) + acc / STEP_MS) / steps;
      // Camera smoothing: exponential lerp (tau ~50ms) toward the
      // interpolated head, frame-rate independent. The world no longer
      // inherits every head/frame-time jitter 1:1; the player sits a
      // few px off centre while moving and settles exactly on centre.
      // Snap on spawn/reset/death (camRef null) or a huge jump.
      {
        const wNow = worldRef.current;
        const head = wNow.snakes[0]?.pts[0];
        const prevHead = prevPtsRef.current[0]?.[0];
        if (head) {
          const a = alphaRef.current;
          const tx = prevHead ? prevHead.x + (head.x - prevHead.x) * a : head.x;
          const ty = prevHead ? prevHead.y + (head.y - prevHead.y) * a : head.y;
          const cam = camRef.current;
          if (!cam || Math.hypot(tx - cam.x, ty - cam.y) > 200) {
            camRef.current = { x: tx, y: ty };
          } else if (statusRef.current === 'playing') {
            const k = 1 - Math.exp(-Math.max(1, frameMs) / 50);
            cam.x += (tx - cam.x) * k;
            cam.y += (ty - cam.y) * k;
          }
        }
      }
      // Joystick knob smoothing (tau ~40ms) toward the clamped finger
      // offset, so the knob glides between touch samples.
      {
        const joy = joyRef.current;
        if (joy) {
          const dx = joy.cx - joy.sx; const dy = joy.cy - joy.sy;
          const d = Math.hypot(dx, dy);
          const cl = d > 34 ? 34 / d : 1;
          const tx = joy.sx + dx * cl; const ty = joy.sy + dy * cl;
          const knob = knobRef.current;
          if (!knob) knobRef.current = { x: tx, y: ty };
          else {
            const k = 1 - Math.exp(-Math.max(1, frameMs) / 40);
            knob.x += (tx - knob.x) * k;
            knob.y += (ty - knob.y) * k;
          }
        } else knobRef.current = null;
      }
      if (now - lastRender >= 11) { // ~60fps cap; 15ms skipped whole 60Hz frames on jitter
        lastRender = now;
        setFrame((f) => f + 1);
      }
      if (statusRef.current === 'playing') raf = requestAnimationFrame(loop);
      else setFrame((f) => f + 1); // final frame (death/win) exactly on sim state
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [status, step]);

  /* ---------------- input: drag joystick / tap to steer ---------------- */

  // Capture-phase responder (only while playing, so overlay buttons stay
  // tappable): the board claims the touch before children/ancestors can
  // steal it, and refuses termination. All coords are pageX/pageY minus
  // the measured board origin. Steering is the relative vector from
  // where the thumb landed (virtual joystick), so it works anywhere on
  // the board and never depends on which segment/orb is under the finger.
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => statusRef.current === 'playing',
    onStartShouldSetPanResponderCapture: () => statusRef.current === 'playing',
    onMoveShouldSetPanResponder: () => statusRef.current === 'playing',
    onMoveShouldSetPanResponderCapture: () => statusRef.current === 'playing',
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (e) => {
      // A second finger on the board must not reset the joystick
      // origin mid-drag (it used to, jerking the heading).
      if (joyRef.current) return;
      const o = boardOriginRef.current;
      const x = e.nativeEvent.pageX - o.x;
      const y = e.nativeEvent.pageY - o.y;
      const joyId = String(e.nativeEvent.identifier);
      joyRef.current = { id: joyId, sx: x, sy: y, cx: x, cy: y };
      // The measured origin can be stale at grant (layout shifted,
      // e.g. the How banner). Steering uses gesture dx/dy so it is
      // exact regardless; re-measure and shift the knob origin by
      // the correction so the drawn joystick sits under the thumb.
      boardViewRef.current?.measureInWindow((mx, my) => {
        const dxo = boardOriginRef.current.x - mx;
        const dyo = boardOriginRef.current.y - my;
        boardOriginRef.current = { x: mx, y: my };
        const joy = joyRef.current;
        if (joy && joy.id === joyId && (dxo || dyo)) {
          joy.sx += dxo; joy.sy += dyo; joy.cx += dxo; joy.cy += dyo;
          if (knobRef.current) { knobRef.current.x += dxo; knobRef.current.y += dyo; }
        }
      });
      knobRef.current = { x, y }; // knob starts centred, then glides out
      // A plain tap steers toward the tap (head is screen-centre).
      const c = boardRef.current / 2;
      if (Math.hypot(x - c, y - c) >= 24) {
        worldRef.current.snakes[0].targetAngle = Math.atan2(y - c, x - c);
      }
      setFrame((f) => f + 1);
    },
    onPanResponderMove: (e, g) => {
      const joy = joyRef.current;
      if (!joy) return;
      // Steering vector comes from gestureState dx/dy (cumulative page
      // delta since grant): exact even if the measured board origin is
      // stale (layout shifted) and immune to which art is under the
      // finger. The knob position still uses the joystick touch itself,
      // looked up by identifier so a second finger can't hijack it
      // (nativeEvent alone switches to the newest touch and the old
      // identifier check then froze steering until release).
      const touch = e.nativeEvent.touches?.find(
        (t) => String(t.identifier) === joy.id,
      );
      if (touch) {
        const o = boardOriginRef.current;
        joy.cx = touch.pageX - o.x;
        joy.cy = touch.pageY - o.y;
      } else {
        joy.cx = joy.sx + g.dx;
        joy.cy = joy.sy + g.dy;
      }
      const v = joySteer(g.dx, g.dy);
      if (v) {
        worldRef.current.snakes[0].targetAngle = v.angle;
        if (joyBoostRef.current !== v.boost) { joyBoostRef.current = v.boost; syncBoost(); }
      } else if (joyBoostRef.current) {
        joyBoostRef.current = false; syncBoost();
      }
    },
    // One finger lifted while another remains: if it was the joystick
    // finger, end steering cleanly instead of freezing on a stale boost.
    onPanResponderEnd: (e) => {
      const joy = joyRef.current;
      if (!joy) return;
      const ended = e.nativeEvent.changedTouches?.some(
        (t) => String(t.identifier) === joy.id,
      );
      if (ended) {
        joyRef.current = null; knobRef.current = null;
        joyBoostRef.current = false; syncBoost();
        setFrame((f) => f + 1);
      }
    },
    onPanResponderRelease: () => {
      joyRef.current = null; knobRef.current = null;
      joyBoostRef.current = false; syncBoost();
      setFrame((f) => f + 1);
    },
    onPanResponderTerminate: () => {
      joyRef.current = null; knobRef.current = null;
      joyBoostRef.current = false; syncBoost();
    },
  }), [measureBoard, syncBoost]);

  const advancingRef = useRef(false);
  const nextLevel = async () => {
    if (advancingRef.current) return; // double-tap must not advance twice
    advancingRef.current = true;
    try {
      const lvl = await advance(); // exactly one level (deduped vs win XP)
      reset(true, tierForLevel(lvl));
    } finally { advancingRef.current = false; }
  };
  const keepPlaying = () => setStatusBoth('playing'); // goal cleared; endless now

  /* ---------------- render ---------------- */

  const w = worldRef.current;
  const player = w.snakes[0];
  const alpha = alphaRef.current;
  // Interpolated render points in reused buffers (same math as
  // interpArenaPts, without per-frame array/point allocation).
  const renderPts: Record<number, Pt[]> = {};
  for (const sn of w.snakes) {
    const prev = prevPtsRef.current[sn.id];
    if (!prev || alpha >= 1) { renderPts[sn.id] = sn.pts; continue; }
    let buf = renderBufRef.current[sn.id];
    if (!buf) { buf = []; renderBufRef.current[sn.id] = buf; }
    buf.length = sn.pts.length;
    for (let i = 0; i < sn.pts.length; i++) {
      const c = sn.pts[i];
      const q = prev[Math.min(i, prev.length - 1)] ?? c;
      if (buf[i]) { buf[i].x = q.x + (c.x - q.x) * alpha; buf[i].y = q.y + (c.y - q.y) * alpha; }
      else buf[i] = { x: q.x + (c.x - q.x) * alpha, y: q.y + (c.y - q.y) * alpha };
    }
    renderPts[sn.id] = buf;
  }
  const cam = camRef.current ?? renderPts[0]?.[0] ?? player.pts[0] ?? { x: 0, y: 0 };
  const score = Math.floor(Math.max(0, player.length - 16) * 12) + w.kills * 60;
  const toX = (x: number) => (x - cam.x) * scale + board / 2;
  const toY = (y: number) => (y - cam.y) * scale + board / 2;
  const inView = (x: number, y: number, m = 40) =>
    Math.abs(x - cam.x) < VIEW_W / 2 + m && Math.abs(y - cam.y) < VIEW_W / 2 + m;

  const gridLines: React.ReactNode[] = [];
  const g0 = Math.floor((cam.x - VIEW_W / 2) / 100) * 100;
  for (let gx = g0; gx < cam.x + VIEW_W / 2; gx += 100) {
    const major = ((gx % 300) + 300) % 300 === 0;
    gridLines.push(<View key={`v${gx}`} style={{ position: 'absolute', left: 0, top: 0, width: major ? 2 : 1.2, height: board, backgroundColor: major ? 'rgba(255,224,130,0.10)' : 'rgba(255,255,255,0.055)', transform: [{ translateX: toX(gx) }] }} />);
  }
  const g1 = Math.floor((cam.y - VIEW_W / 2) / 100) * 100;
  for (let gy = g1; gy < cam.y + VIEW_W / 2; gy += 100) {
    const major = ((gy % 300) + 300) % 300 === 0;
    gridLines.push(<View key={`h${gy}`} style={{ position: 'absolute', left: 0, top: 0, width: board, height: major ? 2 : 1.2, backgroundColor: major ? 'rgba(255,224,130,0.10)' : 'rgba(255,255,255,0.055)', transform: [{ translateY: toY(gy) }] }} />);
  }
  // dotted texture at grid intersections
  const gridDots: React.ReactNode[] = [];
  for (let gx = Math.ceil((cam.x - VIEW_W / 2) / 200) * 200; gx < cam.x + VIEW_W / 2; gx += 200) {
    for (let gy = Math.ceil((cam.y - VIEW_W / 2) / 200) * 200; gy < cam.y + VIEW_W / 2; gy += 200) {
      gridDots.push(
        <View key={`d${gx}-${gy}`} style={{
          position: 'absolute', left: -2.5, top: -2.5, width: 5, height: 5,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.13)',
          transform: [{ translateX: toX(gx) }, { translateY: toY(gy) }],
        }} />,
      );
    }
  }
  // soft decorative pools fixed in the world
  const pools = [
    { x: -420, y: -320, r: 190, c: 'rgba(79,240,220,0.10)' },
    { x: 380, y: -440, r: 150, c: 'rgba(255,201,60,0.09)' },
    { x: 460, y: 300, r: 210, c: 'rgba(183,156,255,0.10)' },
    { x: -380, y: 420, r: 160, c: 'rgba(255,143,199,0.09)' },
    { x: 40, y: 40, r: 260, c: 'rgba(255,255,255,0.05)' },
  ].filter((p) => inView(p.x, p.y, p.r));
  // boundary warning ticks
  const ticks: React.ReactNode[] = [];
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const tx = Math.cos(a) * (ARENA_R - 16); const ty = Math.sin(a) * (ARENA_R - 16);
    if (!inView(tx, ty)) continue;
    ticks.push(
      <View key={i} style={{
        position: 'absolute', left: -8, top: -2.5, width: 16, height: 5,
        borderRadius: 999, backgroundColor: i % 2 === 0 ? C.gold : '#FF6B57',
        transform: [{ translateX: toX(tx) }, { translateY: toY(ty) }, { rotate: `${(a * 180) / Math.PI + 90}deg` }],
      }} />,
    );
  }
  const playerBoosting = player.alive && boostRef.current && player.length > 15;

  const joy = joyRef.current;
  const joyKnob = joy ? (knobRef.current ?? { x: joy.sx, y: joy.sy }) : null;

  return (
    <View style={wrap}>
      <MemoLevelBar gameId="arenasnake" />
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="LENGTH" value={`${Math.floor(player.length)}/${goal}`} />
        <Pill label="K.O.s" value={w.kills} />
      </Row>

      <View
        ref={boardViewRef}
        collapsable={false}
        onLayout={measureBoard}
        {...pan.panHandlers}
        style={{
          width: board, height: board, borderRadius: 27, overflow: 'hidden',
          backgroundColor: '#041E26', borderWidth: 2, borderColor: 'rgba(255,224,130,0.6)',
          borderTopColor: 'rgba(255,243,176,0.9)', borderBottomColor: 'rgba(0,0,0,0.65)',
          shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 }, elevation: 9,
        }}
      >
        {/* ALL art lives under one pointerEvents="none" layer: no
            segment/orb/grid/joystick view can ever become the touch
            target or steal the responder from the board. The status
            overlay (Play/Resume buttons) stays outside this layer. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
        <LinearGradient
          pointerEvents="none"
          colors={['#0B3D4D', '#062A33', '#03161C']}
          start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
        {/* arena disc: gradient, concentric rings, centre medallion */}
        <LinearGradient
          pointerEvents="none"
          colors={['#17A2B0', '#0E7C86', '#0A5A66', '#073F4A']}
          locations={[0, 0.45, 0.8, 1]}
          start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{
            position: 'absolute', left: 0, top: 0,
            width: ARENA_R * 2 * scale, height: ARENA_R * 2 * scale, borderRadius: ARENA_R * scale,
            borderWidth: 6, borderColor: C.gold,
            transform: [{ translateX: toX(-ARENA_R) }, { translateY: toY(-ARENA_R) }],
          }}
        />
        {[0.68, 0.4].map((f) => (
          <View key={f} pointerEvents="none" style={{
            position: 'absolute', left: 0, top: 0,
            width: ARENA_R * 2 * f * scale, height: ARENA_R * 2 * f * scale,
            borderRadius: ARENA_R * f * scale,
            borderWidth: 2, borderColor: 'rgba(255,255,255,0.14)',
            transform: [{ translateX: toX(-ARENA_R * f) }, { translateY: toY(-ARENA_R * f) }],
          }} />
        ))}
        {/* danger glow just inside the wall; brightens as the player
            closes on the rim so the kill line is readable in time */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: 0, top: 0,
          width: (ARENA_R - 10) * 2 * scale, height: (ARENA_R - 10) * 2 * scale,
          borderRadius: (ARENA_R - 10) * scale,
          borderWidth: 9,
          borderColor: `rgba(255,107,87,${0.2 + 0.55 * clamp((Math.hypot(player.pts[0].x, player.pts[0].y) - (ARENA_R - 170)) / 170, 0, 1)})`,
          transform: [{ translateX: toX(-ARENA_R + 10) }, { translateY: toY(-ARENA_R + 10) }],
        }} />
        {pools.map((p, i) => (
          <View key={i} pointerEvents="none" style={{
            position: 'absolute', left: 0, top: 0,
            width: p.r * 2 * scale, height: p.r * 1.44 * scale, borderRadius: 999,
            backgroundColor: p.c,
            transform: [{ translateX: toX(p.x - p.r) }, { translateY: toY(p.y - p.r * 0.72) }, { rotate: `${i * 37}deg` }],
          }} />
        ))}
        {/* centre medallion */}
        {inView(0, 0, 130) && (
          <View pointerEvents="none" style={{
            position: 'absolute', left: 0, top: 0,
            transform: [{ translateX: toX(-64) }, { translateY: toY(-64) }],
            width: 128 * scale, height: 128 * scale, borderRadius: 999,
            borderWidth: 2.5, borderColor: 'rgba(255,224,130,0.55)',
            backgroundColor: 'rgba(6,50,58,0.28)', alignItems: 'center', justifyContent: 'center',
          }}>
            <View style={{
              width: 84 * scale, height: 84 * scale, borderRadius: 999,
              borderWidth: 1.6, borderColor: 'rgba(255,255,255,0.3)',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Icon name="star" size={Math.max(26, 58 * scale)} color="rgba(255,224,130,0.8)" />
            </View>
          </View>
        )}
        {gridLines}
        {gridDots}
        {ticks}

        {/* glowing gem orbs: ONE plain transform-only view each.
            Was halo + gradient + highlight + shadow + elevation per
            orb (~25 in view) re-laid-out every frame — a main cause
            of the frame collapse. Big (death-trail) orbs keep a
            sparkle; ordinary orbs read via colour + pale rim. */}
        {w.orbs.filter((o) => inView(o.x, o.y)).map((o) => {
          const d = Math.max(6, o.r * 2 * scale);
          const big = o.value > 1.2;
          // New orbs (death trail, boost drops, respawns) pop in with
          // an overshoot instead of appearing at full size.
          const pop = o.born === undefined ? 1 : easeOutBack((w.time - o.born) / 0.22);
          return (
            <View key={o.id} pointerEvents="none" style={{
              position: 'absolute', left: 0, top: 0, width: d, height: d,
              borderRadius: 999, backgroundColor: o.color,
              borderWidth: 1.6, borderColor: o.light ?? '#FFFFFF',
              transform: [
                { translateX: toX(o.x) - d / 2 }, { translateY: toY(o.y) - d / 2 },
                { scale: Math.max(0.01, pop) },
              ],
            }}>
              {big && <Sparkle size={d * 0.7} color="#FFFFFF" style={{ position: 'absolute', right: -d * 0.18, top: -d * 0.18 }} />}
            </View>
          );
        })}

        {/* boost trail particles behind the player */}
        {playerBoosting && (renderPts[0] ?? player.pts).filter((_, i) => i >= 2 && i % 3 === 2 && i < 26).map((p, k) => {
          const wob = Math.sin(w.time * 22 + k * 1.7) * 9;
          const px = toX(p.x) + Math.cos(player.angle + Math.PI / 2) * wob;
          const py = toY(p.y) + Math.sin(player.angle + Math.PI / 2) * wob;
          const d = Math.max(3, 11 - k * 1.1);
          return (
            <View key={k} pointerEvents="none" style={{
              position: 'absolute', left: 0, top: 0, width: d, height: d,
              transform: [{ translateX: px - d / 2 }, { translateY: py - d / 2 }],
              borderRadius: 999, backgroundColor: k % 2 === 0 ? C.gold : PLAYER_DEF.stripe,
              opacity: 0.85 - k * 0.09,
            }} />
          );
        })}

        {/* snakes, tail first so heads draw on top */}
        {w.snakes.filter((s) => s.alive).map((s) => {
          const pts = renderPts[s.id] ?? s.pts;
          const rAngle = lerpAngle(prevAngleRef.current[s.id] ?? s.angle, s.angle, alpha);
          const spawnScale = s.id === 0 ? 1 : Math.max(0.05, easeOutBack((w.time - s.bornAt) / 0.3));
          const baseR = snakeRadius(s) * scale * spawnScale;
          const segs: React.ReactNode[] = [];
          const stride = pts.length > 64 ? 2 : 1; // long bodies: half the views, same read
          const ghost = w.time < s.protectedUntil;
          const blink = ghost ? (Math.floor(w.time * 6) % 2 === 0 ? 0.45 : 0.8) : 1;
          // soft ground shadow under the body
          for (let i = pts.length - 1; i >= 1; i -= 3 * stride) {
            const p = pts[i];
            if (!inView(p.x, p.y)) continue;
            const taper = 0.45 + 0.55 * (1 - i / Math.max(1, pts.length));
            const d = baseR * 2 * taper;
            segs.push(
              <View key={`sh${i}`} pointerEvents="none" style={{
                position: 'absolute', left: 0, top: 0,
                width: d, height: d * 0.82, borderRadius: 999, backgroundColor: 'rgba(3,22,28,0.30)',
                transform: [{ translateX: toX(p.x) - d / 2 }, { translateY: toY(p.y) - d / 2 + baseR * 0.55 }],
              }} />,
            );
          }
          for (let i = pts.length - 1; i >= 1; i -= stride) {
            const p = pts[i];
            if (!inView(p.x, p.y)) continue;
            const taper = 0.45 + 0.55 * (1 - i / Math.max(1, pts.length));
            const d = baseR * 2 * taper;
            const fill = i % 4 === 0 ? s.stripe : i % 4 === 2 ? s.belly : s.color;
            // Plain transform-only circle: per-segment multi-border +
            // highlight child views were the other half of the frame
            // collapse. Stripe/belly pattern + dark rim keep the read.
            segs.push(
              <View key={i} pointerEvents="none" style={{
                position: 'absolute', left: 0, top: 0,
                transform: [{ translateX: toX(p.x) - d / 2 }, { translateY: toY(p.y) - d / 2 }],
                width: d, height: d, borderRadius: 999, backgroundColor: fill,
                borderWidth: 1, borderColor: s.dark, opacity: blink,
              }} />,
            );
          }
          const head = pts[0];
          const hd = baseR * 2.2;
          const hx = toX(head.x); const hy = toY(head.y);
          const fwd = { x: Math.cos(rAngle), y: Math.sin(rAngle) };
          const side = { x: -fwd.y, y: fwd.x };
          const deg = (rAngle * 180) / Math.PI;
          const tonguePhase = (w.time * 1.6 + s.id * 1.3) % 3;
          const tongueScale = tonguePhase < 1 ? Math.sin(Math.PI * tonguePhase) : 0;
          const eye = (sign: number) => {
            const ex = hx + (fwd.x * 0.34 + side.x * 0.44 * sign) * hd * 0.5;
            const ey = hy + (fwd.y * 0.34 + side.y * 0.44 * sign) * hd * 0.5;
            const ed = Math.max(6, hd * 0.34);
            return (
              <View key={sign} pointerEvents="none" style={{
                position: 'absolute', left: ex - ed / 2, top: ey - ed / 2, width: ed, height: ed,
                borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1.4, borderColor: s.dark,
                alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
              }}>
                <View style={{
                  width: ed * 0.52, height: ed * 0.62, borderRadius: 999, backgroundColor: '#1E1218',
                  marginLeft: fwd.x * ed * 0.14, marginTop: fwd.y * ed * 0.14,
                }} />
                <View style={{
                  position: 'absolute', left: '18%', top: '12%', width: '34%', height: '26%',
                  borderRadius: 999, backgroundColor: '#FFFFFF',
                }} />
                <View style={{
                  position: 'absolute', left: 0, right: 0, top: 0, height: '26%',
                  backgroundColor: s.color, opacity: 0.55,
                }} />
              </View>
            );
          };
          const cheek = (sign: number) => {
            const cx = hx + (fwd.x * 0.1 + side.x * 0.62 * sign) * hd * 0.5;
            const cy = hy + (fwd.y * 0.1 + side.y * 0.62 * sign) * hd * 0.5;
            const cd = hd * 0.3;
            return (
              <View key={`ch${sign}`} pointerEvents="none" style={{
                position: 'absolute', left: cx - cd / 2, top: cy - cd / 2.6, width: cd, height: cd * 0.72,
                borderRadius: 999, backgroundColor: 'rgba(255,120,160,0.5)',
              }} />
            );
          };
          return (
            <React.Fragment key={s.id}>
              {segs}
              {/* player glow halo */}
              {s.id === 0 && (
                <View pointerEvents="none" style={{
                  position: 'absolute', left: hx - hd * 1.05, top: hy - hd * 1.05,
                  width: hd * 2.1, height: hd * 2.1, borderRadius: 999,
                  backgroundColor: PLAYER_DEF.color, opacity: playerBoosting ? 0.30 : 0.16,
                }} />
              )}
              {/* forked tongue */}
              {tongueScale > 0.02 && (
                <View pointerEvents="none" style={{
                  position: 'absolute',
                  left: hx + fwd.x * hd * 0.62 - hd * 0.3, top: hy + fwd.y * hd * 0.62 - 2,
                  width: hd * 0.6, height: 4,
                  transform: [{ rotate: `${deg}deg` }, { scaleX: tongueScale }],
                }}>
                  <View style={{ position: 'absolute', left: 0, top: 1, width: '68%', height: 2.6, borderRadius: 999, backgroundColor: '#FF4D6D' }} />
                  <View style={{ position: 'absolute', right: 0, top: -2.5, width: '36%', height: 2.2, borderRadius: 999, backgroundColor: '#FF4D6D', transform: [{ rotate: '-24deg' }] }} />
                  <View style={{ position: 'absolute', right: 0, top: 3.5, width: '36%', height: 2.2, borderRadius: 999, backgroundColor: '#FF4D6D', transform: [{ rotate: '24deg' }] }} />
                </View>
              )}
              {/* head */}
              <LinearGradient
                pointerEvents="none"
                colors={[s.light, s.color, s.dark]}
                locations={[0, 0.5, 1]}
                start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
                style={{
                  position: 'absolute', left: hx - hd / 2, top: hy - hd / 2, width: hd, height: hd,
                  borderRadius: 999, overflow: 'hidden',
                  borderWidth: 2.5, borderColor: s.id === 0 ? '#FFFFFF' : s.dark,
                }}
              >
                <View style={{
                  position: 'absolute', left: '12%', top: '6%', width: '44%', height: '26%',
                  borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.6)', transform: [{ rotate: '-16deg' }],
                }} />
                {/* scale spots */}
                <View style={{ position: 'absolute', right: '14%', top: '30%', width: '16%', height: '16%', borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)', transform: [{ rotate: '45deg' }] }} />
                <View style={{ position: 'absolute', left: '16%', bottom: '16%', width: '13%', height: '13%', borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.14)', transform: [{ rotate: '45deg' }] }} />
              </LinearGradient>
              {/* snout */}
              <View pointerEvents="none" style={{
                position: 'absolute',
                left: hx + fwd.x * hd * 0.34 - hd * 0.27, top: hy + fwd.y * hd * 0.34 - hd * 0.2,
                width: hd * 0.54, height: hd * 0.4, borderRadius: 999,
                backgroundColor: s.belly, borderWidth: 1.4, borderColor: s.dark,
                transform: [{ rotate: `${deg}deg` }], overflow: 'hidden',
              }}>
                <View style={{ position: 'absolute', left: '10%', top: '8%', width: '46%', height: '34%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.75)' }} />
                {[-1, 1].map((sign) => (
                  <View key={sign} style={{
                    position: 'absolute', right: '14%', top: sign < 0 ? '24%' : '58%',
                    width: Math.max(2.4, hd * 0.07), height: Math.max(2.4, hd * 0.07),
                    borderRadius: 999, backgroundColor: s.dark,
                  }} />
                ))}
              </View>
              {cheek(1)}{cheek(-1)}
              {eye(1)}{eye(-1)}
              {/* crest: gold star for the player, coat dots for rivals */}
              {s.id === 0 ? (
                <View pointerEvents="none" style={{
                  position: 'absolute',
                  left: hx - fwd.x * hd * 0.42 - 11, top: hy - fwd.y * hd * 0.42 - 11,
                  width: 22, height: 22, alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name="star" size={20} color={C.gold} />
                </View>
              ) : [-1, 0, 1].map((k) => {
                const cx = hx - fwd.x * hd * 0.4 + side.x * k * hd * 0.24;
                const cy = hy - fwd.y * hd * 0.4 + side.y * k * hd * 0.24;
                const cd = hd * (k === 0 ? 0.24 : 0.18);
                return (
                  <View key={k} pointerEvents="none" style={{
                    position: 'absolute', left: cx - cd / 2, top: cy - cd / 2, width: cd, height: cd,
                    borderRadius: 999, backgroundColor: s.stripe, borderWidth: 1.4, borderColor: s.dark,
                  }} />
                );
              })}
              {s.id !== 0 && inView(head.x, head.y) && (
                <View pointerEvents="none" style={{
                  position: 'absolute', left: 0, top: 0, width: 92,
                  transform: [{ translateX: hx - 46 }, { translateY: hy - hd / 2 - 24 }],
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
                  paddingVertical: 2, borderRadius: 999,
                  backgroundColor: 'rgba(4,30,38,0.62)', borderWidth: 1.2, borderColor: s.color,
                }}>
                  <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: s.color, borderWidth: 1, borderColor: '#FFFFFF' }} />
                  <Text style={{ fontFamily: FONT, fontSize: 11.5, color: C.cream }}>{s.name} · {Math.floor(s.length)}</Text>
                </View>
              )}
            </React.Fragment>
          );
        })}

        {/* vignette + top sheen */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(3,22,28,0.38)', 'rgba(3,22,28,0)', 'rgba(3,22,28,0)', 'rgba(3,22,28,0.42)']}
          locations={[0, 0.22, 0.78, 1]}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
        <Sheen opacity={0.08} />

        {/* joystick */}
        {joy && joyKnob && (
          <>
            <View style={{
              position: 'absolute', left: 0, top: 0, width: 76, height: 76,
              transform: [{ translateX: joy.sx - 38 }, { translateY: joy.sy - 38 }],
              borderRadius: 999, borderWidth: 2, borderColor: 'rgba(255,224,130,0.65)',
              backgroundColor: 'rgba(6,50,58,0.35)',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <View style={{
                width: 52, height: 52, borderRadius: 999, borderWidth: 1.4,
                borderColor: 'rgba(255,255,255,0.35)', borderStyle: 'dashed',
              }} />
            </View>
            <LinearGradient
              colors={['#FFE9A8', '#FFC93C', '#D99A06']}
              start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }}
              style={{
                position: 'absolute', left: 0, top: 0, width: 36, height: 36,
                borderRadius: 999, borderWidth: 2, borderColor: '#FFF3B0', overflow: 'hidden',
                transform: [{ translateX: joyKnob.x - 18 }, { translateY: joyKnob.y - 18 }],
              }}
            >
              <View style={{ position: 'absolute', left: '16%', top: '10%', width: '42%', height: '30%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.85)' }} />
            </LinearGradient>
          </>
        )}

        {/* minimap */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(17,112,127,0.85)', 'rgba(6,50,58,0.85)']}
          start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }}
          style={{
            position: 'absolute', right: 10, top: 10, width: 58, height: 58, borderRadius: 999,
            borderWidth: 2, borderColor: 'rgba(255,224,130,0.75)', overflow: 'hidden',
          }}
        >
          <View style={{
            position: 'absolute', left: 13, top: 13, width: 28, height: 28, borderRadius: 999,
            borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
          }} />
          <View pointerEvents="none" style={{
            position: 'absolute', left: 0, right: 0, top: 21, alignItems: 'center',
          }}>
            <Icon name="star" size={13} color="rgba(255,224,130,0.75)" />
          </View>
          {w.snakes.filter((s) => s.alive).map((s) => (
            <View key={s.id} style={{
              position: 'absolute', left: 0, top: 0,
              width: s.id === 0 ? 9 : 6, height: s.id === 0 ? 9 : 6, borderRadius: 999,
              backgroundColor: s.id === 0 ? '#FFFFFF' : s.color,
              borderWidth: s.id === 0 ? 2 : 1, borderColor: s.id === 0 ? PLAYER_DEF.color : 'rgba(0,0,0,0.4)',
              transform: [
                { translateX: 29 + ((renderPts[s.id]?.[0] ?? s.pts[0]).x / ARENA_R) * 24 - (s.id === 0 ? 4.5 : 3) },
                { translateY: 29 + ((renderPts[s.id]?.[0] ?? s.pts[0]).y / ARENA_R) * 24 - (s.id === 0 ? 4.5 : 3) },
              ],
            }} />
          ))}
        </LinearGradient>
        </View>

        {/* overlays */}
        {status !== 'playing' && (
          <LinearGradient
            colors={['rgba(6,50,58,0.30)', 'rgba(4,30,38,0.62)']}
            start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }}
            style={{
              position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
              alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26,
            }}
          >
            <LinearGradient
              colors={['#11707F', '#0A4A57', '#06323A']}
              start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 1 }}
              style={{
                alignSelf: 'stretch', alignItems: 'center', gap: 13,
                paddingVertical: 20, paddingHorizontal: 18, borderRadius: 27,
                borderWidth: 2, borderColor: 'rgba(255,224,130,0.65)',
                borderTopColor: 'rgba(255,243,176,0.95)', borderBottomColor: 'rgba(0,0,0,0.6)',
                overflow: 'hidden',
                shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 16,
                shadowOffset: { width: 0, height: 8 }, elevation: 10,
              }}
            >
              <Sheen opacity={0.14} />
              <Sparkle size={17} style={{ position: 'absolute', left: 14, top: 12 }} />
              <Sparkle size={12} color="#FFFFFF" style={{ position: 'absolute', right: 16, top: 18 }} />
              <Banner text={status === 'ready' ? 'Arena Snake' : status === 'paused' ? 'Paused' : status === 'won' ? 'Level cleared!' : `Score ${score}`} />
              <Text style={{ fontFamily: FONT, color: C.cream, fontSize: 14, textAlign: 'center', paddingHorizontal: 8 }}>
                {status === 'ready'
                  ? `${w.snakes.length - 1} rival snakes are in the arena. Reach length ${goal} to clear the level!`
                  : status === 'paused' ? 'Take a breather.' : msg}
              </Text>
              {status === 'won' ? (
                <>
                  <Btn gold label="Next Level" onPress={nextLevel} />
                  <Btn small label="Keep Playing" onPress={keepPlaying} />
                </>
              ) : status === 'paused'
                ? <Btn gold label="Resume" onPress={() => setStatusBoth('playing')} />
                : <Btn gold label={status === 'ready' ? 'Play' : 'Play again'} onPress={() => reset(true)} />}
            </LinearGradient>
          </LinearGradient>
        )}
      </View>

      <View style={msgSlot}>
        {status === 'playing' || status === 'ready' || status === 'won'
          ? <Text style={msgText}>{msg}</Text>
          : <Text style={msgText}>{status === 'paused' ? 'Paused' : `Best this session: ${Math.max(best, score)}`}</Text>}
      </View>

      <Row>
        <Pressable
          onPressIn={() => { btnBoostRef.current = true; syncBoost(); }}
          onPressOut={() => { btnBoostRef.current = false; syncBoost(); }}
          style={{
            borderRadius: 19, overflow: 'hidden', borderWidth: 2,
            borderColor: boosting ? '#FFF3B0' : 'rgba(255,224,130,0.5)',
            borderBottomColor: boosting ? '#8A6A10' : 'rgba(0,0,0,0.55)',
            shadowColor: boosting ? C.gold : '#000',
            shadowOpacity: boosting ? 0.85 : 0.4, shadowRadius: boosting ? 12 : 6,
            shadowOffset: { width: 0, height: 4 }, elevation: boosting ? 9 : 5,
          }}
        >
          <LinearGradient
            colors={boosting ? ['#FFE9A8', '#FFC93C', '#D99A06'] : ['#17A2B0', '#0E7C86', '#0A4A57']}
            start={{ x: 0, y: 0 }} end={{ x: 0.4, y: 1 }}
            style={{ paddingVertical: 12, paddingHorizontal: 22 }}
          >
            <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '42%', backgroundColor: 'rgba(255,255,255,0.28)' }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <TriMark dir="right" size={11} color={boosting ? C.ink : C.cream} />
              <TriMark dir="right" size={11} color={boosting ? C.ink : C.cream} />
              <Text style={{
                fontFamily: FONT, fontSize: 16, letterSpacing: 0.6, marginLeft: 5,
                color: boosting ? C.ink : C.cream,
                textShadowColor: boosting ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)',
                textShadowRadius: 2, textShadowOffset: { width: 0, height: 1 },
              }}>BOOST</Text>
            </View>
          </LinearGradient>
        </Pressable>
        {status === 'playing'
          ? <Btn label="Pause" onPress={() => { btnBoostRef.current = false; joyBoostRef.current = false; syncBoost(); joyRef.current = null; alphaRef.current = 1; setStatusBoth('paused'); }} />
          : <Btn label="Restart" onPress={() => reset(true)} />}
      </Row>
      <Text style={hintText}>Drag anywhere to steer · push far or hold BOOST to speed up (costs length) · make rivals crash into you!</Text>
      {splash}
    </View>
  );
}
