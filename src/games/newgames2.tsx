import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Btn, Pill, Row, loadJSON, playGameSound, rnd, saveJSON, shuffle } from '../ui';
import { LevelBar, useLevel, useMotivation } from '../progress';
import { showRewardedAd } from '../ads';
import { hasNoAdsEntitlement } from '../adsConfig';

/**
 * Arrow Escape, Maze Roller and Helix Bounce.
 *
 * One-screen layout: the app shell reserves ~128px (header + padding), so each
 * board/stage is sized from BOTH width and remaining height. On 393x852 boards
 * use the full width; on 360x640 they shrink instead of scrolling.
 */
const V = {
  board: '#0A3A56', boardEdge: '#1B7FA8', cellA: '#11506E', cellB: '#0E4763',
  cream: '#FFF7E0', ink: '#0B2B3A', cyan: '#22D3EE', teal: '#2DE1C2',
  green: '#3DDC84', gold: '#FFC93C', orange: '#FF8A3D', pink: '#FF5C8A',
  red: '#FF5A4E', purple: '#8B5CF6', blue: '#38BDF8', muted: '#BFE9F2',
};

/* ---- premium shading helpers (visual only) ---- */
type Grad = [string, string, string];
function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/** amt > 0 lightens toward white, amt < 0 deepens toward black. */
function shade(hex: string, amt: number): string {
  const [r, g, b] = rgb(hex);
  const t = amt >= 0 ? 255 : 0;
  const p = Math.abs(amt);
  const mix = (c: number) => Math.round(c + (t - c) * p);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}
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

/** Ambient painted backdrop: deep gradient wash + soft colour glows + vignette. */
function Backdrop({ colors, w, h }: { colors: Grad; w: number; h: number }) {
  return (
    <>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View pointerEvents="none" style={{
        position: 'absolute', width: w * 0.85, height: w * 0.85, borderRadius: w * 0.43,
        left: -w * 0.34, top: -w * 0.4, backgroundColor: alpha(V.cyan, 0.16),
      }} />
      <View pointerEvents="none" style={{
        position: 'absolute', width: w * 0.75, height: w * 0.75, borderRadius: w * 0.38,
        right: -w * 0.32, bottom: -w * 0.36, backgroundColor: alpha(V.purple, 0.2),
      }} />
      <View pointerEvents="none" style={{
        position: 'absolute', width: w * 0.5, height: w * 0.5, borderRadius: w * 0.25,
        right: w * 0.04, top: -w * 0.22, backgroundColor: alpha(V.gold, 0.1),
      }} />
      <LinearGradient pointerEvents="none"
        colors={['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.28)']}
        locations={[0, 0.35, 1]} style={StyleSheet.absoluteFill} />
    </>
  );
}

function useBoard(reserve: number, cap = 432) {
  const { width, height } = useWindowDimensions();
  const bw = Math.max(216, Math.min(cap, Math.min(width, 480) - 32));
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

/** Big friendly direction button (pad rows stay one row tall on small phones). */
function PadBtn({ glyph, label, onPress, size = 52 }: {
  glyph: string; label: string; onPress: () => void; size?: number;
}) {
  const s = useRef(new Animated.Value(1)).current;
  const spring = (to: number) =>
    Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 45, bounciness: 8 }).start();
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      onPressIn={() => spring(0.88)} onPressOut={() => spring(1)}>
      <Animated.View style={[styles.padBtn, { width: size, height: size * 0.86, transform: [{ scale: s }] }]}>
        <LinearGradient colors={[shade('#17A2B0', 0.42), '#12808F', shade('#0B5563', -0.25)]}
          start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
        <Gloss w={size} h={size * 0.86} opacity={0.5} />
        <View pointerEvents="none" style={styles.padLip} />
        <Text style={styles.padGlyph}>{glyph}</Text>
      </Animated.View>
    </Pressable>
  );
}

type Dir = 0 | 1 | 2 | 3; // up, down, left, right
const DELTA: { x: number; y: number }[] = [
  { x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 },
];
const GLYPH = ['▲', '▼', '◀', '▶'];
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
/* Level scaling (level = prog.level, capped at 57):                  */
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
const ARROW_COLORS = [V.cyan, V.orange, V.pink, V.green, V.gold, V.purple, V.blue, V.teal];
const ARROW_FREE_HINTS = 2;

