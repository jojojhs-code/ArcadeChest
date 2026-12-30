import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, buzz, interstitialPlacementForLabel, loadJSON, playGameSound, rnd, saveJSON, shuffle } from '../ui';
import { setTension } from '../juice';
import { useLevel, useMotivation } from '../progress';
import { showInterstitialAdAsync, showRewardedAd } from '../ads';
import { RotateMark, TriMark } from '../icons';
import { hasNoAdsEntitlement } from '../adsConfig';
import { burst } from '../fx';

/**
 * Arrow Escape, Maze Roller and Helix Bounce.
 *
 * One-screen layout: the app shell reserves ~128px (header + padding), so each
 * board/stage is sized from BOTH width and remaining height. On 393x852 boards
 * use the full width; on 360x640 they shrink instead of scrolling.
 */
const V = {
  board: '#FFFBF0', boardEdge: '#E9DFFC', cellA: '#FFFFFF', cellB: '#F3EFFF',
  cream: '#FFF7E0', ink: '#0B4A57', cyan: '#22B8E6', teal: '#12C2B2',
  green: '#2ED573', gold: '#FFB800', orange: '#FF9F2E', pink: '#FF6FA5',
  red: '#FF5A4E', coral: '#FF6B57', purple: '#9B6BFF', blue: '#3FA9F5', muted: '#4E7A85',
};

/* ---- premium shading helpers (visual only) ---- */
function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/** amt > 0 lightens toward white, amt < 0 deepens toward black.
 *  Cached: shade() runs per segment/segment-layer on every animation
 *  frame, and the same (colour, amount) pairs recur constantly. */
const shadeCache = new Map<string, string>();
function shade(hex: string, amt: number): string {
  const key = hex + '|' + amt.toFixed(3);
  const hit = shadeCache.get(key);
  if (hit) return hit;
  const [r, g, b] = rgb(hex);
  const t = amt >= 0 ? 255 : 0;
  const p = Math.abs(amt);
  const mix = (c: number) => Math.round(c + (t - c) * p);
  const out = `rgb(${mix(r)},${mix(g)},${mix(b)})`;
  if (shadeCache.size > 512) shadeCache.clear();
  shadeCache.set(key, out);
  return out;
}

/* ---- smooth-motion helpers (shared by all three games) ---- */
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
/** Zero velocity at both ends, peak speed mid-way: no launch jolt and
 *  no hard stop, so a slide reads as one continuous glide. */
const easeInOutSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
/** Gentle launch that keeps gathering speed (arrow escape): starts
 *  from rest, ends at full pace as the tail leaves the board. */
const easeLaunch = (t: number) => {
  const x = clamp01(t);
  return x * x * (2.2 - 1.2 * x);
};
/** Frame-rate independent exponential smoothing factor for a rate
 *  (per second): value += (target - value) * damp(rate, dt). */
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
function alpha(hex: string, a: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
/** Deterministic 0..1 from an index, for painted speckles / stars. */
const hash01 = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Soft specular gloss blob for the top of a glossy surface. */
function Gloss({ w, h, opacity = 0.55 }: { w: number; h: number; opacity?: number }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[`rgba(255,255,255,${opacity})`, 'rgba(255,255,255,0)']}
      start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }}
      style={{
        position: 'absolute', top: h * 0.05, left: w * 0.09,
        width: w * 0.82, height: h * 0.46, borderRadius: h * 0.3,
      }}
    />
  );
}

function useBoard(reserve: number, cap = 444) {
  const { width, height } = useWindowDimensions();
  // Boards are the hero (shell owns scenery/header): claim nearly the
  // full width instead of leaving a wide quiet margin either side.
  const bw = Math.max(216, Math.min(cap, Math.min(width, 480) - 18));
  const board = Math.max(216, Math.min(bw, height - reserve));
  return { bw, board, width, height, compact: height < 700 };
}

function Overlay({ text, tone }: { text: string; tone: 'gold' | 'red' | 'teal' }) {
  return (
    <View pointerEvents="none" style={styles.overlay}>
      <Banner text={text} tone={tone} />
    </View>
  );
}

/** Render bottom controls (18/19/20): white Hint + Undo circles with
 *  teal glyphs and labels, big gold Next pill. Next stays bright like
 *  the renders; it is disabled (not dimmed) until the level is won.
 *  Ad placement is fired with the original Btn label, as Helix does. */
function fireAd(label: string) {
  const placement = interstitialPlacementForLabel(label);
  if (placement) void showInterstitialAdAsync(placement);
}
function CircleBtn({ label, adLabel, disabled, onPress, children }: {
  label: string; adLabel: string; disabled?: boolean;
  onPress: () => void; children: React.ReactNode;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      disabled={disabled}
      onPress={() => { buzz(); onPress(); fireAd(adLabel); }}
      style={{ alignItems: 'center', gap: 1, opacity: disabled ? 0.45 : 1 }}>
      <View style={{
        width: 60, height: 60, borderRadius: 999, backgroundColor: '#FFFFFF',
        borderWidth: 2.5, borderColor: '#12B5A5', borderBottomWidth: 4.5, borderBottomColor: '#0E9C8F',
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
        shadowColor: '#0B7C86', shadowOpacity: 0.3, shadowRadius: 7,
        shadowOffset: { width: 0, height: 4 }, elevation: 5,
      }}>
        <View pointerEvents="none" style={{
          position: 'absolute', left: '10%', right: '10%', top: 3, height: 14,
          borderRadius: 999, backgroundColor: 'rgba(190,245,235,0.85)',
        }} />
        {children}
      </View>
      <Text style={{ fontFamily: FONT, fontSize: 12, color: '#0B7C86' }}>{label}</Text>
    </Pressable>
  );
}
function BulbMark() {
  return (
    <View pointerEvents="none" style={{ width: 30, height: 34, alignItems: 'center' }}>
      <View style={{
        width: 23, height: 23, borderRadius: 12, backgroundColor: '#12B5A5',
        borderWidth: 2, borderColor: '#0E9C8F', alignItems: 'center',
      }}>
        <View style={{ width: 7, height: 5, borderRadius: 3, marginTop: 3, backgroundColor: 'rgba(255,255,255,0.9)' }} />
      </View>
      <View style={{ width: 11, height: 4, borderRadius: 2, marginTop: 1, backgroundColor: '#0E9C8F' }} />
      <View style={{ width: 8, height: 3, borderRadius: 2, marginTop: 1.5, backgroundColor: '#0E9C8F' }} />
      {[[-13, 2, '-40deg'], [13, 2, '40deg'], [0, -6, '0deg']].map(([dx, dy, rot], i) => (
        <View key={i} style={{
          position: 'absolute', left: 13 + (dx as number), top: 4 + (dy as number),
          width: 3.5, height: 8, borderRadius: 2, backgroundColor: '#12B5A5',
          transform: [{ rotate: rot as string }],
        }} />
      ))}
    </View>
  );
}
function NextPill({ enabled, onPress }: { enabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Next Level"
      disabled={!enabled}
      onPress={() => { buzz(); onPress(); fireAd('Next Level'); }}
      style={{ flex: 1, marginLeft: 14 }}>
      <View style={{
        height: 60, borderRadius: 999, overflow: 'hidden',
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
        backgroundColor: '#FFB800', borderWidth: 2.5, borderColor: '#FFE9A8',
        borderBottomWidth: 4.5, borderBottomColor: '#C47F02',
        shadowColor: '#C47F02', shadowOpacity: 0.4, shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 }, elevation: 6,
      }}>
        <LinearGradient pointerEvents="none" colors={['#FFD93C', '#FFB800', '#F59E0B']}
          start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View pointerEvents="none" style={{
          position: 'absolute', left: '8%', right: '8%', top: 3, height: 14,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.6)',
        }} />
        <Text style={{
          fontFamily: FONT, fontSize: 22, color: '#FFFFFF',
          textShadowColor: 'rgba(122,82,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
        }}>Next</Text>
        <TriMark dir="right" size={16} color="#FFFFFF" />
        <TriMark dir="right" size={16} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}
/** Quiet secondary action riding inside the board corner. */
function CornerPill({ label, onPress, side }: {
  label: string; onPress: () => void; side: 'left' | 'right';
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      onPress={() => { buzz(); onPress(); fireAd(label); }}
      style={{
        position: 'absolute', bottom: 8, zIndex: 30,
        left: side === 'left' ? 8 : undefined,
        right: side === 'right' ? 8 : undefined,
        backgroundColor: 'rgba(255,255,255,0.88)', borderRadius: 999,
        borderWidth: 1.5, borderColor: 'rgba(18,165,150,0.45)',
        paddingVertical: 3, paddingHorizontal: 10,
      }}>
      <Text style={{ fontFamily: FONT, fontSize: 10.5, color: '#0B4A57' }}>{label}</Text>
    </Pressable>
  );
}

/** Big friendly direction button (pad rows stay one row tall on small phones). */
function PadBtn({ label, onPress, size = 52, children }: {
  label: string; onPress: () => void; size?: number; children: React.ReactNode;
}) {
  const s = useRef(new Animated.Value(1)).current;
  const spring = (to: number) =>
    Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 45, bounciness: 8 }).start();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      onPressIn={() => spring(0.88)} onPressOut={() => spring(1)}>
      <Animated.View style={[styles.padBtn, { width: size, height: size * 0.86, transform: [{ scale: s }] }]}>
        <LinearGradient colors={['#FFFFFF', '#FFF9EC', '#FFE9C9']}
          start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
        <Gloss w={size} h={size * 0.86} opacity={0.5} />
        <View pointerEvents="none" style={styles.padLip} />
        {children}
      </Animated.View>
    </Pressable>
  );
}

type Dir = 0 | 1 | 2 | 3; // up, down, left, right
const DELTA: { x: number; y: number }[] = [
  { x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 },
];
const DIR_TRI = ['up', 'down', 'left', 'right'] as const; // Dir index -> drawn triangle
const DIR_NAME = ['up', 'down', 'left', 'right'];

/* ================================================================== */
/* Arrow Escape — long winding arrows fill a dense portrait board.    */
/* Tap an arrow: if the ray from its head to the edge is clear of     */
/* other arrows it slides out head-first, body following its path;    */
/* a blocked tap costs one of 3 hearts.                               */
/*                                                                    */
/* Guaranteed solvable by reverse construction: arrows are placed in  */
/* reverse removal order, each new arrow's head ray clear of the      */
/* arrows already placed (which are removed after it). Removing in   */
/* the opposite order therefore always works, and removing any        */
/* movable arrow keeps the rest solvable, so the player can never     */
/* reach a dead board. Every generated puzzle is also run through     */
/* solveArrowPuzzle() before it is dealt.                             */
/*                                                                    */
/* Level scaling (level = prog.level, capped at 57): early boards are
 * short/simple, late boards long + complicated (Jad):
 *   L1  10x14, ~24 arrows, avg len ~4.5, max 7
 *   L20 11x16, avg len ~6, max 10
 *   L40 13x18, avg len ~7.6, max 13
 *   L57 14x21, ~28 arrows, avg len ~9, max 16, ~86% filled */
/*   L1  10x14, 22 arrows, avg len ~5.1, ~80% filled                  */
/*   L10 10x15, 23 arrows, avg len ~5.3                               */
/*   L20 11x16, 25 arrows, avg len ~5.6                               */
/*   L30 12x17, 28 arrows, avg len ~6.0                               */
/*   L40 13x18, 31 arrows, avg len ~6.2                               */
/*   L50 14x20, 35 arrows, avg len ~6.6                               */
/*   L57 14x21, 36 arrows, avg len ~6.8, ~83% filled                  */
/* ================================================================== */

type ArrowPath = { id: number; cells: number[]; dir: Dir; color: string };
type ArrowPuzzle = { cols: number; rows: number; arrows: ArrowPath[]; level: number };
// Render-18 rainbow, hues spread around the wheel (index order is
// roughly hue order) so the colouring pass can keep touching arrows
// far apart in hue, not merely different.
const ARROW_COLORS = ['#FF6B6B', '#FF8A3D', '#FFC93C', '#8BD450', '#3ED97E', '#14C8B8', '#4AA8FF', '#7C8CFF', '#A78BFA', '#FF7EB6'];
const ARROW_FREE_HINTS = 2;

function arrowConfig(level: number) {
  const L = Math.max(1, Math.min(57, level));
  const t = (L - 1) / 56;
  const cols = 10 + Math.min(4, Math.floor((L - 1) / 11));
  const rows = 14 + Math.min(7, Math.floor((L - 1) / 8));
  const fill = 0.78 + 0.08 * t;
  const avgLen = 4.5 + 4.5 * t; // Jad: long complicated paths as levels progress
  const targetCells = Math.round(cols * rows * fill);
  const count = Math.round(targetCells / avgLen);
  return { level: L, cols, rows, targetCells, count, lenMin: Math.round(3 + 3 * t), lenMax: Math.round(7 + 9 * t) };
}

/** Cells in the straight ray from a head cell to the board edge. */
function arrowRayCells(cols: number, rows: number, head: number, dir: Dir): number[] {
  const out: number[] = [];
  let x = (head % cols) + DELTA[dir].x;
  let y = Math.floor(head / cols) + DELTA[dir].y;
  while (x >= 0 && x < cols && y >= 0 && y < rows) {
    out.push(y * cols + x);
    x += DELTA[dir].x;
    y += DELTA[dir].y;
  }
  return out;
}

function dirBetween(a: number, b: number, cols: number): Dir {
  const dx = (b % cols) - (a % cols);
  const dy = Math.floor(b / cols) - Math.floor(a / cols);
  return DELTA.findIndex((v) => v.x === dx && v.y === dy) as Dir;
}

function arrowTurns(cells: number[], cols: number): number {
  let turns = 0;
  let prev = -1;
  for (let i = 1; i < cells.length; i++) {
    const d = dirBetween(cells[i - 1], cells[i], cols);
    if (prev >= 0 && d !== prev) turns++;
    prev = d;
  }
  return turns;
}

/**
 * Solver: greedily remove any arrow whose head ray is clear of the
 * remaining arrows. Returns a full removal order, or null if stuck.
 * Used to verify every generated puzzle before it is dealt.
 */
function solveArrowPuzzle(puzzle: ArrowPuzzle): number[] | null {
  const { cols, rows } = puzzle;
  const remaining = new Map(puzzle.arrows.map((a) => [a.id, a]));
  const occ = new Map<number, number>();
  puzzle.arrows.forEach((a) => a.cells.forEach((c) => occ.set(c, a.id)));
  const order: number[] = [];
  while (remaining.size) {
    let moved = false;
    for (const a of remaining.values()) {
      const head = a.cells[a.cells.length - 1];
      const clear = arrowRayCells(cols, rows, head, a.dir)
        .every((c) => occ.get(c) === undefined || occ.get(c) === a.id);
      if (!clear) continue;
      a.cells.forEach((c) => occ.delete(c));
      remaining.delete(a.id);
      order.push(a.id);
      moved = true;
      break;
    }
    if (!moved) return null;
  }
  return order;
}

/**
 * One winding self-avoiding walk for an arrow body, grown backwards
 * from the head. The first step back is opposite the head direction
 * (so the arrowhead continues the path), the walk never crosses its
 * own head ray, and it prefers turns and hugging walls/other arrows
 * so the board packs densely. Returns cells tail..head, or null.
 */
function genArrowWalk(
  cols: number, rows: number, occ: Map<number, number>,
  hx: number, hy: number, dir: Dir, wantLen: number, raySet: Set<number>,
): number[] | null {
  const path = [hy * cols + hx];
  const inPath = new Set(path);
  let budget = 420;
  const dfs = (): boolean => {
    if (path.length >= wantLen) return true;
    if (--budget < 0) return false;
    const cur = path[path.length - 1];
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    const prevDir = path.length > 1 ? dirBetween(path[path.length - 2], cur, cols) : dir;
    const dirs = path.length === 1 ? [((dir ^ 1) as Dir)] : shuffle([0, 1, 2, 3] as Dir[]);
    const scored: { ni: number; score: number }[] = [];
    for (const nd of dirs) {
      const nx = cx + DELTA[nd].x;
      const ny = cy + DELTA[nd].y;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (occ.has(ni) || inPath.has(ni) || raySet.has(ni)) continue;
      let adj = 0;
      let selfAdj = 0;
      for (let k = 0; k < 4; k++) {
        const ax = nx + DELTA[k].x;
        const ay = ny + DELTA[k].y;
        if (ax < 0 || ax >= cols || ay < 0 || ay >= rows || occ.has(ay * cols + ax)) adj++;
        else if (inPath.has(ay * cols + ax) && ay * cols + ax !== cur) selfAdj++;
      }
      const turn = nd !== prevDir ? 1 : 0;
      scored.push({ ni, score: turn * 2.2 + adj * 1.1 - selfAdj * 0.7 + Math.random() * 2.4 });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const s of scored) {
      path.push(s.ni);
      inPath.add(s.ni);
      if (dfs()) return true;
      path.pop();
      inPath.delete(s.ni);
      if (budget < 0) return false;
    }
    return false;
  };
  if (!dfs()) return null;
  return path.reverse(); // tail..head
}

