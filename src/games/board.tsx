import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, ViewStyle, useWindowDimensions } from 'react-native';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Btn, Pill, Row, buzz, loadBest, rnd, saveBest, shuffle } from '../ui';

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
  const W = Math.min(width - 32, 400);
  const board = Math.max(minBoard, Math.min(W, height - chrome));
  return { W, board, height, width };
}

/** Spring pop wrapper: re-pops whenever `tick` changes. */
function Pop({ children, tick = 0, style }: { children: React.ReactNode; tick?: number; style?: ViewStyle }) {
  const a = useRef(new Animated.Value(1)).current; const prev=useRef(tick);
  useEffect(() => {
    if (tick < prev.current) { prev.current=tick; return; } prev.current=tick;
    a.setValue(0.5);
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 14 }).start();
  }, [tick, a]);
  return <Animated.View style={[style, { transform: [{ scale: a }] }]}>{children}</Animated.View>;
}

function ModeToggle({ twoPlayer, onChange, disabled }: { twoPlayer: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 14, borderWidth: 1.5, borderColor: C.line, padding: 3, gap: 3 }}>
      {[{ v: false, label: 'vs AI' }, { v: true, label: '2 Players' }].map((o) => (
        <Pressable key={o.label} disabled={disabled} onPress={() => { buzz('light'); onChange(o.v); }}
          accessibilityRole="button" accessibilityState={{ selected: twoPlayer === o.v }}
          style={{ paddingVertical: 8, paddingHorizontal: 16, borderRadius: 11, minHeight: 40, justifyContent: 'center',
            backgroundColor: twoPlayer === o.v ? C.gold : 'transparent', opacity: disabled ? 0.5 : 1 }}>
          <Text style={{ fontFamily: FONT, fontSize: 14, color: twoPlayer === o.v ? C.ink : C.cream }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, paddingVertical: 4, alignSelf: 'center' },
  hint: { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center' },
  board: { backgroundColor: C.panel, borderWidth: 2, borderColor: C.line, borderRadius: 18, padding: 6, ...shadow },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center', minHeight: 20 },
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

export function MatchingNumbersGame() {
  const { width, height } = useWindowDimensions();
  const [difficulty, setDifficulty] = useState<MDifficulty>('normal');
  const [cells, setCells] = useState<MCell[]>(() => mNewBoard(MCONFIG.normal.rows));
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [stage, setStage] = useState(1);
  const [adds, setAdds] = useState(MCONFIG.normal.adds);
  const [hints, setHints] = useState(MCONFIG.normal.hints);
  const [undos, setUndos] = useState(MCONFIG.normal.undos);
  const [hintPair, setHintPair] = useState<[number, number] | null>(null);
  const [line, setLine] = useState<{ a: number; b: number; pts: number } | null>(null);
  const [msg, setMsg] = useState('Pair equal or sum-to-10 — diagonals count!');
  const [undoStack, setUndoStack] = useState<MSnap[]>([]);
  const lineAnim = useRef(new Animated.Value(0)).current;
  const popAnim = useRef(new Animated.Value(0)).current;
  const timers = useRef<any[]>([]);
  const busy = useRef(false);

  useEffect(() => { loadBest('matching').then(setBest); return () => timers.current.forEach(clearTimeout); }, []);
  useEffect(() => { if (score > best) { setBest(score); saveBest('matching', score); } }, [score, best]);

  const alive = cells.filter((c) => !c.cleared).length;
  const won = alive === 0;
  const pair = useMemo(() => (won ? null : mFindPair(cells)), [cells, won]);
  const stuck = !won && !pair && adds === 0;

  // Full-width board: cell = screen width / 9, tall grid of at least 11 rows,
  // shrunk only as much as needed to keep buttons + banner on one screen.
  const boardW = Math.min(width - 16, 430);
  const dataRows = Math.max(1, Math.ceil(cells.length / MCOLS));
  const displayRows = Math.max(11, dataRows);
  const cs = Math.max(26, Math.min(Math.floor(boardW / MCOLS), Math.floor((height - 345) / displayRows)));
  const gridW = cs * MCOLS, gridH = cs * displayRows;
  const center = (i: number) => ({ x: (i % MCOLS) * cs + cs / 2, y: Math.floor(i / MCOLS) * cs + cs / 2 });

  const reset = (diff: MDifficulty = difficulty, keepScore = false) => {
    timers.current.forEach(clearTimeout); busy.current = false;
    setDifficulty(diff); setCells(mNewBoard(MCONFIG[diff].rows)); setSel(null);
    if (!keepScore) { setScore(0); setStage(1); }
    setAdds(MCONFIG[diff].adds); setHints(MCONFIG[diff].hints); setUndos(MCONFIG[diff].undos);
    setHintPair(null); setLine(null); setUndoStack([]);
    setMsg('Pair equal or sum-to-10 — diagonals count!');
  };
  const cycleMode = () => {
    const order: MDifficulty[] = ['easy', 'normal', 'hard'];
    reset(order[(order.indexOf(difficulty) + 1) % 3]);
  };
  const snap = (): MSnap => ({ cells: mClone(cells), score, adds, hints, stage });

  const tap = (i: number) => {
    if (busy.current || won || stuck || cells[i]?.cleared) return;
    setHintPair(null);
    if (sel == null || sel === i) { setSel(sel === i ? null : i); buzz('light'); return; }
    if (!mPairOk(cells, sel, i)) {
      const hasPartner = cells.some((c, j) => !c.cleared && mPairOk(cells, i, j));
      if (hasPartner) setSel(i);
      else { buzz('error'); setMsg('No partner for that one yet — try Add.'); }
      return;
    }
    const a = sel, b = i, pts = mPoints(cells, a, b);
    setUndoStack((s) => [...s.slice(-19), snap()]);
    busy.current = true; setLine({ a, b, pts }); setSel(null);
    lineAnim.setValue(0); popAnim.setValue(0);
    Animated.parallel([
      Animated.timing(lineAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.timing(popAnim, { toValue: 1, duration: 650, useNativeDriver: true }),
    ]).start();
    buzz('success');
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
      setScore((s) => s + pts + collapsed * 2);
      setMsg(collapsed > 0 ? `Row cleared! +${pts + collapsed * 2}` : `+${pts}`);
      if (clearedAll) {
        setMsg(`Stage ${stage} cleared! Next stage…`);
        timers.current.push(setTimeout(() => {
          setStage((s) => s + 1);
          setCells(mNewBoard(MCONFIG[difficulty].rows));
          setAdds(MCONFIG[difficulty].adds); setHints((h) => h + 1); setUndos((u) => u + 1);
          setUndoStack([]); setLine(null); busy.current = false;
          setMsg(`Stage ${stage + 1} — pair equal or sum-to-10!`);
        }, 900));
      } else { setCells(kept); busy.current = false; }
      timers.current.push(setTimeout(() => setLine(null), 420));
    }, 340));
  };

  const undo = () => {
    if (busy.current || undos === 0 || undoStack.length === 0) { if (undos === 0) setMsg('No undos left.'); return; }
    const s = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setCells(mClone(s.cells)); setScore(s.score); setAdds(s.adds); setHints(s.hints); setStage(s.stage);
    setUndos(undos - 1); setSel(null); setHintPair(null); setLine(null);
    setMsg('Undone.');
  };

  const addNumbers = () => {
    if (busy.current || adds === 0 || won) return;
    const rest = cells.filter((c) => !c.cleared);
    if (!rest.length) return;
    const room = MCOLS * M_MAX_ROWS - cells.length;
    if (room < MCOLS) { buzz('error'); setMsg('Board full — clear pairs before adding.'); return; }
    setUndoStack((s) => [...s.slice(-19), snap()]);
    const addCount = Math.min(rest.length, room);
    const added = rest.slice(rest.length - addCount).map((c) => ({ v: c.v, cleared: false, added: true }));
    const next = [...mClone(cells), ...added];
    while (next.length % MCOLS !== 0) next.push({ v: 0, cleared: true });
    if (!mFindPair(next)) next[cells.length] = { v: rest[rest.length - 1].v, cleared: false, added: true };
    setCells(next); setAdds(adds - 1); setSel(null); setHintPair(null);
    setMsg('Numbers added below (blue).');
  };

  const useHint = () => {
    if (busy.current) return;
    if (hintPair) { setMsg('Hint already showing.'); return; }
    if (!pair) { setMsg(adds > 0 ? 'No pairs left — tap Add!' : 'No pairs left.'); return; }
    if (hints === 0) { setMsg('No hints left.'); return; }
    setHints(hints - 1); setHintPair(pair); setSel(null);
    setMsg('Hint: pair the two gold numbers.');
    timers.current.push(setTimeout(() => setHintPair(null), 3000));
  };

  const lineGeom = (a: number, b: number) => {
    const p = center(a), q = center(b);
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    return { p, q, len, ang, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
  };
  const renderLine = (a: number, b: number, color: string, animated: boolean) => {
    const g = lineGeom(a, b);
    return (
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: gridW, height: gridH }}>
        <Animated.View style={{
          position: 'absolute', left: g.p.x, top: g.p.y - 3.5, width: g.len, height: 7, borderRadius: 4,
          backgroundColor: color, opacity: animated ? lineAnim : 0.85,
          transform: [{ translateX: -g.len / 2 }, { rotate: `${g.ang}rad` }, { translateX: g.len / 2 },
            ...(animated ? [{ scaleX: lineAnim }] : [])],
        }} />
        {[g.p, g.q].map((pt, k) => (
          <View key={k} style={{ position: 'absolute', left: pt.x - 7, top: pt.y - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: color }} />
        ))}
      </View>
    );
  };

  const bigBtn = (label: string, glyph: string, count: number | null, onPress: () => void, disabled: boolean) => (
    <View style={{ alignItems: 'center', width: 84 }}>
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
        style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: disabled ? 'rgba(255,201,60,0.35)' : C.gold,
          alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#B97F06', ...shadow }}>
        <Text style={{ fontFamily: FONT2, fontSize: 28, color: C.ink }}>{glyph}</Text>
        {count != null && (
          <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11,
            backgroundColor: C.cream, borderWidth: 1.5, borderColor: '#B97F06', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
            <Text style={{ fontFamily: FONT2, fontSize: 13, color: C.ink }}>{count}</Text>
          </View>
        )}
      </Pressable>
      <Text style={{ fontFamily: FONT, fontSize: 13, color: C.cream, marginTop: 3 }}>{label}</Text>
    </View>
  );

  return (
    <View style={{ alignItems: 'center', gap: 6, width: boardW, alignSelf: 'center' }}>
      {/* Stage / mode / score header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: gridW, justifyContent: 'center' }}>
        <Pressable onPress={cycleMode} accessibilityRole="button" accessibilityLabel="change mode"
          style={{ backgroundColor: '#123B45', borderRadius: 10, paddingVertical: 4, paddingHorizontal: 12, alignItems: 'center', borderWidth: 1.5, borderColor: C.line }}>
          <Text style={{ fontFamily: FONT, fontSize: 10, color: C.muted, letterSpacing: 1 }}>{MCONFIG[difficulty].label} MODE</Text>
          <Text style={{ fontFamily: FONT2, fontSize: 19, color: C.cream, lineHeight: 21 }}>{score}</Text>
        </Pressable>
        <View style={{ backgroundColor: '#123B45', borderRadius: 10, paddingVertical: 4, paddingHorizontal: 12, alignItems: 'center', borderWidth: 1.5, borderColor: C.gold }}>
          <Text style={{ fontFamily: FONT, fontSize: 10, color: C.gold, letterSpacing: 1 }}>♛ ALL TIME</Text>
          <Text style={{ fontFamily: FONT2, fontSize: 19, color: C.tealBright, lineHeight: 21 }}>{best}</Text>
        </View>
        <Pressable onPress={() => reset()} accessibilityRole="button" accessibilityLabel="restart"
          style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: C.pink, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT2, fontSize: 20, color: C.pink }}>↻</Text>
        </Pressable>
      </View>
      <Text style={{ fontFamily: FONT, fontSize: 13, color: C.muted }}>Stage {stage} · {alive} left</Text>
      {won ? <Banner text={`Stage ${stage} cleared!`} tone="teal" />
        : stuck ? <Banner text="No moves left — game over" tone="red" />
        : <Text style={[styles.msg, { fontSize: 14, minHeight: 18 }]}>{msg}</Text>}

      {/* Tall full-width board */}
      <View style={{ width: gridW, height: gridH, backgroundColor: '#FFFDF4', borderRadius: 10, borderWidth: 2, borderColor: C.gold, overflow: 'hidden', ...shadow }}>
        {Array.from({ length: displayRows * MCOLS }, (_, i) => {
          const c = cells[i];
          const isSel = sel === i;
          const isHint = hintPair != null && (hintPair[0] === i || hintPair[1] === i);
          const inLine = line != null && (line.a === i || line.b === i);
          return (
            <Pressable key={i} disabled={!c || c.cleared} onPress={() => tap(i)}
              accessibilityRole="button" accessibilityLabel={!c ? 'empty' : c.cleared ? `cleared ${c.v}` : `number ${c.v}`}
              style={{ position: 'absolute', left: (i % MCOLS) * cs, top: Math.floor(i / MCOLS) * cs, width: cs, height: cs,
                borderRightWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(18,59,69,0.13)',
                alignItems: 'center', justifyContent: 'center' }}>
              {c && c.v > 0 && (
                <View style={{ width: cs * 0.86, height: cs * 0.86, borderRadius: cs * 0.43, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isSel || inLine ? '#1E7FE0' : isHint ? C.gold : 'transparent' }}>
                  <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.58), lineHeight: Math.round(cs * 0.66),
                    color: isSel || inLine ? '#FFFFFF' : c.cleared ? 'rgba(70,110,140,0.28)' : c.added ? '#1E7FE0' : '#17323B' }}>{c.v}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
        {hintPair && renderLine(hintPair[0], hintPair[1], '#E8A33D', false)}
        {line && renderLine(line.a, line.b, '#1E7FE0', true)}
        {line && (() => { const g = lineGeom(line.a, line.b); return (
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: g.mx - 24, top: g.my - 16, width: 48, alignItems: 'center',
            opacity: popAnim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }),
            transform: [{ translateY: popAnim.interpolate({ inputRange: [0, 1], outputRange: [6, -26] }) }] }}>
            <View style={{ backgroundColor: '#1E7FE0', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ fontFamily: FONT2, fontSize: 16, color: '#FFF' }}>+{line.pts}</Text>
            </View>
          </Animated.View> ); })()}
      </View>

      {/* Big Undo / Hint / Add */}
      <View style={{ flexDirection: 'row', width: gridW, justifyContent: 'space-between', paddingHorizontal: 6 }}>
        {bigBtn('Undo', '↩', undos, undo, undos === 0 || undoStack.length === 0)}
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {bigBtn('Hint', '?', hints, useHint, hints === 0)}
          {bigBtn('Add', '+', adds, addNumbers, adds === 0 || won)}
        </View>
      </View>

      {/* Banner space (bottom, like Jad's video) */}
      <View style={{ width: gridW, height: 50, borderRadius: 10, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line,
        backgroundColor: 'rgba(0,0,0,0.18)', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: FONT, fontSize: 12, letterSpacing: 1, color: C.muted }}>AD · banner</Text>
      </View>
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

function aiChooseTarget(myShips: number[][], aiShots: boolean[], aiRevealed: boolean[], difficulty: WDifficulty): number {
  const free = (i: number) => i >= 0 && i < WS * WS && !aiShots[i] && !aiRevealed[i];
  if (difficulty === 'hard') {
    const t = densityTarget(myShips, aiShots, aiRevealed);
    if (t != null) return t;
  }
  if (difficulty === 'easy' && rnd(100) < 35) {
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
  const pool = difficulty === 'easy' ? [...parity, ...rest] : parity.length > 0 ? parity : rest;
  return pool[rnd(pool.length)];
}

export function WarshipGame() {
  const { W, board: boardH } = useFit(645, 140);
  const [twoPlayer, setTwoPlayer] = useState(false);
  // fleets[p] = player p's ships; shotsBy[p] = shots p fired at the opponent.
  const [fleets, setFleets] = useState<number[][][]>(() => [placeFleet(), placeFleet()]);
  const [shotsBy, setShotsBy] = useState<boolean[][]>(() => [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  // Water auto-revealed around a sunk ship: known, but NOT a shot fired,
  // so it must not inflate SHOTS / dilute ACCURACY.
  const [revealedBy, setRevealedBy] = useState<boolean[][]>(() => [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  const [hints, setHints] = useState<[number, number]>([3, 3]);
  const [difficulty, setDifficulty] = useState<WDifficulty>('normal');
  const [hintCell, setHintCell] = useState<number | null>(null);
  const [turn, setTurn] = useState(0);
  const [aim, setAim] = useState<number | null>(null);
  const [msg, setMsg] = useState('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');
  // Pass-and-play privacy: fleets are only ever rendered on their owner's
  // setup screen or as the current player's mini-board. Between turns the
  // pass screen shows nothing, so handing the phone over leaks nothing.
  const [screen, setScreen] = useState<{ kind: 'setup' | 'pass' | 'play'; player: number; then?: 'setup' | 'play'; note?: string }>({ kind: 'play', player: 0 });

  const opp = 1 - turn;
  const winner = fleetSunk(fleets[1], shotsBy[0]) ? 0 : fleetSunk(fleets[0], shotsBy[1]) ? 1 : null;
  const over = winner != null;
  const aiTurn = !twoPlayer && turn === 1 && !over && screen.kind === 'play';
  const name = (p: number) => (twoPlayer ? `Player ${p + 1}` : p === 0 ? 'You' : 'Enemy');
  const shotsFired = shotsBy[turn].filter(Boolean).length;
  const hits = shotsBy[turn].filter((sh, i) => sh && shipAt(fleets[opp], i) >= 0).length;
  const accuracy = shotsFired === 0 ? '—' : `${Math.round((hits / shotsFired) * 100)}%`;
  const coord = (i: number) => `${'ABCDEFGH'[i % WS]}${Math.floor(i / WS) + 1}`;

  const reset = (tp: boolean = twoPlayer) => {
    setTwoPlayer(tp);
    setFleets([placeFleet(), placeFleet()]);
    setShotsBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    setRevealedBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    setHints([3, 3]); setHintCell(null); setTurn(0); setAim(null);
    if (tp) {
      setScreen({ kind: 'setup', player: 0 });
      setMsg('Player 1: shuffle until you like your fleet, then tap Ready. Keep it secret!');
    } else {
      setScreen({ kind: 'play', player: 0 });
      setMsg('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');
    }
  };

  const fire = (p: number, i: number) => {
    const o = 1 - p;
    if (over || shotsBy[p][i] || revealedBy[p][i]) return;
    setHintCell(null); setAim(null);
    const nextShots = shotsBy.map((a) => a.slice());
    nextShots[p][i] = true;
    const si = shipAt(fleets[o], i);
    if (si >= 0 && shipSunk(fleets[o][si], nextShots[p])) {
      const nextRev = revealedBy.map((a) => a.slice());
      halo(fleets[o][si]).forEach((x) => { if (!nextShots[p][x]) nextRev[p][x] = true; });
      setRevealedBy(nextRev);
    }
    setShotsBy(nextShots);
    if (fleetSunk(fleets[o], nextShots[p])) {
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      setMsg(`${name(p)} sank the whole fleet!`);
      return;
    }
    if (si >= 0) {
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      const sunk = shipSunk(fleets[o][si], nextShots[p]);
      setMsg(twoPlayer
        ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! ${name(p)} fires again.`
        : p === 0
          ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! Aim again.`
          : sunk ? 'Enemy sank one of your ships! It fires again...' : 'Enemy hit your ship! It fires again...');
      return; // a hit earns another shot — turn stays
    }
    buzz('light');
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
      setAim(i); buzz('light');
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
    setHintCell(t); setAim(null);
    setMsg(`Hint: ${coord(t)} is the most likely ship square. Tap it twice to fire.`);
  };

  useEffect(() => {
    if (!aiTurn) return;
    const t = setTimeout(() => {
      fire(1, aiChooseTarget(fleets[0], shotsBy[1], revealedBy[1], difficulty));
    }, 520);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiTurn, shotsBy, revealedBy, fleets, difficulty]);

  const cs = Math.max(24, Math.min(Math.floor((W - 12 - (WS - 1) * 2) / WS), Math.floor((boardH - 12) / WS)));
  const mini = Math.max(12, Math.min(17, Math.floor(W * 0.045)));
  const fleetChips = (ships: number[][], shots: boolean[], label: string) => (
    <View style={{ gap: 3 }}>
      <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
        {ships.map((sh, i) => {
          const sunk = shipSunk(sh, shots);
          const dmg = sh.filter((x) => shots[x]).length;
          return (
            <View key={i} style={{
              borderRadius: 9, paddingVertical: 3, paddingHorizontal: 8, borderWidth: 1.5,
              borderColor: sunk ? C.red : C.line,
              backgroundColor: sunk ? 'rgba(242,96,76,0.3)' : 'rgba(0,0,0,0.28)',
              opacity: sunk ? 0.8 : 1,
            }}>
              <Text style={{ fontFamily: FONT, fontSize: 12, color: sunk ? C.red : C.cream }}>
                {sunk ? `${sh.length} SUNK` : `${sh.length}${dmg > 0 ? ` (${dmg} hit)` : ''}`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );

  const header = (
    <>
      <ModeToggle twoPlayer={twoPlayer} onChange={(tp) => reset(tp)} />
      <Row>
        <Pill label="SHOTS" value={shotsFired} />
        <Pill label="HITS" value={hits} />
        <Pill label="ACCURACY" value={accuracy} />
        <Pill label="TURN" value={over ? '—' : name(turn)} />
      </Row>
    </>
  );

  if (screen.kind === 'pass') {
    return (
      <View style={[styles.wrap, { width: W }]}>
        {header}
        <View style={[styles.board, { width: W, padding: 28, alignItems: 'center', gap: 14, backgroundColor: '#0B4F5C' }]}>
          {!!screen.note && <Text style={[styles.msg, { fontSize: 17 }]}>{screen.note}</Text>}
          <Text style={{ fontFamily: FONT2, fontSize: 30, color: C.gold2, textAlign: 'center' }}>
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
        <View style={styles.board}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * WS + (WS - 1) * 2 }}>
            {Array.from({ length: WS * WS }, (_, i) => {
              const isShip = shipAt(fleets[p], i) >= 0;
              return (
                <View key={i} style={{
                  width: cs, height: cs, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isShip ? (p === 0 ? '#14B8A6' : '#EC4899') : ((Math.floor(i / WS) + (i % WS)) % 2 ? '#155E75' : '#0E7490'),
                  borderWidth: 1, borderColor: isShip ? C.cream : 'rgba(255,247,224,0.18)',
                }}>
                  {isShip && <View style={{ width: cs * 0.42, height: cs * 0.42, borderRadius: cs * 0.21, backgroundColor: 'rgba(255,247,224,0.85)' }} />}
                </View>
              );
            })}
          </View>
        </View>
        {fleetChips(fleets[p], Array(WS * WS).fill(false), `${name(p).toUpperCase()} FLEET — SHIPS OF 4 · 3 · 3 · 2`)}
        <Row>
          <Btn label="Shuffle Fleet" small onPress={() => {
            setFleets((f) => f.map((fl, k) => (k === p ? placeFleet() : fl)));
            buzz('light');
          }} />
          <Btn label="Ready — hide my fleet" small gold onPress={() => {
            if (p === 0) setScreen({ kind: 'pass', player: 1, then: 'setup', note: 'Player 1 fleet locked in.' });
            else { setTurn(0); setScreen({ kind: 'pass', player: 0, then: 'play', note: 'Both fleets locked in. Player 1 fires first.' }); }
          }} />
        </Row>
        <Text style={styles.hint}>Ships never touch each other, not even diagonally. Your opponent never sees this screen.</Text>
      </View>
    );
  }

  const myShots = shotsBy[turn];
  const myRevealed = revealedBy[turn];
  const started = shotsBy[0].some(Boolean) || shotsBy[1].some(Boolean);
  return (
    <View style={[styles.wrap, { width: W }]}>
      {header}
      {over ? <Banner text={twoPlayer ? `${name(winner!)} wins the battle!` : winner === 0 ? 'Victory! Enemy fleet sunk' : 'Defeat — your fleet is sunk'} tone={winner === 0 || twoPlayer ? 'teal' : 'red'} />
        : <Text style={styles.msg}>{msg}</Text>}
      <View style={styles.board}>
        <View style={{ flexDirection: 'row', gap: 2, marginBottom: 2 }}>
          {'ABCDEFGH'.split('').map((ch) => (
            <Text key={ch} style={{ width: cs, textAlign: 'center', fontFamily: FONT, fontSize: 11, color: C.muted }}>{ch}</Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * WS + (WS - 1) * 2 }}>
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
                <Pop tick={shot ? 1 : isAim ? 2 : 0}>
                  <View style={{
                    width: cs, height: cs, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: isSunk ? '#DC2626' : isHit ? '#F97316' : known ? '#083344' : isAim ? 'rgba(245,197,66,0.55)' : isHint ? 'rgba(168,85,247,0.55)' : inAimLine ? 'rgba(45,212,191,0.4)' : ((Math.floor(i / WS) + (i % WS)) % 2 ? '#155E75' : '#0E7490'),
                    borderWidth: isAim || isSunk || isHint ? 2.5 : inAimLine ? 1.5 : 1,
                    borderColor: isAim ? C.gold : isSunk ? C.gold2 : isHint ? C.pink : inAimLine ? C.tealBright : 'rgba(255,247,224,0.18)',
                  }}>
                    {isHit && <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.55), color: C.cream }}>X</Text>}
                    {known && !isHit && <View style={{ width: shot ? 9 : 5, height: shot ? 9 : 5, borderRadius: 5, backgroundColor: C.cream, opacity: shot ? 0.9 : 0.45 }} />}
                    {isAim && !known && <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.6), color: C.gold2 }}>+</Text>}
                    {isHint && !isAim && <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.55), color: C.cream }}>?</Text>}
                  </View>
                </Pop>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', width: W }}>
        <View>
          <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>
            {twoPlayer ? `${name(turn).toUpperCase()} FLEET` : 'YOUR FLEET'}
          </Text>
          <View style={[styles.board, { padding: 4, borderRadius: 12 }]}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: mini * WS + (WS - 1) * 2 }}>
              {shotsBy[opp].map((shot, i) => {
                const known = shot || revealedBy[opp][i];
                const isShip = shipAt(fleets[turn], i) >= 0;
                return (
                  <View key={i} style={{
                    width: mini, height: mini, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: shot && isShip ? '#DC2626' : isShip ? (turn === 0 ? '#14B8A6' : '#EC4899') : known ? '#083344' : '#155E75',
                  }}>
                    {known && !isShip && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.cream, opacity: shot ? 0.9 : 0.45 }} />}
                  </View>
                );
              })}
            </View>
          </View>
        </View>
        <View style={{ flex: 1, gap: 8 }}>
          {fleetChips(fleets[opp], myShots, twoPlayer ? `${name(opp).toUpperCase()} SHIPS` : 'ENEMY SHIPS')}
          {fleetChips(fleets[turn], shotsBy[opp], twoPlayer ? `${name(turn).toUpperCase()} SHIPS` : 'YOUR SHIPS')}
        </View>
      </View>
      <Row>
        {!twoPlayer && <Btn label="Easy" small gold={difficulty === 'easy'} disabled={aiTurn} onPress={() => setDifficulty('easy')} />}
        {!twoPlayer && <Btn label="Normal" small gold={difficulty === 'normal'} disabled={aiTurn} onPress={() => setDifficulty('normal')} />}
        {!twoPlayer && <Btn label="Hard" small gold={difficulty === 'hard'} disabled={aiTurn} onPress={() => setDifficulty('hard')} />}
        <Btn label={`Hint (${hints[turn]})`} small onPress={useHint} disabled={hints[turn] === 0 || over || aiTurn} />
        {!twoPlayer && !started && <Btn label="Shuffle Fleet" small onPress={() => { setFleets((f) => [placeFleet(), f[1]]); setMsg('Fleet repositioned. Fire when ready.'); }} />}
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Text style={styles.hint}>{twoPlayer
        ? 'Pass-and-play: fleets stay hidden, a miss passes the phone, a hit fires again. Water around a sunk ship is revealed for free.'
        : 'Tap to aim (row and column light up), tap again to fire. A hit earns another shot. Ships never touch — water around a sunk ship is revealed for free.'}</Text>
    </View>
  );
}