function arrowConfig(level: number) {
  const L = Math.max(1, Math.min(57, level));
  const t = (L - 1) / 56;
  const cols = 10 + Math.min(4, Math.floor((L - 1) / 11));
  const rows = 14 + Math.min(7, Math.floor((L - 1) / 8));
  const fill = 0.8 + 0.06 * t;
  const avgLen = 5 + 2 * t;
  const targetCells = Math.round(cols * rows * fill);
  const count = Math.round(targetCells / avgLen);
  return { level: L, cols, rows, targetCells, count, lenMin: 4, lenMax: Math.round(8 + 3 * t) };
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

function genArrows(level: number): ArrowPuzzle {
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
  // Colour greedily so touching arrows rarely share a colour.
  const occAll = new Map<number, number>();
  best.forEach((a, id) => a.cells.forEach((c) => occAll.set(c, id)));
  const usage = new Map<string, number>();
  const arrows: ArrowPath[] = best.map((a, id) => {
    const ranked = shuffle(ARROW_COLORS).sort(
      (p, q) => (usage.get(p) || 0) - (usage.get(q) || 0),
    );
    const color = ranked[0];
    usage.set(color, (usage.get(color) || 0) + 1);
    return { id, cells: a.cells, dir: a.dir, color };
  });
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
  // passes, but never deal a board the solver cannot clear.
  if (!solveArrowPuzzle(puzzle)) return genArrows(level);
  return puzzle;
}

/** One winding arrow: thick rounded polyline body, gloss highlight,
 *  tail cap and a big triangular head. exitT (0..1) slides it out
 *  head-first with the body following its own path. */
const ArrowShape = React.memo(function ArrowShape({ arrow, cols, rows, cell, tone, exitT }: {
  arrow: ArrowPath; cols: number; rows: number; cell: number;
  tone: 'normal' | 'hint' | 'blocked'; exitT: number | null;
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
  const thick = cell * (tone === 'hint' ? 0.6 : 0.52);
  const segs = [];
  for (let i = 0; i < px.length - 1; i++) {
    const p = px[i];
    const q = px[i + 1];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 0.5) continue;
    segs.push({
      key: i,
      mx: (p.x + q.x) / 2,
      my: (p.y + q.y) / 2,
      len,
      ang: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI,
      perpX: -(q.y - p.y) / len,
      perpY: (q.x - p.x) / len,
    });
  }
  const headPt = px[px.length - 1];
  const headCx = headPt.x + DELTA[arrow.dir].x * cell * 0.18;
  const headCy = headPt.y + DELTA[arrow.dir].y * cell * 0.18;
  const headSize = cell * 0.94;
  const headRot = [0, 180, 270, 90][arrow.dir];
  const triangle = (size: number, fill: string) => (
    <View style={{
      width: 0, height: 0,
      borderLeftWidth: size / 2, borderRightWidth: size / 2,
      borderBottomWidth: size * 0.84,
      borderLeftColor: 'transparent', borderRightColor: 'transparent',
      borderBottomColor: fill,
      transform: [{ rotate: `${headRot}deg` }],
    }} />
  );
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {tone === 'hint' ? segs.map((s) => (
        <View key={'glow' + s.key} style={{
          position: 'absolute', left: s.mx - s.len / 2, top: s.my - (thick + 10) / 2,
          width: s.len, height: thick + 10, borderRadius: (thick + 10) / 2,
          backgroundColor: alpha(V.gold, 0.38),
          transform: [{ rotate: `${s.ang}deg` }],
        }} />
      )) : null}
      {segs.map((s) => (
        <View key={'out' + s.key} style={{
          position: 'absolute', left: s.mx - s.len / 2, top: s.my - (thick + 3.5) / 2,
          width: s.len, height: thick + 3.5, borderRadius: (thick + 3.5) / 2,
          backgroundColor: shade(color, -0.48),
          transform: [{ rotate: `${s.ang}deg` }],
        }} />
      ))}
      {segs.map((s) => (
        <View key={'body' + s.key} style={{
          position: 'absolute', left: s.mx - s.len / 2, top: s.my - thick / 2,
          width: s.len, height: thick, borderRadius: thick / 2,
          backgroundColor: color,
          transform: [{ rotate: `${s.ang}deg` }],
        }} />
      ))}
      {segs.map((s) => (
        <View key={'hi' + s.key} style={{
          position: 'absolute',
          left: s.mx + s.perpX * thick * 0.17 - s.len / 2,
          top: s.my + s.perpY * thick * 0.17 - thick * 0.17,
          width: s.len, height: thick * 0.34, borderRadius: thick * 0.17,
          backgroundColor: 'rgba(255,255,255,0.38)',
          transform: [{ rotate: `${s.ang}deg` }],
        }} />
      ))}
      {px.slice(0, -1).map((p, i) => (
        <View key={'joint' + i} style={{
          position: 'absolute', left: p.x - thick / 2, top: p.y - thick / 2,
          width: thick, height: thick, borderRadius: thick / 2,
          backgroundColor: color,
          borderWidth: 1.5, borderColor: shade(color, -0.4),
        }} />
      ))}
      {/* tail cap dot */}
      <View style={{
        position: 'absolute', left: px[0].x - thick * 0.16, top: px[0].y - thick * 0.16,
        width: thick * 0.32, height: thick * 0.32, borderRadius: thick * 0.16,
        backgroundColor: 'rgba(255,255,255,0.85)',
      }} />
      {/* arrowhead: dark outline triangle under a bright one */}
      <View style={{
        position: 'absolute', left: headCx - headSize / 2, top: headCy - headSize / 2,
        width: headSize, height: headSize,
        alignItems: 'center', justifyContent: 'center',
        shadowColor: tone === 'hint' ? V.gold : shade(color, -0.25),
        shadowOpacity: tone === 'hint' ? 0.95 : 0.5,
        shadowRadius: tone === 'hint' ? 12 : 5,
        shadowOffset: { width: 0, height: 2 }, elevation: 5,
      }}>
        <View style={{ position: 'absolute' }}>{triangle(headSize * 1.16, shade(color, -0.48))}</View>
        {triangle(headSize, color)}
        <View style={{
          position: 'absolute', width: headSize * 0.2, height: headSize * 0.2,
          borderRadius: headSize * 0.1, backgroundColor: 'rgba(255,255,255,0.9)',
          transform: [
            { translateX: DELTA[arrow.dir].x * headSize * 0.08 },
            { translateY: DELTA[arrow.dir].y * headSize * 0.08 },
          ],
        }} />
      </View>
    </View>
  );
});

/** Drawn hearts (no emoji): two lobes + a rotated square point. */
function Hearts({ hearts }: { hearts: number }) {
  const heart = (filled: boolean, key: number) => {
    const fill = filled ? '#FF5A6E' : 'rgba(255,255,255,0.2)';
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
      backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1.5, borderColor: C.line,
      borderRadius: 14, paddingVertical: 6, paddingHorizontal: 12,
      alignItems: 'center', minWidth: 76,
    }}>
      <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 10, letterSpacing: 1 }}>HEARTS</Text>
      <View style={{ flexDirection: 'row', gap: 3, marginTop: 3 }}>
        {[0, 1, 2].map((i) => heart(i < hearts, i))}
      </View>
    </View>
  );
}