function genArrows(level: number, depth = 0): ArrowPuzzle {
  const cfg = arrowConfig(level);
  const { cols, rows, count, targetCells } = cfg;
  const started = Date.now();
  let best: { cells: number[]; dir: Dir }[] = [];
  for (let attempt = 0; attempt < 24 && best.length < count; attempt++) {
    const occ = new Map<number, number>();
    const placedRays = new Set<number>();
    const arrows: { cells: number[]; dir: Dir }[] = [];
    const rebuild = () => {
      occ.clear();
      placedRays.clear();
      arrows.forEach((a, id) => {
        a.cells.forEach((c) => occ.set(c, id));
        arrowRayCells(cols, rows, a.cells[a.cells.length - 1], a.dir)
          .forEach((c) => placedRays.add(c));
      });
    };
    let backtracks = 0;
    let ok = true;
    for (let i = 0; i < count; i++) {
      const remaining = count - i;
      const avgRem = (targetCells - occ.size) / remaining;
      let want = Math.round(avgRem + (Math.random() * 3 - 1.5));
      want = Math.max(cfg.lenMin, Math.min(cfg.lenMax, want));
      if (i === count - 1) want = Math.max(4, Math.min(cfg.lenMax + 2, targetCells - occ.size));
      const progress = i / count;
      // Head candidates whose ray to the edge avoids arrows already
      // placed (the reverse-construction solvability condition).
      const heads: { x: number; y: number; dir: Dir; raySet: Set<number>; score: number }[] = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (occ.has(y * cols + x)) continue;
          for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
            const bx = x - DELTA[d].x;
            const by = y - DELTA[d].y;
            if (bx < 0 || bx >= cols || by < 0 || by >= rows || occ.has(by * cols + bx)) continue;
            const ray = arrowRayCells(cols, rows, y * cols + x, d);
            if (ray.some((c) => occ.has(c))) continue;
            const edgeDist = Math.min(x, y, cols - 1 - x, rows - 1 - y);
            heads.push({
              x, y, dir: d, raySet: new Set(ray),
              // Prefer heads with a real run to the edge early on: a head
              // already at the edge pointing out is a free move, and too
              // many of those make the opening board trivial. Late in
              // placement short rays are how the last arrows fit at all.
              score: Math.random() * 3
                + (progress < 0.5 ? edgeDist * 0.35 : -ray.length * 0.8)
                + Math.min(ray.length, 6) * 0.3 * (1 - progress)
                - (ray.length === 0 ? 7 : ray.length === 1 ? 3.5 : 0) * (1 - progress),
            });
          }
        }
      }
      let bestCand: { cells: number[]; dir: Dir; score: number } | null = null;
      if (heads.length) {
        heads.sort((a, b) => b.score - a.score);
        const candHeads = shuffle(heads.slice(0, Math.min(heads.length, 120))).slice(0, 40);
        for (const h of candHeads) {
          const cells = genArrowWalk(cols, rows, occ, h.x, h.y, h.dir, want, h.raySet);
          if (!cells) continue;
          const turns = arrowTurns(cells, cols);
          // Body cells sitting in placed arrows' rays block them:
          // that is what creates the "this one first" chains.
          let blocks = 0;
          cells.forEach((c) => { if (placedRays.has(c)) blocks++; });
          const cellSet = new Set(cells);
          let adj = 0;
          cells.forEach((c) => {
            const cx = c % cols;
            const cy = Math.floor(c / cols);
            for (let k = 0; k < 4; k++) {
              const ax = cx + DELTA[k].x;
              const ay = cy + DELTA[k].y;
              if (ax >= 0 && ax < cols && ay >= 0 && ay < rows
                && occ.has(ay * cols + ax) && !cellSet.has(ay * cols + ax)) adj++;
            }
          });
          const score = turns * 3 + blocks * 4 + adj * 0.35 + Math.random() * 3
            - (cells.length >= 5 && turns < 2 ? 8 : 0);
          if (!bestCand || score > bestCand.score) bestCand = { cells, dir: h.dir, score };
          if (turns >= 2 && blocks >= 2 && Math.random() < 0.35) break;
        }
        if (!bestCand) {
          // Shorter arrow, wider head pool, before giving up on this slot.
          for (const h of shuffle(heads).slice(0, 90)) {
            const cells = genArrowWalk(cols, rows, occ, h.x, h.y, h.dir, 4, h.raySet);
            if (cells) { bestCand = { cells, dir: h.dir, score: 0 }; break; }
          }
        }
      }
      if (!bestCand) {
        if (backtracks < 50 && arrows.length > 2) {
          backtracks++;
          arrows.splice(Math.max(0, arrows.length - 2));
          rebuild();
          i = arrows.length - 1;
          continue;
        }
        ok = false;
        break;
      }
      const id = arrows.length;
      bestCand.cells.forEach((c) => occ.set(c, id));
      arrowRayCells(cols, rows, bestCand.cells[bestCand.cells.length - 1], bestCand.dir)
        .forEach((c) => placedRays.add(c));
      arrows.push({ cells: bestCand.cells, dir: bestCand.dir });
    }
    if (arrows.length > best.length) best = arrows;
    if (ok && arrows.length === count) break;
    // Time-box generation on slower phones: a board 1-2 arrows short
    // of target is still dense and fully solvable.
    if (Date.now() - started > 450 && best.length >= count - 2) break;
  }
  // Colour greedily: each arrow takes the colour whose hue sits
  // farthest from every already-coloured arrow it touches (palette
  // index is hue order, so index distance is hue distance), with a
  // usage penalty so the whole rainbow gets used. Touching arrows
  // therefore never share a colour and rarely sit in neighbouring
  // hues (teal-on-green, orange-on-yellow) that merge visually.
  const occAll = new Map<number, number>();
  best.forEach((a, id) => a.cells.forEach((c) => occAll.set(c, id)));
  const neighbours: Set<number>[] = best.map(() => new Set<number>());
  best.forEach((a, id) => {
    a.cells.forEach((c) => {
      const cx = c % cols;
      const cy = Math.floor(c / cols);
      for (let k = 0; k < 4; k++) {
        const ax = cx + DELTA[k].x;
        const ay = cy + DELTA[k].y;
        if (ax < 0 || ax >= cols || ay < 0 || ay >= rows) continue;
        const nid = occAll.get(ay * cols + ax);
        if (nid !== undefined && nid !== id) neighbours[id].add(nid);
      }
    });
  });
  const usage = new Array<number>(ARROW_COLORS.length).fill(0);
  const colorIdx = new Array<number>(best.length).fill(-1);
  // Most-connected arrows first: they have the fewest good choices.
  const colourOrder = best.map((_, id) => id)
    .sort((p, q) => neighbours[q].size - neighbours[p].size);
  colourOrder.forEach((id) => {
    const taken = [...neighbours[id]]
      .map((nid) => colorIdx[nid]).filter((ci) => ci >= 0);
    let bestCi = 0;
    let bestScore = -Infinity;
    for (let ci = 0; ci < ARROW_COLORS.length; ci++) {
      const hueDist = taken.length
        ? Math.min(...taken.map((t) => {
          const d = Math.abs(t - ci);
          return Math.min(d, ARROW_COLORS.length - d);
        }))
        : ARROW_COLORS.length / 2;
      const score = hueDist * 10 - usage[ci] * 3 + Math.random() * 4;
      if (score > bestScore) { bestScore = score; bestCi = ci; }
    }
    colorIdx[id] = bestCi;
    usage[bestCi]++;
  });
  const arrows: ArrowPath[] = best.map((a, id) => ({
    id, cells: a.cells, dir: a.dir, color: ARROW_COLORS[colorIdx[id]],
  }));
  // Second pass: recolour any arrow that ended up matching a touching
  // neighbour, if a spare colour exists.
  const byIdColor = new Map(arrows.map((a) => [a.id, a]));
  arrows.forEach((a) => {
    const touching = new Set<string>();
    a.cells.forEach((c) => {
      const cx = c % cols;
      const cy = Math.floor(c / cols);
      for (let k = 0; k < 4; k++) {
        const ax = cx + DELTA[k].x;
        const ay = cy + DELTA[k].y;
        if (ax < 0 || ax >= cols || ay < 0 || ay >= rows) continue;
        const nid = occAll.get(ay * cols + ax);
        if (nid !== undefined && nid !== a.id) {
          const n = byIdColor.get(nid);
          if (n) touching.add(n.color);
        }
      }
    });
    if (touching.has(a.color)) {
      const spare = ARROW_COLORS.find((c) => !touching.has(c));
      if (spare) a.color = spare;
    }
  });
  const puzzle: ArrowPuzzle = { cols, rows, arrows, level: cfg.level };
  // Verify with the solver; reverse construction guarantees this
  // passes, but never deal a board the solver cannot clear, and
  // never deal a near-empty board (win only fires on the last slide,
  // so an empty board would be unwinnable). Retry a bounded number
  // of times, then fall back to a simple board that is solvable by
  // construction: straight arrows on alternate rows, heads at the
  // right edge pointing out, so every head ray is already clear.
  const solved = arrows.length >= 8 && solveArrowPuzzle(puzzle) !== null;
  if ((!solved || arrows.length < count - 4) && depth < 6) {
    return genArrows(level, depth + 1);
  }
  if (!solved) {
    const fb: ArrowPath[] = [];
    for (let y = 0; y < rows; y += 2) {
      const cells = [cols - 4, cols - 3, cols - 2, cols - 1].map((x) => y * cols + x);
      fb.push({ id: fb.length, cells, dir: 3, color: ARROW_COLORS[fb.length % ARROW_COLORS.length] });
    }
    return { cols, rows, arrows: fb, level: cfg.level };
  }
  return puzzle;
}

/** One winding rainbow arrow: smooth chunky tube with a big head,
 *  as in render 18. The body is drawn as straight runs joined by
 *  round joints (not per-cell capsules), so bends are one continuous
 *  tube with no scalloped seams. Layers, back to front: warm cast
 *  shadow, deep outline, saturated body, light crest band, dark
 *  lower band, white gloss streak, then the arrowhead (shadow,
 *  outline, face, lighter core, tip gloss). Light always comes from
 *  the top-left of the screen, whichever way a run travels.
 *  exitT (0..1) slides it out head-first, body following its path. */
const ArrowShape = React.memo(function ArrowShape({ arrow, cols, rows, cell, tone, exitT, ghost = false }: {
  arrow: ArrowPath; cols: number; rows: number; cell: number;
  tone: 'normal' | 'hint' | 'blocked'; exitT: number | null;
  /** Motion-trail copy: body + head only, a fraction of the layers,
   *  so the 60fps exit loop stays cheap. */
  ghost?: boolean;
}) {
  const base = arrow.cells.map((c) => ({
    x: (c % cols) + 0.5,
    y: Math.floor(c / cols) + 0.5,
  }));
  let pts = base;
  if (exitT !== null) {
    const headCell = arrow.cells[arrow.cells.length - 1];
    const hx = headCell % cols;
    const hy = Math.floor(headCell / cols);
    const ray = arrow.dir === 0 ? hy : arrow.dir === 1 ? rows - 1 - hy
      : arrow.dir === 2 ? hx : cols - 1 - hx;
    const travel = arrow.cells.length - 1 + ray + 1.4;
    const s = exitT * travel;
    const head = base[base.length - 1];
    const pointAt = (arc: number) => {
      if (arc <= base.length - 1) {
        const i = Math.min(base.length - 2, Math.floor(arc));
        const f = arc - i;
        return {
          x: base[i].x + (base[i + 1].x - base[i].x) * f,
          y: base[i].y + (base[i + 1].y - base[i].y) * f,
        };
      }
      const extra = arc - (base.length - 1);
      return { x: head.x + DELTA[arrow.dir].x * extra, y: head.y + DELTA[arrow.dir].y * extra };
    };
    pts = base.map((_, i) => pointAt(i + s));
  }
  const px = pts.map((p) => ({ x: p.x * cell, y: p.y * cell }));
  const color = tone === 'hint' ? V.gold : tone === 'blocked' ? V.red : arrow.color;
  // Tube ~0.67 of a cell (render 18): chunky, but a clear cream
  // channel stays between neighbouring arrows so each one reads as
  // its own arrow instead of merging into its neighbours.
  const thick = cell * (tone === 'hint' ? 0.46 : 0.38); // Jad: slimmer, solid, organized (was 0.67 fat)
  // Compress collinear cell points into straight runs; joints remain
  // only at the tail, the bends and the head.
  const joints = [px[0]];
  for (let i = 1; i < px.length - 1; i++) {
    const ax = px[i].x - px[i - 1].x;
    const ay = px[i].y - px[i - 1].y;
    const bx = px[i + 1].x - px[i].x;
    const by = px[i + 1].y - px[i].y;
    if (Math.abs(ax * by - ay * bx) > 0.01 || ax * bx + ay * by <= 0) joints.push(px[i]);
  }
  joints.push(px[px.length - 1]);
  const runs: { key: number; mx: number; my: number; len: number; ang: number; perpX: number; perpY: number }[] = [];
  for (let i = 0; i < joints.length - 1; i++) {
    const p = joints[i];
    const q = joints[i + 1];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 0.5) continue;
    const ux = (q.x - p.x) / len;
    const uy = (q.y - p.y) / len;
    // Perpendicular pointing to the shaded side (screen down/right);
    // the gloss side is its opposite (screen up/left) for every run.
    let perpX = -uy;
    let perpY = ux;
    if (perpY < -0.001 || (Math.abs(perpY) <= 0.001 && perpX < 0)) {
      perpX = -perpX;
      perpY = -perpY;
    }
    runs.push({
      key: i, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2, len,
      ang: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI, perpX, perpY,
    });
  }
  const headPt = px[px.length - 1];
  const headCx = headPt.x + DELTA[arrow.dir].x * cell * 0.3;
  const headCy = headPt.y + DELTA[arrow.dir].y * cell * 0.3;
  // Head ~1.55x the tube width (render 18), so direction reads at a
  // glance even on the densest high-level boards.
  const headW = cell * 0.68;
  const headLen = headW * 0.82;
  const stretch = exitT !== null ? 1 + Math.sin(Math.min(1, exitT) * Math.PI) * 0.14 : 1;
  const headRot = [0, 180, 270, 90][arrow.dir];
  const triangle = (size: number, fill: string) => (
    <View style={{
      width: 0, height: 0,
      borderLeftWidth: size / 2, borderRightWidth: size / 2,
      borderBottomWidth: size * 0.82,
      borderLeftColor: 'transparent', borderRightColor: 'transparent',
      borderBottomColor: fill,
      transform: [{ rotate: `${headRot}deg` }],
    }} />
  );
  // One tube layer at a given width/offset: run rectangles plus a
  // round joint at every bend/tail/head, all one solid colour so the
  // overlaps are invisible and the tube reads as a single shape.
  const tube = (w: number, fill: string, dx: number, dy: number, prefix: string) => [
    ...runs.map((r) => (
      <View key={prefix + 'r' + r.key} style={{
        position: 'absolute', left: r.mx - (r.len + 1) / 2 + dx, top: r.my - w / 2 + dy,
        width: r.len + 1, height: w, borderRadius: Math.min(w / 2, cell * 0.12),
        backgroundColor: fill,
        transform: [{ rotate: `${r.ang}deg` }],
      }} />
    )),
    ...joints.map((p, i) => (
      <View key={prefix + 'j' + i} style={{
        position: 'absolute', left: p.x - w / 2 + dx, top: p.y - w / 2 + dy,
        width: w, height: w, borderRadius: w / 2, backgroundColor: fill,
      }} />
    )),
  ];
  // A shading band along one side of every run, inset from the bends
  // so it fades into the joint instead of ending in a hard seam.
  const band = (side: number, off: number, h: number, inset: number, fill: string, prefix: string) =>
    runs.filter((r) => r.len > thick * 0.8).map((r) => {
      const len2 = Math.max(thick * 0.4, r.len - inset);
      return (
        <View key={prefix + r.key} style={{
          position: 'absolute',
          left: r.mx + r.perpX * side * off - len2 / 2,
          top: r.my + r.perpY * side * off - h / 2,
          width: len2, height: h, borderRadius: h / 2, backgroundColor: fill,
          transform: [{ rotate: `${r.ang}deg` }],
        }} />
      );
    });
  const headView = (withDetail: boolean) => (
    <View style={{
      position: 'absolute', left: headCx - headW / 2, top: headCy - headW / 2,
      width: headW, height: headW, alignItems: 'center', justifyContent: 'center',
      transform: [{ scaleX: DELTA[arrow.dir].x !== 0 ? stretch : 2 - stretch },
        { scaleY: DELTA[arrow.dir].y !== 0 ? stretch : 2 - stretch }],
    }}>
      {withDetail ? (
        <View style={{ position: 'absolute', top: cell * 0.1 }}>{triangle(headW * 1.1, 'rgba(146,110,60,0.32)')}</View>
      ) : null}
      {withDetail ? (
        <View style={{ position: 'absolute' }}>{triangle(headW * 1.12, shade(color, -0.26))}</View>
      ) : null}
      {triangle(headW, color)}
      {withDetail ? (
        <View style={{
          position: 'absolute',
          left: headW / 2 - headW * 0.31 + DELTA[arrow.dir].x * headLen * 0.1,
          top: headW / 2 - headW * 0.31 + DELTA[arrow.dir].y * headLen * 0.1,
          width: headW * 0.62, height: headW * 0.62,
          alignItems: 'center', justifyContent: 'center', opacity: 0.9,
        }}>
          {triangle(headW * 0.62, shade(color, 0.26))}
        </View>
      ) : null}
      {withDetail ? (
        <View style={{
          position: 'absolute',
          left: headW / 2 + DELTA[arrow.dir].x * headLen * 0.2 - cell * 0.16,
          top: headW / 2 + DELTA[arrow.dir].y * headLen * 0.2 - cell * 0.15,
          width: headW * 0.3, height: headW * 0.16, borderRadius: headW * 0.08,
          backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-18deg' }],
        }} />
      ) : null}
    </View>
  );
  if (ghost) {
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {tube(thick, color, 0, 0, 'g')}
        {headView(false)}
      </View>
    );
  }
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {tone === 'hint' ? tube(thick + cell * 0.3, '#FFE3A1', 0, 0, 'glow') : null}
      {/* cast shadow: solid warm tan, so run/joint overlaps never
          double-darken into seams */}
      {tube(thick + cell * 0.05, '#EAD9BC', cell * 0.03, cell * 0.1, 'cast')}
      {/* deep outline */}
      {tube(thick + cell * 0.09, shade(color, -0.27), 0, 0, 'out')}
      {/* saturated body */}
      {tube(thick, color, 0, 0, 'body')}
      {headView(true)}
    </View>
  );
});

/**
 * The one arrow currently sliding out (or back in on undo), animated
 * on its own rAF loop with local state. Keeping the per-frame state
 * here — instead of in the game component — means the dense board
 * (every other arrow + every tap target) does not re-render 60 times
 * a second; only this arrow does, so frames stop dropping and the
 * slide is continuous. `reverse` plays the same path backwards for
 * undo, so the arrow glides home instead of teleporting back.
 */