/* ================================================================
   Wood Blocks — place polyominoes, clear full rows and columns.
   ================================================================ */
const BS = 8;

type Shape = { cells: [number, number][]; color: string };
const WOOD = ['#F59E0B', '#F43F5E', '#FACC15', '#8B5CF6', '#FB923C', '#10B981', '#EC4899', '#06B6D4'];
const SHAPES: Shape[] = [
  { cells: [[0, 0]], color: WOOD[0] },
  { cells: [[0, 0], [0, 1]], color: WOOD[1] },
  { cells: [[0, 0], [1, 0]], color: WOOD[2] },
  { cells: [[0, 0], [0, 1], [0, 2]], color: WOOD[3] },
  { cells: [[0, 0], [1, 0], [2, 0]], color: WOOD[4] },
  { cells: [[0, 0], [0, 1], [0, 2], [0, 3]], color: WOOD[5] },
  { cells: [[0, 0], [1, 0], [2, 0], [3, 0]], color: WOOD[6] },
  { cells: [[0, 0], [0, 1], [1, 0], [1, 1]], color: WOOD[7] },
  { cells: [[0, 0], [1, 0], [2, 0], [2, 1]], color: WOOD[0] },
  { cells: [[0, 1], [1, 1], [2, 1], [2, 0]], color: WOOD[1] },
  { cells: [[0, 0], [0, 1], [0, 2], [1, 1]], color: WOOD[2] },
  { cells: [[0, 1], [1, 0], [1, 1], [1, 2]], color: WOOD[3] },
  { cells: [[0, 0], [0, 1], [1, 1], [1, 2]], color: WOOD[4] },
  { cells: [[0, 0], [0, 1], [1, 0]], color: WOOD[5] },
  { cells: [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]], color: WOOD[6] },
  { cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]], color: WOOD[7] },
];