export function ArrowEscapeGame() {
  const prog = useLevel('arrowescape');
  const { noteSolve, celebrate, splash } = useMotivation();
  const { bw, height, compact } = useBoard(300);
  const [levelSnap, setLevelSnap] = useState(1);
  const [puzzle, setPuzzle] = useState<ArrowPuzzle>(() => genArrows(1));
  const [alive, setAlive] = useState<number[]>(() => puzzle.arrows.map((a) => a.id));
  const [history, setHistory] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [freeHints, setFreeHints] = useState(ARROW_FREE_HINTS);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintId, setHintId] = useState<number | null>(null);
  const [blockedId, setBlockedId] = useState<number | null>(null);
  const [exitState, setExitState] = useState<{ id: number; t: number } | null>(null);
  const [won, setWon] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState('Tap an arrow whose head has a clear run to the edge!');
  const lockRef = useRef(false);
  const hintBusyRef = useRef(false);
  const winAwardedRef = useRef(false);
  const hintTimer = useRef<any>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const exitAnim = useRef(new Animated.Value(0)).current;

  const newPuzzle = useCallback((level: number) => {
    const p = genArrows(level);
    setLevelSnap(p.level);
    setPuzzle(p);
    setAlive(p.arrows.map((a) => a.id));
    setHistory([]); setMoves(0); setHearts(3);
    setFreeHints(ARROW_FREE_HINTS); setHintsUsed(0);
    setHintId(null); setBlockedId(null); setExitState(null);
    setWon(false); setOver(false);
    setMsg('Tap an arrow whose head has a clear run to the edge!');
    lockRef.current = false;
    winAwardedRef.current = false;
  }, []);

  // Level loads async: if it arrives before the player has touched the
  // opening board, re-deal at the real level instead of the level-1 board.
  useEffect(() => {
    if (prog.level > 1 && levelSnap === 1 && moves === 0 && history.length === 0 && !won) {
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

  const tap = (a: ArrowPath) => {
    if (lockRef.current || won || over || !aliveSet.has(a.id)) return;
    setHintId(null);
    if (!pathClear(a)) {
      const nextHearts = hearts - 1;
      setHearts(nextHearts);
      setBlockedId(a.id);
      setMsg(nextHearts > 0
        ? `Blocked! Another arrow is in the way ${DIR_NAME[a.dir]}.`
        : 'Blocked — that was your last heart!');
      playGameSound('arrowescape', 'error');
      shake.setValue(0);
      Animated.sequence([
        Animated.timing(shake, { toValue: 1, duration: 45, useNativeDriver: true }),
        Animated.timing(shake, { toValue: -1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 1, duration: 70, useNativeDriver: true }),
        Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]).start(() => {
        setBlockedId((b) => (b === a.id ? null : b));
        if (nextHearts <= 0) setOver(true);
      });
      return;
    }
    lockRef.current = true;
    setBlockedId(null);
    setExitState({ id: a.id, t: 0 });
    playGameSound('arrowescape', 'move');
    const head = a.cells[a.cells.length - 1];
    const ray = arrowRayCells(puzzle.cols, puzzle.rows, head, a.dir).length;
    const duration = Math.min(640, 240 + (a.cells.length + ray) * 34);
    exitAnim.setValue(0);
    const listener = exitAnim.addListener(({ value }) => {
      setExitState({ id: a.id, t: value });
    });
    Animated.timing(exitAnim, {
      toValue: 1, duration, easing: Easing.in(Easing.quad), useNativeDriver: false,
    }).start(() => {
      exitAnim.removeListener(listener);
      const next = alive.filter((id) => id !== a.id);
      setAlive(next);
      setHistory((h) => [...h, a.id]);
      setMoves((m) => m + 1);
      setExitState(null);
      lockRef.current = false;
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
      }
    });
  };

  const undo = () => {
    if (lockRef.current || won || over || !history.length) return;
    const last = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setAlive((a) => [...a, last]);
    setHintId(null);
    setMsg('Arrow put back. Try a different order!');
    playGameSound('arrowescape', 'tap');
  };

  const restart = () => {
    if (lockRef.current) return;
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
    if (ok) showHint();
    else {
      setMsg('Ad not ready — try the hint again in a moment.');
      playGameSound('arrowescape', 'error');
    }
  };

  const { cols, rows } = puzzle;
  const availH = Math.max(300, height - (compact ? 300 : 306));
  const cell = Math.min(bw / cols, availH / rows);
  const boardW = cell * cols;
  const boardH = cell * rows;
  const hintLabel = freeHints > 0 ? `Hint (${freeHints})`
    : hasNoAdsEntitlement() ? 'Hint' : 'Hint · Ad';
  return (
    <View style={styles.wrap}>
      <View style={{ width: bw }}><LevelBar gameId="arrowescape" /></View>
      <Row>
        <Hearts hearts={hearts} />
        <Pill label="LEFT" value={alive.length} />
        <Pill label="MOVES" value={moves} />
      </Row>
      <View style={[styles.board, { width: boardW, height: boardH }]}>
        <Backdrop colors={['#123B6E', '#0B3A5C', '#072A44']} w={boardW} h={boardH} />
        {Array.from({ length: cols - 1 }, (_, i) => (
          <View key={'gv' + i} pointerEvents="none" style={{
            position: 'absolute', left: (i + 1) * cell, top: 0, width: 1, height: boardH,
            backgroundColor: 'rgba(160,225,255,0.07)',
          }} />
        ))}
        {Array.from({ length: rows - 1 }, (_, i) => (
          <View key={'gh' + i} pointerEvents="none" style={{
            position: 'absolute', left: 0, top: (i + 1) * cell, width: boardW, height: 1,
            backgroundColor: 'rgba(160,225,255,0.07)',
          }} />
        ))}
        {puzzle.arrows.filter((a) => aliveSet.has(a.id)).map((a) => {
          const isExiting = exitState?.id === a.id;
          const tone = blockedId === a.id ? 'blocked' : hintId === a.id ? 'hint' : 'normal';
          return (
            <Animated.View key={a.id} pointerEvents="none" style={{
              position: 'absolute', left: 0, top: 0, width: boardW, height: boardH,
              zIndex: isExiting || tone !== 'normal' ? 5 : 2,
              transform: blockedId === a.id
                ? [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-5, 5] }) }]
                : [],
            }}>
              <ArrowShape arrow={a} cols={cols} rows={rows} cell={cell}
                tone={tone} exitT={isExiting ? exitState.t : null} />
            </Animated.View>
          );
        })}
        {puzzle.arrows.filter((a) => aliveSet.has(a.id)).flatMap((a) =>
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
        {won ? <Overlay text=" All arrows escaped!" tone="gold" /> : null}
        {over ? <Overlay text=" Out of hearts!" tone="red" /> : null}
        {splash}
      </View>
      <Text style={[styles.msg, { width: bw }]} numberOfLines={1}>{msg}</Text>
      <Row>
        <Btn label="↩ Undo" small disabled={!history.length || won || over} onPress={undo} />
        <Btn label={hintLabel} small disabled={won || over} onPress={hint} />
        <Btn label={over ? 'Retry' : 'Restart'} small gold={over} onPress={restart} />
        <Btn label={won ? '▶ Next' : 'New'} small gold={won}
          onPress={() => { playGameSound('arrowescape', 'flip'); newPuzzle(prog.level); }} />
      </Row>
      {height >= 880 ? (
        <Text style={styles.sub}>Arrows slide out head-first, body following the path. Blocked taps cost a heart.</Text>
      ) : null}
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
 *   L1-7 9x11 · L8-14 9x13 · L15-21 11x13 · L22-28 11x15
 *   L29-35 13x15 · L36-42 13x17 · L43-49 15x17 · L50-57+ 15x19
 *   loop knock-out chance 0.28 (L1) -> 0.16 (L57)
 */
function mazeConfig(level: number): { cols: number; rows: number; loopChance: number } {
  const L = Math.max(1, Math.min(57, level));
  const bands: [number, number, number][] = [
    [1, 9, 11], [8, 9, 13], [15, 11, 13], [22, 11, 15],
    [29, 13, 15], [36, 13, 17], [43, 15, 17], [50, 15, 19],
  ];
  let cols = 9;
  let rows = 11;
  bands.forEach(([from, c, r]) => { if (L >= from) { cols = c; rows = r; } });
  return { cols, rows, loopChance: 0.28 - 0.12 * ((L - 1) / 56) };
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

/** One maze cell: raised glossy wall block, wet painted floor, or pale
 *  unpainted floor waiting for paint. Memoised so roll steps only
 *  re-render the cells that actually changed. */
const MazeCell = React.memo(function MazeCell({ i, cell, isWall, isPainted, isTarget }: {
  i: number; cell: number; isWall: boolean; isPainted: boolean; isTarget: boolean;
}) {
  if (isWall) {
    const lip = Math.max(2, cell * 0.14);
    return (
      <View style={{ flex: 1, padding: Math.max(1, cell * 0.045) }}>
        <View style={{
          flex: 1, borderRadius: cell * 0.3, backgroundColor: shade(V.purple, -0.55),
          shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 4,
          shadowOffset: { width: 0, height: 3 }, elevation: 4,
        }}>
          <LinearGradient colors={[shade(V.purple, 0.5), V.purple, shade(V.purple, -0.32)]}
            start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }}
            style={{
              position: 'absolute', left: 0, right: 0, top: 0, bottom: lip,
              borderRadius: cell * 0.3, overflow: 'hidden',
              borderWidth: 1, borderColor: 'rgba(230,220,255,0.55)',
            }}>
            {/* lit top face */}
            <LinearGradient colors={['rgba(255,255,255,0.38)', 'rgba(255,255,255,0.04)']}
              style={{
                position: 'absolute', top: cell * 0.07, left: cell * 0.09,
                right: cell * 0.09, height: cell * 0.4, borderRadius: cell * 0.2,
              }} />
            <View pointerEvents="none" style={{
              position: 'absolute', top: cell * 0.16, left: cell * 0.2,
              width: cell * 0.16, height: cell * 0.1, borderRadius: cell * 0.06,
              backgroundColor: 'rgba(255,255,255,0.75)',
            }} />
          </LinearGradient>
        </View>
      </View>
    );
  }
  if (isPainted) {
    return (
      <View style={{ flex: 1, padding: Math.max(0.5, cell * 0.02) }}>
        <LinearGradient colors={[shade(V.teal, 0.42), V.teal, shade('#0E9E8A', -0.18)]}
          start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 1 }}
          style={{
            flex: 1, borderRadius: cell * 0.2, overflow: 'hidden',
            borderWidth: 1, borderColor: 'rgba(190,255,240,0.5)',
          }}>
          {/* wet-paint sheen sweeping diagonally */}
          <LinearGradient pointerEvents="none"
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.4)', 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{
              position: 'absolute', top: -cell * 0.2, left: cell * (0.05 + hash01(i, 1) * 0.3),
              width: cell * 0.34, height: cell * 1.4, transform: [{ rotate: '24deg' }],
            }} />
          {/* paint speckles + a darker pooling edge */}
          {[0, 1, 2].map((k) => (
            <View key={k} pointerEvents="none" style={{
              position: 'absolute',
              left: cell * (0.12 + hash01(i, k + 2) * 0.68),
              top: cell * (0.12 + hash01(i, k + 7) * 0.68),
              width: cell * (0.07 + hash01(i, k + 12) * 0.09),
              height: cell * (0.07 + hash01(i, k + 12) * 0.09),
              borderRadius: cell * 0.08,
              backgroundColor: k === 2 ? 'rgba(4,90,80,0.35)' : 'rgba(255,255,255,0.4)',
            }} />
          ))}
          <LinearGradient pointerEvents="none"
            colors={['rgba(0,0,0,0)', 'rgba(0,60,55,0.3)']}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: cell * 0.36 }} />
        </LinearGradient>
      </View>
    );
  }
  if (isTarget) {
    return (
      <View style={{ flex: 1, padding: Math.max(0.5, cell * 0.02) }}>
        <LinearGradient colors={['#FFF3D6', '#F5E3B8', '#E8CF9C']}
          start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 1 }}
          style={{
            flex: 1, borderRadius: cell * 0.2, overflow: 'hidden',
            borderWidth: 1, borderColor: 'rgba(160,120,50,0.35)',
            alignItems: 'center', justifyContent: 'center',
          }}>
          <View pointerEvents="none" style={{
            position: 'absolute', top: 1, left: cell * 0.12, right: cell * 0.12, height: 2,
            borderRadius: 1, backgroundColor: 'rgba(120,85,30,0.25)',
          }} />
          <View pointerEvents="none" style={{
            width: cell * 0.16, height: cell * 0.16, borderRadius: cell * 0.08,
            backgroundColor: 'rgba(214,164,65,0.4)',
          }} />
        </LinearGradient>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, padding: Math.max(0.5, cell * 0.02) }}>
      <View style={{
        flex: 1, borderRadius: cell * 0.2,
        backgroundColor: 'rgba(255,255,255,0.07)',
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
      }} />
    </View>
  );
});