function ArrowSlideLayer({ arrow, cols, rows, cell, boardW, boardH, duration, reverse, onDone }: {
  arrow: ArrowPath; cols: number; rows: number; cell: number;
  boardW: number; boardH: number; duration: number; reverse: boolean;
  onDone: () => void;
}) {
  const [t, setT] = useState(reverse ? 1 : 0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    let raf = 0;
    let start = 0;
    let finished = false;
    const step = (now: number) => {
      if (!start) start = now;
      const raw = clamp01((now - start) / duration);
      // Out: launch easing (still moving as it leaves the board).
      // Back in: sine easing, so it settles into place from rest
      // instead of stopping dead at its home cells.
      const eased = reverse ? easeInOutSine(raw) : easeLaunch(raw);
      setT(reverse ? 1 - eased : eased);
      if (raw < 1) { raf = requestAnimationFrame(step); return; }
      if (!finished) { finished = true; doneRef.current(); }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // Mounted fresh for each slide (keyed by slide id in the parent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Trail ghosts lag the eased position by a fixed slice of the slide.
  const lag = reverse ? 0.045 : -0.045;
  const lag2 = reverse ? 0.09 : -0.09;
  const showTrail = reverse ? t < 0.98 : t > 0.02;
  const showTrail2 = reverse ? t < 0.96 : t > 0.04;
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: 0, top: 0, width: boardW, height: boardH, zIndex: 5,
    }}>
      {showTrail2 ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.16 }]}>
          <ArrowShape arrow={arrow} cols={cols} rows={rows} cell={cell}
            tone="normal" ghost exitT={clamp01(t + lag2)} />
        </View>
      ) : null}
      {showTrail ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.3 }]}>
          <ArrowShape arrow={arrow} cols={cols} rows={rows} cell={cell}
            tone="normal" ghost exitT={clamp01(t + lag)} />
        </View>
      ) : null}
      <ArrowShape arrow={arrow} cols={cols} rows={rows} cell={cell}
        tone="normal" exitT={t} />
    </View>
  );
}

/** Drawn hearts (no emoji): two lobes + a rotated square point. */
function Hearts({ hearts }: { hearts: number }) {
  const heart = (filled: boolean, key: number) => {
    const fill = filled ? '#FF5A6E' : '#F6DCE2';
    return (
      <View key={key} style={{ width: 17, height: 16 }}>
        <View style={{
          position: 'absolute', top: 0, left: 1, width: 8, height: 8,
          borderRadius: 4, backgroundColor: fill,
        }} />
        <View style={{
          position: 'absolute', top: 0, right: 1, width: 8, height: 8,
          borderRadius: 4, backgroundColor: fill,
        }} />
        <View style={{
          position: 'absolute', top: 4.5, left: 4.5, width: 8, height: 8,
          backgroundColor: fill, transform: [{ rotate: '45deg' }],
        }} />
        {filled ? (
          <View style={{
            position: 'absolute', top: 1.5, left: 3, width: 3.5, height: 2.5,
            borderRadius: 1.5, backgroundColor: 'rgba(255,255,255,0.75)',
          }} />
        ) : null}
      </View>
    );
  };
  return (
    <View style={{
      flexDirection: 'row', alignItems: 'center', gap: 3,
      backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999,
      borderWidth: 1.5, borderColor: 'rgba(18,165,150,0.35)',
      borderBottomColor: 'rgba(233,160,40,0.55)',
      paddingVertical: 5, paddingHorizontal: 11,
    }}>
      {[0, 1, 2].map((i) => heart(i < hearts, i))}
    </View>
  );
}

function arrowProofLevel(): number {
  try {
    const loc = (globalThis as { location?: { search?: string } }).location;
    const q = new URLSearchParams(loc?.search ?? '');
    if (q.get('proof') === '1') return Math.max(1, Math.min(57, Number(q.get('level')) || 1));
  } catch { /* native */ }
  return 0;
}
export function ArrowEscapeGame() {
  const prog = useLevel('arrowescape');
  const [proofLevel] = useState(arrowProofLevel);
  const { noteSolve, celebrate, splash } = useMotivation();
  const { bw, width, height, compact } = useBoard(262);
  const [levelSnap, setLevelSnap] = useState(proofLevel || 1);
  const [puzzle, setPuzzle] = useState<ArrowPuzzle>(() => genArrows(proofLevel || 1));
  const [alive, setAlive] = useState<number[]>(() => puzzle.arrows.map((a) => a.id));
  const [history, setHistory] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [hearts, setHearts] = useState(3);
  useEffect(() => { setTension(hearts===1 ? 0.9 : hearts===2 ? 0.45 : 0); return () => setTension(0); }, [hearts]);
  const [freeHints, setFreeHints] = useState(ARROW_FREE_HINTS);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintId, setHintId] = useState<number | null>(null);
  const [blockedId, setBlockedId] = useState<number | null>(null);
  // The arrow currently sliding (out, or back in on undo). Only its
  // identity lives here; the per-frame progress lives in
  // ArrowSlideLayer so the board itself stays still at 60fps.
  const [slide, setSlide] = useState<{ id: number; reverse: boolean; duration: number; seq: number } | null>(null);
  const [won, setWon] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState('Tap an arrow with a clear path out!');
  const lockRef = useRef(false);
  const advancingRef = useRef(false);
  const hintBusyRef = useRef(false);
  const winAwardedRef = useRef(false);
  const hintTimer = useRef<any>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const slideSeqRef = useRef(0);
  const boardGenRef = useRef(0); // bumped on restart/new: stale shake callbacks check it

  const newPuzzle = useCallback((level: number) => {
    boardGenRef.current++;
    const p = genArrows(level);
    setLevelSnap(p.level);
    setPuzzle(p);
    setAlive(p.arrows.map((a) => a.id));
    setHistory([]); setMoves(0); setHearts(3);
    setFreeHints(ARROW_FREE_HINTS); setHintsUsed(0);
    setHintId(null); setBlockedId(null); setSlide(null);
    setWon(false); setOver(false);
    setMsg('Tap an arrow with a clear path out!');
    lockRef.current = false;
    advancingRef.current = false;
    winAwardedRef.current = false;
  }, []);

  /** Solved -> Next Level: truly advance the persistent level, then
   *  deal a fresh, harder board at that new level. */
  const nextLevel = useCallback(async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;
    playGameSound('arrowescape', 'flip');
    const level = await prog.advance();
    newPuzzle(level);
  }, [prog, newPuzzle]);

  // Level loads async: if it arrives before the player has touched the
  // opening board, re-deal at the real level instead of the level-1 board.
  useEffect(() => {
    if (!proofLevel && prog.level > 1 && levelSnap === 1 && moves === 0 && history.length === 0 && !won) {
      newPuzzle(prog.level);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.level]);

  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current); }, []);

  const aliveSet = useMemo(() => new Set(alive), [alive]);
  const byId = useMemo(() => new Map(puzzle.arrows.map((a) => [a.id, a])), [puzzle]);
  const occupied = useMemo(() => {
    const m = new Map<number, number>();
    alive.forEach((id) => {
      const a = byId.get(id);
      if (a) a.cells.forEach((c) => m.set(c, id));
    });
    return m;
  }, [alive, byId]);

  const pathClear = useCallback((a: ArrowPath) => {
    const head = a.cells[a.cells.length - 1];
    return arrowRayCells(puzzle.cols, puzzle.rows, head, a.dir)
      .every((c) => occupied.get(c) === undefined || occupied.get(c) === a.id);
  }, [occupied, puzzle.cols, puzzle.rows]);

  const slideDuration = (a: ArrowPath) => {
    const head = a.cells[a.cells.length - 1];
    const ray = arrowRayCells(puzzle.cols, puzzle.rows, head, a.dir).length;
    return Math.min(840, 340 + (a.cells.length + ray) * 40);
  };

  const tap = (a: ArrowPath) => {
    if (lockRef.current || won || over || hearts <= 0 || !aliveSet.has(a.id)) return;
    setHintId(null);
    if (!pathClear(a)) {
      // Lock input for the shake: without this, rapid taps on a
      // blocked arrow each cost a heart, draining all 3 in <250ms.
      lockRef.current = true;
      const nextHearts = hearts - 1;
      setHearts(nextHearts);
      setBlockedId(a.id);
      setMsg(nextHearts > 0
        ? `Blocked! Another arrow is in the way ${DIR_NAME[a.dir]}.`
        : 'Blocked — that was your last heart!');
      playGameSound('arrowescape', 'error');
      const gen = boardGenRef.current;
      shake.setValue(0);
      Animated.sequence([
        Animated.timing(shake, { toValue: 1, duration: 45, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]).start(() => {
        if (boardGenRef.current !== gen) return; // new board meanwhile (it reset the lock)
        lockRef.current = false;
        setBlockedId((b) => (b === a.id ? null : b));
        if (nextHearts <= 0) setOver(true);
      });
      return;
    }
    lockRef.current = true;
    setBlockedId(null);
    playGameSound('arrowescape', 'move');
    // Duration scales with the full travel (body + run to the edge)
    // so longer arrows move at a similar speed, not a faster blur.
    setSlide({ id: a.id, reverse: false, duration: slideDuration(a), seq: ++slideSeqRef.current });
  };

  /** Runs once when ArrowSlideLayer reaches the end of its path. */
  const finishSlide = () => {
    if (!slide) return;
    const a = byId.get(slide.id);
    setSlide(null);
    lockRef.current = false;
    if (!a) return;
    if (slide.reverse) {
      setHistory(history.slice(0, -1));
      setAlive((prev) => (prev.includes(a.id) ? prev : [...prev, a.id]));
      return;
    }
    const next = alive.filter((id) => id !== a.id);
    setAlive(next);
    setHistory((h) => [...h, a.id]);
    setMoves((m) => m + 1);
    noteSolve();
    if (next.length === 0) {
      setWon(true);
      setMsg('Every arrow escaped!');
      playGameSound('arrowescape', 'win');
      celebrate('All clear!');
      if (!winAwardedRef.current) {
        winAwardedRef.current = true;
        prog.award(Math.min(75, Math.max(12, 24 + levelSnap - hintsUsed * 2)));
      }
    } else {
      setMsg(next.length === 1 ? 'One arrow left — you have got this!' : `${next.length} arrows to free.`);
      // Signature moment: an arrow just escaped (the last one is the
      // win, already covered centrally). Small sparkle in the arrow's
      // own colour at the edge it left through; burst() throttles
      // rapid escapes. Board top ~216px (shell + level bar + pills).
      const head = a.cells[a.cells.length - 1];
      const fx = a.dir === 2 ? 0 : a.dir === 3 ? 1 : ((head % puzzle.cols) + 0.5) / puzzle.cols;
      const fy = a.dir === 0 ? 0 : a.dir === 1 ? 1 : (Math.floor(head / puzzle.cols) + 0.5) / puzzle.rows;
      const cellPx = Math.min(bw / puzzle.cols, Math.max(300, height - (compact ? 252 : 262)) / puzzle.rows);
      burst('sparkle', {
        x: 0.5 + (fx - 0.5) * ((cellPx * puzzle.cols) / width),
        y: Math.max(0.05, Math.min(0.95, (216 + fy * cellPx * puzzle.rows) / height)),
        colors: [a.color, V.cream, V.gold], count: 14, power: 0.55,
      });
    }
  };

  const undo = () => {
    if (lockRef.current || won || over || !history.length) return;
    const last = history[history.length - 1];
    const a = byId.get(last);
    setHintId(null);
    setMsg('Arrow put back. Try a different order!');
    playGameSound('arrowescape', 'tap');
    if (!a) {
      setHistory(history.slice(0, -1));
      setAlive((prev) => [...prev, last]);
      return;
    }
    // Glide back in along the exact path it left by — no teleport.
    lockRef.current = true;
    setSlide({ id: a.id, reverse: true, duration: slideDuration(a), seq: ++slideSeqRef.current });
  };

  const restart = () => {
    if (lockRef.current) return;
    boardGenRef.current++;
    setAlive(puzzle.arrows.map((a) => a.id));
    setHistory([]); setMoves(0); setHearts(3);
    setFreeHints(ARROW_FREE_HINTS);
    setHintId(null); setBlockedId(null); setWon(false); setOver(false);
    setMsg('Same puzzle, fresh start — 3 hearts!');
    playGameSound('arrowescape', 'flip');
    // winAwardedRef intentionally kept: replaying this board cannot re-farm XP.
  };

  const showHint = useCallback(() => {
    // Suggest the movable arrow that unblocks the most others.
    let bestArrow: ArrowPath | null = null;
    let bestScore = -1;
    alive.forEach((id) => {
      const a = byId.get(id);
      if (!a || !pathClear(a)) return;
      const cellSet = new Set(a.cells);
      let unblocks = 0;
      alive.forEach((oid) => {
        const o = byId.get(oid);
        if (!o || o.id === a.id) return;
        const head = o.cells[o.cells.length - 1];
        if (arrowRayCells(puzzle.cols, puzzle.rows, head, o.dir).some((c) => cellSet.has(c))) {
          unblocks++;
        }
      });
      if (unblocks > bestScore) { bestScore = unblocks; bestArrow = a; }
    });
    if (!bestArrow) {
      setMsg('No arrow is free — undo a move!');
      playGameSound('arrowescape', 'error');
      return;
    }
    const ba: ArrowPath = bestArrow;
    setHintsUsed((h) => h + 1);
    setHintId(ba.id);
    setMsg(`Hint: the glowing arrow can slide ${DIR_NAME[ba.dir]}.`);
    playGameSound('arrowescape', 'tap');
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHintId(null), 2200);
  }, [alive, byId, pathClear, puzzle.cols, puzzle.rows]);

  const showHintRef = useRef(showHint);
  showHintRef.current = showHint;

  // Hint pattern matches the rest of the app: a few free hints per
  // puzzle, then a rewarded ad (free for Remove Ads owners). No coins.
  const hint = async () => {
    if (lockRef.current || won || over || hintBusyRef.current) return;
    if (freeHints > 0) {
      setFreeHints(freeHints - 1);
      showHint();
      return;
    }
    if (hasNoAdsEntitlement()) {
      showHint();
      return;
    }
    hintBusyRef.current = true;
    setMsg('Loading a rewarded ad for your hint...');
    const ok = await showRewardedAd('rewardedHints');
    hintBusyRef.current = false;
    if (ok) showHintRef.current(); // latest alive/board, not the pre-ad closure
    else {
      setMsg('Ad not ready — try the hint again in a moment.');
      playGameSound('arrowescape', 'error');
    }
  };

  const { cols, rows } = puzzle;
  // Stat row removed (shell owns LEVEL/stars/score pills): the board
  // claims that height, hearts/left ride as a tiny in-board pill.
  const availH = Math.max(280, height - (compact ? 232 : 242)); // info row above board included
  const cell = Math.min((bw + 14) / cols, availH / rows);
  const boardW = cell * cols;
  const boardH = cell * rows;
  const hintLabel = freeHints > 0 ? `Hint (${freeHints})`
    : hasNoAdsEntitlement() ? 'Hint' : 'Hint · Ad';
  return (
    <View style={styles.wrap}>
      {/* message + hearts ride above the board (render 18 header),
          never covering arrows the player needs to read/tap */}
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 8, width: boardW, height: 30,
      }}>
        <View style={{
          flex: 1, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 999,
          borderWidth: 1.5, borderColor: 'rgba(18,165,150,0.35)',
          paddingVertical: 4, paddingHorizontal: 12,
        }}>
          <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 11, color: '#0B4A57' }}>{msg}</Text>
        </View>
        <Hearts hearts={hearts} />
        <View style={{
          backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 999,
          borderWidth: 1.5, borderColor: 'rgba(233,160,40,0.45)',
          paddingVertical: 5, paddingHorizontal: 10,
        }}>
          <Text style={{ fontFamily: FONT, fontSize: 11, color: '#0B4A57' }}>{alive.length} left</Text>
        </View>
      </View>
      <View style={[styles.board, { width: boardW, height: boardH }]}>
        {/* warm cream tray like render 18: no grid, no texture dots —
            the chunky arrows are the picture. Sparse gold/lavender
            sparkles only in the empty channels. */}
        <LinearGradient colors={['#FFFDF4', '#FFF6E0', '#FFEDD2']}
          start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }} style={StyleSheet.absoluteFill} />
        {Array.from({ length: 22 }, (_, i) => {
          const sz = 2 + hash01(i, 31) * 3;
          return (
            <View key={'sp' + i} pointerEvents="none" style={{
              position: 'absolute', left: hash01(i, 32) * boardW, top: hash01(i, 33) * boardH,
              width: sz, height: sz, borderRadius: sz / 2,
              backgroundColor: i % 3 ? 'rgba(255,184,0,0.4)' : 'rgba(167,139,250,0.4)',
            }} />
          );
        })}
        <View pointerEvents="none" style={{
          position: 'absolute', left: 5, top: 5, right: 5, bottom: 5, borderRadius: 25,
          borderWidth: 2, borderColor: 'rgba(233,190,110,0.35)',
        }} />
        {puzzle.arrows.filter((a) => aliveSet.has(a.id) && slide?.id !== a.id).map((a) => {
          const tone = blockedId === a.id ? 'blocked' : hintId === a.id ? 'hint' : 'normal';
          return (
            <Animated.View key={a.id} pointerEvents="none" style={{
              position: 'absolute', left: 0, top: 0, width: boardW, height: boardH,
              zIndex: tone !== 'normal' ? 5 : 2,
              transform: blockedId === a.id
                ? [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] }) }]
                : [],
            }}>
              <ArrowShape arrow={a} cols={cols} rows={rows} cell={cell}
                tone={tone} exitT={null} />
            </Animated.View>
          );
        })}
        {slide && byId.get(slide.id) ? (
          <ArrowSlideLayer key={slide.seq} arrow={byId.get(slide.id) as ArrowPath}
            cols={cols} rows={rows} cell={cell} boardW={boardW} boardH={boardH}
            duration={slide.duration} reverse={slide.reverse} onDone={finishSlide} />
        ) : null}
        {puzzle.arrows.filter((a) => aliveSet.has(a.id) && slide?.id !== a.id).flatMap((a) =>
          a.cells.map((c) => (
            <Pressable
              key={a.id + '-' + c}
              accessibilityRole="button"
              accessibilityLabel={`Arrow pointing ${DIR_NAME[a.dir]}`}
              onPress={() => tap(a)}
              style={{
                position: 'absolute', left: (c % cols) * cell, top: Math.floor(c / cols) * cell,
                width: cell, height: cell, zIndex: 10,
              }} />
          )),
        )}
        <CornerPill label={over ? 'Retry' : 'Restart'} side="left" onPress={restart} />
        <CornerPill label="New" side="right"
          onPress={() => { playGameSound('arrowescape', 'flip'); newPuzzle(prog.level); }} />
        {won ? <Overlay text="All arrows escaped!" tone="gold" /> : null}
        {over ? <Overlay text="Out of hearts!" tone="red" /> : null}
        {splash}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', width: bw, paddingHorizontal: 4 }}>
        <CircleBtn label="Hint" adLabel={hintLabel} disabled={won || over} onPress={hint}>
          <BulbMark />
        </CircleBtn>
        <View style={{ width: 12 }} />
        <CircleBtn label="Undo" adLabel="Undo" disabled={!history.length || won || over} onPress={undo}>
          <RotateMark dir="left" size={30} color="#0E9C8F" />
        </CircleBtn>
        <NextPill enabled={won} onPress={nextLevel} />
      </View>
    </View>
  );
}

