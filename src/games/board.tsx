import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Pressable, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Btn, Pill, Row, buzz, loadBest, rnd, saveBest, shuffle } from '../ui';

const W = Math.min(Dimensions.get('window').width - 32, 380);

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

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10, paddingVertical: 8, width: W, alignSelf: 'center' },
  hint: { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center' },
  board: { backgroundColor: C.panel, borderWidth: 2, borderColor: C.line, borderRadius: 18, padding: 6, ...shadow },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center', minHeight: 20 },
});

/* ================================================================
   Matching Numbers — clear equal / sum-to-10 neighbours.
   ================================================================ */
const MCOLS = 9;

function mPairOk(cells: (number | null)[], a: number, b: number): boolean {
  const va = cells[a];
  const vb = cells[b];
  if (va == null || vb == null || a === b) return false;
  if (va !== vb && va + vb !== 10) return false;
  const ra = Math.floor(a / MCOLS), ca = a % MCOLS;
  const rb = Math.floor(b / MCOLS), cb = b % MCOLS;
  if (Math.abs(ra - rb) <= 1 && Math.abs(ca - cb) <= 1) return true;
  // Consecutive in reading order, skipping cleared cells.
  const lo = Math.min(a, b), hi = Math.max(a, b);
  for (let i = lo + 1; i < hi; i++) if (cells[i] != null) return false;
  return true;
}

function mFindPair(cells: (number | null)[]): [number, number] | null {
  const alive: number[] = [];
  cells.forEach((v, i) => { if (v != null) alive.push(i); });
  for (let k = 0; k < alive.length; k++) {
    const a = alive[k];
    const ra = Math.floor(a / MCOLS), ca = a % MCOLS;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const r = ra + dr, c = ca + dc;
        if (r < 0 || c < 0 || c >= MCOLS) continue;
        const b = r * MCOLS + c;
        if (b > a && b < cells.length && mPairOk(cells, a, b)) return [a, b];
      }
    }
    if (k + 1 < alive.length && mPairOk(cells, a, alive[k + 1])) return [a, alive[k + 1]];
  }
  return null;
}

type MDifficulty = 'easy' | 'normal' | 'hard';
const MCONFIG: Record<MDifficulty, { rows: number; adds: number }> = {
  easy: { rows: 4, adds: 6 },
  normal: { rows: 5, adds: 5 },
  hard: { rows: 6, adds: 3 },
};

function mNewBoard(rows = 5): (number | null)[] {
  for (;;) {
    const cells: (number | null)[] = Array.from({ length: MCOLS * rows }, () => 1 + rnd(9));
    if (mFindPair(cells)) return cells;
  }
}