type WoodDifficulty = 'easy' | 'normal' | 'hard';
function randomTray(difficulty: WoodDifficulty = 'normal'): (Shape | null)[] {
  // Easy deals mostly small pieces (never the 3x3); Hard favours big ones.
  const weight = (s: Shape) => {
    const n = s.cells.length;
    if (difficulty === 'easy') return n <= 2 ? 6 : n === 3 ? 4 : n === 4 ? 2 : n === 5 ? 1 : 0;
    if (difficulty === 'hard') return n <= 2 ? 1 : n === 3 ? 2 : n === 4 ? 4 : n === 5 ? 5 : 3;
    return 1;
  };
  const pick = (): Shape => {
    const total = SHAPES.reduce((a, s) => a + weight(s), 0);
    let roll = rnd(total);
    for (const s of SHAPES) { roll -= weight(s); if (roll < 0) return s; }
    return SHAPES[0];
  };
  return [pick(), pick(), pick()];
}
const copyTray = (tray: (Shape | null)[]): (Shape | null)[] =>
  tray.map((s) => (s ? { cells: s.cells.map(([r, c]): [number, number] => [r, c]), color: s.color } : null));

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
  const turned = shape.cells.map(([r, c]): [number, number] => [c, -r]);
  const minR = Math.min(...turned.map(([r]) => r));
  const minC = Math.min(...turned.map(([, c]) => c));
  const cells = turned
    .map(([r, c]): [number, number] => [r - minR, c - minC])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { cells, color: shape.color };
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