/* ================================================================== */
/* Maze Roller — swipe to roll the paint ball until it hits a wall,    */
/* painting every cell it crosses. Win by painting all reachable      */
/* floor. "Reachable" is computed exactly: a BFS over every stopping  */
/* position the ball can ever reach, unioning every slide path, so    */
/* the win target is always achievable and never includes a cell the  */
/* ball physically cannot paint.                                       */
/* ================================================================== */

type Maze = {
  cols: number; rows: number; walls: boolean[]; target: Set<number>;
  floorCount: number; level: number;
};

/**
 * Level scaling (level = prog.level): the maze grows in bands and
 * loops get rarer, so coverage needs more planning.
 *   L1-7 11x19 · L8-14 11x21 · L15-21 13x21 · L22-28 13x23
 *   L29-35 15x23 · L36-57+ 15x25 (taller portrait board filling
 *   the screen like render 19, denser wall field,
 *   render 19 — the board is the hero, not a sparse plaza)
 *   loop knock-out chance 0.025 (L1) -> 0.01 (L57): few knock-outs
 *   keep the walls dense and continuous like render 19 (open plazas
 *   read sparse/thin), and coverage stays high because defined
 *   corridors give the ball stopping points.
 */
function mazeConfig(level: number): { cols: number; rows: number; loopChance: number } {
  const L = Math.max(1, Math.min(57, level));
  const bands: [number, number, number][] = [
    [1, 13, 21], [8, 13, 23], [15, 15, 23], [22, 15, 25],
    [29, 15, 25], [36, 15, 25],
  ];
  let cols = 11;
  let rows = 13;
  bands.forEach(([from, c, r]) => { if (L >= from) { cols = c; rows = r; } });
  return { cols, rows, loopChance: 0.025 - 0.015 * ((L - 1) / 56) };
}

function slidePath(
  walls: boolean[], cols: number, rows: number, x: number, y: number, dir: Dir,
): { x: number; y: number }[] {
  const { x: dx, y: dy } = DELTA[dir];
  const path: { x: number; y: number }[] = [];
  let cx = x + dx;
  let cy = y + dy;
  while (cx >= 0 && cx < cols && cy >= 0 && cy < rows && !walls[cy * cols + cx]) {
    path.push({ x: cx, y: cy });
    cx += dx;
    cy += dy;
  }
  return path;
}

function genMazeOnce(level: number): Maze {
  const { cols, rows, loopChance } = mazeConfig(level);
  const walls = new Array<boolean>(cols * rows).fill(true);
  // Recursive-backtracker perfect maze over the odd-coordinate cells.
  const stack = [{ x: 1, y: 1 }];
  walls[1 * cols + 1] = false;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = shuffle([0, 1, 2, 3] as Dir[])
      .map((d) => ({
        x: cur.x + DELTA[d].x * 2, y: cur.y + DELTA[d].y * 2,
        wx: cur.x + DELTA[d].x, wy: cur.y + DELTA[d].y,
      }))
      .filter((o) => o.x > 0 && o.x < cols - 1 && o.y > 0 && o.y < rows - 1 && walls[o.y * cols + o.x]);
    if (!options.length) { stack.pop(); continue; }
    const o = options[0];
    walls[o.wy * cols + o.wx] = false;
    walls[o.y * cols + o.x] = false;
    stack.push({ x: o.x, y: o.y });
  }
  // Knock out some internal walls to make loops: rolling games need
  // junctions to stop at, and loops make full coverage satisfying.
  // Higher levels knock out fewer, so routes need more planning.
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      if (!walls[y * cols + x]) continue;
      const horiz = !walls[y * cols + x - 1] && !walls[y * cols + x + 1]
        && walls[(y - 1) * cols + x] && walls[(y + 1) * cols + x];
      const vert = !walls[(y - 1) * cols + x] && !walls[(y + 1) * cols + x]
        && walls[y * cols + x - 1] && walls[y * cols + x + 1];
      if ((horiz || vert) && Math.random() < loopChance) walls[y * cols + x] = false;
    }
  }
  // Exact reachable-paintable set via BFS over stopping positions.
  const target = new Set<number>([1 * cols + 1]);
  const seen = new Set<number>([1 * cols + 1]);
  const queue = [{ x: 1, y: 1 }];
  while (queue.length) {
    const cur = queue.shift() as { x: number; y: number };
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      const path = slidePath(walls, cols, rows, cur.x, cur.y, d);
      path.forEach((p) => target.add(p.y * cols + p.x));
      const end = path[path.length - 1];
      if (end && !seen.has(end.y * cols + end.x)) {
        seen.add(end.y * cols + end.x);
        queue.push(end);
      }
    }
  }
  const floorCount = walls.filter((w) => !w).length;
  return { cols, rows, walls, target, floorCount, level: Math.max(1, Math.min(57, level)) };
}

/**
 * Deal a maze whose paintable target covers most of the floor. A
 * single random maze can occasionally strand most corridors behind
 * slides that never stop there (tiny target, trivial win), so retry
 * a few times and keep the best coverage.
 */
function genMaze(level: number): Maze {
  let best = genMazeOnce(level);
  for (let attempt = 0; attempt < 14; attempt++) {
    if (best.target.size >= best.floorCount * 0.75) break;
    const next = genMazeOnce(level);
    if (next.target.size > best.target.size) best = next;
  }
  return best;
}

/** One maze cell, neighbour-aware (render 19): walls are CONTINUOUS
 *  cream bars, not separated blocks — a wall cell extends flush into
 *  wall neighbours and only insets (with rounded ends) where it faces
 *  floor, with a teal extrusion lip on its exposed south face and a
 *  cast shadow. Paint likewise flows flush into painted neighbours,
 *  so the red trail is one glossy ribbon. Unpainted floor is bare
 *  saturated blue (the board itself); unreachable floor is dimmed.
 *  nb/paintNb bitmask: N=1 S=2 W=4 E=8. Memoised on those bits. */
const MazeCell = React.memo(function MazeCell({ i, cell, isWall, isPainted, isTarget, nb, paintNb }: {
  i: number; cell: number; isWall: boolean; isPainted: boolean; isTarget: boolean;
  nb: number; paintNb: number;
}) {
  const paintPop = useRef(new Animated.Value(1)).current;
  const wasPainted = useRef(isPainted);
  useEffect(() => {
    if (isPainted && !wasPainted.current) {
      paintPop.setValue(0);
      Animated.timing(paintPop, {
        toValue: 1, duration: 240, useNativeDriver: true,
      }).start();
    }
    wasPainted.current = isPainted;
  }, [isPainted, paintPop]);
  if (isWall) {
    const n = !!(nb & 1), so = !!(nb & 2), w = !!(nb & 4), e = !!(nb & 8);
    // Thick cream bars (render 19): the wall OVERFLOWS its cell into
    // exposed floor by 22% a side, so walls are ~1.44 cells thick and
    // corridors narrow to ~0.56 cell — carved channels between chunky
    // joined bars, not equal tiles on a grid (round-2 read inverted:
    // wide saturated-blue channels, thin checker-cream walls). Walls
    // render in a pass above floor/paint, so the overflow tucks the
    // trail under them.
    const over = cell * 0.26;
    const lip = so ? 0 : cell * 0.23; // deep teal extrusion underside (3D wall, render 19)
    const lipR = e ? 0 : cell * 0.12; // teal east face
    const rEnd = cell * 0.34, rJoin = 0; // flush joins: no scalloped seams
    const radii = {
      borderTopLeftRadius: !n && !w ? rEnd : rJoin,
      borderTopRightRadius: !n && !e ? rEnd : rJoin,
      borderBottomLeftRadius: !so && !w ? rEnd : rJoin,
      borderBottomRightRadius: !so && !e ? rEnd : rJoin,
    };
    return (
      <View pointerEvents="none" style={{
        position: 'absolute',
        left: w ? 0 : -over, right: e ? 0 : -over,
        top: n ? 0 : -over, bottom: so ? 0 : -over,
        ...radii,
        backgroundColor: '#1FA396',
        // No per-cell shadow/elevation: it stamped a seam line across
        // every joined wall. One cast-shadow pass under all walls
        // (in the board render) shadows the union instead.
      }}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, ...radii, overflow: 'hidden' }}>
        {/* teal extrusion, visible as the bottom lip + exposed ends */}
        <LinearGradient colors={['#45DEC9', '#1FA396', '#0E7A6E']}
          start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
        {/* cream top face: SOLID, not a per-cell gradient — the
            repeating gradient stamped a checker pattern across joined
            walls (round-2), breaking the continuous-bar read. */}
        <View style={{
          position: 'absolute', left: 0, right: lipR, top: 0, bottom: lip,
          ...radii, overflow: 'hidden', backgroundColor: '#FFF6DE',
        }}>
          {/* bevel: bright top edge, warm shade rolling into the lip,
              so joined bars read as one thick 3D wall, not flat cream */}
          {!n ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: cell * 0.1, backgroundColor: 'rgba(255,255,255,0.95)' }} /> : null}
          {!w ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: cell * 0.07, backgroundColor: 'rgba(255,255,255,0.55)' }} /> : null}
          {!so ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: cell * 0.16, backgroundColor: 'rgba(214,178,110,0.5)' }} /> : null}
          {!e ? <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: cell * 0.09, backgroundColor: 'rgba(214,178,110,0.45)' }} /> : null}
        </View>
        </View>
      </View>
    );
  }
  if (isPainted) {
    const n = !!(paintNb & 1), so = !!(paintNb & 2), w = !!(paintNb & 4), e = !!(paintNb & 8);
    const inset = cell * 0.12; // ribbon ~0.76 cell wide, glossy red trail (render 19)
    const rEnd = cell * 0.38, rJoin = cell * 0.04;
    return (
      <Animated.View pointerEvents="none" style={{
        position: 'absolute',
        left: w ? 0 : inset, right: e ? 0 : inset,
        top: n ? 0 : inset, bottom: so ? 0 : inset,
        borderTopLeftRadius: !n && !w ? rEnd : rJoin,
        borderTopRightRadius: !n && !e ? rEnd : rJoin,
        borderBottomLeftRadius: !so && !w ? rEnd : rJoin,
        borderBottomRightRadius: !so && !e ? rEnd : rJoin,
        opacity: paintPop.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
        transform: [{ scale: paintPop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
        backgroundColor: '#C93424', // dark wet edge under the gloss
      }}>
        <View style={{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden',
          borderTopLeftRadius: !n && !w ? rEnd : rJoin,
          borderTopRightRadius: !n && !e ? rEnd : rJoin,
          borderBottomLeftRadius: !so && !w ? rEnd : rJoin,
          borderBottomRightRadius: !so && !e ? rEnd : rJoin,
        }}>
        <LinearGradient colors={['#FF9A7A', '#FF5A4E', '#E63E2E']}
          start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
        {/* wet sheen + splatter flecks */}
        <View style={{
          position: 'absolute', top: cell * 0.08, left: cell * (0.08 + hash01(i, 1) * 0.4),
          width: cell * 0.42, height: cell * 0.16, borderRadius: cell * 0.08,
          backgroundColor: 'rgba(255,255,255,0.62)', transform: [{ rotate: '-14deg' }],
        }} />
        {[0, 1].map((k) => (
          <View key={k} style={{
            position: 'absolute',
            left: cell * (0.15 + hash01(i, k + 2) * 0.65),
            top: cell * (0.2 + hash01(i, k + 7) * 0.6),
            width: cell * 0.09, height: cell * 0.09, borderRadius: cell * 0.05,
            backgroundColor: k ? 'rgba(170,45,30,0.35)' : 'rgba(255,255,255,0.45)',
          }} />
        ))}
        </View>
      </Animated.View>
    );
  }
  if (isTarget) {
    // Bare blue corridor: only a faint guide dot, no tile.
    return (
      <View pointerEvents="none" style={{
        position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
        alignItems: 'center', justifyContent: 'center',
      }}>
        <View style={{
          width: Math.max(3, cell * 0.08), height: Math.max(3, cell * 0.08),
          borderRadius: cell * 0.04, backgroundColor: 'rgba(255,255,255,0.28)',
        }} />
      </View>
    );
  }
  // Floor the ball can never paint: dimmed blue, clearly off-route.
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: 0, right: 0, top: 0, bottom: 0,
      backgroundColor: 'rgba(11,90,160,0.13)',
    }} />
  );
});

/** Chunky 5-point gold star (render 19 hero): five rotated points
 *  over a round core, dark-gold outline pass + pale inner pass. */
function GoldStar({ size }: { size: number }) {
  const layer = (scale: number, fill: string, dy = 0) => (
    <View pointerEvents="none" style={{
      position: 'absolute', left: size * (1 - scale) / 2, top: size * (1 - scale) / 2 + dy,
      width: size * scale, height: size * scale,
    }}>
      {[0, 1, 2, 3, 4].map((k) => (
        <View key={k} style={{
          position: 'absolute', left: 0, top: 0, width: size * scale, height: size * scale,
          alignItems: 'center', transform: [{ rotate: `${k * 72}deg` }],
        }}>
          <View style={{
            width: 0, height: 0,
            borderLeftWidth: size * scale * 0.21, borderRightWidth: size * scale * 0.21,
            borderBottomWidth: size * scale * 0.52,
            borderLeftColor: 'transparent', borderRightColor: 'transparent',
            borderBottomColor: fill,
          }} />
        </View>
      ))}
      <View style={{
        position: 'absolute', left: size * scale * 0.3, top: size * scale * 0.3,
        width: size * scale * 0.4, height: size * scale * 0.4,
        borderRadius: size * scale * 0.2, backgroundColor: fill,
      }} />
    </View>
  );
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {layer(1, 'rgba(160,95,0,0.45)', size * 0.05)}
      {layer(1, '#E09A06')}
      {layer(0.88, '#FFC93C')}
      {layer(0.58, '#FFE27A')}
      <View style={{
        position: 'absolute', left: size * 0.34, top: size * 0.2,
        width: size * 0.2, height: size * 0.11, borderRadius: size * 0.06,
        backgroundColor: 'rgba(255,255,255,0.9)', transform: [{ rotate: '-24deg' }],
      }} />
    </View>
  );
}

/** Hero paint ball (render 19): big plain glossy red sphere, a
 *  darker rolling band that rotates with travel, one strong specular
 *  highlight, ground shadow, squash on wall thump. No face. */
function RollerBall({ cell, angle = 0, squash = 0 }: {
  cell: number; angle?: number; squash?: number;
}) {
  const d = cell * 1.3; // hero ball (render 19), overlaps the channel walls
  return (
    <View pointerEvents="none" style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', bottom: cell * 0.01, width: d * (0.88 + squash * 0.16), height: d * 0.26,
        borderRadius: d * 0.2, backgroundColor: 'rgba(11,80,140,0.45)',
      }} />
      <LinearGradient colors={['#FF9A86', '#FF5A4E', '#D63A2A']}
        start={{ x: 0.22, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{
          width: d, height: d, borderRadius: d / 2, overflow: 'hidden',
          borderWidth: 1.5, borderColor: 'rgba(255,220,210,0.8)',
          shadowColor: '#A02A1A', shadowOpacity: 0.55, shadowRadius: 7,
          shadowOffset: { width: 0, height: 3 }, elevation: 7,
          transform: [{ scaleX: 1 + squash * 0.16 }, { scaleY: 1 - squash * 0.18 }],
        }}>
        {/* rolling band + paint flecks rotate as the ball travels */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: -d * 0.12, top: -d * 0.12, width: d * 1.24, height: d * 1.24,
          transform: [{ rotate: `${angle}deg` }],
        }}>
          <View style={{
            position: 'absolute', left: 0, top: d * 0.56,
            width: d * 1.24, height: d * 0.2,
            backgroundColor: 'rgba(190,45,30,0.45)',
          }} />
          <View style={{
            position: 'absolute', left: d * 0.26, top: d * 0.3,
            width: d * 0.12, height: d * 0.12, borderRadius: d * 0.06,
            backgroundColor: 'rgba(255,255,255,0.55)',
          }} />
          <View style={{
            position: 'absolute', right: d * 0.24, bottom: d * 0.26,
            width: d * 0.1, height: d * 0.1, borderRadius: d * 0.05,
            backgroundColor: 'rgba(160,35,22,0.5)',
          }} />
        </View>
        {/* fixed specular + rim bounce light */}
        <View pointerEvents="none" style={{
          position: 'absolute', top: d * 0.1, left: d * 0.16,
          width: d * 0.36, height: d * 0.22, borderRadius: d * 0.16,
          backgroundColor: 'rgba(255,255,255,0.92)', transform: [{ rotate: '-24deg' }],
        }} />
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: d * 0.06, right: d * 0.14,
          width: d * 0.3, height: d * 0.13, borderRadius: d * 0.08,
          backgroundColor: 'rgba(255,190,170,0.65)', transform: [{ rotate: '-20deg' }],
        }} />
      </LinearGradient>
    </View>
  );
}