export function MatchingNumbersGame() {
  const [difficulty, setDifficulty] = useState<MDifficulty>('normal');
  const [cells, setCells] = useState<(number | null)[]>(() => mNewBoard(MCONFIG.normal.rows));
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [combo, setCombo] = useState(1);
  const [comboUntil, setComboUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [adds, setAdds] = useState(5);
  const [hintPair, setHintPair] = useState<[number, number] | null>(null);
  const [msg, setMsg] = useState('Tap two matching neighbours to clear them.');
  const [popTick, setPopTick] = useState(0); const hintTimer=useRef<any>(null);
  // Snapshot taken just before the most recent clear, for one-step Undo.
  const [undoSnap, setUndoSnap] = useState<{ cells: (number | null)[]; score: number; combo: number; comboUntil: number; adds: number } | null>(null);

  useEffect(() => { loadBest('matching').then(setBest); }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (score > best) setBest(score);
    if (score > 0) saveBest('matching', score);
  }, [score, best]);

  const alive = cells.filter((v) => v != null).length;
  const won = alive === 0;
  const pair = useMemo(() => (won ? null : mFindPair(cells)), [cells, won]);
  const stuck = !won && !pair && adds === 0;
  const mult = now < comboUntil ? combo : 1;
  const targets = useMemo(() => {
    if (sel == null) return new Set<number>();
    const s = new Set<number>();
    cells.forEach((v, i) => { if (v != null && mPairOk(cells, sel, i)) s.add(i); });
    return s;
  }, [cells, sel]);

  const reset = (diff: MDifficulty = difficulty) => { if(hintTimer.current) clearTimeout(hintTimer.current);
    setDifficulty(diff);
    setCells(mNewBoard(MCONFIG[diff].rows)); setSel(null); setScore(0); setCombo(1); setComboUntil(0);
    setAdds(MCONFIG[diff].adds); setHintPair(null); setUndoSnap(null); setMsg('Tap two matching neighbours to clear them.');
    setPopTick((t) => t + 1);
  };

  const tap = (i: number) => {
    if (won || stuck || cells[i] == null) return;
    setHintPair(null);
    if (sel == null || sel === i) { setSel(sel === i ? null : i); return; }
    if (!mPairOk(cells, sel, i)) {
      // Re-select the new cell if it has any partner, else complain.
      const hasPartner = cells.some((v, j) => v != null && mPairOk(cells, i, j));
      if (hasPartner) setSel(i);
      else { buzz('error'); setMsg('That one has no partner right now.'); }
      return;
    }
    setUndoSnap({ cells: cells.slice(), score, combo, comboUntil, adds });
    const t = Date.now();
    const newCombo = t < comboUntil ? Math.min(8, combo + 1) : 1;
    setCombo(newCombo);
    setComboUntil(t + 4000);
    let next = cells.slice();
    next[sel] = null;
    next[i] = null;
    // Collapse fully cleared rows for a bonus.
    let collapsed = 0;
    const kept: (number | null)[] = [];
    for (let r = 0; r < next.length / MCOLS; r++) {
      const row = next.slice(r * MCOLS, (r + 1) * MCOLS);
      if (row.every((v) => v == null)) collapsed++;
      else kept.push(...row);
    }
    next = kept;
    const gained = 20 * newCombo + collapsed * 50;
    setScore((s) => s + gained);
    setCells(next);
    setSel(null);
    buzz('success');
    setMsg(collapsed > 0 ? `Row cleared! +${gained}` : newCombo > 1 ? `Combo x${newCombo}! +${gained}` : `+${gained}`);
  };

  const undoClear = () => {
    if (!undoSnap) return;
    setCells(undoSnap.cells.slice());
    setScore(undoSnap.score);
    setCombo(undoSnap.combo);
    setComboUntil(undoSnap.comboUntil);
    setAdds(undoSnap.adds);
    setSel(null);
    setHintPair(null);
    setUndoSnap(null);
    setMsg('Last clear undone.');
  };

  const addNumbers = () => {
    if (adds === 0 || won) return;
    // Snapshot so Undo rolls back the Add itself, not an earlier clear.
    setUndoSnap({ cells: cells.slice(), score, combo, comboUntil, adds });
    const rest = cells.filter((v): v is number => v != null);
    const next: (number | null)[] = [...cells, ...rest];
    while (next.length % MCOLS !== 0) next.push(null);
    // An Add must never be a wasted tap: if the duplicated numbers happen
    // to contain no pair at all, make the first added number match the last
    // surviving one (they are consecutive in reading order).
    if (!mFindPair(next) && rest.length > 0) next[cells.length] = rest[rest.length - 1];
    setCells(next);
    setAdds(adds - 1);
    setSel(null);
    setHintPair(null);
    setMsg('Fresh numbers added below.');
  };

  const useHint = () => {
    if (!pair) { setMsg(adds > 0 ? 'No pairs left — add numbers!' : 'No pairs left.'); return; }
    const deducted = Math.min(30, score);
    setScore((s) => Math.max(0, s - 30));
    // Keep Undo from refunding the hint cost after the pair is known.
    setUndoSnap((snap) => (snap ? { ...snap, score: Math.max(0, snap.score - deducted) } : snap));
    setHintPair(pair);
    setSel(null);
    setMsg('Hint shown (-30).');
    if(hintTimer.current) clearTimeout(hintTimer.current); hintTimer.current=setTimeout(() => setHintPair(null), 2500);
  };

  const cs = Math.floor((W - 12 - (MCOLS - 1) * 3) / MCOLS);
  const comboFrac = Math.max(0, Math.min(1, (comboUntil - now) / 4000));
  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="COMBO" value={`x${mult}`} />
        <Pill label="LEFT" value={alive} />
        <Pill label="BEST" value={best} />
      </Row>
      <View style={{ width: W, height: 8, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: C.line, overflow: 'hidden' }}>
        <View style={{ width: `${comboFrac * 100}%`, height: '100%', borderRadius: 4, backgroundColor: comboFrac > 0.35 ? C.gold : C.red, opacity: comboFrac > 0 ? 1 : 0 }} />
      </View>
      {won ? <Banner text="Board cleared — you win!" tone="teal" />
        : stuck ? <Banner text="No moves left — game over" tone="red" />
        : <Text style={styles.msg}>{msg}</Text>}
      <View style={styles.board}>
        <ScrollView style={{ maxHeight: cs * 8 + 24 }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, width: cs * MCOLS + (MCOLS - 1) * 3 }}>
            {cells.map((v, i) => {
              const isSel = sel === i;
              const isTarget = targets.has(i);
              const isHint = hintPair != null && (hintPair[0] === i || hintPair[1] === i);
              return (
                <Pressable key={`${popTick}-${i}`} onPress={() => tap(i)} disabled={v == null}>
                  <Pop tick={popTick}>
                    <View style={{
                      width: cs, height: cs, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: v == null ? 'rgba(0,0,0,0.18)' : isSel ? C.gold : isHint ? C.purple : ['#125A63','#14586E','#0E6B5C','#5C5AA8','#7A4A8C','#8C4A5A','#8C6A1E','#1E7A8C','#3A6B35'][v-1],
                      borderWidth: isSel || isTarget || isHint ? 2.5 : 1,
                      borderColor: isSel ? C.gold2 : isTarget ? C.tealBright : isHint ? C.pink : C.line,
                      opacity: v == null ? 0.35 : 1,
                    }}>
                      {v != null && (
                        <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.52), color: isSel ? C.ink : C.cream }}>{v}</Text>
                      )}
                    </View>
                  </Pop>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
      {!pair && !won && adds > 0 && <Text style={styles.hint}>No pairs on the board — add numbers to keep going.</Text>}
      <Row>
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => reset('easy')} />
        <Btn label="Normal" small gold={difficulty === 'normal'} onPress={() => reset('normal')} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => reset('hard')} />
      </Row>
      <Row>
        <Btn label="Hint (-30)" small onPress={useHint} disabled={won || stuck} />
        <Btn label={`Add (${adds})`} small onPress={addNumbers} disabled={adds === 0 || won} />
        <Btn label="Undo" small onPress={undoClear} disabled={!undoSnap} />
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Text style={styles.hint}>Equal numbers or pairs adding to 10 clear. Chain clears fast to grow the combo. Difficulty starts a new board (Easy: fewer rows, more Adds; Hard: more rows, fewer Adds).</Text>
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
  const [enemyShips, setEnemyShips] = useState<number[][]>(placeFleet);
  const [myShips, setMyShips] = useState<number[][]>(placeFleet);
  const [myShots, setMyShots] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  const [aiShots, setAiShots] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  // Water auto-revealed around a sunk ship: known, but NOT a shot fired,
  // so it must not inflate SHOTS / dilute ACCURACY.
  const [myRevealed, setMyRevealed] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  const [aiRevealed, setAiRevealed] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  const [difficulty, setDifficulty] = useState<WDifficulty>('normal');
  const [hintsLeft, setHintsLeft] = useState(3);
  const [hintCell, setHintCell] = useState<number | null>(null);
  const [aiTurn, setAiTurn] = useState(false);
  const [aim, setAim] = useState<number | null>(null);
  const [msg, setMsg] = useState('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');

  const started = myShots.some(Boolean);
  const won = fleetSunk(enemyShips, myShots);
  const lost = fleetSunk(myShips, aiShots);
  const over = won || lost;
  const shotsFired = myShots.filter(Boolean).length;
  const hits = myShots.filter((s, i) => s && shipAt(enemyShips, i) >= 0).length;
  const accuracy = shotsFired === 0 ? '—' : `${Math.round((hits / shotsFired) * 100)}%`;

  const reset = () => {
    setEnemyShips(placeFleet()); setMyShips(placeFleet());
    setMyShots(Array(WS * WS).fill(false)); setAiShots(Array(WS * WS).fill(false));
    setMyRevealed(Array(WS * WS).fill(false)); setAiRevealed(Array(WS * WS).fill(false));
    setHintsLeft(3); setHintCell(null);
    setAiTurn(false); setAim(null); setMsg('Tap a square to aim, tap it again to fire. Shuffle your fleet first if you like.');
  };

  const coord = (i: number) => `${'ABCDEFGH'[i % WS]}${Math.floor(i / WS) + 1}`;
  const tapCell = (i: number) => {
    if (over || aiTurn || myShots[i] || myRevealed[i]) return;
    if (aim !== i) {
      setAim(i);
      buzz('light');
      setMsg(`Aiming at ${coord(i)} — tap ${coord(i)} again to fire.`);
      return;
    }
    setAim(null);
    fire(i);
  };

  const useHint = () => {
    if (over || aiTurn || hintsLeft === 0) return;
    const t = densityTarget(enemyShips, myShots, myRevealed);
    if (t == null) { setMsg('No hint available.'); return; }
    setHintsLeft(hintsLeft - 1);
    setHintCell(t);
    setAim(null);
    setMsg(`Hint: ${coord(t)} is the most likely ship square. Tap it twice to fire.`);
  };

  const fire = (i: number) => {
    if (over || aiTurn || myShots[i] || myRevealed[i]) return;
    setHintCell(null);
    const next = myShots.slice();
    next[i] = true;
    const si0 = shipAt(enemyShips, i);
    if (si0 >= 0 && shipSunk(enemyShips[si0], next)) {
      const rev = myRevealed.slice();
      halo(enemyShips[si0]).forEach((x) => { if (!next[x]) rev[x] = true; });
      setMyRevealed(rev);
    }
    setMyShots(next);
    const si = si0;
    if (si >= 0) {
      buzz('success');
      if (fleetSunk(enemyShips, next)) setMsg('Enemy fleet destroyed!');
      else setMsg(shipSunk(enemyShips[si], next) ? `${coord(i)} — ship sunk! Aim again.` : `${coord(i)} — hit! Aim again.`);
    } else {
      buzz('light');
      setMsg(`${coord(i)} — miss. Enemy is aiming...`);
      setAiTurn(true);
    }
  };

  useEffect(() => {
    if (!aiTurn || over) return;
    const t = setTimeout(() => {
      const target = aiChooseTarget(myShips, aiShots, aiRevealed, difficulty);
      const next = aiShots.slice();
      next[target] = true;
      const si0 = shipAt(myShips, target);
      if (si0 >= 0 && shipSunk(myShips[si0], next)) {
        const rev = aiRevealed.slice();
        halo(myShips[si0]).forEach((x) => { if (!next[x]) rev[x] = true; });
        setAiRevealed(rev);
      }
      setAiShots(next);
      const si = si0;
      if (si >= 0) {
        buzz('error');
        if (fleetSunk(myShips, next)) { setAiTurn(false); setMsg('Your fleet is gone.'); }
        else setMsg(shipSunk(myShips[si], next) ? 'Enemy sank one of your ships! It fires again...' : 'Enemy hit your ship! It fires again...');
      } else {
        setAiTurn(false);
        setMsg('Enemy missed. Your shot, captain.');
      }
    }, 480);
    return () => clearTimeout(t);
  }, [aiTurn, aiShots, aiRevealed, myShips, over, difficulty]);

  const cs = Math.floor((W - 12 - (WS - 1) * 3) / WS);
  const mini = 15;
  const fleetChips = (ships: number[][], shots: boolean[], label: string) => (
    <View style={{ gap: 4 }}>
      <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
        {ships.map((s, i) => {
          const sunk = shipSunk(s, shots);
          const dmg = s.filter((x) => shots[x]).length;
          return (
            <View key={i} style={{
              borderRadius: 9, paddingVertical: 3, paddingHorizontal: 8, borderWidth: 1.5,
              borderColor: sunk ? C.red : C.line,
              backgroundColor: sunk ? 'rgba(242,96,76,0.25)' : 'rgba(0,0,0,0.28)',
              opacity: sunk ? 0.75 : 1,
            }}>
              <Text style={{ fontFamily: FONT, fontSize: 12, color: sunk ? C.red : C.cream }}>
                {sunk ? `${s.length} SUNK` : `${s.length}${dmg > 0 ? ` (${dmg} hit)` : ''}`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SHOTS" value={shotsFired} />
        <Pill label="HITS" value={hits} />
        <Pill label="ACCURACY" value={accuracy} />
        <Pill label="TURN" value={over ? '—' : aiTurn ? 'Enemy' : 'You'} />
      </Row>
      {won ? <Banner text="Victory! Enemy fleet sunk" tone="teal" />
        : lost ? <Banner text="Defeat — your fleet is sunk" tone="red" />
        : <Text style={styles.msg}>{msg}</Text>}
      <View style={styles.board}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, width: cs * WS + (WS - 1) * 3 }}>
          {myShots.map((shot, i) => {
            const known = shot || myRevealed[i];
            const si = shipAt(enemyShips, i);
            const isHit = shot && si >= 0;
            const isSunk = isHit && shipSunk(enemyShips[si], myShots);
            const isAim = aim === i;
            const isHint = hintCell === i && !known;
            const inAimLine = aim != null && !known && (Math.floor(i / WS) === Math.floor(aim / WS) || i % WS === aim % WS);
            return (
              <Pressable key={i} onPress={() => tapCell(i)} disabled={known || aiTurn || over}>
                <Pop tick={shot ? 1 : isAim ? 2 : 0}>
                  <View style={{
                    width: cs, height: cs, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: isSunk ? C.red : isHit ? '#C93B2A' : known ? 'rgba(0,0,0,0.35)' : isAim ? 'rgba(245,197,66,0.45)' : isHint ? 'rgba(168,85,247,0.45)' : inAimLine ? 'rgba(45,212,191,0.28)' : C.panel2,
                    borderWidth: isAim || isSunk || isHint ? 2.5 : inAimLine ? 1.5 : 1,
                    borderColor: isAim ? C.gold : isSunk ? C.gold2 : isHint ? C.pink : inAimLine ? C.tealBright : C.line,
                  }}>
                    {isHit && <Text style={{ fontFamily: FONT2, fontSize: 20, color: C.cream }}>X</Text>}
                    {known && !isHit && <View style={{ width: shot ? 8 : 5, height: shot ? 8 : 5, borderRadius: 4, backgroundColor: C.muted, opacity: shot ? 1 : 0.55 }} />}
                    {isAim && !known && <Text style={{ fontFamily: FONT2, fontSize: 22, color: C.gold2 }}>+</Text>}
                    {isHint && !isAim && <Text style={{ fontFamily: FONT2, fontSize: 20, color: C.cream }}>?</Text>}
                  </View>
                </Pop>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', width: W }}>
        <View>
          <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>YOUR FLEET</Text>
          <View style={[styles.board, { padding: 4, borderRadius: 12 }]}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: mini * WS + (WS - 1) * 2 }}>
              {aiShots.map((shot, i) => {
                const known = shot || aiRevealed[i];
                const si = shipAt(myShips, i);
                const isShip = si >= 0;
                return (
                  <View key={i} style={{
                    width: mini, height: mini, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: shot && isShip ? C.red : isShip ? C.teal : known ? 'rgba(0,0,0,0.4)' : C.panel2,
                  }}>
                    {known && !isShip && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.muted, opacity: shot ? 1 : 0.5 }} />}
                  </View>
                );
              })}
            </View>
          </View>
        </View>
        <View style={{ flex: 1, gap: 10 }}>
          {fleetChips(enemyShips, myShots, 'ENEMY SHIPS')}
          {fleetChips(myShips, aiShots, 'YOUR SHIPS')}
        </View>
      </View>
      <Row>
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => setDifficulty('easy')} />
        <Btn label="Normal" small gold={difficulty === 'normal'} onPress={() => setDifficulty('normal')} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => setDifficulty('hard')} />
        <Btn label={`Hint (${hintsLeft})`} small onPress={useHint} disabled={hintsLeft === 0 || over || aiTurn} />
      </Row>
      <Row>
        {!started && <Btn label="Shuffle Fleet" small onPress={() => { setMyShips(placeFleet()); setMsg('Fleet repositioned. Fire when ready.'); }} />}
        <Btn label="New Game" small gold onPress={reset} />
      </Row>
      <Text style={styles.hint}>Tap to aim (row and column light up), tap again to fire. A hit earns another shot. Ships never touch — water around a sunk ship is revealed for free. Difficulty applies to the enemy's next shot.</Text>
    </View>
  );
}

