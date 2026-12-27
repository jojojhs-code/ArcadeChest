import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2 } from '../theme';
import { Banner, Btn, Pill, Row, playGameSound } from '../ui';
import { LevelBar, useLevel, useMotivation } from '../progress';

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
const hintText = { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center', paddingHorizontal: 6 } as const;
const msgSlot = { height: 38, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' } as const;
const msgText = { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center' } as const;

/* ================================================================== */
/* 1. BOLT SORT — nuts & bolts colour sort                             */
/* ================================================================== */

const NUT_CAP = 4; // nuts per bolt
/** Faceted enamel-over-metal palette: deep / body / light / rim per colour. */
const NUT_COLORS = [
  { deep: '#8F1D12', dark: '#D63A2A', body: '#FF5A4E', light: '#FF9A8A', edge: '#FFC4B8', glyph: '●' },
  { deep: '#8A4A00', dark: '#E07B0C', body: '#FF9F2E', light: '#FFC46B', edge: '#FFDFA8', glyph: '▲' },
  { deep: '#8A6D00', dark: '#E0B400', body: '#FFD93C', light: '#FFEC8A', edge: '#FFF3B0', glyph: '★' },
  { deep: '#0B5C33', dark: '#1DA85E', body: '#3DDC84', light: '#8BF0B4', edge: '#BFF7D4', glyph: '■' },
  { deep: '#065E6E', dark: '#0EA5C4', body: '#22D3EE', light: '#7DEAF7', edge: '#BDF3FB', glyph: '◆' },
  { deep: '#1E3A8A', dark: '#335FE0', body: '#4D7CFE', light: '#93B4FF', edge: '#C4D6FF', glyph: '♥' },
  { deep: '#47168F', dark: '#7A3BE0', body: '#9B5CFF', light: '#C29AFF', edge: '#DEC9FF', glyph: '✚' },
  { deep: '#8F1450', dark: '#E03A8C', body: '#FF5CAA', light: '#FF9CCB', edge: '#FFCFE4', glyph: '☾' },
  { deep: '#3F6212', dark: '#65A30D', body: '#A3E635', light: '#D9F99D', edge: '#ECFCCB', glyph: '✦' },
  { deep: '#701A75', dark: '#C026D3', body: '#E879F9', light: '#F5D0FE', edge: '#FAE8FF', glyph: '♣' },
  { deep: '#334155', dark: '#64748B', body: '#94A3B8', light: '#CBD5E1', edge: '#E2E8F0', glyph: '♠' },
  { deep: '#5C3317', dark: '#96502A', body: '#C2703D', light: '#E8A87C', edge: '#F5D3B3', glyph: '✕' },
];

/**
 * Level scaling (tier 0..9, +1 tier every 3 levels): 5 colours / 7 bolts
 * at tier 0-1, then 6, 7, 8, 8, 9, 10, 11, up to 12 colours / 14 bolts
 * at tier 9. Bolts are always colours + 2 spares, laid out in two rows
 * (max 7 per row), with nut width derived from the row so 14 bolts fit.
 */
const boltColorsForTier = (tier: number) => Math.min(12, 5 + Math.floor((tier * 7) / 9));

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

export function BoltSortGame() {
  const { tier, award } = useLevel('boltsort');
  const { noteSolve, celebrate, splash } = useMotivation();
  const avail = useAvail(366);

  const [puzzleTier, setPuzzleTier] = useState(tier);
  const colors = boltColorsForTier(puzzleTier);
  const [initial, setInitial] = useState<number[][]>(() => genBoltPuzzle(boltColorsForTier(tier)));
  const [pegs, setPegs] = useState<number[][]>(initial);
  const [sel, setSel] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [history, setHistory] = useState<number[][][]>([]);
  const [won, setWon] = useState(false);
  const [msg, setMsg] = useState('Tap a bolt, then tap where its top nuts should go.');
  const awardedColors = useRef<Set<number>>(new Set());
  const winAwarded = useRef(false);

  const newPuzzle = useCallback((t: number) => {
    const p = genBoltPuzzle(boltColorsForTier(t));
    setPuzzleTier(t);
    setInitial(p); setPegs(p); setSel(null); setMoves(0); setHistory([]);
    setWon(false); setMsg('Tap a bolt, then tap where its top nuts should go.');
    awardedColors.current = new Set(); winAwarded.current = false;
  }, []);

  // Level may load async after mount: if the player hasn't touched the
  // board yet and the real tier differs, deal a correctly-sized puzzle.
  useEffect(() => {
    if (tier !== puzzleTier && moves === 0 && history.length === 0 && !won) newPuzzle(tier);
  }, [tier, puzzleTier, moves, history.length, won, newPuzzle]);

  const restart = () => {
    setPegs(initial); setSel(null); setMoves(0); setHistory([]); setWon(false);
    setMsg('Fresh start — same puzzle. You have got this!');
  };

  const undo = () => {
    if (!history.length) return;
    setPegs(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setMoves((m) => Math.max(0, m - 1));
    setSel(null); setWon(false);
    setMsg('Undone. Try another route.');
  };

  const tapPeg = (i: number) => {
    if (won) return;
    if (sel === null) {
      if (!pegs[i].length) { playGameSound('boltsort', 'error'); setMsg('That bolt is empty — pick one with nuts.'); return; }
      if (isCompletePeg(pegs[i])) { playGameSound('boltsort', 'success'); setMsg('That bolt is finished and locked in.'); return; }
      setSel(i); playGameSound('boltsort', 'tap');
      return;
    }
    if (sel === i) { setSel(null); playGameSound('boltsort', 'tap'); return; }
    const src = pegs[sel]; const dst = pegs[i];
    const g = topGroup(src);
    const space = NUT_CAP - dst.length;
    const legal = space > 0 && (dst.length === 0 || dst[dst.length - 1] === g.color);
    if (!legal) {
      playGameSound('boltsort', 'error');
      if (dst.length && !isCompletePeg(dst)) { setSel(i); setMsg('Nuts only stack on the same colour — switched bolts.'); }
      else setMsg(space <= 0 ? 'That bolt is full.' : 'Nuts only stack on the same colour or a spare bolt.');
      return;
    }
    const k = Math.min(g.count, space);
    const next = pegs.map((p) => [...p]);
    const nuts = next[sel].splice(next[sel].length - k, k);
    next[i].push(...nuts);
    const newMoves = moves + 1;
    setHistory([...history, pegs]);
    setPegs(next); setSel(null); setMoves(newMoves);

    const completedNow = isCompletePeg(next[i]) && !isCompletePeg(dst);
    if (isSolved(next)) {
      setWon(true);
      playGameSound('boltsort', 'win');
      celebrate('All sorted!');
      if (!winAwarded.current) {
        winAwarded.current = true;
        const par = colors * 8;
        award(20 + colors * 6 + clamp(par - newMoves, 0, 20));
      }
      setMsg(`Sorted in ${newMoves} moves! Tap New for the next puzzle.`);
    } else if (completedNow) {
      playGameSound('boltsort', 'success');
      noteSolve();
      if (!awardedColors.current.has(g.color)) { awardedColors.current.add(g.color); award(4); }
      setMsg('One bolt finished! Keep going.');
    } else {
      playGameSound('boltsort', 'drop');
      setMsg(hasUsefulMove(next) ? '' : 'No useful moves left — Undo or Restart!');
    }
  };

  const sortedCount = pegs.filter(isCompletePeg).length;
  const perRow = Math.ceil(pegs.length / 2);
  const rows = [pegs.slice(0, perRow), pegs.slice(perRow)];
  // Exact fit: bay = nutW + 10, rows sit inside 8px board padding, so
  // perRow bays + gaps never exceed the board even at 7 per row (14 bolts).
  const rowGap = perRow >= 6 ? 6 : 8;
  const nutW = clamp(Math.floor((avail.w - 16 - (perRow - 1) * rowGap) / perRow) - 10, 26, perRow <= 3 ? 88 : 66);
  // board container = 8*nutH + 92 (peg chrome, base plates, padding);
  // also cap nut height near nut width so hex caps stay proportional
  // when many bolts make nuts narrow.
  const nutH = clamp(Math.min(Math.floor((avail.h - 92) / (2 * NUT_CAP)), Math.floor(nutW * 1.05)), 22, 42);

  const renderPeg = (peg: number[], idx: number) => {
    const complete = isCompletePeg(peg);
    const selected = sel === idx;
    const g = topGroup(peg);
    const slots = Array.from({ length: NUT_CAP }, (_, s) => peg[NUT_CAP - 1 - s]); // top slot first
    const bayW = nutW + 10;
    const bayH = nutH * NUT_CAP + 10;
    const rodH = nutH * NUT_CAP - 2;
    const threads = Math.max(4, Math.floor(rodH / 7));
    return (
      <Pressable key={idx} onPress={() => tapPeg(idx)} style={{ width: bayW, alignItems: 'center' }}>
        <LinearGradient
          colors={complete
            ? ['#8A6A10', '#5C4A08', '#3A2E05']
            : selected
              ? ['#14586B', '#0C4254', '#072F3B']
              : ['#0A3D4B', '#072E3A', '#05222B']}
          start={{ x: 0, y: 0 }} end={{ x: 0.25, y: 1 }}
          style={{
            width: bayW, height: bayH, alignItems: 'center', justifyContent: 'flex-end',
            borderRadius: 14, borderWidth: 2,
            borderColor: complete ? C.gold : selected ? '#FFE082' : 'rgba(255,224,130,0.28)',
            borderTopColor: complete || selected ? '#FFF3B0' : 'rgba(255,255,255,0.35)',
            paddingBottom: 6,
            shadowColor: selected || complete ? C.gold : '#000',
            shadowOpacity: selected ? 0.75 : complete ? 0.55 : 0.35,
            shadowRadius: selected ? 12 : 6,
            shadowOffset: { width: 0, height: selected ? 0 : 3 }, elevation: selected ? 9 : 4,
          }}
        >
          {/* recessed-bay shading + selected light beam (clipped) */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 12, overflow: 'hidden' }}>
            <LinearGradient
              colors={['rgba(0,0,0,0.42)', 'rgba(0,0,0,0)', 'rgba(255,255,255,0.07)']}
              locations={[0, 0.3, 1]}
              style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
            />
            {selected && (
              <LinearGradient
                colors={['rgba(255,224,130,0.5)', 'rgba(255,201,60,0.16)', 'rgba(255,201,60,0.02)']}
                style={{ position: 'absolute', left: bayW * 0.14, right: bayW * 0.14, top: 0, bottom: 0 }}
              />
            )}
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: 'rgba(0,0,0,0.35)' }} />
            <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 3, backgroundColor: 'rgba(255,255,255,0.10)' }} />
          </View>

          {/* threaded steel bolt: shaft, diagonal thread ridges, tip, washer */}
          <View pointerEvents="none" style={{
            position: 'absolute', bottom: 5, left: (bayW - 11) / 2, width: 11, height: rodH, zIndex: 1,
          }}>
            <LinearGradient
              colors={['#47626B', '#9FBEC7', '#F4FBFC', '#B9D2D9', '#3D565F']}
              locations={[0, 0.3, 0.48, 0.72, 1]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={{ position: 'absolute', left: 0, right: 0, top: 4, bottom: 0, borderRadius: 5 }}
            />
            {Array.from({ length: threads }, (_, t) => (
              <View key={t} style={{
                position: 'absolute', left: -1.5, top: 7 + t * 7, width: 14, height: 2.4, borderRadius: 2,
                backgroundColor: 'rgba(38,66,74,0.55)', transform: [{ rotate: '-16deg' }],
              }} />
            ))}
            {/* chamfered tip */}
            <View style={{
              position: 'absolute', top: -1, left: 1.5, width: 8, height: 8, borderRadius: 2,
              backgroundColor: '#DCEBEE', borderWidth: 1, borderColor: '#7FA3AD',
              transform: [{ rotate: '45deg' }],
            }} />
          </View>
          <LinearGradient
            pointerEvents="none"
            colors={['#E8F4F6', '#8FB3BC', '#4E6A72']}
            start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
            style={{
              position: 'absolute', bottom: 2, left: bayW / 2 - nutW * 0.34, width: nutW * 0.68, height: 9,
              borderRadius: 999, borderWidth: 1, borderColor: 'rgba(6,50,58,0.5)', zIndex: 1,
            }}
          />

          {slots.map((color, s) => {
            const posFromBottom = NUT_CAP - 1 - s;
            if (color === undefined) {
              // ghost outline on the next landing slot only
              const isNext = posFromBottom === peg.length && !complete;
              return (
                <View key={s} style={{ height: nutH, width: nutW, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
                  {isNext && (
                    <View style={{
                      width: nutW * 0.82, height: nutH - 9, borderRadius: 7,
                      borderWidth: 1.6, borderStyle: 'dashed',
                      borderColor: selected ? 'rgba(255,224,130,0.0)' : 'rgba(255,255,255,0.34)',
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      alignItems: 'center', justifyContent: 'center',
                    }}>
                      <View style={{ width: 5, height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)' }} />
                    </View>
                  )}
                </View>
              );
            }
            const lifted = selected && posFromBottom >= peg.length - g.count;
            const def = NUT_COLORS[color];
            const nutBodyH = nutH - 3;
            const cap = nutBodyH; // hexagon point caps (rotated squares)
            const hole = clamp(nutH - 9, 14, 25);
            return (
              <View key={s} style={{
                width: nutW, height: nutBodyH, marginTop: 3, zIndex: lifted ? 4 : 2,
                transform: [{ translateY: lifted ? -9 : 0 }, { scale: lifted ? 1.06 : 1 }],
                shadowColor: lifted ? C.gold : '#000',
                shadowOpacity: lifted ? 0.85 : 0.42,
                shadowRadius: lifted ? 10 : 4,
                shadowOffset: { width: 0, height: lifted ? 5 : 3 }, elevation: lifted ? 10 : 5,
              }}>
                {/* hexagon point caps */}
                <View style={{
                  position: 'absolute', left: 0, top: 0, width: cap, height: cap, borderRadius: 3,
                  backgroundColor: def.dark, borderWidth: 1.4,
                  borderTopColor: def.edge, borderLeftColor: def.deep,
                  borderRightColor: def.deep, borderBottomColor: def.deep,
                  transform: [{ rotate: '45deg' }],
                }} />
                <View style={{
                  position: 'absolute', right: 0, top: 0, width: cap, height: cap, borderRadius: 3,
                  backgroundColor: def.deep, borderWidth: 1.4,
                  borderTopColor: def.dark, borderRightColor: '#1A1A1A',
                  borderLeftColor: def.deep, borderBottomColor: '#1A1A1A',
                  transform: [{ rotate: '45deg' }],
                }} />
                {/* faceted enamel body */}
                <LinearGradient
                  colors={[def.dark, def.light, def.body, def.body, def.dark]}
                  locations={[0, 0.26, 0.5, 0.78, 1]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.35 }}
                  style={{
                    position: 'absolute', left: cap / 2 - 1, right: cap / 2 - 1, top: 0, bottom: 0,
                    borderTopWidth: 2, borderTopColor: def.edge,
                    borderBottomWidth: 3, borderBottomColor: def.deep,
                    overflow: 'hidden',
                  }}
                >
                  {/* facet seams */}
                  <View style={{ position: 'absolute', left: '20%', top: 0, bottom: 0, width: 1.6, backgroundColor: 'rgba(0,0,0,0.20)' }} />
                  <View style={{ position: 'absolute', left: '20%', top: 0, bottom: 0, width: 1, marginLeft: 1.6, backgroundColor: 'rgba(255,255,255,0.35)' }} />
                  <View style={{ position: 'absolute', right: '20%', top: 0, bottom: 0, width: 1.6, backgroundColor: 'rgba(0,0,0,0.24)' }} />
                  {/* glossy top sheen + bottom shade */}
                  <View style={{
                    position: 'absolute', left: '10%', top: 2, width: '38%', height: '30%', borderRadius: 999,
                    backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-7deg' }],
                  }} />
                  <LinearGradient
                    colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.30)']}
                    style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '42%' }}
                  />
                </LinearGradient>
                {/* threaded centre hole with the colour glyph */}
                <View style={{
                  position: 'absolute', left: nutW / 2 - hole / 2, top: nutBodyH / 2 - hole / 2,
                  width: hole, height: hole, borderRadius: 999,
                  alignItems: 'center', justifyContent: 'center',
                  shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 2,
                  shadowOffset: { width: 0, height: 1 }, elevation: 3,
                }}>
                  <LinearGradient
                    colors={['#F4FBFC', '#9FBEC7', '#47626B']}
                    start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }}
                    style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 999 }}
                  />
                  <View style={{
                    width: hole * 0.74, height: hole * 0.74, borderRadius: 999,
                    backgroundColor: def.deep, borderWidth: 1.4, borderColor: 'rgba(0,0,0,0.45)',
                    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                  }}>
                    <View style={{
                      position: 'absolute', left: '8%', top: '4%', width: '52%', height: '34%',
                      borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)',
                    }} />
                    <Text style={{
                      fontFamily: FONT, fontSize: Math.max(8, hole * 0.44), color: '#FFF9E6',
                      textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 2,
                      textShadowOffset: { width: 0, height: 1 },
                    }}>{def.glyph}</Text>
                  </View>
                </View>
                {lifted && <Sparkle size={13} style={{ position: 'absolute', right: -3, top: -6 }} />}
                {complete && s === 0 && <Sparkle size={15} style={{ position: 'absolute', right: -4, top: -8 }} />}
                {complete && s === 0 && <Sparkle size={10} color="#FFFFFF" style={{ position: 'absolute', left: -3, top: 2 }} />}
              </View>
            );
          })}

          {selected && (
            <Text style={{
              position: 'absolute', top: 1, fontFamily: FONT, fontSize: 13, color: C.gold, zIndex: 5,
              textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 },
            }}>▼</Text>
          )}
        </LinearGradient>

        {/* riveted base plate */}
        <LinearGradient
          colors={complete ? ['#FFE9A8', '#FFC93C', '#D99A06'] : ['#155E6E', '#0A4250', '#062A33']}
          start={{ x: 0, y: 0 }} end={{ x: 0.3, y: 1 }}
          style={{
            marginTop: 4, width: nutW + 6, height: 20, borderRadius: 8,
            alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            borderWidth: 1.5, borderColor: complete ? '#FFF3B0' : 'rgba(255,224,130,0.4)',
            borderBottomColor: complete ? '#8A6A10' : 'rgba(0,0,0,0.55)',
            shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 4,
            shadowOffset: { width: 0, height: 2 }, elevation: 4,
          }}
        >
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 6, backgroundColor: 'rgba(255,255,255,0.22)' }} />
          {nutW >= 38 && <Screw size={6} style={{ position: 'absolute', left: 3, top: 6 }} />}
          {nutW >= 38 && <Screw size={6} style={{ position: 'absolute', right: 3, top: 6 }} />}
          <Text numberOfLines={1} style={{
            fontFamily: FONT, fontSize: nutW < 36 ? 9 : nutW < 48 ? 10.5 : 11.5,
            letterSpacing: nutW < 40 ? 0 : 0.8,
            color: complete ? C.ink : C.muted,
            textShadowColor: complete ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.6)',
            textShadowRadius: 1, textShadowOffset: { width: 0, height: 1 },
          }}>
            {complete ? '✓ DONE' : peg.length === 0 ? 'SPARE' : `${peg.length}/${NUT_CAP}`}
          </Text>
        </LinearGradient>
      </Pressable>
    );
  };

  return (
    <View style={wrap}>
      <LevelBar gameId="boltsort" />
      <Row>
        <Pill label="MOVES" value={moves} />
        <Pill label="SORTED" value={`${sortedCount}/${colors}`} />
        <Pill label="COLOURS" value={colors} />
      </Row>
      <LinearGradient
        colors={['#11707F', '#0A4A57', '#06323A']}
        start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{
          width: avail.w, borderWidth: 2, borderColor: 'rgba(255,224,130,0.55)',
          borderTopColor: 'rgba(255,243,176,0.9)', borderBottomColor: 'rgba(0,0,0,0.6)',
          borderRadius: 22, padding: 8, overflow: 'hidden',
          shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 }, elevation: 8,
        }}
      >
        {/* pegboard texture + sheen, behind the bays */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: 6, right: 6, top: 6, bottom: 6,
          flexDirection: 'row', flexWrap: 'wrap', gap: 17, opacity: 0.5,
        }}>
          {Array.from({ length: 96 }, (_, i) => (
            <View key={i} style={{
              width: 5, height: 5, borderRadius: 999,
              backgroundColor: 'rgba(0,0,0,0.22)',
              borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.20)',
            }} />
          ))}
        </View>
        <Sheen opacity={0.13} />
        <Screw size={8} style={{ position: 'absolute', left: 5, top: 5 }} />
        <Screw size={8} style={{ position: 'absolute', right: 5, top: 5 }} />
        <Screw size={8} style={{ position: 'absolute', left: 5, bottom: 5 }} />
        <Screw size={8} style={{ position: 'absolute', right: 5, bottom: 5 }} />
        <View style={{ gap: 8 }}>
          {rows.map((row, r) => (
            <View key={r} style={{ flexDirection: 'row', justifyContent: 'center', gap: rowGap }}>
              {row.map((peg, j) => renderPeg(peg, r * perRow + j))}
            </View>
          ))}
        </View>
      </LinearGradient>
      <View style={msgSlot}>
        {won ? <Banner text={`★ Sorted in ${moves} moves!`} /> : msg ? <Text style={msgText}>{msg}</Text> : null}
      </View>
      <Row>
        <Btn small label="↩ Undo" onPress={undo} disabled={!history.length} />
        <Btn small label="Restart" onPress={restart} />
        <Btn small gold label="New puzzle" onPress={() => newPuzzle(tier)} />
      </Row>
      <Text style={hintText}>Top nuts move together onto matching colours.</Text>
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