type MazeAnim = {
  seq: number;
  kind: 'roll' | 'bump' | 'home';
  from: { x: number; y: number };
  /** Cells travelled through, in order (empty for a wall bump). */
  path: { x: number; y: number }[];
  dir: Dir;
  duration: number;
};

/**
 * The rolling ball on its own rAF loop with local state, so a glide
 * re-renders only the ball — not all ~100-285 maze cells — every
 * frame. Position is fractional and eased (zero velocity at launch
 * and arrival), the stripe rotates with distance travelled, paint is
 * reported to the parent only when the centre crosses into a new
 * cell, and arrival squash settles continuously. `home` glides along
 * a real floor route instead of teleporting to the dock.
 */
function MazeBallLayer({ anim, cell, startAngle, onPaint, onDone }: {
  anim: MazeAnim; cell: number; startAngle: number;
  onPaint: (crossed: number) => void;
  onDone: (end: { x: number; y: number }, angle: number) => void;
}) {
  const [xy, setXy] = useState(anim.from);
  const [angle, setAngle] = useState(startAngle);
  const [squash, setSquash] = useState(0);
  const cbRef = useRef({ onPaint, onDone });
  cbRef.current = { onPaint, onDone };
  useEffect(() => {
    let raf = 0;
    let start = 0;
    let finished = false;
    let paintedCount = 0;
    const dist = anim.path.length;
    const end = dist ? anim.path[dist - 1] : anim.from;
    const spinSign = anim.kind === 'roll' && (anim.dir === 0 || anim.dir === 2) ? -1 : 1;
    const pointAt = (travelled: number) => {
      if (anim.kind === 'roll') {
        return {
          x: anim.from.x + DELTA[anim.dir].x * travelled,
          y: anim.from.y + DELTA[anim.dir].y * travelled,
        };
      }
      // Home route: walk the polyline from -> ...path, 1 cell/segment.
      const seg = Math.min(dist - 1, Math.max(0, Math.floor(travelled)));
      const f = clamp01(travelled - seg);
      const a = seg === 0 ? anim.from : anim.path[seg - 1];
      const b = anim.path[seg] ?? anim.from;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };
    const settle = (t0: number) => {
      const stepSettle = (now: number) => {
        const t = clamp01((now - t0) / 210);
        setSquash(Math.sin(easeInOutSine(t) * Math.PI) * 0.9);
        if (t < 1) raf = requestAnimationFrame(stepSettle);
        else setSquash(0);
      };
      raf = requestAnimationFrame(stepSettle);
    };
    const step = (now: number) => {
      if (!start) start = now;
      const raw = clamp01((now - start) / anim.duration);
      if (anim.kind === 'bump') {
        const bumpT = Math.sin(easeInOutSine(raw) * Math.PI);
        const out = bumpT * 0.22;
        setXy({ x: anim.from.x + DELTA[anim.dir].x * out, y: anim.from.y + DELTA[anim.dir].y * out });
        setSquash(bumpT);
        if (raw < 1) { raf = requestAnimationFrame(step); return; }
        setXy(anim.from);
        setSquash(0);
        if (!finished) { finished = true; cbRef.current.onDone(anim.from, startAngle); }
        return;
      }
      const travelled = easeInOutSine(raw) * dist;
      setXy(pointAt(travelled));
      const ang = startAngle + spinSign * travelled * 150;
      setAngle(ang);
      if (anim.kind === 'roll') {
        const crossed = Math.min(dist, Math.floor(travelled + 0.5));
        if (crossed > paintedCount) {
          paintedCount = crossed;
          cbRef.current.onPaint(crossed);
        }
      }
      if (raw < 1) { raf = requestAnimationFrame(step); return; }
      setXy(end);
      if (anim.kind === 'roll' && paintedCount < dist) cbRef.current.onPaint(dist);
      if (!finished) { finished = true; cbRef.current.onDone(end, ang); }
      settle(now);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // Mounted fresh for each glide (keyed by anim.seq in the parent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: xy.x * cell, top: xy.y * cell, width: cell, height: cell,
      zIndex: 6,
    }}>
      <RollerBall cell={cell} angle={angle} squash={squash} />
    </View>
  );
}

/** Proof seed (?proof=1, web screenshot harness): Maze opens staged
 *  like render 19 — red ball mid-maze at the end of a glossy red
 *  paint trail, gold star clear at the home dock (round-2 had ball
 *  docked ON the star, 1% painted, no trail). The trail is a real
 *  BFS floor route from the dock, so it always threads the corridors
 *  of whatever maze was dealt. Awards/saves/advance are guarded in
 *  proof, like Helix. Evaluated per mount (SPA-added proof param). */
function isMazeProofSeed(): boolean {
  try {
    const loc = (globalThis as { location?: { search?: string; hash?: string; href?: string } }).location;
    const url = `${loc?.search ?? ''} ${loc?.hash ?? ''} ${loc?.href ?? ''}`;
    return /[?&#]proof=(?:1|true)\b/.test(url);
  } catch { return false; }
}

function makeMazeProof(): {
  maze: Maze; pos: { x: number; y: number }; painted: Set<number>; moves: number;
} {
  const maze = genMaze(1);
  const { cols, rows, walls } = maze;
  // BFS over floor from the dock, remembering parents for the route.
  const prev = new Map<number, number>();
  const dist = new Map<number, number>([[cols + 1, 0]]);
  const queue = [{ x: 1, y: 1 }];
  while (queue.length) {
    const cur = queue.shift() as { x: number; y: number };
    const ci = cur.y * cols + cur.x;
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      const nx = cur.x + DELTA[d].x;
      const ny = cur.y + DELTA[d].y;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const ni = ny * cols + nx;
      if (walls[ni] || dist.has(ni)) continue;
      dist.set(ni, (dist.get(ci) ?? 0) + 1);
      prev.set(ni, ci);
      queue.push({ x: nx, y: ny });
    }
  }
  // Ball stops centre-right (render 19), trail long enough to read:
  // floor cell nearest that spot with an 16-36 cell route home.
  let bestIdx = cols + 1;
  let bestScore = Infinity;
  dist.forEach((d, i) => {
    if (d < 16 || d > 36) return;
    const x = i % cols, y = Math.floor(i / cols);
    const score = Math.hypot(x - cols * 0.58, y - rows * 0.52) + Math.abs(d - 26) * 0.15;
    if (score < bestScore) { bestScore = score; bestIdx = i; }
  });
  const route: number[] = [];
  let cur = bestIdx;
  while (cur !== cols + 1) {
    route.unshift(cur);
    cur = prev.get(cur) as number;
  }
  route.unshift(cols + 1);
  // Rolls ≈ direction changes along the route.
  let moves = 1;
  for (let i = 2; i < route.length; i++) {
    if (route[i] - route[i - 1] !== route[i - 1] - route[i - 2]) moves++;
  }
  return {
    maze,
    pos: { x: bestIdx % cols, y: Math.floor(bestIdx / cols) },
    painted: new Set(route),
    moves,
  };
}