/* ================================================================
   Wood Blocks — place polyominoes, clear full rows and columns.
   ================================================================ */
const BS = 8;

type Shape = { cells: [number, number][]; color: string };
const WOOD = ['#D97706', '#B45309', '#F59E0B', '#92400E', '#C2701E', '#A16207', '#E08A2E', '#8A5A2B'];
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
  const [grid, setGrid] = useState<(string | null)[]>(() => Array(BS * BS).fill(null));
  const [tray, setTray] = useState<(Shape | null)[]>(randomTray);
  const [sel, setSel] = useState<number | null>(null);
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
    if (score > best) setBest(score);
    if (score > 0) saveBest('blocks', score);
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

  const reset = () => {
    setGrid(Array(BS * BS).fill(null)); setTray(randomTray(difficulty));
    setSel(null); setPreview(null); setPreviewTap(null); setUndoSnap(null);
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
    if (nextTray.every((s) => s == null)) nextTray = randomTray(difficulty);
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

  const cs = Math.floor((W - 12 - (BS - 1) * 3) / BS);
  const trayCell = 18;
  return (
    <View style={styles.wrap}>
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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, width: cs * BS + (BS - 1) * 3 }}>
            {grid.map((v, i) => {
              const g = ghost.get(i);
              const filled = v != null;
              return (
                <Pressable key={i} onPress={() => tapCell(i)}>
                  <Pop tick={lastPlaced.has(i) && filled ? score : 0}>
                    <View style={{
                      width: cs, height: cs, borderRadius: 8,
                      backgroundColor: g !== undefined
                        ? g ? 'rgba(62,207,110,0.55)' : 'rgba(242,96,76,0.75)'
                        : filled ? v : 'rgba(0,0,0,0.25)',
                      borderWidth: filled || g !== undefined ? 2 : 1,
                      borderColor: g !== undefined ? (g ? C.green : C.red) : filled ? 'rgba(255,247,224,0.45)' : C.line,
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
                  width: 104, height: 84, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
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
                </View>
              </Pop>
            </Pressable>
          );
        })}
      </View>
      <Row>
        <Btn label="Rotate" small onPress={rotateSelected} disabled={sel == null || over} />
        <Btn label="Hint" small onPress={useHint} disabled={over} />
        <Btn label="Undo" small onPress={undoPlace} disabled={!undoSnap} />
        <Btn label="Place Piece" small gold onPress={place} disabled={!preview || sel == null || over} />
        <Btn label="New Game" small onPress={reset} />
      </Row>
      <Row>
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { setDifficulty('easy'); setMsg('Easy: smaller pieces from the next tray.'); }} />
        <Btn label="Normal" small gold={difficulty === 'normal'} onPress={() => { setDifficulty('normal'); setMsg('Normal pieces from the next tray.'); }} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { setDifficulty('hard'); setMsg('Hard: bigger pieces from the next tray.'); }} />
      </Row>
      <Text style={styles.hint}>Select a piece, tap the board to preview, tap the same square again (or Place Piece) to drop it. Rotate to fit. Clear lines on back-to-back placements to build a streak multiplier (up to x5).</Text>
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
  const [board, setBoard] = useState<(Piece | null)[]>(cInitial);
  const [turn, setTurn] = useState<Side>('red');
  const [sel, setSel] = useState<number | null>(null);
  const [locked, setLocked] = useState(false); // mid multi-jump
  const [winner, setWinner] = useState<Side | 'draw' | null>(null);
  const [quietKings, setQuietKings] = useState(0); // half-moves with no capture and no man moving
  const [hintMove, setHintMove] = useState<CMove | null>(null);
  const [msg, setMsg] = useState('You are red. Tap a piece to move.');
  const [lastMove, setLastMove] = useState<{ from: number; to: number } | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('hard');
  // Snapshot taken before the player's most recent move, for Undo.
  const [undoSnap, setUndoSnap] = useState<{ board: (Piece | null)[]; turn: Side; lastMove: { from: number; to: number } | null; quietKings: number } | null>(null);
  const gameId = useRef(0);

  const legal = useMemo(() => (winner ? [] : cLegalMoves(board, turn)), [board, turn, winner]);
  const mustCapture = legal.some((m) => m.capture !== undefined);
  const selMoves = sel != null ? legal.filter((m) => m.from === sel) : [];
  const redCount = board.filter((p) => p?.side === 'red').length;
  const tealCount = board.filter((p) => p?.side === 'teal').length;

  // Win/lose detection whenever the turn changes hands.
  useEffect(() => {
    if (winner) return;
    if (cLegalMoves(board, turn).length === 0) {
      setWinner(other(turn));
      setMsg(turn === 'red' ? 'No moves left for red.' : 'Teal has no moves left.');
    }
  }, [board, turn, winner]);

  const reset = () => {
    gameId.current += 1;
    setBoard(cInitial()); setTurn('red'); setSel(null); setLocked(false);
    setWinner(null); setLastMove(null); setUndoSnap(null);
    setQuietKings(0); setHintMove(null);
    setMsg('You are red. Tap a piece to move.');
  };

  const undoMove = () => {
    if (!undoSnap) return;
    gameId.current += 1; // cancels any pending / animating AI move
    setBoard(undoSnap.board.map((p) => (p ? { ...p } : null)));
    setTurn(undoSnap.turn);
    setLastMove(undoSnap.lastMove);
    setSel(null);
    setLocked(false);
    setWinner(null);
    setQuietKings(undoSnap.quietKings);
    setHintMove(null);
    setUndoSnap(null);
    setMsg('Move undone. Your move.');
  };

  const endTurn = (next: (Piece | null)[]) => {
    setBoard(next);
    setSel(null);
    setLocked(false);
    setTurn('teal');
    setMsg('Teal is thinking...');
  };

  const tap = (i: number) => {
    if (winner || turn !== 'red') return;
    const dest = selMoves.find((m) => m.to === i);
    if (sel != null && dest) {
      // Snapshot once, at the start of the player's move (not mid multi-jump).
      if (!locked) {
        setUndoSnap({
          board: board.map((p) => (p ? { ...p } : null)),
          turn,
          lastMove,
          quietKings,
        });
      }
      const { board: next, kinged } = cApply(board, dest);
      setLastMove({ from: dest.from, to: dest.to });
      if (dest.capture !== undefined && !kinged) {
        const more = cMovesFrom(next, dest.to, true);
        if (more.length > 0) {
          setBoard(next);
          setSel(dest.to);
          setLocked(true);
          buzz('success');
          setMsg('Jump again!');
          return;
        }
      }
      buzz(dest.capture !== undefined ? 'success' : 'light');
      setHintMove(null);
      const progress = dest.capture !== undefined || !(board[dest.from]?.king);
      const quiet = progress ? 0 : quietKings + 1;
      setQuietKings(quiet);
      endTurn(next);
      if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
      else if (kinged) setMsg('Kinged! Teal is thinking...');
      return;
    }
    if (locked) { buzz('error'); setMsg('You must keep jumping with that piece.'); return; }
    const p = board[i];
    if (p && p.side === 'red') {
      if (legal.some((m) => m.from === i)) setSel(sel === i ? null : i);
      else {
        buzz('error');
        setMsg(mustCapture ? 'A capture is available — you must take it.' : 'That piece cannot move.');
      }
    }
  };

  const useHint = () => {
    if (winner || turn !== 'red' || locked) return;
    const seq = cBestSequence(board, 'red', 3, 0);
    if (!seq) return;
    setSel(seq[0].from);
    setHintMove(seq[0]);
    setMsg(seq[0].capture !== undefined
      ? (seq.length > 1 ? `Hint: jump, then keep jumping (${seq.length} captures).` : 'Hint: take the highlighted jump.')
      : 'Hint: move the highlighted piece to the ringed square.');
  };

  // AI turn: play the chosen sequence step by step.
  useEffect(() => {
    if (turn !== 'teal' || winner) return;
    const id = gameId.current;
    const t = setTimeout(() => {
      const seq = cAiChoose(board, difficulty);
      if (!seq) return; // win/lose effect handles it
      let b = board;
      seq.forEach((m, step) => {
        setTimeout(() => {
          if (gameId.current !== id) return;
          const res = cApply(b, m);
          b = res.board;
          setBoard(b);
          setLastMove({ from: m.from, to: m.to });
          buzz(m.capture !== undefined ? 'error' : 'light');
          if (step === seq.length - 1) {
            setTurn('red');
            const progress = seq.some((x) => x.capture !== undefined) || !(board[seq[0].from]?.king);
            const quiet = progress ? 0 : quietKings + 1;
            setQuietKings(quiet);
            if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
            else setMsg(
              seq.some((x) => x.capture !== undefined)
                ? 'Teal captured. Your move.'
                : 'Your move.',
            );
          }
        }, step * 420);
      });
    }, 650);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, winner, difficulty]);

  const cs = Math.floor(W / 8);
  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="YOU TOOK" value={12 - tealCount} />
        <Pill label="AI TOOK" value={12 - redCount} />
        <Pill label="TURN" value={winner ? '—' : turn === 'red' ? 'You' : 'Teal'} />
      </Row>
      {winner === 'red' ? <Banner text="You win the board!" tone="teal" />
        : winner === 'teal' ? <Banner text="Teal wins this time" tone="red" />
        : winner === 'draw' ? <Banner text="Draw" tone="gold" />
        : <Text style={styles.msg}>{mustCapture && turn === 'red' && !locked ? 'Capture available — you must jump!' : msg}</Text>}
      <View style={[styles.board, { padding: 4 }]}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: cs * 8 }}>
          {board.map((p, i) => {
            const dark = (rowOf(i) + colOf(i)) % 2 === 1;
            const isSel = sel === i;
            const isDest = selMoves.some((m) => m.to === i);
            const isCaptureDest = selMoves.some((m) => m.to === i && m.capture !== undefined);
            const canMove = turn === 'red' && !winner && p?.side === 'red' && legal.some((m) => m.from === i);
            const inLast = lastMove != null && (lastMove.from === i || lastMove.to === i);
            const isHintDest = hintMove != null && hintMove.to === i;
            const isHintFrom = hintMove != null && hintMove.from === i;
            return (
              <Pressable key={i} onPress={() => tap(i)}>
                <View style={{
                  width: cs, height: cs, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isHintDest ? 'rgba(168,85,247,0.5)' : isDest ? 'rgba(45,212,191,0.45)' : dark ? '#0B3B42' : '#E8D9B0',
                  borderWidth: isHintDest || isHintFrom ? 3 : inLast ? 2 : 0,
                  borderColor: isHintDest || isHintFrom ? C.pink : 'rgba(245,197,66,0.7)',
                }}>
                  {isDest && !p && (
                    <View style={{
                      width: isCaptureDest ? 18 : 13, height: isCaptureDest ? 18 : 13, borderRadius: 9,
                      backgroundColor: isCaptureDest ? C.gold : C.tealBright,
                      borderWidth: 2, borderColor: C.cream,
                    }} />
                  )}
                  {p && (
                    <Pop tick={isSel ? 1 : 0}>
                      <View style={{
                        width: cs * 0.78, height: cs * 0.78, borderRadius: cs * 0.39,
                        alignItems: 'center', justifyContent: 'center',
                        backgroundColor: p.side === 'red' ? C.red : C.teal,
                        borderWidth: isSel ? 3.5 : canMove && mustCapture ? 3 : 2,
                        borderColor: isSel ? C.gold2 : canMove && mustCapture ? C.gold : 'rgba(255,247,224,0.75)',
                        ...shadow,
                      }}>
                        <View style={{
                          width: cs * 0.52, height: cs * 0.52, borderRadius: cs * 0.26,
                          alignItems: 'center', justifyContent: 'center',
                          borderWidth: 2, borderColor: 'rgba(0,0,0,0.28)',
                          backgroundColor: 'rgba(255,255,255,0.14)',
                        }}>
                          {p.king && <Text style={{ fontFamily: FONT2, fontSize: 18, color: C.gold2 }}>♛</Text>}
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
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { setDifficulty('easy'); if (turn === 'red' && !winner) setMsg('Easy mode — Teal plays loosely.'); }} />
        <Btn label="Medium" small gold={difficulty === 'medium'} onPress={() => { setDifficulty('medium'); if (turn === 'red' && !winner) setMsg('Medium mode — Teal looks a few moves ahead.'); }} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { setDifficulty('hard'); if (turn === 'red' && !winner) setMsg('Hard mode — Teal thinks deeper.'); }} />
        <Btn label="Hint" small onPress={useHint} disabled={!!winner || turn !== 'red' || locked} />
        <Btn label="Undo" small onPress={undoMove} disabled={!undoSnap} />
        <Btn label="New Game" small gold onPress={reset} />
      </Row>
      <Text style={styles.hint}>Captures are mandatory and chain into multi-jumps. Reach the far row to be kinged.</Text>
    </View>
  );
}