export function WoodBlocksGame() {
  const { W, board: boardH } = useFit(610, 145);
  const [grid, setGrid] = useState<(string | null)[]>(() => Array(BS * BS).fill(null));
  const [tray, setTray] = useState<(Shape | null)[]>(randomTray);
  const [hintsLeft, setHintsLeft] = useState(3);
  // Tray dealt on refill, remembered across an Undo so undo+replace can't reroll it.
  const refillCache = useRef<(Shape | null)[] | null>(null);
  const [sel, setSel] = useState<number | null>(0);
  const [preview, setPreview] = useState<{ r: number; c: number } | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [lines, setLines] = useState(0);
  const [streak, setStreak] = useState(0); // consecutive placements that cleared a line
  const [msg, setMsg] = useState('Pick a piece, tap the board to preview, tap again to place.');
  const [lastPlaced, setLastPlaced] = useState<Set<number>>(new Set());
  const [difficulty, setDifficulty] = useState<WoodDifficulty>('normal');
  const [previewTap, setPreviewTap] = useState<number | null>(null);
  const [undoSnap, setUndoSnap] = useState<{ grid: (string | null)[]; tray: (Shape | null)[]; score: number; lines: number; streak: number } | null>(null);
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadBest('blocks').then(setBest); }, []);
  useEffect(() => {
    if (score > best) { setBest(score); saveBest('blocks', score); }
  }, [score, best]);

  const over = tray.every((s) => s == null || !fitsAnyRotation(grid, s));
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

  const reset = (diff: WoodDifficulty = difficulty) => {
    refillCache.current = null; setHintsLeft(3);
    setGrid(Array(BS * BS).fill(null)); setTray(randomTray(diff));
    setSel(0); setPreview(null); setPreviewTap(null); setUndoSnap(null);
    setScore(0); setLines(0); setStreak(0);
    setLastPlaced(new Set());
    setMsg('Pick a piece, tap the board to preview, tap again to place.');
  };

  const rotateSelected = () => {
    if (sel == null || !selShape || over) return;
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
    setMsg(same ? 'That piece looks the same rotated.' : 'Piece rotated. Tap the board to preview it.');
  };

  const undoPlace = () => {
    if (!undoSnap) return;
    setGrid(undoSnap.grid.slice());
    setTray(copyTray(undoSnap.tray));
    setScore(undoSnap.score); setLines(undoSnap.lines); setStreak(undoSnap.streak);
    setSel(null); setPreview(null); setPreviewTap(null); setLastPlaced(new Set());
    setUndoSnap(null);
    setMsg('Last placement undone.');
  };

  /** Best placement over every piece, rotation and position (lines first). */
  const useHint = () => {
    if (over) return;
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
            const othersPlayable = tray.filter((o, oi) => oi !== ti && o != null && fitsAnyRotation(sim, o)).length;
            const value = cleared * 100 + othersPlayable * 10 + s.cells.length;
            if (!best || value > best.value) best = { ti, shape: s, r, c, cleared, value };
          }
        }
        s = rotateShape(s);
      }
    });
    if (!best) { setMsg('No piece fits anywhere.'); return; }
    setHintsLeft((h) => h - 1);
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

  const place = () => {
    if (sel == null || !selShape || !preview) return;
    if (!previewValid) { doShake(); setMsg('That piece does not fit there.'); return; }
    setUndoSnap({ grid: grid.slice(), tray: copyTray(tray), score, lines, streak });
    const next = grid.slice();
    const placedIdx: number[] = [];
    selShape.cells.forEach(([dr, dc]) => {
      const idx = (preview.r + dr) * BS + (preview.c + dc);
      next[idx] = selShape.color;
      placedIdx.push(idx);
    });
    const fullRows: number[] = [];
    const fullCols: number[] = [];
    for (let r = 0; r < BS; r++) if (Array.from({ length: BS }, (_, c) => next[r * BS + c]).every((v) => v != null)) fullRows.push(r);
    for (let c = 0; c < BS; c++) if (Array.from({ length: BS }, (_, r) => next[r * BS + c]).every((v) => v != null)) fullCols.push(c);
    fullRows.forEach((r) => { for (let c = 0; c < BS; c++) next[r * BS + c] = null; });
    fullCols.forEach((c) => { for (let r = 0; r < BS; r++) next[r * BS + c] = null; });
    const cleared = fullRows.length + fullCols.length;
    const newStreak = cleared > 0 ? streak + 1 : 0;
    const streakMult = cleared > 0 ? Math.min(5, newStreak) : 1;
    const gained = selShape.cells.length + (cleared * 40 + (cleared > 1 ? (cleared - 1) * 30 : 0)) * streakMult;
    setStreak(newStreak);
    setScore((s) => s + gained);
    setLines((l) => l + cleared);
    setGrid(next);
    setLastPlaced(new Set(placedIdx));
    let nextTray = tray.slice();
    nextTray[sel] = null;
    if (nextTray.every((s) => s == null)) {
      nextTray = refillCache.current ? copyTray(refillCache.current) : randomTray(difficulty);
      refillCache.current = copyTray(nextTray);
    }
    setTray(nextTray);
    const nxt=nextTray.findIndex(s=>s!=null && fitsAnyRotation(next,s)); setSel(nxt>=0?nxt:null);
    setPreview(null); setPreviewTap(null);
    buzz(cleared > 0 ? 'success' : 'light');
    setMsg(cleared > 0 && streakMult > 1
      ? `Streak x${streakMult}! ${cleared > 1 ? `${cleared} lines at once!` : 'Line cleared!'} +${gained}`
      : cleared > 1 ? `${cleared} lines at once! +${gained}` : cleared === 1 ? `Line cleared! +${gained}` : `Placed. +${gained}`);
  };

  const tapCell = (i: number) => {
    if (over) return;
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
    else { setPreview(anchor); setPreviewTap(i); }
  };

  const cs = Math.max(24, Math.min(Math.floor((W - 12 - (BS - 1) * 2) / BS), Math.floor((boardH - 12) / BS)));
  const trayW = Math.floor((W - 20) / 3);
  const trayH = Math.max(62, Math.min(88, trayW - 14));
  const trayCell = Math.max(13, Math.min(20, Math.floor((trayH - 14) / 3) - 2));
  return (
    <View style={[styles.wrap, { width: W }]}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="LINES" value={lines} />
        <Pill label="STREAK" value={streak > 0 ? `x${Math.min(5, streak)}` : '—'} />
        <Pill label="BEST" value={best} />
      </Row>
      {over ? <Banner text="No piece fits — game over" tone="red" />
        : <Text style={styles.msg}>{msg}</Text>}
      <Animated.View style={{ transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] }) }] }}>
        <View style={styles.board}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * BS + (BS - 1) * 2 }}>
            {grid.map((v, i) => {
              const g = ghost.get(i);
              const filled = v != null;
              return (
                <Pressable key={i} onPress={() => tapCell(i)} hitSlop={2} accessibilityRole="button" accessibilityLabel={`row ${Math.floor(i / BS) + 1} column ${(i % BS) + 1}${filled ? ' filled' : ''}`}>
                  <Pop tick={lastPlaced.has(i) && filled ? score : 0}>
                    <View style={{
                      width: cs, height: cs, borderRadius: 8,
                      backgroundColor: willClear.has(i) ? C.gold
                        : g !== undefined
                        ? g ? 'rgba(62,207,110,0.65)' : 'rgba(242,96,76,0.8)'
                        : filled ? v : ((Math.floor(i / BS) + (i % BS)) % 2 ? 'rgba(255,247,224,0.10)' : 'rgba(0,0,0,0.28)'),
                      borderWidth: filled || g !== undefined || willClear.has(i) ? 2 : 1,
                      borderColor: willClear.has(i) ? C.gold2 : g !== undefined ? (g ? C.green : C.red) : filled ? 'rgba(255,247,224,0.55)' : C.line,
                    }}>
                      {filled && (
                        <View style={{
                          position: 'absolute', left: 4, right: 4, top: cs * 0.32, height: 2.5,
                          borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.22)',
                        }} />
                      )}
                      {filled && (
                        <View style={{
                          position: 'absolute', left: 4, right: 4, top: cs * 0.62, height: 2.5,
                          borderRadius: 2, backgroundColor: 'rgba(255,247,224,0.28)',
                        }} />
                      )}
                    </View>
                  </Pop>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }}>
        {tray.map((shape, ti) => {
          const isSel = sel === ti;
          const dead = shape != null && !fitsAnyRotation(grid, shape);
          const rows = shape ? Math.max(...shape.cells.map(([dr]) => dr)) + 1 : 0;
          const cols = shape ? Math.max(...shape.cells.map(([, dc]) => dc)) + 1 : 0;
          return (
            <Pressable
              key={ti}
              disabled={shape == null || over}
              onPress={() => { setSel(isSel ? null : ti); setPreview(null); setPreviewTap(null); }}
            >
              <Pop tick={isSel ? 1 : 0}>
                <View style={{
                  width: trayW, height: trayH, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isSel ? 'rgba(245,197,66,0.22)' : C.panel,
                  borderWidth: isSel ? 2.5 : 1.5,
                  borderColor: isSel ? C.gold : C.line,
                  opacity: shape == null ? 0.3 : dead ? 0.45 : 1,
                  ...shadow,
                }}>
                  {shape && (
                    <View style={{ width: cols * (trayCell + 2), height: rows * (trayCell + 2) }}>
                      {shape.cells.map(([dr, dc], k) => (
                        <View key={k} style={{
                          position: 'absolute', left: dc * (trayCell + 2), top: dr * (trayCell + 2),
                          width: trayCell, height: trayCell, borderRadius: 4,
                          backgroundColor: shape.color, borderWidth: 1, borderColor: 'rgba(255,247,224,0.5)',
                        }} />
                      ))}
                    </View>
                  )}
                  {shape == null && <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 12 }}>USED</Text>}
                  {dead && <Text style={{ fontFamily: FONT, color: C.red, fontSize: 11, marginTop: 2 }}>NO FIT</Text>}
                </View>
              </Pop>
            </Pressable>
          );
        })}
      </View>
      <Row>
        <Btn label="Rotate" small onPress={rotateSelected} disabled={sel == null || over} />
        <Btn label={`Hint (${hintsLeft})`} small onPress={useHint} disabled={over || hintsLeft === 0} />
        <Btn label="Undo" small onPress={undoPlace} disabled={!undoSnap} />
        <Btn label="Place Piece" small gold onPress={place} disabled={!preview || sel == null || over} />
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Row>
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { setDifficulty('easy'); reset('easy'); }} />
        <Btn label="Normal" small gold={difficulty === 'normal'} onPress={() => { setDifficulty('normal'); reset('normal'); }} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { setDifficulty('hard'); reset('hard'); }} />
      </Row>
      <Text style={styles.hint}>Tap to preview, tap again to place. Gold = line clears!</Text>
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