export function MazeRollerGame() {
  const [PROOF] = useState(isMazeProofSeed);
  const [proofSeed] = useState(() => (PROOF ? makeMazeProof() : null));
  const prog = useLevel('mazeroller');
  const { noteSolve, celebrate, splash } = useMotivation();
  const { bw, width, height, compact } = useBoard(330);
  const [levelSnap, setLevelSnap] = useState(1);
  const [maze, setMaze] = useState<Maze>(() => proofSeed?.maze ?? genMaze(1));
  const [pos, setPos] = useState(() => proofSeed?.pos ?? { x: 1, y: 1 });
  // Current/last glide; per-frame ball position lives in
  // MazeBallLayer so the maze grid does not re-render at 60fps.
  const [anim, setAnim] = useState<MazeAnim | null>(null);
  const [painted, setPainted] = useState<Set<number>>(
    () => proofSeed?.painted ?? new Set([maze.cols + 1]),
  );
  const [moves, setMoves] = useState(() => proofSeed?.moves ?? 0);
  const [won, setWon] = useState(false);
  const [hintDir, setHintDir] = useState<Dir | null>(null);
  const [bestMoves, setBestMoves] = useState(0);
  const [msg, setMsg] = useState('Swipe to roll — paint every sky cell!');
  const rollingRef = useRef(false);
  const advancingRef = useRef(false);
  const animSeqRef = useRef(0);
  const angleRef = useRef(0);
  // Book-keeping for the glide in flight (paint-on-cross + finish).
  const pendingRef = useRef<{
    path: { x: number; y: number }[]; nextPainted: Set<number>;
    nextMoves: number; fresh: boolean;
  } | null>(null);
  const milestonesRef = useRef<Set<number>>(new Set());
  const winAwardedRef = useRef(false);
  const mazeGenRef = useRef(0);
  const stateRef = useRef({ maze, pos, painted, won, moves });
  stateRef.current = { maze, pos, painted, won, moves };

  // Best rolls are kept per maze size: a 9x11 best means nothing on 15x19.
  useEffect(() => {
    let live = true;
    setBestMoves(0);
    loadJSON<number>(`mazeroller-best-${maze.cols}x${maze.rows}`, 0)
      .then((v) => { if (live && v > 0) setBestMoves(v); });
    return () => { live = false; };
  }, [maze.cols, maze.rows]);
  const startMaze = useCallback((level: number, fresh: boolean) => {
    mazeGenRef.current++;
    rollingRef.current = false;
    pendingRef.current = null;
    angleRef.current = 0;
    setAnim(null);
    const mz = fresh ? genMaze(level) : stateRef.current.maze;
    if (fresh) {
      setMaze(mz);
      setLevelSnap(mz.level);
      milestonesRef.current = new Set();
      winAwardedRef.current = false;
    }
    setPos({ x: 1, y: 1 });
    setPainted(new Set([mz.cols + 1]));
    setMoves(0); setWon(false); setHintDir(null);
    setMsg('Swipe to roll — paint every sky cell!');
    advancingRef.current = false;
    // Restarting the same maze keeps milestone/win guards, so XP cannot be
    // farmed by repainting the same corridors.
  }, []);

  /** Solved -> Next Level: advance the persistent level, then deal a
   *  fresh maze at that harder level. */
  const nextLevel = useCallback(async () => {
    if (PROOF || advancingRef.current) return; // proof: never advance saved level
    advancingRef.current = true;
    playGameSound('mazeroller', 'flip');
    const level = await prog.advance();
    startMaze(level, true);
  }, [prog, startMaze, PROOF]);

  useEffect(() => {
    if (!PROOF && prog.level > 1 && levelSnap === 1 && moves === 0 && painted.size <= 1 && !won) {
      startMaze(prog.level, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.level]);

  const pct = Math.min(100, Math.floor((painted.size / Math.max(1, maze.target.size)) * 100));
  useEffect(() => { setTension(pct>=90 && pct<100 ? 0.8 : 0); return () => setTension(0); }, [pct]);

  const finishRoll = useCallback((nextPainted: Set<number>, nextMoves: number, end?: { x: number; y: number }) => {
    const mz = stateRef.current.maze;
    const p = Math.floor((nextPainted.size / mz.target.size) * 100);
    let crossedMark = false;
    [25, 50, 75].forEach((mark) => {
      if (p >= mark && !milestonesRef.current.has(mark)) {
        milestonesRef.current.add(mark);
        crossedMark = true;
        if (!PROOF) prog.award(5); // proof: staged trail earns nothing
        noteSolve();
        setMsg(`${mark}% painted — keep rolling!`);
      }
    });
    if (crossedMark && nextPainted.size < mz.target.size) {
      // Painting milestone (25/50/75%): a bigger sparkle at the ball.
      // Delayed past burst()'s 650ms small-kind throttle, because the
      // roll's central 'success' sparkle fired in this same tick and
      // would otherwise swallow it. Skipped on the winning roll —
      // the win confetti already covers that moment.
      const cellPx = Math.min(bw / mz.cols, Math.max(280, height - 330) / mz.rows);
      const fx = end ? (end.x + 0.5) / mz.cols : 0.5;
      const fy = end ? (end.y + 0.5) / mz.rows : 0.5;
      const bx = 0.5 + (fx - 0.5) * ((cellPx * mz.cols) / width);
      const by = Math.max(0.05, Math.min(0.95, (216 + fy * cellPx * mz.rows) / height));
      const gen = mazeGenRef.current;
      setTimeout(() => {
        if (mazeGenRef.current !== gen) return; // restarted/new maze meanwhile
        burst('sparkle', {
          x: bx, y: by, colors: [V.coral, V.gold, V.cream], count: 20, power: 0.8,
        });
      }, 700);
    }
    if (nextPainted.size >= mz.target.size) {
      setWon(true);
      setMsg(`Fully painted in ${nextMoves} rolls!`);
      playGameSound('mazeroller', 'win');
      celebrate('Maze painted!');
      if (!winAwardedRef.current) {
        winAwardedRef.current = true;
        if (!PROOF) prog.award(26 + levelSnap);
      }
      setBestMoves((b) => {
        if (b === 0 || nextMoves < b) {
          if (!PROOF) saveJSON(`mazeroller-best-${mz.cols}x${mz.rows}`, nextMoves);
          return nextMoves;
        }
        return b;
      });
    }
  }, [noteSolve, celebrate, prog, levelSnap, bw, width, height, PROOF]);

  const roll = useCallback((dir: Dir) => {
    const st = stateRef.current;
    if (rollingRef.current || st.won) return;
    const path = slidePath(st.maze.walls, st.maze.cols, st.maze.rows, st.pos.x, st.pos.y, dir);
    rollingRef.current = true;
    if (!path.length) {
      setMsg(`Wall right there — no roll ${DIR_NAME[dir]}.`);
      playGameSound('mazeroller', 'error');
      // Little bump toward the wall and back, with a squash.
      pendingRef.current = null;
      setAnim({
        seq: ++animSeqRef.current, kind: 'bump',
        from: { ...st.pos }, path: [], dir, duration: 230,
      });
      return;
    }
    setHintDir(null);
    const nextMoves = st.moves + 1;
    setMoves(nextMoves);
    playGameSound('mazeroller', 'move');
    pendingRef.current = {
      path,
      nextPainted: new Set(st.painted),
      nextMoves,
      fresh: path.some((p) => !st.painted.has(p.y * st.maze.cols + p.x)),
    };
    setAnim({
      seq: ++animSeqRef.current, kind: 'roll',
      from: { ...st.pos }, path, dir,
      // ~78ms per cell, eased at both ends: long slides stay a glide,
      // not a blur, and short hops still read as rolling.
      duration: Math.max(250, Math.min(700, path.length * 78)),
    });
  }, []);

  /** Paint each cell as the ball's centre crosses into it. */
  const paintCrossed = useCallback((crossed: number) => {
    const pending = pendingRef.current;
    if (!pending) return;
    const cols = stateRef.current.maze.cols;
    for (let i = 0; i < crossed && i < pending.path.length; i++) {
      pending.nextPainted.add(pending.path[i].y * cols + pending.path[i].x);
    }
    setPainted(new Set(pending.nextPainted));
  }, []);

  /** Glide finished (roll arrival, bump, or home): commit logic state. */
  const animDone = useCallback((end: { x: number; y: number }, angle: number) => {
    angleRef.current = angle;
    setPos(end);
    rollingRef.current = false;
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (!pending) return;
    setPainted(new Set(pending.nextPainted));
    if (pending.fresh) playGameSound('mazeroller', 'success');
    finishRoll(pending.nextPainted, pending.nextMoves, end);
  }, [finishRoll]);

  const rollRef = useRef(roll);
  rollRef.current = roll;
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: (_e, g) => {
        const ax = Math.abs(g.dx), ay = Math.abs(g.dy);
        if (Math.max(ax, ay) < 24) return;
        rollRef.current(ax > ay ? (g.dx > 0 ? 3 : 2) : g.dy > 0 ? 1 : 0);
      },
    }),
  ).current;

  const goHome = () => {
    const st = stateRef.current;
    if (rollingRef.current || st.won) return;
    if (st.pos.x === 1 && st.pos.y === 1) { setMsg('Already at the dock!'); return; }
    // Glide back along a real floor route (BFS) instead of
    // teleporting. Paint is untouched, exactly as before: the trip
    // home paints nothing.
    const { cols, rows, walls } = st.maze;
    const prev = new Map<number, number>();
    const seen = new Set<number>([st.pos.y * cols + st.pos.x]);
    const queue = [{ ...st.pos }];
    while (queue.length) {
      const cur = queue.shift() as { x: number; y: number };
      if (cur.x === 1 && cur.y === 1) break;
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const nx = cur.x + DELTA[d].x;
        const ny = cur.y + DELTA[d].y;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (walls[ni] || seen.has(ni)) continue;
        seen.add(ni);
        prev.set(ni, cur.y * cols + cur.x);
        queue.push({ x: nx, y: ny });
      }
    }
    const route: { x: number; y: number }[] = [];
    let curIdx = cols + 1;
    if (seen.has(curIdx)) {
      while (curIdx !== st.pos.y * cols + st.pos.x) {
        route.unshift({ x: curIdx % cols, y: Math.floor(curIdx / cols) });
        curIdx = prev.get(curIdx) as number;
      }
    }
    setMoves((mv) => mv + 1);
    setHintDir(null);
    setMsg('Back at the dock — paint kept. Roll on!');
    playGameSound('mazeroller', 'flip');
    if (!route.length) { setPos({ x: 1, y: 1 }); setAnim(null); return; }
    rollingRef.current = true;
    pendingRef.current = null;
    setAnim({
      seq: ++animSeqRef.current, kind: 'home',
      from: { ...st.pos }, path: route, dir: 3,
      duration: Math.max(320, Math.min(950, route.length * 55)),
    });
  };

  const hint = () => {
    const st = stateRef.current;
    if (rollingRef.current || st.won) return;
    // BFS over stopping positions for the first slide that paints new floor.
    const seen = new Set<number>([st.pos.y * st.maze.cols + st.pos.x]);
    const queue: { x: number; y: number; first: Dir }[] = [];
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      const path = slidePath(st.maze.walls, st.maze.cols, st.maze.rows, st.pos.x, st.pos.y, d);
      if (path.some((p) => st.maze.target.has(p.y * st.maze.cols + p.x) && !st.painted.has(p.y * st.maze.cols + p.x))) {
        setHintDir(d);
        setMsg(`Hint: roll ${DIR_NAME[d]} to paint new floor.`);
        playGameSound('mazeroller', 'tap');
        return;
      }
      const end = path[path.length - 1];
      if (end && !seen.has(end.y * st.maze.cols + end.x)) {
        seen.add(end.y * st.maze.cols + end.x);
        queue.push({ ...end, first: d });
      }
    }
    while (queue.length) {
      const cur = queue.shift() as { x: number; y: number; first: Dir };
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const path = slidePath(st.maze.walls, st.maze.cols, st.maze.rows, cur.x, cur.y, d);
        if (path.some((p) => st.maze.target.has(p.y * st.maze.cols + p.x) && !st.painted.has(p.y * st.maze.cols + p.x))) {
          setHintDir(cur.first);
          setMsg(`Hint: head ${DIR_NAME[cur.first]} first — unpainted floor that way.`);
          playGameSound('mazeroller', 'tap');
          return;
        }
        const end = path[path.length - 1];
        if (end && !seen.has(end.y * st.maze.cols + end.x)) {
          seen.add(end.y * st.maze.cols + end.x);
          queue.push({ ...end, first: cur.first });
        }
      }
    }
    setMsg('No route from here — tap Home, paint stays!');
    playGameSound('mazeroller', 'error');
  };

  // Three decorative coins, spread by quadrant over paintable cells
  // away from the dock; deterministic per maze so they never jump.
  const coinCells = useMemo(() => {
    const spots = [...maze.target].filter((i) => {
      const x = i % maze.cols, y = Math.floor(i / maze.cols);
      return x > 2 && y > 2 && x < maze.cols - 1 && y < maze.rows - 1;
    }).sort((a, b) => hash01(a, 77) - hash01(b, 77));
    const picked: number[] = [];
    for (const i of spots) {
      const x = i % maze.cols, y = Math.floor(i / maze.cols);
      if (picked.every((j) => Math.abs((j % maze.cols) - x) + Math.abs(Math.floor(j / maze.cols) - y) > maze.cols * 0.55)) {
        picked.push(i);
      }
      if (picked.length >= 3) break;
    }
    return picked;
  }, [maze]);
  // Stat row removed (shell owns LEVEL/stars/score pills): board
  // claims the height; painted/rolls ride as a tiny in-board pill.
  const cell = Math.min((bw + 2) / maze.cols, Math.max(300, height - (compact ? 206 : 216)) / maze.rows);
  const boardW = cell * maze.cols;
  const boardH = cell * maze.rows;
  return (
    <View style={styles.wrap}>
      {/* blue tray frame with gold rim (render 19) around the maze */}
      <View style={{
        padding: 7, borderRadius: 36, overflow: 'hidden',
        borderWidth: 2.5, borderColor: '#7ED6FF', borderBottomColor: '#C9920A',
        shadowColor: '#0B6FA8', shadowOpacity: 0.45, shadowRadius: 14,
        shadowOffset: { width: 0, height: 7 }, elevation: 9,
      }}>
        <LinearGradient pointerEvents="none" colors={['#4FC3FF', '#1E9BE0', '#0E7CC4']}
          start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View style={[styles.board, { width: boardW, height: boardH, borderRadius: 27 }]} {...pan.panHandlers}>
        {/* light sky-blue tray (render 19): corridors are this blue,
            thick cream walls/paint/ball sit ON it. Round-3 lightened
            from saturated blue, which dominated round-2 and made the
            maze read blue-on-cream instead of cream-on-blue. */}
        <LinearGradient colors={['#B8E9FF', '#82CDF7', '#55B6EF']}
          start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
        <LinearGradient pointerEvents="none"
          colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)', 'rgba(11,90,160,0.22)']}
          locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
        {/* Layered passes (render 19): floor/paint first, one cast
            shadow for the whole wall union, then the thick cream
            walls overflowing into the channels. A single interleaved
            pass let later floor cells paint over wall overflow and
            per-cell shadows segmented every bar. */}
        {([0, 1, 2] as const).map((pass) => maze.walls.map((isWall, i) => {
          if (pass === 0 && isWall) return null;
          if (pass > 0 && !isWall) return null;
          const x = i % maze.cols, y = Math.floor(i / maze.cols);
          const wallAt = (dx: number, dy: number) => {
            const nx = x + dx, ny = y + dy;
            return nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows
              || maze.walls[ny * maze.cols + nx];
          };
          const paintAt = (dx: number, dy: number) => {
            const nx = x + dx, ny = y + dy;
            return nx >= 0 && ny >= 0 && nx < maze.cols && ny < maze.rows
              && painted.has(ny * maze.cols + nx);
          };
          const nb = (wallAt(0, -1) ? 1 : 0) | (wallAt(0, 1) ? 2 : 0)
            | (wallAt(-1, 0) ? 4 : 0) | (wallAt(1, 0) ? 8 : 0);
          const paintNb = (paintAt(0, -1) ? 1 : 0) | (paintAt(0, 1) ? 2 : 0)
            | (paintAt(-1, 0) ? 4 : 0) | (paintAt(1, 0) ? 8 : 0);
          if (pass === 1) {
            // Cast shadow of the wall union, offset down-right; wall
            // tops in pass 2 cover the parts falling on other walls.
            const over = cell * 0.26;
            const r = cell * 0.34;
            return (
              <View key={'sh' + i} pointerEvents="none" style={{
                position: 'absolute', left: x * cell, top: y * cell,
                width: cell, height: cell, zIndex: 2,
              }}>
                <View style={{
                  position: 'absolute',
                  left: (nb & 4 ? 0 : -over) + cell * 0.15,
                  right: (nb & 8 ? 0 : -over) - cell * 0.15,
                  top: (nb & 1 ? 0 : -over) + cell * 0.24,
                  bottom: (nb & 2 ? 0 : -over) - cell * 0.24,
                  borderTopLeftRadius: !(nb & 1) && !(nb & 4) ? r : 0,
                  borderTopRightRadius: !(nb & 1) && !(nb & 8) ? r : 0,
                  borderBottomLeftRadius: !(nb & 2) && !(nb & 4) ? r : 0,
                  borderBottomRightRadius: !(nb & 2) && !(nb & 8) ? r : 0,
                  backgroundColor: 'rgba(8,80,130,0.5)',
                }} />
              </View>
            );
          }
          return (
            <View key={pass + '-' + i} style={{
              position: 'absolute', left: x * cell, top: y * cell, width: cell, height: cell,
              zIndex: pass === 2 ? 3 : 1,
            }}>
              <MazeCell i={i} cell={cell} isWall={isWall}
                isPainted={painted.has(i)} isTarget={maze.target.has(i)}
                nb={nb} paintNb={paintNb} />
            </View>
          );
        }))}
        {/* gold coins on spread-out paintable cells (render 19);
            rolling over one collects it (paint covers the cell) */}
        {coinCells.filter((i) => !painted.has(i)).map((i) => (
          <View key={'coin' + i} pointerEvents="none" style={{
            position: 'absolute',
            left: (i % maze.cols) * cell, top: Math.floor(i / maze.cols) * cell,
            width: cell, height: cell, alignItems: 'center', justifyContent: 'center',
            zIndex: 3,
          }}>
            <LinearGradient colors={['#FFE27A', '#FFC93C', '#E09A06']}
              start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
              style={{
                width: cell * 0.66, height: cell * 0.66, borderRadius: cell * 0.33,
                borderWidth: 2, borderColor: '#B97A04',
                alignItems: 'center', justifyContent: 'center',
                shadowColor: '#8A5A00', shadowOpacity: 0.45, shadowRadius: 4,
                shadowOffset: { width: 0, height: 3 }, elevation: 4,
              }}>
              <View style={{
                width: cell * 0.5, height: cell * 0.5, borderRadius: cell * 0.25,
                borderWidth: 1.5, borderColor: 'rgba(185,122,4,0.65)',
                alignItems: 'center', justifyContent: 'center',
              }}>
                <GoldStar size={cell * 0.46} />
              </View>
            </LinearGradient>
          </View>
        ))}
        {/* gold star marks the home dock (render 19) */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: cell, top: cell, width: cell, height: cell,
          alignItems: 'center', justifyContent: 'center', zIndex: 4,
        }}>
          <View style={{
            position: 'absolute', width: cell * 2.3, height: cell * 2.05,
            borderRadius: cell * 1.05, backgroundColor: 'rgba(255,214,90,0.45)',
          }} />
          <View style={{
            position: 'absolute', width: cell * 1.6, height: cell * 1.6,
            borderRadius: cell * 0.8, backgroundColor: 'rgba(255,236,170,0.6)',
          }} />
          {[0, 1, 2, 3].map((k) => (
            <View key={k} style={{
              position: 'absolute',
              left: cell * (0.02 + hash01(k, 41) * 0.9), top: cell * (0.02 + hash01(k, 42) * 0.9),
              width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.95)',
            }} />
          ))}
          {/* 2.42 cells: big render-19 star, still inside the tray */}
          <GoldStar size={cell * 2.42} />
        </View>
        <View pointerEvents="none" style={{
          position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 5,
          borderRadius: 27, borderWidth: 6, borderColor: 'rgba(24,130,205,0.5)',
          borderTopColor: 'rgba(160,225,255,0.65)',
          borderBottomColor: 'rgba(11,90,160,0.65)',
        }} />
        {anim ? (
          <MazeBallLayer key={anim.seq} anim={anim} cell={cell}
            startAngle={angleRef.current} onPaint={paintCrossed} onDone={animDone} />
        ) : (
          <View pointerEvents="none" style={{
            position: 'absolute', left: pos.x * cell, top: pos.y * cell, width: cell, height: cell,
            zIndex: 6,
          }}>
            <RollerBall cell={cell} angle={angleRef.current} squash={0} />
          </View>
        )}
        {/* essential info only, integrated into the board corner */}
        {/* % quieted to a tiny top-right overlay pill */}
        <View pointerEvents="none" style={{
          position: 'absolute', top: 8, right: 8, zIndex: 20,
          backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 999,
          borderWidth: 1.5, borderColor: 'rgba(24,130,205,0.4)',
          paddingVertical: 2, paddingHorizontal: 9,
        }}>
          <Text style={{ fontFamily: FONT, fontSize: 10.5, color: '#0B4A57' }}>
            {`${pct}% · ${moves}${bestMoves ? ` · best ${bestMoves}` : ''}`}
          </Text>
        </View>
        {/* instruction/hint as a slim bottom overlay, not a text row;
            direction pad removed — swipe is the control (render 19) */}
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: 8, left: 0, right: 0, zIndex: 25, alignItems: 'center',
        }}>
          <View style={{
            flexDirection: 'row', alignItems: 'center', gap: 5,
            backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 999,
            paddingVertical: 2, paddingHorizontal: 10, maxWidth: boardW * 0.7,
          }}>
            {hintDir !== null ? <TriMark dir={DIR_TRI[hintDir]} size={13} color={V.gold} /> : null}
            <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 10.5, color: '#0B4A57' }}>{msg}</Text>
          </View>
        </View>
        <CornerPill label="Restart" side="left"
          onPress={() => { playGameSound('mazeroller', 'flip'); startMaze(levelSnap, false); }} />
        <CornerPill label="New" side="right"
          onPress={() => { playGameSound('mazeroller', 'flip'); startMaze(prog.level, true); }} />
        {won ? <Overlay text="Maze fully painted!" tone="gold" /> : null}
        {splash}
      </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', width: bw, paddingHorizontal: 4 }}>
        <CircleBtn label="Hint" adLabel="Hint" disabled={won} onPress={hint}>
          <BulbMark />
        </CircleBtn>
        <View style={{ width: 12 }} />
        {/* Undo circle = glide back to the dock (the old Home action) */}
        <CircleBtn label="Undo" adLabel="Home" disabled={won} onPress={goHome}>
          <RotateMark dir="left" size={30} color="#0E9C8F" />
        </CircleBtn>
        <NextPill enabled={won} onPress={nextLevel} />
      </View>
    </View>
  );
}

/* ================================================================== */
/* Helix Bounce — the ball bounces on the front of a rotating ring    */
/* tower. Drag (or tap the rotate buttons) to spin the platforms:     */
/* line up a gap under the ball to drop a floor, never land on red.   */
/* Each ring is 12 segments. Level scaling (level = prog.level,      */
/* capped at 57): target tower 16 -> 44 floors (clearing it pays a    */
/* bonus, then the run continues endless), ring spacing 96 -> 80px    */
/* (more rings on screen), gravity 1500 -> 2280 (faster bounce),      */
/* red segments 1 -> up to 6 per ring plus depth, gap shrinks to 1    */
/* segment on some rings from L34, gap-side mercy ends at L19.        */
/* Physics runs in refs on rAF; React re-renders are                  */
/* Physics steps at a fixed 120Hz and the render interpolates      */
/* between steps at 60fps, so bounce/rotation never judder.         */
/* ================================================================== */

const SEG = 12;
const SEG_DEG = 360 / SEG;
const FLOOR_COLORS = ['#FF5C7A', '#2ED67F', '#FF9E3D', '#1FCFC0', '#A87BFF', '#FF7FA5', '#35B6F2', '#FFBE2E']; // saturated pastel rings (round-3: washed flat discs -> solid candy)

type HelixFloor = { gap: number[]; red: number[]; color: string };

function helixConfig(level: number) {
  const L = Math.max(1, Math.min(57, level));
  const t = (L - 1) / 56;
  return {
    level: L,
    targetFloors: 16 + Math.round(28 * t), // 16 -> 44
    spacing: 96 - 16 * t, // 96 -> 80px between rings
    gravity: 1500 + 780 * t, // 1500 -> 2280, faster bounce
    redBase: 1 + Math.floor((L - 1) / 11), // 1 -> 6
  };
}

function genHelixFloor(index: number, level: number): HelixFloor {
  const cfg = helixConfig(level);
  const gapStart = rnd(SEG);
  // Gap is 2 segments; from L34 some rings narrow to a single segment,
  // and from L48 that becomes every other ring.
  const narrow = (cfg.level >= 48 && index % 2 === 1)
    || (cfg.level >= 34 && index % 3 === 2);
  const gap = narrow ? [gapStart] : [gapStart, (gapStart + 1) % SEG];
  const redCount = Math.min(6, cfg.redBase + Math.floor(index / 18));
  const free = shuffle(Array.from({ length: SEG }, (_, i) => i).filter((i) => !gap.includes(i)));
  // Keep the segments beside the gap safe at low levels, so a drop
  // never forces an instant red landing; higher levels remove that mercy.
  const besideGap = [(gapStart + SEG - 1) % SEG, (gapStart + gap.length) % SEG];
  const preferred = cfg.level >= 19 ? free : free.filter((i) => !besideGap.includes(i));
  const red = (preferred.length >= redCount ? preferred : free).slice(0, redCount);
  return { gap, red, color: FLOOR_COLORS[index % FLOOR_COLORS.length] };
}

const norm360 = (deg: number) => ((deg % 360) + 360) % 360;

/** Proof seed (?proof=1, web screenshot harness): Helix opens already
 *  playing on the render-20 tower (no tap-to-start chip, Undo + bright
 *  Next visible), and best load/save + level advance are guarded so a
 *  proof run cannot be overwritten by a load or pollute progress.
 *  Evaluated per mount, not at module load (SPA-added proof param). */