/** Glossy paint ball with ground shadow, specular highlight and rim light. */
function RollerBall({ cell }: { cell: number }) {
  const d = cell * 0.82;
  return (
    <View pointerEvents="none" style={{ width: cell, height: cell, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{
        position: 'absolute', bottom: cell * 0.04, width: d * 0.86, height: d * 0.24,
        borderRadius: d * 0.2, backgroundColor: 'rgba(0,0,0,0.38)',
      }} />
      <LinearGradient colors={[shade(V.pink, 0.55), V.pink, shade('#D81B60', -0.22)]}
        start={{ x: 0.18, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{
          width: d, height: d, borderRadius: d / 2, overflow: 'hidden',
          borderWidth: 2, borderColor: 'rgba(255,227,238,0.9)',
          shadowColor: shade(V.pink, -0.2), shadowOpacity: 0.6, shadowRadius: 7,
          shadowOffset: { width: 0, height: 3 }, elevation: 6,
          alignItems: 'center', justifyContent: 'center',
        }}>
        <LinearGradient colors={['#FFFFFF', V.cream, shade(V.gold, -0.12)]}
          start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
          style={{
            width: d * 1.05, height: Math.max(3, cell * 0.17), opacity: 0.95,
            transform: [{ rotate: '-16deg' }],
          }} />
        <View pointerEvents="none" style={{
          position: 'absolute', top: d * 0.1, left: d * 0.16,
          width: d * 0.34, height: d * 0.22, borderRadius: d * 0.16,
          backgroundColor: 'rgba(255,255,255,0.9)', transform: [{ rotate: '-24deg' }],
        }} />
        <View pointerEvents="none" style={{
          position: 'absolute', bottom: d * 0.05, right: d * 0.14,
          width: d * 0.3, height: d * 0.13, borderRadius: d * 0.1,
          backgroundColor: 'rgba(255,190,215,0.55)', transform: [{ rotate: '-20deg' }],
        }} />
      </LinearGradient>
    </View>
  );
}

export function MazeRollerGame() {
  const prog = useLevel('mazeroller');
  const { noteSolve, celebrate, splash } = useMotivation();
  const { bw, height, compact } = useBoard(368);
  const [levelSnap, setLevelSnap] = useState(1);
  const [maze, setMaze] = useState<Maze>(() => genMaze(1));
  const [pos, setPos] = useState({ x: 1, y: 1 });
  const [painted, setPainted] = useState<Set<number>>(() => new Set([maze.cols + 1]));
  const [moves, setMoves] = useState(0);
  const [won, setWon] = useState(false);
  const [hintDir, setHintDir] = useState<Dir | null>(null);
  const [bestMoves, setBestMoves] = useState(0);
  const [msg, setMsg] = useState('Swipe to roll — paint every pale cell!');
  const rollingRef = useRef(false);
  const timersRef = useRef<any[]>([]);
  const milestonesRef = useRef<Set<number>>(new Set());
  const winAwardedRef = useRef(false);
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
  useEffect(() => () => { timersRef.current.forEach(clearTimeout); }, []);

  const startMaze = useCallback((level: number, fresh: boolean) => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    rollingRef.current = false;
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
    setMsg('Swipe to roll — paint every pale cell!');
    // Restarting the same maze keeps milestone/win guards, so XP cannot be
    // farmed by repainting the same corridors.
  }, []);

  useEffect(() => {
    if (prog.level > 1 && levelSnap === 1 && moves === 0 && painted.size <= 1 && !won) {
      startMaze(prog.level, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.level]);

  const pct = Math.min(100, Math.floor((painted.size / Math.max(1, maze.target.size)) * 100));

  const finishRoll = useCallback((nextPainted: Set<number>, nextMoves: number) => {
    const mz = stateRef.current.maze;
    const p = Math.floor((nextPainted.size / mz.target.size) * 100);
    [25, 50, 75].forEach((mark) => {
      if (p >= mark && !milestonesRef.current.has(mark)) {
        milestonesRef.current.add(mark);
        prog.award(5);
        noteSolve();
        setMsg(`${mark}% painted — keep rolling!`);
      }
    });
    if (nextPainted.size >= mz.target.size) {
      setWon(true);
      setMsg(`Fully painted in ${nextMoves} rolls!`);
      playGameSound('mazeroller', 'win');
      celebrate('Maze painted!');
      if (!winAwardedRef.current) {
        winAwardedRef.current = true;
        prog.award(26 + levelSnap);
      }
      setBestMoves((b) => {
        if (b === 0 || nextMoves < b) {
          saveJSON(`mazeroller-best-${mz.cols}x${mz.rows}`, nextMoves);
          return nextMoves;
        }
        return b;
      });
    }
  }, [noteSolve, celebrate, prog, levelSnap]);

  const roll = useCallback((dir: Dir) => {
    const st = stateRef.current;
    if (rollingRef.current || st.won) return;
    const path = slidePath(st.maze.walls, st.maze.cols, st.maze.rows, st.pos.x, st.pos.y, dir);
    if (!path.length) {
      setMsg(`Wall right there — no roll ${DIR_NAME[dir]}.`);
      playGameSound('mazeroller', 'error');
      return;
    }
    setHintDir(null);
    rollingRef.current = true;
    const nextMoves = st.moves + 1;
    setMoves(nextMoves);
    playGameSound('mazeroller', 'move');
    const nextPainted = new Set(st.painted);
    const stepMs = Math.max(20, Math.min(48, 240 / path.length));
    path.forEach((cellPos, i) => {
      const t = setTimeout(() => {
        nextPainted.add(cellPos.y * st.maze.cols + cellPos.x);
        setPos(cellPos);
        setPainted(new Set(nextPainted));
        if (i === path.length - 1) {
          rollingRef.current = false;
          const fresh = path.some((p) => !st.painted.has(p.y * st.maze.cols + p.x));
          if (fresh) playGameSound('mazeroller', 'success');
          finishRoll(nextPainted, nextMoves);
        }
      }, stepMs * (i + 1));
      timersRef.current.push(t);
    });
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
    setPos({ x: 1, y: 1 });
    setMoves((mv) => mv + 1);
    setHintDir(null);
    setMsg('Back at the dock — paint kept. Roll on!');
    playGameSound('mazeroller', 'flip');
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
    setMsg('No route from here — tap ⌂ Home, paint stays!');
    playGameSound('mazeroller', 'error');
  };

  const cell = Math.min(bw / maze.cols, Math.max(280, height - 372) / maze.rows);
  const boardW = cell * maze.cols;
  const boardH = cell * maze.rows;
  const padSize = compact ? 46 : 52;
  return (
    <View style={styles.wrap}>
      <View style={{ width: bw }}><LevelBar gameId="mazeroller" /></View>
      <Row>
        <Pill label="PAINTED" value={`${pct}%`} />
        <Pill label="ROLLS" value={moves} />
        <Pill label="BEST" value={bestMoves ? `${bestMoves} rolls` : '—'} />
      </Row>
      <View style={[styles.board, { width: boardW, height: boardH }]} {...pan.panHandlers}>
        <Backdrop colors={['#2A1B5E', '#123B6E', '#072A44']} w={boardW} h={boardH} />
        {maze.walls.map((isWall, i) => {
          const x = i % maze.cols, y = Math.floor(i / maze.cols);
          return (
            <View key={i} style={{
              position: 'absolute', left: x * cell, top: y * cell, width: cell, height: cell,
            }}>
              <MazeCell i={i} cell={cell} isWall={isWall}
                isPainted={painted.has(i)} isTarget={maze.target.has(i)} />
            </View>
          );
        })}
        <View pointerEvents="none" style={{
          position: 'absolute', left: pos.x * cell, top: pos.y * cell, width: cell, height: cell,
          zIndex: 6,
        }}>
          <RollerBall cell={cell} />
        </View>
        {won ? <Overlay text=" Maze fully painted!" tone="gold" /> : null}
        {splash}
      </View>
      <Text style={[styles.msg, { width: bw }]} numberOfLines={1}>{msg}</Text>
      <View style={styles.padRow}>
        <PadBtn glyph="◀" label="Roll left" size={padSize} onPress={() => roll(2)} />
        <PadBtn glyph="▲" label="Roll up" size={padSize} onPress={() => roll(0)} />
        <PadBtn glyph="▼" label="Roll down" size={padSize} onPress={() => roll(1)} />
        <PadBtn glyph="▶" label="Roll right" size={padSize} onPress={() => roll(3)} />
        {hintDir !== null ? <Text style={styles.hintArrow}>{GLYPH[hintDir]}</Text> : null}
      </View>
      <Row>
        <Btn label=" Hint" small disabled={won} onPress={hint} />
        <Btn label="⌂ Home" small disabled={won} onPress={goHome} />
        <Btn label="Restart" small onPress={() => { playGameSound('mazeroller', 'flip'); startMaze(levelSnap, false); }} />
        <Btn label={won ? '▶ Next' : 'New'} small gold={won}
          onPress={() => { playGameSound('mazeroller', 'flip'); startMaze(prog.level, true); }} />
      </Row>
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
/* throttled to ~30fps, which is smooth for this scene and cheap.     */
/* ================================================================== */

const SEG = 12;
const SEG_DEG = 360 / SEG;
const FLOOR_COLORS = [V.cyan, V.pink, V.green, V.orange, V.purple, V.blue, V.teal];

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

export function HelixBounceGame() {
  const prog = useLevel('helixbounce');
  const { celebrate, splash } = useMotivation();
  const { bw, height, compact } = useBoard(300);
  const stageW = bw;
  const stageH = Math.max(300, Math.min(452, height - (compact ? 306 : 322)));
  const [levelSnap, setLevelSnap] = useState(1);
  const [status, setStatus] = useState<'ready' | 'playing' | 'over'>('ready');
  const [scoreUi, setScoreUi] = useState(0);
  const [best, setBest] = useState(0);
  const [msg, setMsg] = useState('Drag to spin the tower — drop through the gaps!');
  const [, setFrame] = useState(0);

  const sim = useRef({
    rot: 0, rotTarget: 0, dragging: false,
    ballY: 0, vy: 0, floorIdx: 0, score: 0, combo: 0,
    camY: 0, floors: [] as HelixFloor[], status: 'ready' as 'ready' | 'playing' | 'over',
    lastBounceSound: 0, level: 1, spacing: 96, gravity: 1500, targetFloors: 16,
  });
  const milestonesRef = useRef<Set<number>>(new Set());
  const overAwardedRef = useRef(false);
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
    // Floor 0 must be safe under the ball at rot 0 (front segment = 3).
    floors[0] = { gap: [7, 8], red: cfg.level >= 16 ? [10] : [], color: FLOOR_COLORS[0] };
    sim.current = {
      rot: 0, rotTarget: 0, dragging: false,
      ballY: 0, vy: -420, floorIdx: 0, score: 0, combo: 0,
      camY: 0, floors, status: 'ready', lastBounceSound: 0,
      level: cfg.level, spacing: cfg.spacing, gravity: cfg.gravity,
      targetFloors: cfg.targetFloors,
    };
    milestonesRef.current = new Set();
    overAwardedRef.current = false;
    targetAwardedRef.current = false;
    setLevelSnap(cfg.level);
    setStatus('ready');
    setScoreUi(0);
    setMsg('Drag to spin the tower — drop through the gaps!');
  }, []);

  useEffect(() => { reset(1); }, [reset]);
  useEffect(() => {
    let live = true;
    loadJSON<number>('helixbounce-best', 0).then((v) => {
      if (live && v > 0) { bestRef.current = v; setBest(v); }
    });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (prog.level > 1 && levelSnap === 1 && status === 'ready' && scoreUi === 0) reset(prog.level);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.level]);

  const startPlaying = useCallback(() => {
    if (sim.current.status === 'ready') {
      sim.current.status = 'playing';
      setStatus('playing');
      setMsg('Avoid the red segments!');
    }
  }, []);

  // Physics + render loop. Ball physics is continuous (gravity/bounce);
  // landing is judged on the exact segment under the ball, which is also
  // exactly the segment drawn at the front — what you see is what lands.
  useEffect(() => {
    let raf = 0;
    let last = Date.now();
    let sinceRender = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = Date.now();
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const s = sim.current;
      if (s.status !== 'over') {
        if (!s.dragging) {
          // Ease rotation toward the button target (shortest way round).
          let diff = norm360(s.rotTarget - s.rot);
          if (diff > 180) diff -= 360;
          s.rot += diff * Math.min(1, dt * 10);
          if (Math.abs(diff) < 0.05) s.rot = s.rotTarget;
        }
        const gravity = Math.min(2650, s.gravity + s.score * 4);
        const bounceV = Math.sqrt(2 * gravity * 62);
        s.vy += gravity * dt;
        s.ballY += s.vy * dt;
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
            playGameSound('helixbounce', 'success');
            if (s.combo >= 3) {
              setMsg(`Combo x${s.combo}! Keep dropping!`);
              celebrateRef.current(`Combo x${s.combo}!`);
            }
            if (s.score >= s.targetFloors && !targetAwardedRef.current) {
              targetAwardedRef.current = true;
              progRef.current.award(20 + s.level);
              celebrateRef.current('Tower cleared!');
              setMsg(`Tower cleared at ${s.targetFloors} floors — endless now!`);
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
              saveJSON('helixbounce-best', s.score);
            }
          } else {
            s.ballY = surfaceY;
            s.vy = -bounceV;
            s.combo = 0;
            if (now - s.lastBounceSound > 160) {
              s.lastBounceSound = now;
              playGameSound('helixbounce', 'tap');
            }
          }
        }
        // Camera follows the ball with a soft lag, anchored near the top.
        const targetCam = s.ballY - 40;
        s.camY += (targetCam - s.camY) * Math.min(1, dt * 7);
      }
      sinceRender += dt;
      if (sinceRender >= 1 / 30) {
        sinceRender = 0;
        setFrame((f) => f + 1);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { sim.current.dragging = true; },
      onPanResponderMove: (_e, g) => {
        const s = sim.current;
        const lastX = (g as any)._lx ?? 0;
        const dx = g.dx - lastX;
        (g as any)._lx = g.dx;
        if (dx !== 0) {
          s.rot += dx * 0.55;
          s.rotTarget = s.rot;
        }
      },
      onPanResponderRelease: (e, g) => {
        sim.current.dragging = false;
        (g as any)._lx = 0;
        if (Math.abs(g.dx) > 6) startPlayingRef.current();
      },
      onPanResponderTerminate: () => { sim.current.dragging = false; },
    }),
  ).current;
  const startPlayingRef = useRef(startPlaying);
  startPlayingRef.current = startPlaying;

  const rotateBy = (deg: number) => {
    if (sim.current.status === 'over') return;
    startPlaying();
    sim.current.rotTarget += deg;
    playGameSound('helixbounce', 'move');
  };

  // ---- render from sim refs ----
  const s = sim.current;
  const cx = stageW / 2;
  const RX = Math.min(stageW * 0.40, 148);
  const RY = RX * 0.30;
  const ballR = 15;
  const topPad = 74;
  const ballScreenY = s.ballY - s.camY + topPad + RY - ballR * 0.55;
  const squash = s.vy > 500 ? 1.08 : s.vy < -500 ? 0.94 : 1;
  const visibleFloors: number[] = [];
  for (let i = Math.max(0, s.floorIdx - 2); i < s.floorIdx + 8; i++) {
    const cy = i * s.spacing - s.camY + topPad;
    if (cy > -60 && cy < stageH + 60 && s.floors[i]) visibleFloors.push(i);
  }
  const poleStripeOffset = -((s.camY % 46) + 46) % 46;
  // Paint splatter where the ball bounces (front of its current floor);
  // it swells as the ball nears the surface, like fresh paint spreading.
  const surfaceScreenY = s.floorIdx * s.spacing - s.camY + topPad + RY;
  const splatNear = Math.max(0, Math.min(1, 1 - (s.floorIdx * s.spacing - s.ballY) / 90));
  const splatColor = s.floors[s.floorIdx]?.color ?? V.gold;

  return (
    <View style={styles.wrap}>
      <View style={{ width: bw }}><LevelBar gameId="helixbounce" /></View>
      <Row>
        <Pill label="FLOORS" value={`${scoreUi}/${s.targetFloors}`} />
        <Pill label="BEST" value={Math.max(best, scoreUi)} />
        <Pill label="COMBO" value={s.combo > 1 ? `x${s.combo}` : '—'} />
      </Row>
      <View style={[styles.stage, { width: stageW, height: stageH }]} {...pan.panHandlers}>
        <Backdrop colors={['#2B1660', '#123B6E', '#0A4A5E']} w={stageW} h={stageH} />
        {/* starfield sparkle */}
        {Array.from({ length: 26 }, (_, i) => {
          const sz = 1.5 + hash01(i, 21) * 2.5;
          return (
            <View key={'star' + i} pointerEvents="none" style={{
              position: 'absolute',
              left: hash01(i, 22) * stageW, top: hash01(i, 23) * stageH,
              width: sz, height: sz, borderRadius: sz / 2,
              backgroundColor: `rgba(255,255,255,${0.25 + hash01(i, 24) * 0.55})`,
            }} />
          );
        })}
        {/* Ring segments in two passes: back arc behind the pole, front
            arc in front of it, so the tower reads as a real 3D helix. */}
        {([false, true] as const).map((frontPass) => (
          <React.Fragment key={frontPass ? 'front' : 'back'}>
            {frontPass ? (
              <View style={[styles.pole, { left: cx - 13 }]}>
                <LinearGradient
                  colors={[shade(V.purple, -0.55), shade(V.purple, 0.35), V.purple, shade(V.purple, -0.5)]}
                  locations={[0, 0.32, 0.62, 1]}
                  start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
                  style={StyleSheet.absoluteFill} />
                {Array.from({ length: Math.ceil(stageH / 46) + 2 }, (_, i) => (
                  <LinearGradient key={i}
                    colors={['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.3)']}
                    style={[styles.poleRing, { top: poleStripeOffset + i * 46 }]} />
                ))}
                <View pointerEvents="none" style={styles.poleShine} />
              </View>
            ) : (
              <>
                {/* soft drop shadow each disc casts into the depths below */}
                {visibleFloors.map((fi) => {
                  const cy = fi * s.spacing - s.camY + topPad;
                  return (
                    <View key={'sh' + fi} pointerEvents="none" style={{
                      position: 'absolute', left: cx - RX, top: cy + RY * 0.55,
                      width: RX * 2, height: RY * 1.5, borderRadius: RX,
                      backgroundColor: 'rgba(2,10,30,0.34)', zIndex: 1,
                    }} />
                  );
                })}
              </>
            )}
            {visibleFloors.map((fi) => {
              const floor = s.floors[fi];
              const cy = fi * s.spacing - s.camY + topPad;
              return Array.from({ length: SEG }, (_, segIdx) => {
                const ang = ((s.rot + segIdx * SEG_DEG + SEG_DEG / 2) * Math.PI) / 180;
                const sin = Math.sin(ang), cos = Math.cos(ang);
                if ((sin >= 0) !== frontPass) return null;
                const x = cx + RX * cos;
                const y = cy + RY * sin;
                const isGap = floor.gap.includes(segIdx);
                const isRed = floor.red.includes(segIdx);
                const w = RX * 0.54;
                const h = 11 + 6 * ((sin + 1) / 2);
                const tangent = (Math.atan2(RY * cos, -RX * sin) * 180) / Math.PI;
                const base = isRed ? '#FF3B30' : floor.color;
                if (isGap) {
                  return (
                    <View key={fi + '-' + segIdx} pointerEvents="none" style={{
                      position: 'absolute',
                      left: x - w / 2, top: y - h / 2, width: w, height: h,
                      borderRadius: h / 2,
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      borderWidth: 1.5, borderStyle: 'dashed',
                      borderColor: 'rgba(255,255,255,0.32)',
                      opacity: sin < -0.35 ? 0.5 : 0.9,
                      zIndex: frontPass ? 20 : 5,
                      transform: [{ rotate: `${tangent}deg` }],
                    }} />
                  );
                }
                if (!frontPass) {
                  // Back arc: deep-shaded so the tower reads round.
                  return (
                    <View key={fi + '-' + segIdx} pointerEvents="none" style={{
                      position: 'absolute',
                      left: x - w / 2, top: y - h / 2, width: w, height: h,
                      borderRadius: h / 2,
                      backgroundColor: shade(base, -0.42 + ((sin + 1) / 2) * 0.18),
                      borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)',
                      opacity: sin < -0.35 ? 0.72 : 1,
                      zIndex: 5,
                      transform: [{ rotate: `${tangent}deg` }],
                    }} />
                  );
                }
                // Front arc: glossy gradient top over a dark underside wall,
                // so each segment has real thickness.
                const depth = h * 0.62;
                return (
                  <View key={fi + '-' + segIdx} pointerEvents="none" style={{
                    position: 'absolute',
                    left: x - w / 2, top: y - h / 2, width: w, height: h + depth,
                    zIndex: 20,
                    transform: [{ rotate: `${tangent}deg` }],
                  }}>
                    <View style={{
                      position: 'absolute', left: 0, right: 0, top: depth, height: h,
                      borderRadius: h / 2, backgroundColor: shade(base, -0.52),
                    }} />
                    <LinearGradient
                      colors={[shade(base, 0.55), base, shade(base, -0.24)]}
                      start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
                      style={{
                        position: 'absolute', left: 0, right: 0, top: 0, height: h,
                        borderRadius: h / 2, overflow: 'hidden',
                        borderWidth: 1.5,
                        borderColor: isRed ? '#FFE0D8' : 'rgba(255,255,255,0.6)',
                        shadowColor: shade(base, -0.25), shadowOpacity: 0.55,
                        shadowRadius: 5, shadowOffset: { width: 0, height: 3 }, elevation: 4,
                      }}>
                      <LinearGradient pointerEvents="none"
                        colors={['rgba(255,255,255,0.65)', 'rgba(255,255,255,0)']}
                        style={{
                          position: 'absolute', top: 1, left: w * 0.07, right: w * 0.07,
                          height: h * 0.42, borderRadius: h * 0.25,
                        }} />
                      {isRed ? [0.18, 0.48, 0.78].map((fx, k) => (
                        <View key={k} pointerEvents="none" style={{
                          position: 'absolute', left: w * fx, top: -h * 0.3,
                          width: w * 0.11, height: h * 1.7,
                          backgroundColor: 'rgba(255,255,255,0.55)',
                          transform: [{ rotate: '28deg' }],
                        }} />
                      )) : null}
                    </LinearGradient>
                  </View>
                );
              });
            })}
          </React.Fragment>
        ))}
        {/* paint splatter on the disc under the ball */}
        {status !== 'over' ? (
          <View pointerEvents="none" style={{
            position: 'absolute', left: cx - 34, top: surfaceScreenY - 9,
            width: 68, height: 18, zIndex: 25, opacity: 0.35 + splatNear * 0.6,
            transform: [{ scaleX: 0.55 + splatNear * 0.55 }, { scaleY: 0.6 + splatNear * 0.5 }],
          }}>
            <View style={{
              position: 'absolute', left: 8, top: 2, width: 52, height: 14,
              borderRadius: 8, backgroundColor: alpha(splatColor, 0.9),
            }} />
            <View style={{
              position: 'absolute', left: 0, top: 6, width: 13, height: 7,
              borderRadius: 4, backgroundColor: alpha(splatColor, 0.75),
            }} />
            <View style={{
              position: 'absolute', right: 1, top: 4, width: 16, height: 8,
              borderRadius: 5, backgroundColor: alpha(splatColor, 0.8),
            }} />
            <View style={{
              position: 'absolute', left: 24, top: 0, width: 7, height: 5,
              borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)',
            }} />
          </View>
        ) : null}
        {/* motion trail while falling fast */}
        {s.vy > 320 ? [1, 2, 3].map((k) => (
          <View key={'trail' + k} pointerEvents="none" style={{
            position: 'absolute',
            left: cx - ballR * (1 - k * 0.16), top: ballScreenY - ballR - k * 17,
            width: ballR * 2 * (1 - k * 0.16), height: ballR * 2 * (1 - k * 0.16),
            borderRadius: ballR, zIndex: 29,
            backgroundColor: alpha(V.gold, 0.28 - k * 0.07),
          }} />
        )) : null}
        {/* ball, always at the front of the ring */}
        <View pointerEvents="none" style={{
          position: 'absolute', left: cx - ballR, top: ballScreenY - ballR,
          width: ballR * 2, height: ballR * 2, zIndex: 30,
          transform: [{ scaleY: squash }],
        }}>
          {/* warm glow halo */}
          <View style={{
            position: 'absolute', left: -ballR * 0.55, top: -ballR * 0.55,
            width: ballR * 3.1, height: ballR * 3.1, borderRadius: ballR * 1.55,
            backgroundColor: alpha(V.gold, 0.22),
          }} />
          <LinearGradient colors={[shade(V.gold, 0.62), V.gold, shade(V.orange, -0.18)]}
            start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
            style={[styles.helixBall, { width: ballR * 2, height: ballR * 2, borderRadius: ballR }]}>
            <View style={styles.helixShine} />
            <View pointerEvents="none" style={{
              position: 'absolute', bottom: 3, right: 5, width: 11, height: 6,
              borderRadius: 4, backgroundColor: 'rgba(255,214,150,0.7)',
              transform: [{ rotate: '-22deg' }],
            }} />
          </LinearGradient>
        </View>
        {status === 'ready' ? <Overlay text="Drag to spin — drop through gaps!" tone="teal" /> : null}
        {status === 'over' ? <Overlay text={` ${scoreUi} floors dropped!`} tone="red" /> : null}
        {splash}
      </View>
      <Text style={[styles.msg, { width: bw }]} numberOfLines={1}>{msg}</Text>
      <Row>
        <PadBtn glyph="⟲" label="Rotate tower left" size={compact ? 50 : 56} onPress={() => rotateBy(-36)} />
        {status === 'over' ? (
          <Btn label="▶ Play Again" gold onPress={() => { playGameSound('helixbounce', 'flip'); reset(prog.level); }} />
        ) : status === 'ready' ? (
          <Btn label="▶ Start" gold onPress={() => { playGameSound('helixbounce', 'tap'); startPlaying(); }} />
        ) : (
          <Btn label="Restart" small onPress={() => { playGameSound('helixbounce', 'flip'); reset(prog.level); }} />
        )}
        <PadBtn glyph="⟳" label="Rotate tower right" size={compact ? 50 : 56} onPress={() => rotateBy(36)} />
      </Row>
      {!compact ? <Text style={styles.sub}>Line a gap up under the ball. Red segments end the run!</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, width: '100%' },
  board: {
    borderRadius: 22, overflow: 'hidden', backgroundColor: V.board,
    borderWidth: 3, borderColor: 'rgba(140,225,255,0.75)',
    shadowColor: '#06283F', shadowOpacity: 0.55, shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 }, elevation: 9,
  },
  stage: {
    borderRadius: 22, overflow: 'hidden', backgroundColor: '#123B6E',
    borderWidth: 3, borderColor: 'rgba(190,170,255,0.7)',
    shadowColor: '#160A38', shadowOpacity: 0.55, shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 }, elevation: 9,
  },
  overlay: {
    position: 'absolute', left: 0, right: 0, bottom: 14, zIndex: 40,
    alignItems: 'center',
  },
  msg: { fontFamily: FONT, color: C.muted, fontSize: 14, textAlign: 'center', minHeight: 19 },
  sub: { fontFamily: FONT, color: C.muted, fontSize: 12.5, textAlign: 'center', opacity: 0.85 },
  padRow: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  padBtn: {
    borderWidth: 2, borderColor: 'rgba(255,224,130,0.65)', borderRadius: 15,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    shadowColor: '#04222B', shadowOpacity: 0.5, shadowRadius: 7,
    shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  padLip: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: 5,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  padGlyph: {
    fontFamily: FONT2, color: C.cream, fontSize: 20,
    textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 3,
  },
  hintArrow: {
    fontFamily: FONT2, color: V.gold, fontSize: 26,
    textShadowColor: 'rgba(0,0,0,0.4)', textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 3,
  },
  pole: {
    position: 'absolute', top: 0, bottom: 0, width: 26, zIndex: 10,
    borderLeftWidth: 2, borderRightWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)', overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 }, elevation: 3,
  },
  poleRing: {
    position: 'absolute', left: 0, right: 0, height: 7,
  },
  poleShine: {
    position: 'absolute', top: 0, bottom: 0, left: 6, width: 5,
    backgroundColor: 'rgba(255,255,255,0.32)', borderRadius: 3,
  },
  helixBall: {
    borderWidth: 2.5, borderColor: '#FFF3C4', overflow: 'hidden',
    shadowColor: '#8A4B00', shadowOpacity: 0.55, shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  helixShine: {
    position: 'absolute', top: 4, left: 6, width: 10, height: 8,
    borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.92)',
    transform: [{ rotate: '-24deg' }],
  },
});