export function PetQueensGame() {
  const { tier, award } = useLevel('petqueens');
  const { celebrate, splash } = useMotivation();
  const avail = useAvail(376);

  const [puzzle, setPuzzle] = useState<QueensPuzzle>(() => genQueensPuzzle(queensSizeForTier(tier)));
  const [puzzleTier, setPuzzleTier] = useState(tier);
  const [cells, setCells] = useState<number[]>(() => new Array(puzzle.n * puzzle.n).fill(0));
  const [hinted, setHinted] = useState<Set<number>>(new Set());
  const [hintsUsed, setHintsUsed] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [won, setWon] = useState(false);
  const [msg, setMsg] = useState('Tap a square: ✕ note → pet → clear.');
  const winAwarded = useRef(false);
  const touched = useRef(false);
  const [hintTokens, setHintTokens] = useState(0);
  const hintBusyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    loadHintTokens().then((v) => { if (alive) setHintTokens(v); });
    return () => { alive = false; };
  }, []);

  const n = puzzle.n;
  const petCount = cells.filter((v) => v === 2).length;
  const conflicts = useMemo(() => queensConflicts(n, puzzle.regions, cells), [n, puzzle, cells]);
  const hintsLeft = Math.max(0, QUEENS_FREE_HINTS - hintsUsed);

  const newPuzzle = useCallback((t: number) => {
    const p = genQueensPuzzle(queensSizeForTier(t));
    setPuzzle(p); setPuzzleTier(t);
    setCells(new Array(p.n * p.n).fill(0));
    setHinted(new Set()); setHintsUsed(0); setMistakes(0); setWon(false);
    setMsg('Tap a square: ✕ note → pet → clear.');
    winAwarded.current = false; touched.current = false;
  }, []);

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

  const tapCell = (i: number) => {
    if (won) return;
    touched.current = true;
    const next = [...cells];
    next[i] = (next[i] + 1) % 3; // empty -> X -> pet -> empty
    setCells(next);
    playGameSound('petqueens', next[i] === 2 ? 'success' : 'tap');
    if (next[i] === 2) checkWin(next, false);
  };

  const hint = async () => {
    if (won || hintBusyRef.current) return;
    if (hintsLeft <= 0) {
      // Free hints exhausted: spend 1 hint token (fresh read, so a hub
      // rewarded-ad claim is honoured), else point at the hub.
      hintBusyRef.current = true;
      const tokens = await loadHintTokens();
      setHintTokens(tokens);
      if (tokens <= 0) {
        hintBusyRef.current = false;
        playGameSound('petqueens', 'error');
        setMsg('No free hints left — get hint tokens in the hub.');
        return;
      }
      await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
      setHintTokens(tokens - 1);
      hintBusyRef.current = false;
    }
    // Reveal a correct pet, preferring a row that has no pet yet.
    const rowsWithPet = new Set<number>();
    cells.forEach((v, i) => { if (v === 2) rowsWithPet.add(Math.floor(i / n)); });
    const candidates = puzzle.solution
      .map((c, r) => r * n + c)
      .filter((i) => cells[i] !== 2)
      .sort((a, b) => Number(rowsWithPet.has(Math.floor(a / n))) - Number(rowsWithPet.has(Math.floor(b / n))));
    if (!candidates.length) { setMsg('All the right pets are already placed!'); return; }
    const cell = pick(candidates.slice(0, Math.max(1, Math.ceil(candidates.length / 2))));
    const next = [...cells];
    next[cell] = 2;
    setCells(next);
    setHinted(new Set(hinted).add(cell));
    setHintsUsed(hintsUsed + 1);
    touched.current = true;
    playGameSound('petqueens', 'success');
    setMsg(`A queen belongs in row ${Math.floor(cell / n) + 1}.`);
    checkWin(next, false);
  };

  const clear = () => {
    setCells(new Array(n * n).fill(0));
    setHinted(new Set()); setWon(false);
    setMsg('Board cleared. Fresh eyes!');
  };

  // The board frame has a 2px border inside its width, so cells must
  // fit board - 4 or the last column wraps under the board (clipped).
  // Size the frame to the exact cell grid so no dark strip remains.
  const boardAvail = Math.floor(Math.min(avail.w, avail.h)) - 16;
  const cell = Math.floor((boardAvail - 4) / n);
  const board = cell * n + 4;
  const thick = '#4A2E3F';
  const thin = 'rgba(74,46,63,0.20)';

  return (
    <View style={wrap}>
      <LevelBar gameId="petqueens" />
      <Row>
        <Pill label="PETS" value={`${petCount}/${n}`} />
        <Pill label="HINTS" value={hintsLeft} />
        <Pill label="CHECKS ✕" value={mistakes} />
      </Row>
      <LinearGradient
        colors={['#FFE9A8', '#D99A06', '#0A4A57', '#06323A']}
        locations={[0, 0.35, 0.75, 1]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{
          width: board + 8, height: board + 8, padding: 4, borderRadius: 18,
          borderWidth: 2, borderColor: 'rgba(255,243,176,0.85)', borderBottomColor: 'rgba(0,0,0,0.6)',
          shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 }, elevation: 9,
        }}
      >
        <View style={{
          width: board, height: board, flexDirection: 'row', flexWrap: 'wrap',
          borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: '#4A2E3F',
          backgroundColor: '#4A2E3F',
        }}>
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

                {v === 1 && (
                  <View style={{
                    width: cell * 0.58, height: cell * 0.58, borderRadius: 999,
                    backgroundColor: 'rgba(255,252,245,0.38)', borderWidth: 1.4,
                    borderColor: 'rgba(74,46,63,0.20)',
                    alignItems: 'center', justifyContent: 'center',
                    shadowColor: '#4A2E3F', shadowOpacity: 0.25, shadowRadius: 3,
                    shadowOffset: { width: 0, height: 2 }, elevation: 2,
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
                  </View>
                )}
                {v === 2 && (
                  <View style={{ width: cell * 0.92, height: cell * 0.92 }}>
                    {(bad || hinted.has(i)) && (
                      <View style={{
                        position: 'absolute', left: -2, right: -2, top: -2, bottom: -2, borderRadius: 999,
                        borderWidth: 3, borderColor: bad ? C.red : C.gold,
                        backgroundColor: bad ? 'rgba(255,80,70,0.14)' : 'rgba(255,201,60,0.16)',
                        shadowColor: bad ? C.red : C.gold, shadowOpacity: 0.8, shadowRadius: 7,
                        shadowOffset: { width: 0, height: 0 }, elevation: 5,
                      }} />
                    )}
                    <PetFace size={cell * 0.92} tinted={bad} variant={reg} />
                    {bad && (
                      <View style={{
                        position: 'absolute', right: -1, top: -1, width: Math.max(13, cell * 0.3), height: Math.max(13, cell * 0.3),
                        borderRadius: 999, backgroundColor: C.red, borderWidth: 1.6, borderColor: '#FFFFFF',
                        alignItems: 'center', justifyContent: 'center',
                      }}>
                        <Text style={{ fontFamily: FONT, fontSize: Math.max(9, cell * 0.2), color: '#FFFFFF' }}>!</Text>
                      </View>
                    )}
                    {hinted.has(i) && !bad && (
                      <Sparkle size={cell * 0.3} style={{ position: 'absolute', left: -2, top: -2 }} />
                    )}
                    {won && <Sparkle size={cell * 0.34} color="#FFFFFF" style={{ position: 'absolute', right: 0, bottom: cell * 0.08 }} />}
                  </View>
                )}
              </Pressable>
            );
          })}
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
      <View style={msgSlot}>
        {won ? <Banner text="★ Purrfect — all queens placed!" /> : <Text style={msgText}>{msg}</Text>}
      </View>
      <Row>
        <Btn small label={hintsLeft > 0 ? `Hint (${hintsLeft})` : `Hint·${hintTokens}`} onPress={hint} disabled={won} />
        <Btn small gold label="Check" onPress={() => checkWin(cells, true)} disabled={won} />
        <Btn small label="Clear" onPress={clear} />
        <Btn small label="New" onPress={() => newPuzzle(tier)} />
      </Row>
      <Text style={hintText}>One pet per row, column & colour — never touching.</Text>
      {splash}
    </View>
  );
}