function isHelixProofSeed(): boolean {
  try {
    const loc = (globalThis as { location?: { search?: string; hash?: string; href?: string } }).location;
    const url = `${loc?.search ?? ''} ${loc?.hash ?? ''} ${loc?.href ?? ''}`;
    return /[?&#]proof=(?:1|true)\b/.test(url);
  } catch { return false; }
}

/** Thick 3D ring-segment sprites (PIL-drawn, assets/sprites/
 *  helix-rings): each 30-degree segment is a glossy annulus sector
 *  with a deep extruded side wall, radial end caps at the gap and
 *  rim highlights — replacing the flat trapezoid discs. Sheets are
 *  [colour][rotation phase]; phase = tower rotation snapped to
 *  10 degrees (max 5 degrees visual error, landing segment exact).
 *  Canonical ring RX=200 RY=64 hole=0.62 wall=40; cell 120x83,
 *  segment boxes below are offsets from the ring centre. */
const HELIX_CELL = { w: 120, h: 83 };
const HELIX_SHEETS: number[][] = [
  [require('../../assets/sprites/helix-rings/ring-0-p0.png'), require('../../assets/sprites/helix-rings/ring-0-p1.png'), require('../../assets/sprites/helix-rings/ring-0-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-1-p0.png'), require('../../assets/sprites/helix-rings/ring-1-p1.png'), require('../../assets/sprites/helix-rings/ring-1-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-2-p0.png'), require('../../assets/sprites/helix-rings/ring-2-p1.png'), require('../../assets/sprites/helix-rings/ring-2-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-3-p0.png'), require('../../assets/sprites/helix-rings/ring-3-p1.png'), require('../../assets/sprites/helix-rings/ring-3-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-4-p0.png'), require('../../assets/sprites/helix-rings/ring-4-p1.png'), require('../../assets/sprites/helix-rings/ring-4-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-5-p0.png'), require('../../assets/sprites/helix-rings/ring-5-p1.png'), require('../../assets/sprites/helix-rings/ring-5-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-6-p0.png'), require('../../assets/sprites/helix-rings/ring-6-p1.png'), require('../../assets/sprites/helix-rings/ring-6-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-7-p0.png'), require('../../assets/sprites/helix-rings/ring-7-p1.png'), require('../../assets/sprites/helix-rings/ring-7-p2.png')],
  [require('../../assets/sprites/helix-rings/ring-red-p0.png'), require('../../assets/sprites/helix-rings/ring-red-p1.png'), require('../../assets/sprites/helix-rings/ring-red-p2.png')], // red danger segments
];
const HELIX_SEG: { dx: number; dy: number; w: number; h: number }[][] = [
  [{dx:105,dy:-2,w:100,h:76}, {dx:60,dy:18,w:116,h:79}, {dx:-1,dy:32,w:102,h:75}, {dx:-101,dy:32,w:102,h:75}, {dx:-176,dy:18,w:116,h:79}, {dx:-205,dy:-2,w:100,h:76}, {dx:-205,dy:-34,w:100,h:76}, {dx:-176,dy:-57,w:116,h:79}, {dx:-101,dy:-67,w:102,h:75}, {dx:-1,dy:-67,w:102,h:75}, {dx:60,dy:-57,w:116,h:79}, {dx:105,dy:-34,w:100,h:76}],
  [{dx:93,dy:5,w:108,h:78}, {dx:41,dy:23,w:114,h:79}, {dx:-35,dy:35,w:104,h:72}, {dx:-130,dy:28,w:110,h:78}, {dx:-191,dy:12,w:113,h:79}, {dx:-205,dy:-13,w:91,h:77}, {dx:-201,dy:-43,w:108,h:78}, {dx:-155,dy:-62,w:114,h:79}, {dx:-69,dy:-67,w:104,h:72}, {dx:20,dy:-66,w:110,h:78}, {dx:78,dy:-51,w:113,h:79}, {dx:114,dy:-24,w:91,h:77}],
  [{dx:78,dy:12,w:113,h:79}, {dx:20,dy:28,w:110,h:78}, {dx:-69,dy:35,w:104,h:72}, {dx:-155,dy:23,w:114,h:79}, {dx:-201,dy:5,w:108,h:78}, {dx:-205,dy:-24,w:91,h:77}, {dx:-191,dy:-51,w:113,h:79}, {dx:-130,dy:-66,w:110,h:78}, {dx:-35,dy:-67,w:104,h:72}, {dx:41,dy:-62,w:114,h:79}, {dx:93,dy:-43,w:108,h:78}, {dx:114,dy:-13,w:91,h:77}],
];

export function HelixBounceGame() {
  const [PROOF] = useState(isHelixProofSeed);
  const prog = useLevel('helixbounce');
  const { celebrate, splash } = useMotivation();
  const { bw, height, compact } = useBoard(262);
  const stageW = bw;
  // Tower fills the height (render 20): no LevelBar/stat row, stage
  // claims everything above the Undo/Next row.
  const stageH = Math.max(380, Math.min(668, height - (compact ? 208 : 218)));
  const [levelSnap, setLevelSnap] = useState(1);
  const [status, setStatus] = useState<'ready' | 'playing' | 'over'>('ready');
  const [cleared, setCleared] = useState(false); // target tower reached: Next Level unlocks
  const [scoreUi, setScoreUi] = useState(0);
  const [best, setBest] = useState(0);
  const [msg, setMsg] = useState('');
  const [, setFrame] = useState(0);

  const sim = useRef({
    rot: 0, rotTarget: 0, dragging: false,
    ballY: 0, vy: 0, floorIdx: 0, score: 0, combo: 0,
    camY: 0,
    // Interpolated render snapshot (what is drawn each frame).
    rRot: 0, rBallY: 0, rCamY: 0, rVy: 0,
    floors: [] as HelixFloor[], status: 'ready' as 'ready' | 'playing' | 'over',
    lastBounceSound: 0, lastSplat: 0, level: 1, spacing: 96, gravity: 1500, targetFloors: 16,
  });
  const milestonesRef = useRef<Set<number>>(new Set());
  const overAwardedRef = useRef(false);
  const advancingRef = useRef(false);
  const bestRef = useRef(0);
  const progRef = useRef(prog);
  progRef.current = prog;
  const celebrateRef = useRef(celebrate);
  celebrateRef.current = celebrate;

  const targetAwardedRef = useRef(false);
  const reset = useCallback((level: number) => {
    const cfg = helixConfig(level);
    const floors: HelixFloor[] = [];
    // Pre-build the whole target tower (plus headroom); the run then
    // continues endless past it, generating rings on demand.
    for (let i = 0; i < cfg.targetFloors + 12; i++) floors.push(genHelixFloor(i, cfg.level));
    // Floor 0 must be safe under the ball at rot -75 (front segment = 5,
    // centred under the ball; the gap sits open on the right, render 20).
    floors[0] = { gap: [2, 3], red: cfg.level >= 16 ? [9] : [], color: FLOOR_COLORS[0] };
    if (PROOF) {
      // Deterministic render-20 tower: pastel rings, gaps walking
      // round the pole, no red near the top — same shot every run.
      for (let i = 0; i < floors.length; i++) {
        const g = (2 + i * 5) % SEG;
        floors[i] = {
          gap: [g, (g + 1) % SEG],
          red: i > 11 && i % 4 === 0 ? [(g + 6) % SEG] : [],
          color: FLOOR_COLORS[i % FLOOR_COLORS.length],
        };
      }
    }
    sim.current = {
      rot: -75, rotTarget: -75, dragging: false,
      // Proof: ball frozen just kissing the top ring, splash at full
      // spread (render 20). Live: launched upward as before.
      ballY: PROOF ? -6 : 0, vy: PROOF ? 0 : -420, floorIdx: 0, score: 0, combo: 0,
      camY: PROOF ? -46 : 0, rRot: -75, rBallY: PROOF ? -6 : 0, rCamY: PROOF ? -46 : 0, rVy: PROOF ? 0 : -420,
      floors, status: PROOF ? 'playing' : 'ready', lastBounceSound: 0, lastSplat: 0,
      level: cfg.level, spacing: cfg.spacing, gravity: cfg.gravity,
      targetFloors: cfg.targetFloors,
    };
    milestonesRef.current = new Set();
    overAwardedRef.current = false;
    targetAwardedRef.current = false;
    advancingRef.current = false;
    setLevelSnap(cfg.level);
    setStatus(PROOF ? 'playing' : 'ready'); // proof: no tap-to-start chip
    setCleared(PROOF); // proof: render-20 bright gold Next
    setScoreUi(0);
    setMsg('');
  }, [PROOF]);

  /** Tower cleared -> Next Level: advance the persistent level, then
   *  build a fresh, harder tower at that level. */
  const nextLevel = useCallback(async () => {
    if (PROOF || advancingRef.current) return; // proof: never advance saved level
    advancingRef.current = true;
    playGameSound('helixbounce', 'flip');
    const level = await progRef.current.advance();
    reset(level);
  }, [reset, PROOF]);

  useEffect(() => { reset(1); }, [reset]);
  useEffect(() => {
    if (PROOF) return; // proof: no load may overwrite the staged tower
    let live = true;
    loadJSON<number>('helixbounce-best', 0).then((v) => {
      if (live && v > 0) { bestRef.current = v; setBest(v); }
    });
    return () => { live = false; };
  }, [PROOF]);
  useEffect(() => {
    if (!PROOF && prog.level > 1 && levelSnap === 1 && status === 'ready' && scoreUi === 0) reset(prog.level);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.level]);

  const startPlaying = useCallback(() => {
    if (sim.current.status === 'ready') {
      sim.current.status = 'playing';
      setStatus('playing');
      setMsg('');
    }
  }, []);

  // Physics + render loop. Physics advances in fixed 120Hz steps
  // (accumulator), and each 60fps render interpolates between the
  // previous and current physics states — so the bounce, camera and
  // tower rotation move continuously even when frame times jitter,
  // instead of stepping at whatever rate frames happen to land.
  // Landing is judged on the exact segment under the ball, which is
  // also exactly the segment drawn at the front — what you see is
  // what lands (render rotation lags physics by <1 step, ~8ms).
  useEffect(() => {
    if (PROOF) {
      // Proof capture: pause on the staged photogenic frame. No rAF
      // loop at all, so a screenshot harness settles immediately in
      // real time instead of chasing a 60fps setState loop (the
      // round-3 Helix shot never verified). One sync render only.
      const s = sim.current;
      s.rRot = s.rot; s.rBallY = s.ballY; s.rCamY = s.camY; s.rVy = s.vy;
      setFrame((f) => f + 1);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let overRendered = false;
    const STEP = 1 / 120;
    // Window-fraction Y of the ball's floor surface, for splash bursts:
    // stage top ~216px (shell + level bar + pills) + surface offset in
    // the stage (topPad 74 + ring RY). Approximate is fine for particles.
    const splashY = (surfaceY: number, camY: number) => Math.max(0.05, Math.min(0.95,
      (216 + 104 + 24 + (surfaceY - camY) * 0.5) / height));
    const stepPhysics = (h: number, now: number) => {
      const s = sim.current;
      if (s.status === 'over') return;
      {
        // Tower rotation always eases toward its target (shortest way
        // round): fast while dragging so it tracks the finger without
        // touch-event judder, gentler for the rotate buttons.
        let diff = norm360(s.rotTarget - s.rot);
        if (diff > 180) diff -= 360;
        s.rot += diff * damp(s.dragging ? 22 : 10, h);
        if (Math.abs(diff) < 0.01) s.rot = s.rotTarget;
        const gravity = Math.min(2650, s.gravity + s.score * 4);
        const bounceV = Math.sqrt(2 * gravity * 62);
        s.vy += gravity * h;
        s.ballY += s.vy * h;
        const surfaceY = s.floorIdx * s.spacing;
        if (s.vy > 0 && s.ballY >= surfaceY) {
          const seg = Math.floor(norm360(90 - s.rot) / SEG_DEG) % SEG;
          const floor = s.floors[s.floorIdx];
          if (s.status === 'playing' && floor && floor.gap.includes(seg)) {
            s.score += 1;
            s.combo += 1;
            s.floorIdx += 1;
            while (s.floors.length < s.floorIdx + 10) {
              s.floors.push(genHelixFloor(s.floors.length, s.level));
            }
            setScoreUi(s.score);
            // Perfect drop: 3+ floors in one fall. Gold splash in the
            // ball's colour, fired BEFORE the success sound so burst()'s
            // throttle lets this signature splash through and suppresses
            // the generic central sparkle for this drop instead of
            // doubling up. Count capped at 16 for the perf-sensitive loop.
            if (s.combo >= 3) {
              burst('splash', {
                x: 0.5, y: splashY(surfaceY, s.camY),
                colors: ['#FF5C7A', V.gold, V.cream], count: 16, power: 0.7,
              });
            }
            playGameSound('helixbounce', 'success');
            if (s.combo >= 3) {
              setMsg(`Combo x${s.combo}! Keep dropping!`);
              // Confetti once per combo milestone, not every floor of
              // a long fall (64 particles per floor flooded the loop).
              if (s.combo === 3 || s.combo % 5 === 0) celebrateRef.current(`Combo x${s.combo}!`);
            }
            if (s.score >= s.targetFloors && !targetAwardedRef.current) {
              targetAwardedRef.current = true;
              progRef.current.award(20 + s.level);
              celebrateRef.current('Tower cleared!');
              setCleared(true);
              setMsg(`Tower cleared at ${s.targetFloors} floors — Next Level, or keep dropping!`);
            }
            const mark = Math.floor(s.score / 10);
            if (mark > 0 && !milestonesRef.current.has(mark)) {
              milestonesRef.current.add(mark);
              progRef.current.award(6);
              celebrateRef.current(`${s.score} floors!`);
            }
          } else if (s.status === 'playing' && floor && floor.red.includes(seg)) {
            s.ballY = surfaceY;
            s.status = 'over';
            setStatus('over');
            setMsg(`Red segment! You dropped ${s.score} floor${s.score === 1 ? '' : 's'}.`);
            playGameSound('helixbounce', 'error');
            if (!overAwardedRef.current) {
              overAwardedRef.current = true;
              if (s.score >= 6) progRef.current.award(Math.min(40, Math.floor(s.score / 2)));
            }
            if (s.score > bestRef.current) {
              bestRef.current = s.score;
              setBest(s.score);
              if (!PROOF) saveJSON('helixbounce-best', s.score); // proof: no save
            }
          } else {
            s.ballY = surfaceY;
            s.vy = -bounceV;
            s.combo = 0;
            // Landing splat: small gold splash where the ball thumps
            // down. Gated to once per 2.5s (on top of burst()'s own
            // throttle) so it stays a treat, never floods the loop,
            // and rarely steals the central success sparkle's slot.
            if (s.status === 'playing' && now - s.lastSplat > 2500) {
              s.lastSplat = now;
              burst('splash', {
                x: 0.5, y: splashY(surfaceY, s.camY),
                colors: ['#FF5C7A', V.gold, V.cream], count: 10, power: 0.35,
              });
            }
            if (now - s.lastBounceSound > 160) {
              s.lastBounceSound = now;
              playGameSound('helixbounce', 'tap');
            }
          }
        }
        // Camera follows the ball with a soft lag, anchored near the top.
        const targetCam = s.ballY - 40;
        s.camY += (targetCam - s.camY) * damp(7, h);
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const s = sim.current;
      const frameDt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (s.status === 'over') {
        // Frozen scene: render the final frame once, not 60x/second.
        if (!overRendered) {
          overRendered = true;
          s.rRot = s.rot; s.rBallY = s.ballY; s.rCamY = s.camY; s.rVy = s.vy;
          setFrame((f) => f + 1);
        }
        acc = 0;
        return;
      }
      overRendered = false;
      acc += frameDt;
      let prev = { rot: s.rot, ballY: s.ballY, camY: s.camY, vy: s.vy };
      let steps = 0;
      while (acc >= STEP && steps < 12) {
        prev = { rot: s.rot, ballY: s.ballY, camY: s.camY, vy: s.vy };
        stepPhysics(STEP, now);
        acc -= STEP;
        steps++;
        if ((s.status as 'ready' | 'playing' | 'over') === 'over') { acc = 0; break; }
      }
      if (steps >= 12) acc = 0; // drop backlog after a hitch, no spiral
      const alpha = clamp01(acc / STEP);
      let dRot = norm360(s.rot - prev.rot);
      if (dRot > 180) dRot -= 360;
      s.rRot = prev.rot + dRot * alpha;
      s.rBallY = prev.ballY + (s.ballY - prev.ballY) * alpha;
      s.rCamY = prev.camY + (s.camY - prev.camY) * alpha;
      s.rVy = prev.vy + (s.vy - prev.vy) * alpha;
      setFrame((f) => f + 1);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [PROOF]);

  const dragLastDxRef = useRef(0);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { sim.current.dragging = true; dragLastDxRef.current = 0; startPlayingRef.current(); },
      onPanResponderMove: (_e, g) => {
        const s = sim.current;
        const dx = g.dx - dragLastDxRef.current;
        dragLastDxRef.current = g.dx;
        if (dx !== 0) {
          // Feed the target only; the physics loop eases the tower
          // toward it, smoothing irregular touch-event spacing.
          s.rotTarget += dx * 0.55;
        }
      },
      onPanResponderRelease: (e, g) => {
        sim.current.dragging = false;
        dragLastDxRef.current = 0;
        if (sim.current.status === 'over' && Math.abs(g.dx) < 10 && Math.abs(g.dy) < 10) {
          playGameSound('helixbounce', 'flip');
          resetRef.current(progRef.current.level);
        }
      },
      // Terminate used to leave the stale last-dx behind (it was stored
      // on the gesture object), so the next drag's first move jumped
      // the tower by the previous drag's total travel.
      onPanResponderTerminate: () => { sim.current.dragging = false; dragLastDxRef.current = 0; },
    }),
  ).current;
  const startPlayingRef = useRef(startPlaying);
  startPlayingRef.current = startPlaying;
  const resetRef = useRef(reset);
  resetRef.current = reset;

  // ---- render from sim refs ----
  const s = sim.current;
  const cx = stageW / 2;
  // Thick 3D ring sprites (render 20): tower diameter 58% of stage,
  // annulus hole 0.62 with the slim cream pole through it, deep
  // extruded walls. Rotation snaps to the 10-degree sprite phases;
  // physics/landing segment are untouched. Only the current floor
  // and below are drawn — passed floors are gone, tower fills stage.
  const RX = stageW * 0.29;
  const RY = RX * 0.32;
  const spriteScale = RX / 200; // canonical sprite RX
  const topPad = 62;
  const YS = Math.max(0.2, (stageH - topPad - 10) / (10.6 * s.spacing)); // taller stack, rings fill the stage
  const ballR = stageW * 0.072; // big glossy red ball on the top ring (render 20)
  const ballX = cx - RX * 0.34; // front-left of the pole, on the band
  const floorCy = (i: number) => (i * s.spacing - s.rCamY) * YS + topPad;
  const contactY = RY * 0.74; // ball rests mid-band on the front arc
  const ballScreenY = (s.rBallY - s.rCamY) * YS + topPad + contactY - ballR * 0.78;
  const squash = 1 + Math.tanh(s.rVy / 650) * 0.08;
  const visibleFloors: number[] = [];
  for (let i = s.floorIdx; i < s.floorIdx + 26; i++) {
    if (floorCy(i) < stageH + 40 && s.floors[i]) visibleFloors.push(i);
  }
  const poleStripeOffset = -(((s.rCamY * YS) % 46) + 46) % 46;
  const domeTop = floorCy(0) - 58;
  const surfaceScreenY = floorCy(s.floorIdx) + contactY;
  const splatNear = Math.max(0, Math.min(1, 1 - (s.floorIdx * s.spacing - s.rBallY) / 90));
  const splatColor = '#FF4455';
  // Sprite phase/shift for the snapped rotation: segment seg is
  // drawn with canonical position pos at angle pos*30 + phase*10,
  // which equals seg*30 + rotSnap (mod 360).
  const rotSnap = Math.round(s.rRot / 10) * 10;
  const helixPhase = (((rotSnap % 30) + 30) % 30) / 10;
  const helixShift = Math.floor(rotSnap / 30);

  return (
    <View style={styles.wrap}>
      <View style={[styles.stage, { width: stageW, height: stageH }]} {...pan.panHandlers}>
        {/* pink-to-lavender cloud sky (render 20), not the pale shell */}
        <LinearGradient pointerEvents="none"
          colors={['#FFD9C9', '#FFC7DE', '#E3C8FF', '#B9D9FF']}
          locations={[0, 0.38, 0.72, 1]}
          start={{ x: 0.1, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 0 }} />
        {[[0.16, 0.1], [0.84, 0.2], [0.1, 0.42], [0.9, 0.55], [0.2, 0.78], [0.82, 0.86]].map(([fx, fy], i) => (
          <View key={'spark' + i} pointerEvents="none" style={{
            position: 'absolute', left: fx * stageW, top: fy * stageH, width: 5, height: 5,
            borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.9)', zIndex: 0,
            shadowColor: '#FFFFFF', shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 },
          }} />
        ))}
        {/* soft clouds drifting behind the tower (sky, not a tray) */}
        {[
          { x: -stageW * 0.16, y: stageH * 0.05, s: 1.25, o: 0.95 },
          { x: stageW * 0.74, y: stageH * 0.13, s: 0.85, o: 0.85 },
          { x: stageW * 0.76, y: stageH * 0.38, s: 1.2, o: 0.9 },
          { x: -stageW * 0.14, y: stageH * 0.46, s: 1.0, o: 0.85 },
          { x: stageW * 0.72, y: stageH * 0.68, s: 1.15, o: 0.9 },
          { x: -stageW * 0.1, y: stageH * 0.8, s: 1.35, o: 0.95 },
          { x: stageW * 0.66, y: stageH * 0.88, s: 1.3, o: 0.95 },
        ].map((cl, i) => (
          <View key={'cloud' + i} pointerEvents="none" style={{
            position: 'absolute', left: cl.x, top: cl.y, width: 138 * cl.s, height: 56 * cl.s,
            opacity: cl.o, zIndex: 0,
          }}>
            <View style={{ position: 'absolute', left: 0, bottom: 0, width: 138 * cl.s, height: 38 * cl.s, borderRadius: 999, backgroundColor: 'rgba(255,244,248,0.95)' }} />
            <View style={{ position: 'absolute', left: 20 * cl.s, top: 2 * cl.s, width: 54 * cl.s, height: 54 * cl.s, borderRadius: 999, backgroundColor: 'rgba(255,250,252,0.97)' }} />
            <View style={{ position: 'absolute', left: 66 * cl.s, top: 10 * cl.s, width: 44 * cl.s, height: 44 * cl.s, borderRadius: 999, backgroundColor: 'rgba(255,240,246,0.94)' }} />
            <View style={{ position: 'absolute', left: 10 * cl.s, bottom: 0, width: 118 * cl.s, height: 12 * cl.s, borderRadius: 999, backgroundColor: 'rgba(232,190,230,0.55)' }} />
          </View>
        ))}
        {/* Discs in two passes, floors bottom-to-top within each so
            an upper disc occludes the one below: back arc behind the
            pole, front arc (with extruded side wall + rim gloss) in
            front of it. The tower reads as stacked glossy rings. */}
        {([false, true] as const).map((frontPass) => (
          <React.Fragment key={frontPass ? 'front' : 'back'}>
            {frontPass ? (
              <View style={[styles.pole, { left: cx - RX * 0.18, width: RX * 0.36, borderTopLeftRadius: RX * 0.18, borderTopRightRadius: RX * 0.18, top: Math.max(0, domeTop) }]}>
                <LinearGradient
                  colors={['#C98F56', '#FFF3DC', '#FFE3B8', '#B97F45']}
                  locations={[0, 0.32, 0.62, 1]}
                  start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFill} />
                {Array.from({ length: Math.ceil(stageH / 46) + 2 }, (_, i) => (
                  <LinearGradient key={i}
                    colors={['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.05)', 'rgba(150,95,45,0.45)']}
                    style={[styles.poleRing, { top: poleStripeOffset + i * 46 }]} />
                ))}
                <View pointerEvents="none" style={styles.poleShine} />
                {/* domed pole top, proud of the top ring (render 20) */}
                {domeTop > -70 ? (
                  <View pointerEvents="none" style={{
                    position: 'absolute', left: 0, right: 0, top: 0, height: 52,
                    borderTopLeftRadius: RX * 0.18, borderTopRightRadius: RX * 0.18, overflow: 'hidden',
                  }}>
                    <LinearGradient colors={['#FFF9EC', '#FFE9CC', '#E3B98A']}
                      start={{ x: 0.2, y: 0 }} end={{ x: 0.9, y: 1 }}
                      style={StyleSheet.absoluteFill} />
                    <View style={{
                      position: 'absolute', top: 8, left: 11, width: 19, height: 11,
                      borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.9)',
                      transform: [{ rotate: '-18deg' }],
                    }} />
                  </View>
                ) : null}
              </View>
            ) : null}
            {[...visibleFloors].reverse().map((fi) => {
              const floor = s.floors[fi];
              const colorIdx = Math.max(0, FLOOR_COLORS.indexOf(floor.color));
              // Painter order within the pass: far side segments
              // first, front-centre last, so walls overlap correctly.
              const segs = Array.from({ length: SEG }, (_, seg) => seg)
                .filter((seg) => !floor.gap.includes(seg))
                .map((seg) => ({
                  seg,
                  sin: Math.sin(((rotSnap + seg * SEG_DEG + SEG_DEG / 2) * Math.PI) / 180),
                }))
                .filter(({ sin }) => (sin >= 0) === frontPass)
                .sort((a, b) => a.sin - b.sin);
              return (
                <React.Fragment key={fi}>
                  {segs.map(({ seg }) => {
                    const pos = (((seg + helixShift) % SEG) + SEG) % SEG;
                    const m = HELIX_SEG[helixPhase][pos];
                    const sheet = HELIX_SHEETS[floor.red.includes(seg) ? 8 : colorIdx][helixPhase];
                    return (
                      <View key={seg} pointerEvents="none" style={{
                        position: 'absolute',
                        left: cx + m.dx * spriteScale,
                        top: floorCy(fi) + m.dy * spriteScale,
                        width: m.w * spriteScale, height: m.h * spriteScale,
                        overflow: 'hidden', zIndex: frontPass ? 20 : 5,
                      }}>
                        <Image source={sheet} resizeMode="stretch" style={{
                          position: 'absolute',
                          left: -(pos % 4) * HELIX_CELL.w * spriteScale,
                          top: -Math.floor(pos / 4) * HELIX_CELL.h * spriteScale,
                          width: HELIX_CELL.w * 4 * spriteScale,
                          height: HELIX_CELL.h * 3 * spriteScale,
                        }} />
                      </View>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </React.Fragment>
        ))}
        {/* paint splatter on the disc under the ball */}
        {status !== 'over' ? (
          <View pointerEvents="none" style={{
            position: 'absolute', left: ballX - 64, top: surfaceScreenY - 15,
            width: 128, height: 30, zIndex: 25, opacity: 0.35 + splatNear * 0.65,
            transform: [{ scaleX: 0.55 + splatNear * 0.55 }, { scaleY: 0.6 + splatNear * 0.5 }],
          }}>
            <View style={{
              position: 'absolute', left: 14, top: 3, width: 72, height: 19,
              borderRadius: 10, backgroundColor: alpha(splatColor, 0.92),
            }} />
            <View style={{
              position: 'absolute', left: 0, top: 8, width: 19, height: 10,
              borderRadius: 4, backgroundColor: alpha(splatColor, 0.75),
            }} />
            <View style={{
              position: 'absolute', right: 1, top: 6, width: 23, height: 11,
              borderRadius: 5, backgroundColor: alpha(splatColor, 0.8),
            }} />
            <View style={{
              position: 'absolute', left: 24, top: 0, width: 7, height: 5,
              borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)',
            }} />
            {[[-6, 1, 8], [122, 0, 7], [98, 19, 8], [16, 21, 7], [60, 23, 9], [34, -4, 6], [88, -5, 6]].map(([dx, dy, d], i) => (
              <View key={'drop' + i} style={{
                position: 'absolute', left: dx, top: dy, width: d, height: d * 0.72,
                borderRadius: d, backgroundColor: alpha(splatColor, 0.8),
              }} />
            ))}
            {/* splash crown spikes kicking up around the ball (render 20) */}
            {[[-38, 26], [-18, 38], [4, 44], [26, 36], [44, 24]].map(([dx, len], i) => (
              <View key={'spike' + i} style={{
                position: 'absolute', left: 64 + dx, top: 8 - len * splatNear,
                width: 5, height: len * splatNear, borderRadius: 999,
                backgroundColor: alpha(splatColor, 0.85),
                transform: [{ rotate: `${dx * 0.9}deg` }],
              }} />
            ))}
            {/* white motion swooshes arcing off the bounce */}
            {[-1, 1].map((side) => (
              <View key={'swoosh' + side} style={{
                position: 'absolute', top: -34, width: 74, height: 44,
                left: side < 0 ? -26 : 80, borderRadius: 999,
                borderWidth: 3, borderColor: 'transparent',
                borderTopColor: `rgba(255,255,255,${0.75 * splatNear})`,
                transform: [{ rotate: `${side * -18}deg` }],
              }} />
            ))}
          </View>
        ) : null}
        {/* motion trail while falling fast */}
        {s.rVy > 180 ? [1, 2, 3].map((k) => {
          // Trail stretches and fades in continuously with fall speed.
          const speed = clamp01((s.rVy - 180) / 520);
          const gap = 6 + speed * 13;
          return (
            <View key={'trail' + k} pointerEvents="none" style={{
              position: 'absolute',
              left: ballX - ballR * (1 - k * 0.16), top: ballScreenY - ballR - k * gap,
              width: ballR * 2 * (1 - k * 0.16), height: ballR * 2 * (1 - k * 0.16),
              borderRadius: ballR, zIndex: 29,
              backgroundColor: alpha('#FF4455', (0.3 - k * 0.07) * speed),
            }} />
          );
        }) : null}
        {/* soft contact shadow under the ball on the ring band */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: ballX - ballR * 0.95, top: surfaceScreenY - ballR * 0.22,
          width: ballR * 1.9, height: ballR * 0.5, borderRadius: 999, zIndex: 26,
          backgroundColor: 'rgba(120,20,50,0.28)', opacity: 0.35 + splatNear * 0.65,
        }} />
        {/* ball, always at the front of the ring */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: ballX - ballR, top: ballScreenY - ballR,
          width: ballR * 2, height: ballR * 2, zIndex: 30,
          transform: [{ scaleY: squash }],
        }}>
          {/* warm glow halo */}
          <View style={{
            position: 'absolute', left: -ballR * 0.55, top: -ballR * 0.55,
            width: ballR * 3.1, height: ballR * 3.1, borderRadius: ballR * 1.55,
            backgroundColor: alpha('#FF7A8A', 0.32),
          }} />
          <LinearGradient colors={[shade('#FF8A9A', 0.5), '#FF4455', shade('#D91E36', -0.12)]}
            start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
            style={[styles.helixBall, { width: ballR * 2, height: ballR * 2, borderRadius: ballR }]}>
            <View style={styles.helixShine} />
            <View pointerEvents="none" style={{
              position: 'absolute', bottom: 3, right: 5, width: 11, height: 6,
              borderRadius: 4, backgroundColor: 'rgba(255,205,218,0.8)',
              transform: [{ rotate: '-22deg' }],
            }} />
          </LinearGradient>
        </View>
        {/* event message (combo / cleared / red) as a slim top chip;
            the one instruction lives on the tap-to-start chip below */}
        {msg && status !== 'ready' ? (
          <View pointerEvents="none" style={{
            position: 'absolute', top: 10, left: 0, right: 0, zIndex: 40, alignItems: 'center',
          }}>
            <View style={{
              backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 999,
              borderWidth: 1.5, borderColor: 'rgba(18,165,150,0.4)',
              paddingVertical: 3, paddingHorizontal: 14, maxWidth: stageW * 0.92,
            }}>
              <Text numberOfLines={1} style={{ fontFamily: FONT, fontSize: 12, color: '#0B4A57' }}>{msg}</Text>
            </View>
          </View>
        ) : null}
        {status === 'ready' ? (
          <View pointerEvents="none" style={[styles.overlay, { bottom: 18 }]}>
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: 7, overflow: 'hidden',
              borderRadius: 999, paddingVertical: 9, paddingHorizontal: 18,
              borderWidth: 2, borderColor: '#BFF3EA', borderBottomWidth: 4, borderBottomColor: '#0B7C86',
              shadowColor: '#0B7C86', shadowOpacity: 0.4, shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 }, elevation: 6,
            }}>
              <LinearGradient pointerEvents="none" colors={['#1FD6C2', '#12B5A5', '#0E9C8F']}
                start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
              <TriMark dir="right" size={12} color="#FFFFFF" />
              <Text style={{ fontFamily: FONT, fontSize: 14.5, color: '#FFFFFF' }}>
                Tap to start — drag to spin!
              </Text>
            </View>
          </View>
        ) : null}
        {status === 'over' ? (
          <View pointerEvents="none" style={[styles.overlay, { bottom: 18 }]}>
            <View style={{
              borderRadius: 999, paddingVertical: 9, paddingHorizontal: 18, overflow: 'hidden',
              borderWidth: 2, borderColor: '#FFE3EC', borderBottomWidth: 4, borderBottomColor: '#B3122F',
              shadowColor: '#B3122F', shadowOpacity: 0.4, shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 }, elevation: 6,
            }}>
              <LinearGradient pointerEvents="none" colors={['#FF7186', '#E0113C']}
                start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
              <Text style={{ fontFamily: FONT, fontSize: 14.5, color: '#FFFFFF' }}>
                {scoreUi} floors dropped — tap to play again
              </Text>
            </View>
          </View>
        ) : null}
        {splash}
      </View>
      {/* render-20 bottom controls only: white Undo circle left,
          big gold Next pill right (unlocks when the tower is
          cleared). Start is the tap chip on the stage; Undo is the
          restart. Ad placements match the labels these actions
          carried before. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: bw, paddingHorizontal: 10 }}>
        <Pressable
          accessibilityRole="button" accessibilityLabel="Undo"
          onPress={() => {
            buzz(); playGameSound('helixbounce', 'flip'); reset(prog.level);
            const placement = interstitialPlacementForLabel('Restart');
            if (placement) void showInterstitialAdAsync(placement);
          }}
          style={{ alignItems: 'center', gap: 1 }}
        >
          <View style={{
            width: 62, height: 62, borderRadius: 999, backgroundColor: '#FFFFFF',
            borderWidth: 2.5, borderColor: '#12B5A5', borderBottomWidth: 4.5, borderBottomColor: '#0E9C8F',
            alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
            shadowColor: '#0B7C86', shadowOpacity: 0.3, shadowRadius: 7,
            shadowOffset: { width: 0, height: 4 }, elevation: 5,
          }}>
            <View pointerEvents="none" style={{
              position: 'absolute', left: '10%', right: '10%', top: 3, height: 13,
              borderRadius: 999, backgroundColor: 'rgba(190,245,235,0.8)',
            }} />
            <RotateMark dir="left" size={29} color="#0E9C8F" />
          </View>
          <Text style={{ fontFamily: FONT, fontSize: 11.5, color: '#0B7C86' }}>Undo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button" accessibilityLabel="Next Level"
          disabled={!cleared}
          onPress={() => {
            buzz(); void nextLevel();
            const placement = interstitialPlacementForLabel('Next Level');
            if (placement) void showInterstitialAdAsync(placement);
          }}
          style={{ opacity: cleared ? 1 : 0.45 }}
        >
          <View style={{
            height: 62, minWidth: 196, paddingHorizontal: 22, borderRadius: 999, overflow: 'hidden',
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
            backgroundColor: '#FFB800', borderWidth: 2.5, borderColor: '#FFE9A8',
            borderBottomWidth: 4.5, borderBottomColor: '#C47F02',
            shadowColor: '#C47F02', shadowOpacity: 0.4, shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 }, elevation: 6,
          }}>
            <LinearGradient pointerEvents="none" colors={['#FFD93C', '#FFB800', '#F59E0B']}
              start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
              style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
            <View pointerEvents="none" style={{
              position: 'absolute', left: '8%', right: '8%', top: 3, height: 13,
              borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.6)',
            }} />
            <Text style={{
              fontFamily: FONT, fontSize: 20, color: '#FFFFFF',
              textShadowColor: 'rgba(122,82,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
            }}>Next</Text>
            <TriMark dir="right" size={15} color="#FFFFFF" />
            <TriMark dir="right" size={15} color="#FFFFFF" />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6, width: '100%' },
  board: {
    borderRadius: 30, overflow: 'hidden', backgroundColor: V.board,
    borderWidth: 3.5, borderColor: '#FFFFFF', borderTopColor: '#FFFFFF',
    borderBottomColor: 'rgba(233,160,40,0.8)',
    shadowColor: '#8A6BC8', shadowOpacity: 0.35, shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 }, elevation: 9,
  },
  stage: {
    // Pink cloud sky painted inside; rounded hero panel.
    overflow: 'hidden', backgroundColor: '#FFC7DE', borderRadius: 28,
  },
  overlay: {
    position: 'absolute', left: 0, right: 0, bottom: 14, zIndex: 40,
    alignItems: 'center',
  },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 12.5, textAlign: 'center', minHeight: 16 },
  padRow: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  padBtn: {
    borderWidth: 2, borderColor: 'rgba(18,165,150,0.55)', borderTopColor: '#FFFFFF',
    borderBottomWidth: 5, borderBottomColor: 'rgba(233,160,40,0.7)', borderRadius: 19,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    shadowColor: '#8A6BC8', shadowOpacity: 0.3, shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  padLip: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 5,
    backgroundColor: 'rgba(233,160,40,0.35)',
  },
  pole: {
    position: 'absolute', top: 0, bottom: 0, width: 62, zIndex: 10,
    borderTopLeftRadius: 31, borderTopRightRadius: 31,
    borderLeftWidth: 2, borderRightWidth: 2,
    borderColor: 'rgba(217,168,120,0.6)', overflow: 'hidden',
    shadowColor: '#B87A4A', shadowOpacity: 0.3, shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 }, elevation: 3,
  },
  poleRing: {
    position: 'absolute', left: 0, right: 0, height: 7,
  },
  poleShine: {
    position: 'absolute', top: 0, bottom: 0, left: 13, width: 10,
    backgroundColor: 'rgba(255,255,255,0.65)', borderRadius: 3,
  },
  helixBall: {
    borderWidth: 2.5, borderColor: '#FFE3EC', overflow: 'hidden',
    shadowColor: '#C22A4A', shadowOpacity: 0.55, shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  helixShine: {
    position: 'absolute', top: 6, left: 9, width: 17, height: 13,
    borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.92)',
    transform: [{ rotate: '-24deg' }],
  },
});