function cAiChoose(board: (Piece | null)[], difficulty: Difficulty): CMove[] | null {
  const seqs = cSequences(board, 'teal');
  if (seqs.length === 0) return null;
  // Easy/Medium sometimes play a random legal sequence (captures stay
  // mandatory, since cSequences only yields legal sequences).
  if (difficulty === 'easy' && rnd(100) < 65) return shuffle(seqs)[0];
  if (difficulty === 'medium' && rnd(100) < 15) return shuffle(seqs)[0];
  const depth = difficulty === 'hard' ? 4 : difficulty === 'medium' ? 2 : 0;
  const noise = difficulty === 'hard' ? 4 : difficulty === 'medium' ? 12 : 30;
  return cBestSequence(board, 'teal', depth, noise);
}

export function CheckersGame() {
  const { W, board: boardH } = useFit(435, 230);
  const [twoPlayer, setTwoPlayer] = useState(false);
  const [autoFlip, setAutoFlip] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [board, setBoard] = useState<(Piece | null)[]>(cInitial);
  const [turn, setTurn] = useState<Side>('red');
  const [sel, setSel] = useState<number | null>(null);
  const [locked, setLocked] = useState(false); // mid multi-jump
  const [winner, setWinner] = useState<Side | 'draw' | null>(null);
  const [quietKings, setQuietKings] = useState(0); // half-moves with no capture and no man moving
  const [hintMove, setHintMove] = useState<CMove | null>(null);
  const [hints, setHints] = useState<Record<Side, number>>({ red: 3, teal: 3 });
  const [msg, setMsg] = useState('You are red. Tap a piece to move.');
  const [lastMove, setLastMove] = useState<{ from: number; to: number } | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('hard');
  // Snapshot taken before the current move started, for one-step Undo
  // (in vs-AI that is the player's move, so Undo also takes back the reply).
  const [undoSnap, setUndoSnap] = useState<{ board: (Piece | null)[]; turn: Side; lastMove: { from: number; to: number } | null; quietKings: number } | null>(null);
  const gameId = useRef(0);
  const aiRun = useRef(0);

  const name = (sd: Side) => (twoPlayer ? (sd === 'red' ? 'Player 1 · Red' : 'Player 2 · Teal') : sd === 'red' ? 'You' : 'Teal');
  const humanTurn = twoPlayer || turn === 'red';
  // Auto-flip puts the player to move at the bottom in 2-player; manual
  // Flip (vs AI, or after turning auto-flip off) is remembered separately.
  const isFlipped = twoPlayer && autoFlip ? turn === 'teal' : flipped;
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

  const reset = (tp: boolean = twoPlayer) => {
    gameId.current += 1; aiRun.current += 1;
    setTwoPlayer(tp);
    setBoard(cInitial()); setTurn('red'); setSel(null); setLocked(false);
    setWinner(null); setLastMove(null); setUndoSnap(null); setFlipped(false);
    setQuietKings(0); setHintMove(null); setHints({ red: 3, teal: 3 });
    setMsg(tp ? 'Player 1 (Red) to move. Captures are mandatory.' : 'You are red. Tap a piece to move.');
  };

  const undoMove = () => {
    if (!undoSnap) return;
    gameId.current += 1; aiRun.current += 1; // cancels any pending / animating AI move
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
      if (!locked) {
        setUndoSnap({ board: board.map((p) => (p ? { ...p } : null)), turn, lastMove, quietKings });
      }
      const mover = turn;
      const wasKing = !!board[dest.from]?.king;
      const { board: next, kinged } = cApply(board, dest);
      setLastMove({ from: dest.from, to: dest.to });
      setHintMove(null);
      if (dest.capture !== undefined && !kinged) {
        const more = cMovesFrom(next, dest.to, true);
        if (more.length > 0) {
          setBoard(next); setSel(dest.to); setLocked(true);
          buzz('success');
          setMsg(twoPlayer ? `${name(mover)} — jump again!` : 'Jump again!');
          return;
        }
      }
      buzz(dest.capture !== undefined ? 'success' : 'light');
      const progress = dest.capture !== undefined || !wasKing;
      const quiet = progress ? 0 : quietKings + 1;
      setQuietKings(quiet);
      setBoard(next); setSel(null); setLocked(false); setTurn(other(mover));
      if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
      else if (twoPlayer) setMsg(`${kinged ? 'Kinged! ' : dest.capture !== undefined ? 'Captured! ' : ''}${name(other(mover))} to move${autoFlip ? ' — board flipped.' : '.'}`);
      else setMsg(kinged ? 'Kinged! Teal is thinking...' : 'Teal is thinking...');
      return;
    }
    if (locked) { buzz('error'); setMsg('You must keep jumping with that piece.'); return; }
    const p = board[i];
    if (p && p.side === turn) {
      if (legal.some((m) => m.from === i)) { setSel(sel === i ? null : i); setHintMove(null); }
      else {
        buzz('error');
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
    setHintMove(seq[0]);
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
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => {
      const seq = cAiChoose(startBoard, diff);
      if (!seq) return; // win/lose effect handles it
      let b = startBoard;
      seq.forEach((m, step) => {
        timers.push(setTimeout(() => {
          if (gameId.current !== id || aiRun.current !== run) return;
          const res = cApply(b, m);
          b = res.board;
          setBoard(b);
          setLastMove({ from: m.from, to: m.to });
          buzz(m.capture !== undefined ? 'error' : 'light');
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

  const cs = Math.max(26, Math.floor(Math.min(W - 8, boardH) / 8));
  const order = isFlipped ? Array.from({ length: 64 }, (_, k) => 63 - k) : Array.from({ length: 64 }, (_, k) => k);
  return (
    <View style={[styles.wrap, { width: W }]}>
      <ModeToggle twoPlayer={twoPlayer} onChange={(tp) => reset(tp)} />
      <Row>
        <Pill label={twoPlayer ? 'P1 TOOK' : 'YOU TOOK'} value={12 - tealCount} />
        <Pill label={twoPlayer ? 'P2 TOOK' : 'AI TOOK'} value={12 - redCount} />
        <Pill label="TURN" value={winner ? '—' : twoPlayer ? (turn === 'red' ? 'P1 Red' : 'P2 Teal') : turn === 'red' ? 'You' : 'Teal'} />
      </Row>
      {winner === 'red' ? <Banner text={twoPlayer ? 'Player 1 (Red) wins!' : 'You win the board!'} tone="teal" />
        : winner === 'teal' ? <Banner text={twoPlayer ? 'Player 2 (Teal) wins!' : 'Teal wins this time'} tone="red" />
        : winner === 'draw' ? <Banner text="Draw" tone="gold" />
        : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: turn === 'red' ? 'rgba(239,68,68,0.28)' : 'rgba(6,182,212,0.28)', borderWidth: 1.5, borderColor: turn === 'red' ? '#EF4444' : '#06B6D4', borderRadius: 14, paddingVertical: 6, paddingHorizontal: 14 }}>
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: turn === 'red' ? '#EF4444' : '#06B6D4', borderWidth: 2, borderColor: C.cream }} />
            <Text style={{ fontFamily: FONT, fontSize: 15, color: C.cream }}>
              {mustCapture && humanTurn && !locked ? `${name(turn)} — capture available, you must jump!` : msg}
            </Text>
          </View>
        )}
      <View style={[styles.board, { padding: 4, borderColor: turn === 'red' ? 'rgba(239,68,68,0.65)' : 'rgba(6,182,212,0.65)', borderWidth: 3 }]}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: cs * 8 }}>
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
                  width: cs, height: cs, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isHintDest ? 'rgba(168,85,247,0.65)' : isDest ? 'rgba(45,212,191,0.55)' : inLast ? (dark ? '#0D9488' : '#FDE68A') : dark ? '#0F766E' : '#FEF3C7',
                  borderWidth: isHintDest || isHintFrom ? 3 : inLast ? 2 : 0,
                  borderColor: isHintDest || isHintFrom ? C.pink : 'rgba(245,197,66,0.8)',
                }}>
                  {isDest && !p && (
                    <View style={{
                      width: isCaptureDest ? cs * 0.5 : cs * 0.36, height: isCaptureDest ? cs * 0.5 : cs * 0.36, borderRadius: cs * 0.25,
                      backgroundColor: isCaptureDest ? C.gold : '#2DD4BF',
                      borderWidth: 2.5, borderColor: C.cream,
                    }} />
                  )}
                  {p && (
                    <Pop tick={isSel ? 1 : 0}>
                      <View style={{
                        width: cs * 0.82, height: cs * 0.82, borderRadius: cs * 0.41,
                        alignItems: 'center', justifyContent: 'center',
                        backgroundColor: p.side === 'red' ? '#EF4444' : '#06B6D4',
                        borderWidth: isSel ? 4 : canMove && mustCapture ? 3.5 : 2.5,
                        borderColor: isSel ? C.gold2 : canMove && mustCapture ? C.gold : 'rgba(255,247,224,0.9)',
                        ...shadow,
                      }}>
                        <View style={{
                          width: cs * 0.56, height: cs * 0.56, borderRadius: cs * 0.28,
                          alignItems: 'center', justifyContent: 'center',
                          borderWidth: 2, borderColor: 'rgba(0,0,0,0.3)',
                          backgroundColor: 'rgba(255,255,255,0.22)',
                        }}>
                          {p.king && <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.42), color: C.gold2 }}>♛</Text>}
                        </View>
                      </View>
                    </Pop>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      <Row>
        {!twoPlayer && <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { setDifficulty('easy'); if (turn === 'red' && !winner) setMsg('Easy mode — Teal plays loosely.'); }} />}
        {!twoPlayer && <Btn label="Medium" small gold={difficulty === 'medium'} onPress={() => { setDifficulty('medium'); if (turn === 'red' && !winner) setMsg('Medium mode — Teal looks a few moves ahead.'); }} />}
        {!twoPlayer && <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { setDifficulty('hard'); if (turn === 'red' && !winner) setMsg('Hard mode — Teal thinks deeper.'); }} />}
        {twoPlayer && <Btn label={autoFlip ? 'Auto-flip: On' : 'Auto-flip: Off'} small gold={autoFlip} onPress={() => setAutoFlip(!autoFlip)} />}
        <Btn label="Flip Board" small onPress={() => { if (twoPlayer) setAutoFlip(false); setFlipped(!isFlipped); }} />
        <Btn label={twoPlayer ? `Hint (${hints[turn]})` : 'Hint'} small onPress={useHint} disabled={!!winner || !humanTurn || locked || (twoPlayer && hints[turn] === 0)} />
        <Btn label="Undo" small onPress={undoMove} disabled={!undoSnap} />
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Text style={styles.hint}>{twoPlayer
        ? 'Pass-and-play on one phone: captures are mandatory and chain into multi-jumps. Auto-flip puts the player to move at the bottom. Reach the far row to be kinged.'
        : 'Captures are mandatory and chain into multi-jumps. Reach the far row to be kinged.'}</Text>
    </View>
  );
}