/* ================================================================== */
/* 3. ARENA SNAKE — smooth arena snake vs AI rivals                    */
/*                                                                     */
/* Sim lives entirely in refs, stepped from requestAnimationFrame;   */
/* React state is only a throttled (~30fps) frame counter + status,  */
/* so rendering never drives the simulation. Segments/orbs are       */
/* absolutely-positioned Views, culled to the camera viewport.        */
/* ================================================================== */

type Pt = { x: number; y: number };
type Orb = { x: number; y: number; r: number; value: number; color: string; light?: string };
type ArenaSnake = {
  id: number; name: string; color: string; stripe: string;
  light: string; dark: string; belly: string;
  pts: Pt[]; angle: number; targetAngle: number;
  length: number; alive: boolean; respawnAt: number;
  thinkAt: number; wander: number; boostUntil: number;
};

const ARENA_R = 700;          // circular arena radius (world units)
const VIEW_W = 560;           // world units across the viewport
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
    thinkAt: Math.random() * 0.2, wander: angle, boostUntil: 0,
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
    return { ...p, r: 4.5 + Math.random() * 3, value: 0.65, color, light };
  });
  return { time: 0, snakes, orbs, kills: 0, dropTimer: 0, milestone: 0 };
}

export function ArenaSnakeGame() {
  const { tier, award } = useLevel('arenasnake');
  const { noteSolve, splash } = useMotivation();
  const avail = useAvail(368);
  const board = Math.floor(avail.square);
  const scale = board / VIEW_W;

  const worldRef = useRef<ArenaWorld>(makeWorld(tier));
  const worldTierRef = useRef(tier);
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const [status, setStatus] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready');
  const statusRef = useRef(status);
  const [, setFrame] = useState(0);
  const [msg, setMsg] = useState('Drag to steer. Eat orbs, grow long, and don’t hit a rival!');
  const [best, setBest] = useState(0);
  const [boosting, setBoosting] = useState(false);
  const boostRef = useRef(false);
  const joyRef = useRef<{ sx: number; sy: number; cx: number; cy: number } | null>(null);
  const awardRef = useRef(award);
  awardRef.current = award;
  const deathAwarded = useRef(false);
  const lastEatSound = useRef(0);
  const boardRef = useRef(board);
  boardRef.current = board;

  const setStatusBoth = (s: typeof status) => { statusRef.current = s; setStatus(s); };

  const reset = useCallback((play: boolean) => {
    worldRef.current = makeWorld(tierRef.current);
    worldTierRef.current = tierRef.current;
    deathAwarded.current = false;
    boostRef.current = false; setBoosting(false);
    joyRef.current = null;
    setMsg('Drag to steer. Eat orbs, grow long, and don’t hit a rival!');
    setStatusBoth(play ? 'playing' : 'ready');
    setFrame((f) => f + 1);
  }, []);

  // Level may load async after mount: rebuild the not-yet-started arena
  // at the real tier so the rival count/lengths shown are correct.
  useEffect(() => {
    if (status === 'ready' && worldTierRef.current !== tier) reset(false);
  }, [tier, status, reset]);

  /* ---------------- simulation ---------------- */

  const killSnake = useCallback((w: ArenaWorld, s: ArenaSnake, killer: ArenaSnake | null) => {
    if (!s.alive) return;
    s.alive = false;
    // Body becomes a trail of rich orbs for whoever is nearby.
    for (let i = 0; i < s.pts.length; i += 2) {
      w.orbs.push({ x: s.pts[i].x, y: s.pts[i].y, r: 7, value: 1.5, color: s.color, light: s.light });
    }
    if (w.orbs.length > 240) w.orbs.splice(0, w.orbs.length - 240);
    if (s.id === 0) {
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
        playGameSound('arenasnake', 'success');
        noteSolve();
        setMsg(`★ ${s.name} crashed into you! Scoop up the orbs!`);
      }
    }
  }, [noteSolve]);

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
          const a = Math.random() * Math.PI * 2;
          const head = { x: Math.cos(a) * (ARENA_R - 190), y: Math.sin(a) * (ARENA_R - 190) };
          const fresh = makeSnake(s.id, s, head, a + Math.PI / 2, arenaAiRespawnLength(t));
          Object.assign(s, fresh);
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
            w.orbs.push({ x: tail.x, y: tail.y, r: 5.5, value: 0.8, color: PLAYER_DEF.color, light: PLAYER_DEF.light });
          }
        }
      }
      // Player 138+6/tier u/s; rivals get +2/tier on top (138 -> 210).
      const speed = (baseSpeed + (isPlayer ? 0 : t * 2)) * (boostingNow ? 1.72 : 1);
      s.angle = angleTurn(s.angle, s.targetAngle, (isPlayer ? 4.4 : 3.5 + t * 0.06) * dt);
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
            w.orbs.push({ ...p, r: 4.5 + Math.random() * 3, value: 0.65, color, light });
          }
          if (s.id === 0) {
            if (w.time - lastEatSound.current > 0.09) { // orb clusters shouldn't machine-gun the sound
              lastEatSound.current = w.time;
              playGameSound('arenasnake', 'eat');
            }
            const mile = Math.floor(s.length / 30);
            if (mile > w.milestone) {
              w.milestone = mile;
              noteSolve();
              setMsg(`Length ${Math.floor(s.length)}! The rivals are getting nervous…`);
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
  }, [aiThink, killSnake, noteSolve]);

  useEffect(() => {
    if (status !== 'playing') return;
    let raf = 0;
    let last = 0;
    let lastRender = 0;
    const loop = (now: number) => {
      if (statusRef.current !== 'playing') return;
      if (!last) { last = now; lastRender = now; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (dt > 0) step(dt);
      if (now - lastRender >= 33) { // ~30fps render throttle
        lastRender = now;
        setFrame((f) => f + 1);
      }
      if (statusRef.current === 'playing') raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [status, step]);

  /* ---------------- input: drag joystick / tap to steer ---------------- */

  const steerTo = useCallback((x: number, y: number) => {
    const player = worldRef.current.snakes[0];
    const c = boardRef.current / 2;
    const dx = x - c; const dy = y - c;
    if (Math.hypot(dx, dy) < 16) return;
    player.targetAngle = Math.atan2(dy, dx);
  }, []);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => statusRef.current === 'playing',
    onMoveShouldSetPanResponder: () => statusRef.current === 'playing',
    onPanResponderGrant: (e) => {
      const { locationX, locationY } = e.nativeEvent;
      joyRef.current = { sx: locationX, sy: locationY, cx: locationX, cy: locationY };
      steerTo(locationX, locationY); // a plain tap steers toward the tap
      setFrame((f) => f + 1);
    },
    onPanResponderMove: (e) => {
      const { locationX, locationY } = e.nativeEvent;
      const joy = joyRef.current;
      if (!joy) return;
      joy.cx = locationX; joy.cy = locationY;
      const dx = locationX - joy.sx; const dy = locationY - joy.sy;
      if (Math.hypot(dx, dy) > 14) {
        worldRef.current.snakes[0].targetAngle = Math.atan2(dy, dx);
      }
    },
    onPanResponderRelease: () => { joyRef.current = null; setFrame((f) => f + 1); },
    onPanResponderTerminate: () => { joyRef.current = null; },
  }), [steerTo]);

  /* ---------------- render ---------------- */

  const w = worldRef.current;
  const player = w.snakes[0];
  const cam = player.pts[0] ?? { x: 0, y: 0 };
  const score = Math.floor(Math.max(0, player.length - 16) * 12) + w.kills * 60;
  const toX = (x: number) => (x - cam.x) * scale + board / 2;
  const toY = (y: number) => (y - cam.y) * scale + board / 2;
  const inView = (x: number, y: number, m = 40) =>
    Math.abs(x - cam.x) < VIEW_W / 2 + m && Math.abs(y - cam.y) < VIEW_W / 2 + m;

  const gridLines: React.ReactNode[] = [];
  const g0 = Math.floor((cam.x - VIEW_W / 2) / 100) * 100;
  for (let gx = g0; gx < cam.x + VIEW_W / 2; gx += 100) {
    const major = ((gx % 300) + 300) % 300 === 0;
    gridLines.push(<View key={`v${gx}`} style={{ position: 'absolute', left: toX(gx), top: 0, width: major ? 2 : 1.2, height: board, backgroundColor: major ? 'rgba(255,224,130,0.10)' : 'rgba(255,255,255,0.055)' }} />);
  }
  const g1 = Math.floor((cam.y - VIEW_W / 2) / 100) * 100;
  for (let gy = g1; gy < cam.y + VIEW_W / 2; gy += 100) {
    const major = ((gy % 300) + 300) % 300 === 0;
    gridLines.push(<View key={`h${gy}`} style={{ position: 'absolute', left: 0, top: toY(gy), width: board, height: major ? 2 : 1.2, backgroundColor: major ? 'rgba(255,224,130,0.10)' : 'rgba(255,255,255,0.055)' }} />);
  }
  // dotted texture at grid intersections
  const gridDots: React.ReactNode[] = [];
  for (let gx = g0; gx < cam.x + VIEW_W / 2; gx += 100) {
    for (let gy = g1; gy < cam.y + VIEW_W / 2; gy += 100) {
      gridDots.push(
        <View key={`d${gx}-${gy}`} style={{
          position: 'absolute', left: toX(gx) - 2.5, top: toY(gy) - 2.5, width: 5, height: 5,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.13)',
          borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.18)',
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
        position: 'absolute', left: toX(tx) - 8, top: toY(ty) - 2.5, width: 16, height: 5,
        borderRadius: 999, backgroundColor: i % 2 === 0 ? C.gold : '#FF6B57',
        borderWidth: 0.8, borderColor: 'rgba(6,50,58,0.5)',
        transform: [{ rotate: `${(a * 180) / Math.PI + 90}deg` }],
      }} />,
    );
  }
  const playerBoosting = player.alive && boostRef.current && player.length > 15;

  const joy = joyRef.current;
  const joyKnob = joy ? (() => {
    const dx = joy.cx - joy.sx; const dy = joy.cy - joy.sy;
    const d = Math.hypot(dx, dy);
    const cl = d > 34 ? 34 / d : 1;
    return { x: joy.sx + dx * cl, y: joy.sy + dy * cl };
  })() : null;

  return (
    <View style={wrap}>
      <LevelBar gameId="arenasnake" />
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="LENGTH" value={Math.floor(player.length)} />
        <Pill label="K.O.s" value={w.kills} />
      </Row>

      <View
        {...pan.panHandlers}
        style={{
          width: board, height: board, borderRadius: 22, overflow: 'hidden',
          backgroundColor: '#041E26', borderWidth: 2, borderColor: 'rgba(255,224,130,0.6)',
          borderTopColor: 'rgba(255,243,176,0.9)', borderBottomColor: 'rgba(0,0,0,0.65)',
          shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 14,
          shadowOffset: { width: 0, height: 7 }, elevation: 9,
        }}
      >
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
            position: 'absolute',
            left: toX(-ARENA_R), top: toY(-ARENA_R),
            width: ARENA_R * 2 * scale, height: ARENA_R * 2 * scale, borderRadius: ARENA_R * scale,
            borderWidth: 6, borderColor: C.gold,
            shadowColor: C.gold, shadowOpacity: 0.55, shadowRadius: 16,
            shadowOffset: { width: 0, height: 0 }, elevation: 6,
          }}
        />
        {[0.68, 0.4].map((f) => (
          <View key={f} pointerEvents="none" style={{
            position: 'absolute',
            left: toX(-ARENA_R * f), top: toY(-ARENA_R * f),
            width: ARENA_R * 2 * f * scale, height: ARENA_R * 2 * f * scale,
            borderRadius: ARENA_R * f * scale,
            borderWidth: 2, borderColor: 'rgba(255,255,255,0.14)',
          }} />
        ))}
        {/* danger glow just inside the wall */}
        <View pointerEvents="none" style={{
          position: 'absolute',
          left: toX(-ARENA_R + 10), top: toY(-ARENA_R + 10),
          width: (ARENA_R - 10) * 2 * scale, height: (ARENA_R - 10) * 2 * scale,
          borderRadius: (ARENA_R - 10) * scale,
          borderWidth: 9, borderColor: 'rgba(255,107,87,0.20)',
        }} />
        {pools.map((p, i) => (
          <View key={i} pointerEvents="none" style={{
            position: 'absolute', left: toX(p.x - p.r), top: toY(p.y - p.r * 0.72),
            width: p.r * 2 * scale, height: p.r * 1.44 * scale, borderRadius: 999,
            backgroundColor: p.c, transform: [{ rotate: `${i * 37}deg` }],
          }} />
        ))}
        {/* centre medallion */}
        {inView(0, 0, 130) && (
          <View pointerEvents="none" style={{
            position: 'absolute', left: toX(-64), top: toY(-64),
            width: 128 * scale, height: 128 * scale, borderRadius: 999,
            borderWidth: 2.5, borderColor: 'rgba(255,224,130,0.55)',
            backgroundColor: 'rgba(6,50,58,0.28)', alignItems: 'center', justifyContent: 'center',
          }}>
            <View style={{
              width: 84 * scale, height: 84 * scale, borderRadius: 999,
              borderWidth: 1.6, borderColor: 'rgba(255,255,255,0.3)',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <Text style={{
                fontFamily: FONT, fontSize: Math.max(18, 44 * scale), color: 'rgba(255,224,130,0.8)',
                textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 2 },
              }}>★</Text>
            </View>
          </View>
        )}
        {gridLines}
        {gridDots}
        {ticks}

        {/* glowing gem orbs */}
        {w.orbs.filter((o) => inView(o.x, o.y)).map((o, i) => {
          const d = Math.max(6, o.r * 2 * scale);
          const big = o.value > 1.2;
          return (
            <View key={i} pointerEvents="none" style={{
              position: 'absolute', left: toX(o.x) - d, top: toY(o.y) - d, width: d * 2, height: d * 2,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <View style={{
                position: 'absolute', width: d * (big ? 2.1 : 1.8), height: d * (big ? 2.1 : 1.8),
                borderRadius: 999, backgroundColor: o.color, opacity: 0.22,
              }} />
              <LinearGradient
                colors={['#FFFFFF', o.light ?? '#FFFFFF', o.color, o.color]}
                locations={[0, 0.32, 0.72, 1]}
                start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
                style={{
                  width: d, height: d, borderRadius: 999, overflow: 'hidden',
                  borderWidth: 1.4, borderColor: 'rgba(255,255,255,0.9)',
                  shadowColor: o.color, shadowOpacity: 0.9, shadowRadius: 6,
                  shadowOffset: { width: 0, height: 0 }, elevation: 4,
                }}
              >
                <View style={{
                  position: 'absolute', left: '16%', top: '10%', width: '40%', height: '30%',
                  borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.95)', transform: [{ rotate: '-18deg' }],
                }} />
                <View style={{
                  position: 'absolute', left: 0, right: 0, bottom: 0, height: '38%',
                  backgroundColor: 'rgba(0,0,0,0.18)',
                }} />
              </LinearGradient>
              {big && <Sparkle size={d * 0.85} color="#FFFFFF" style={{ position: 'absolute', right: d * 0.28, top: d * 0.24 }} />}
            </View>
          );
        })}

        {/* boost trail particles behind the player */}
        {playerBoosting && player.pts.filter((_, i) => i >= 2 && i % 3 === 2 && i < 26).map((p, k) => {
          const wob = Math.sin(w.time * 22 + k * 1.7) * 9;
          const px = toX(p.x) + Math.cos(player.angle + Math.PI / 2) * wob;
          const py = toY(p.y) + Math.sin(player.angle + Math.PI / 2) * wob;
          const d = Math.max(3, 11 - k * 1.1);
          return (
            <View key={k} pointerEvents="none" style={{
              position: 'absolute', left: px - d / 2, top: py - d / 2, width: d, height: d,
              borderRadius: 999, backgroundColor: k % 2 === 0 ? C.gold : PLAYER_DEF.stripe,
              opacity: 0.85 - k * 0.09,
              shadowColor: C.gold, shadowOpacity: 0.9, shadowRadius: 7,
              shadowOffset: { width: 0, height: 0 }, elevation: 4,
            }} />
          );
        })}

        {/* snakes, tail first so heads draw on top */}
        {w.snakes.filter((s) => s.alive).map((s) => {
          const baseR = snakeRadius(s) * scale;
          const segs: React.ReactNode[] = [];
          // soft ground shadow under the body
          for (let i = s.pts.length - 1; i >= 1; i -= 3) {
            const p = s.pts[i];
            if (!inView(p.x, p.y)) continue;
            const taper = 0.45 + 0.55 * (1 - i / Math.max(1, s.pts.length));
            const d = baseR * 2 * taper;
            segs.push(
              <View key={`sh${i}`} pointerEvents="none" style={{
                position: 'absolute', left: toX(p.x) - d / 2, top: toY(p.y) - d / 2 + baseR * 0.55,
                width: d, height: d * 0.82, borderRadius: 999, backgroundColor: 'rgba(3,22,28,0.30)',
              }} />,
            );
          }
          for (let i = s.pts.length - 1; i >= 1; i--) {
            const p = s.pts[i];
            if (!inView(p.x, p.y)) continue;
            const taper = 0.45 + 0.55 * (1 - i / Math.max(1, s.pts.length));
            const d = baseR * 2 * taper;
            const fill = i % 4 === 0 ? s.stripe : i % 4 === 2 ? s.belly : s.color;
            segs.push(
              <View key={i} pointerEvents="none" style={{
                position: 'absolute', left: toX(p.x) - d / 2, top: toY(p.y) - d / 2,
                width: d, height: d, borderRadius: 999, backgroundColor: fill,
                borderWidth: 1, borderColor: s.dark,
                borderTopWidth: Math.max(2, d * 0.16), borderTopColor: s.light,
                borderBottomWidth: Math.max(2.4, d * 0.2), borderBottomColor: s.dark,
                overflow: 'hidden',
              }}>
                {i % 3 === 0 && (
                  <View style={{
                    position: 'absolute', left: '14%', top: '8%', width: '42%', height: '28%',
                    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-16deg' }],
                  }} />
                )}
                {i % 4 === 0 && (
                  <View style={{
                    position: 'absolute', left: '38%', top: '34%', width: '24%', height: '24%',
                    borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)', transform: [{ rotate: '45deg' }],
                  }} />
                )}
              </View>,
            );
          }
          const head = s.pts[0];
          const hd = baseR * 2.2;
          const hx = toX(head.x); const hy = toY(head.y);
          const fwd = { x: Math.cos(s.angle), y: Math.sin(s.angle) };
          const side = { x: -fwd.y, y: fwd.x };
          const deg = (s.angle * 180) / Math.PI;
          const tongueOut = Math.floor(w.time * 1.6 + s.id * 1.3) % 3 === 0;
          const eye = (sign: number) => {
            const ex = hx + (fwd.x * 0.34 + side.x * 0.44 * sign) * hd * 0.5;
            const ey = hy + (fwd.y * 0.34 + side.y * 0.44 * sign) * hd * 0.5;
            const ed = Math.max(6, hd * 0.34);
            return (
              <View key={sign} pointerEvents="none" style={{
                position: 'absolute', left: ex - ed / 2, top: ey - ed / 2, width: ed, height: ed,
                borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1.4, borderColor: s.dark,
                alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 2,
                shadowOffset: { width: 0, height: 1 }, elevation: 3,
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
              {tongueOut && (
                <View pointerEvents="none" style={{
                  position: 'absolute',
                  left: hx + fwd.x * hd * 0.62 - hd * 0.3, top: hy + fwd.y * hd * 0.62 - 2,
                  width: hd * 0.6, height: 4, transform: [{ rotate: `${deg}deg` }],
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
                  shadowColor: s.id === 0 ? PLAYER_DEF.color : '#000',
                  shadowOpacity: s.id === 0 ? 0.8 : 0.4, shadowRadius: s.id === 0 ? 10 : 5,
                  shadowOffset: { width: 0, height: 3 }, elevation: 6,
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
                <Text style={{
                  position: 'absolute',
                  left: hx - fwd.x * hd * 0.42 - 11, top: hy - fwd.y * hd * 0.42 - 13,
                  width: 22, textAlign: 'center', fontFamily: FONT, fontSize: 19, color: C.gold,
                  textShadowColor: 'rgba(138,106,16,0.9)', textShadowRadius: 4,
                  textShadowOffset: { width: 0, height: 1 },
                }}>★</Text>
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
                  position: 'absolute', left: hx - 46, top: hy - hd / 2 - 24, width: 92,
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
              position: 'absolute', left: joy.sx - 38, top: joy.sy - 38, width: 76, height: 76,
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
                position: 'absolute', left: joyKnob.x - 18, top: joyKnob.y - 18, width: 36, height: 36,
                borderRadius: 999, borderWidth: 2, borderColor: '#FFF3B0', overflow: 'hidden',
                shadowColor: C.gold, shadowOpacity: 0.8, shadowRadius: 8,
                shadowOffset: { width: 0, height: 2 }, elevation: 6,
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
            shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 6,
            shadowOffset: { width: 0, height: 3 }, elevation: 6,
          }}
        >
          <View style={{
            position: 'absolute', left: 13, top: 13, width: 28, height: 28, borderRadius: 999,
            borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
          }} />
          <Text style={{
            position: 'absolute', left: 0, right: 0, top: 20, textAlign: 'center',
            fontFamily: FONT, fontSize: 11, color: 'rgba(255,224,130,0.75)',
          }}>★</Text>
          {w.snakes.filter((s) => s.alive).map((s) => (
            <View key={s.id} style={{
              position: 'absolute',
              left: 29 + (s.pts[0].x / ARENA_R) * 24 - (s.id === 0 ? 4.5 : 3),
              top: 29 + (s.pts[0].y / ARENA_R) * 24 - (s.id === 0 ? 4.5 : 3),
              width: s.id === 0 ? 9 : 6, height: s.id === 0 ? 9 : 6, borderRadius: 999,
              backgroundColor: s.id === 0 ? '#FFFFFF' : s.color,
              borderWidth: s.id === 0 ? 2 : 1, borderColor: s.id === 0 ? PLAYER_DEF.color : 'rgba(0,0,0,0.4)',
              shadowColor: s.color, shadowOpacity: 0.9, shadowRadius: 4,
              shadowOffset: { width: 0, height: 0 }, elevation: 3,
            }} />
          ))}
        </LinearGradient>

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
                paddingVertical: 20, paddingHorizontal: 18, borderRadius: 22,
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
              <Banner text={status === 'ready' ? '★ Arena Snake' : status === 'paused' ? 'Paused' : `Score ${score}`} />
              <Text style={{ fontFamily: FONT, color: C.cream, fontSize: 14, textAlign: 'center', paddingHorizontal: 8 }}>
                {status === 'ready'
                  ? `${w.snakes.length - 1} rival snakes are in the arena. Out-grow them all!`
                  : status === 'paused' ? 'Take a breather.' : msg}
              </Text>
              {status === 'paused'
                ? <Btn gold label="▶ Resume" onPress={() => setStatusBoth('playing')} />
                : <Btn gold label={status === 'ready' ? '▶ Play' : '↻ Play again'} onPress={() => reset(true)} />}
            </LinearGradient>
          </LinearGradient>
        )}
      </View>

      <View style={msgSlot}>
        {status === 'playing' || status === 'ready'
          ? <Text style={msgText}>{msg}</Text>
          : <Text style={msgText}>{status === 'paused' ? 'Paused' : `Best this session: ${Math.max(best, score)}`}</Text>}
      </View>

      <Row>
        <Pressable
          onPressIn={() => { boostRef.current = true; setBoosting(true); }}
          onPressOut={() => { boostRef.current = false; setBoosting(false); }}
          style={{
            borderRadius: 16, overflow: 'hidden', borderWidth: 2,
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
            <Text style={{
              fontFamily: FONT, fontSize: 16, letterSpacing: 0.6,
              color: boosting ? C.ink : C.cream,
              textShadowColor: boosting ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.5)',
              textShadowRadius: 2, textShadowOffset: { width: 0, height: 1 },
            }}>≫ BOOST</Text>
          </LinearGradient>
        </Pressable>
        {status === 'playing'
          ? <Btn label="Pause" onPress={() => { boostRef.current = false; setBoosting(false); setStatusBoth('paused'); }} />
          : <Btn label="↻ Restart" onPress={() => reset(true)} />}
      </Row>
      <Text style={hintText}>Drag anywhere to steer · hold BOOST to speed up (costs length) · make rivals crash into you!</Text>
      {splash}
    </View>
  );
}
