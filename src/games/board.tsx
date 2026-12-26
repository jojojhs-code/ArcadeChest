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

function mNewBoard(): (number | null)[] {
  for (;;) {
    const cells: (number | null)[] = Array.from({ length: MCOLS * 5 }, () => 1 + rnd(9));
    if (mFindPair(cells)) return cells;
  }
}

export function MatchingNumbersGame() {
  const [cells, setCells] = useState<(number | null)[]>(mNewBoard);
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

  useEffect(() => { loadBest('matching').then(setBest); }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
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

  const reset = () => { if(hintTimer.current) clearTimeout(hintTimer.current);
    setCells(mNewBoard()); setSel(null); setScore(0); setCombo(1); setComboUntil(0);
    setAdds(5); setHintPair(null); setMsg('Tap two matching neighbours to clear them.');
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

  const addNumbers = () => {
    if (adds === 0 || won) return;
    const rest = cells.filter((v): v is number => v != null);
    const next: (number | null)[] = [...cells, ...rest];
    while (next.length % MCOLS !== 0) next.push(null);
    setCells(next);
    setAdds(adds - 1);
    setSel(null);
    setHintPair(null);
    setMsg('Fresh numbers added below.');
  };

  const useHint = () => {
    if (!pair) { setMsg(adds > 0 ? 'No pairs left — add numbers!' : 'No pairs left.'); return; }
    setScore((s) => Math.max(0, s - 30));
    setHintPair(pair);
    setSel(null);
    setMsg('Hint shown (-30).');
    if(hintTimer.current) clearTimeout(hintTimer.current); hintTimer.current=setTimeout(() => setHintPair(null), 2500);
  };

  const cs = Math.floor((W - 12 - (MCOLS - 1) * 3) / MCOLS);
  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="COMBO" value={`x${mult}`} />
        <Pill label="LEFT" value={alive} />
        <Pill label="BEST" value={best} />
      </Row>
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
        <Btn label="Hint (-30)" small onPress={useHint} disabled={won || stuck} />
        <Btn label={`Add Numbers (${adds})`} small onPress={addNumbers} disabled={adds === 0 || won} />
        <Btn label="New Game" small gold onPress={reset} />
      </Row>
      <Text style={styles.hint}>Equal numbers or pairs adding to 10 clear. Chain clears fast to grow the combo.</Text>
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

function aiChooseTarget(myShips: number[][], aiShots: boolean[]): number {
  const free = (i: number) => i >= 0 && i < WS * WS && !aiShots[i];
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
      ends.push(rows[0] * WS + Math.min(...cols) - 1, rows[0] * WS + Math.max(...cols) + 1);
    } else if (unsunkHits.length >= 2 && cols.every((c) => c === cols[0])) {
      ends.push((Math.min(...rows) - 1) * WS + cols[0], (Math.max(...rows) + 1) * WS + cols[0]);
    }
    const validEnds = ends.filter((i) => free(i) && (Math.floor(i / WS) === rows[0] || i % WS === cols[0]));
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
  const pool = parity.length > 0 ? parity : rest;
  return pool[rnd(pool.length)];
}

export function WarshipGame() {
  const [enemyShips, setEnemyShips] = useState<number[][]>(placeFleet);
  const [myShips, setMyShips] = useState<number[][]>(placeFleet);
  const [myShots, setMyShots] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  const [aiShots, setAiShots] = useState<boolean[]>(() => Array(WS * WS).fill(false));
  const [aiTurn, setAiTurn] = useState(false);
  const [msg, setMsg] = useState('Tap the enemy waters to fire. Shuffle your fleet first if you like.');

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
    setAiTurn(false); setMsg('Tap the enemy waters to fire. Shuffle your fleet first if you like.');
  };

  const fire = (i: number) => {
    if (over || aiTurn || myShots[i]) return;
    const next = myShots.slice();
    next[i] = true;
    const si0 = shipAt(enemyShips, i);
    if(si0>=0 && shipSunk(enemyShips[si0],next)) halo(enemyShips[si0]).forEach(x=>next[x]=true);
    setMyShots(next);
    const si = si0;
    if (si >= 0) {
      buzz('success');
      if (fleetSunk(enemyShips, next)) setMsg('Enemy fleet destroyed!');
      else setMsg(shipSunk(enemyShips[si], next) ? 'Ship sunk! Fire again.' : 'Hit! Fire again.');
    } else {
      buzz('light');
      setMsg('Miss. Enemy is aiming...');
      setAiTurn(true);
    }
  };

  useEffect(() => {
    if (!aiTurn || over) return;
    const t = setTimeout(() => {
      const target = aiChooseTarget(myShips, aiShots);
      const next = aiShots.slice();
      next[target] = true;
      const si0 = shipAt(myShips, target);
      if(si0>=0 && shipSunk(myShips[si0],next)) halo(myShips[si0]).forEach(x=>next[x]=true);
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
  }, [aiTurn, aiShots, myShips, over]);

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
            const si = shipAt(enemyShips, i);
            const isHit = shot && si >= 0;
            const isSunk = isHit && shipSunk(enemyShips[si], myShots);
            return (
              <Pressable key={i} onPress={() => fire(i)} disabled={shot || aiTurn || over}>
                <Pop tick={shot ? 1 : 0}>
                  <View style={{
                    width: cs, height: cs, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: isSunk ? C.red : isHit ? '#C93B2A' : shot ? 'rgba(0,0,0,0.35)' : C.panel2,
                    borderWidth: isSunk ? 2 : 1, borderColor: isSunk ? C.gold2 : C.line,
                  }}>
                    {isHit && <Text style={{ fontFamily: FONT2, fontSize: 20, color: C.cream }}>X</Text>}
                    {shot && !isHit && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.muted }} />}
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
                const si = shipAt(myShips, i);
                const isShip = si >= 0;
                return (
                  <View key={i} style={{
                    width: mini, height: mini, borderRadius: 4, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: shot && isShip ? C.red : isShip ? C.teal : shot ? 'rgba(0,0,0,0.4)' : C.panel2,
                  }}>
                    {shot && !isShip && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.muted }} />}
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
        {!started && <Btn label="Shuffle Fleet" small onPress={() => { setMyShips(placeFleet()); setMsg('Fleet repositioned. Fire when ready.'); }} />}
        <Btn label="New Game" small gold onPress={reset} />
      </Row>
      <Text style={styles.hint}>A hit earns another shot. Ships never touch, not even at corners.</Text>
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

const randomTray = (): (Shape | null)[] => [SHAPES[rnd(SHAPES.length)], SHAPES[rnd(SHAPES.length)], SHAPES[rnd(SHAPES.length)]];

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

export function WoodBlocksGame() {
  const [grid, setGrid] = useState<(string | null)[]>(() => Array(BS * BS).fill(null));
  const [tray, setTray] = useState<(Shape | null)[]>(randomTray);
  const [sel, setSel] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ r: number; c: number } | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [lines, setLines] = useState(0);
  const [msg, setMsg] = useState('Pick a piece, tap the board to preview, tap again to place.');
  const [lastPlaced, setLastPlaced] = useState<Set<number>>(new Set());
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => { loadBest('blocks').then(setBest); }, []);
  useEffect(() => {
    if (score > best) setBest(score);
    if (score > 0) saveBest('blocks', score);
  }, [score, best]);

  const over = tray.every((s) => s == null || !fitsAnywhere(grid, s));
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
    setGrid(Array(BS * BS).fill(null)); setTray(randomTray());
    setSel(null); setPreview(null); setScore(0); setLines(0);
    setLastPlaced(new Set());
    setMsg('Pick a piece, tap the board to preview, tap again to place.');
  };

  const place = () => {
    if (sel == null || !selShape || !preview) return;
    if (!previewValid) { doShake(); setMsg('That piece does not fit there.'); return; }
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
    const gained = selShape.cells.length + cleared * 40 + (cleared > 1 ? (cleared - 1) * 30 : 0);
    setScore((s) => s + gained);
    setLines((l) => l + cleared);
    setGrid(next);
    setLastPlaced(new Set(placedIdx));
    let nextTray = tray.slice();
    nextTray[sel] = null;
    if (nextTray.every((s) => s == null)) nextTray = randomTray();
    setTray(nextTray);
    const nxt=nextTray.findIndex(s=>s!=null && fitsAnywhere(next,s)); setSel(nxt>=0?nxt:null);
    setPreview(null);
    buzz(cleared > 0 ? 'success' : 'light');
    setMsg(cleared > 1 ? `${cleared} lines at once! +${gained}` : cleared === 1 ? `Line cleared! +${gained}` : `Placed. +${gained}`);
  };

  const tapCell = (i: number) => {
    if (over) return;
    if (sel == null || !selShape) { setMsg('Pick a piece from the tray first.'); return; }
    const r = Math.floor(i / BS), c = i % BS;
    // Anchor the shape so the tapped cell sits under its centre-ish cell.
    const maxR = Math.max(...selShape.cells.map(([dr]) => dr));
    const maxC = Math.max(...selShape.cells.map(([, dc]) => dc));
    const anchor = {
      r: Math.max(0, Math.min(BS - 1 - maxR, r - Math.floor(maxR / 2))),
      c: Math.max(0, Math.min(BS - 1 - maxC, c - Math.floor(maxC / 2))),
    };
    if (preview && preview.r === anchor.r && preview.c === anchor.c) place();
    else setPreview(anchor);
  };

  const cs = Math.floor((W - 12 - (BS - 1) * 3) / BS);
  const trayCell = 18;
  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="LINES" value={lines} />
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
          const dead = shape != null && !fitsAnywhere(grid, shape);
          const rows = shape ? Math.max(...shape.cells.map(([dr]) => dr)) + 1 : 0;
          const cols = shape ? Math.max(...shape.cells.map(([, dc]) => dc)) + 1 : 0;
          return (
            <Pressable
              key={ti}
              disabled={shape == null || over}
              onPress={() => { setSel(isSel ? null : ti); setPreview(null); }}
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
        <Btn label="Place Piece" small gold onPress={place} disabled={!preview || sel == null || over} />
        <Btn label="New Game" small onPress={reset} />
      </Row>
      <Text style={styles.hint}>Green preview fits, red does not. Full rows and columns clear together.</Text>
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
function cAiChoose(board: (Piece | null)[]): CMove[] | null {
  const seqs = cSequences(board, 'teal');
  if (seqs.length === 0) return null;
  let bestScore=-Infinity; let best:CMove[][]=[];
  seqs.forEach(seq=>{let b=board; seq.forEach(m=>b=cApply(b,m).board);
    const s=cSearch(b,'red',2,-Infinity,Infinity)+rnd(4);
    if(s>bestScore+0.001){bestScore=s;best=[seq];} else if(Math.abs(s-bestScore)<=0.001)best.push(seq);});
  return shuffle(best)[0];
}

export function CheckersGame() {
  const [board, setBoard] = useState<(Piece | null)[]>(cInitial);
  const [turn, setTurn] = useState<Side>('red');
  const [sel, setSel] = useState<number | null>(null);
  const [locked, setLocked] = useState(false); // mid multi-jump
  const [winner, setWinner] = useState<Side | null>(null);
  const [msg, setMsg] = useState('You are red. Tap a piece to move.');
  const [lastMove, setLastMove] = useState<{ from: number; to: number } | null>(null);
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
    setWinner(null); setLastMove(null);
    setMsg('You are red. Tap a piece to move.');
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
      endTurn(next); if (kinged) setMsg('Kinged! Teal is thinking...');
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

  // AI turn: play the chosen sequence step by step.
  useEffect(() => {
    if (turn !== 'teal' || winner) return;
    const id = gameId.current;
    const t = setTimeout(() => {
      const seq = cAiChoose(board);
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
            setMsg(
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
  }, [turn, winner]);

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
            return (
              <Pressable key={i} onPress={() => tap(i)}>
                <View style={{
                  width: cs, height: cs, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: isDest ? 'rgba(45,212,191,0.45)' : dark ? '#0B3B42' : '#E8D9B0',
                  borderWidth: inLast ? 2 : 0,
                  borderColor: 'rgba(245,197,66,0.7)',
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
        <Btn label="New Game" small gold onPress={reset} />
      </Row>
      <Text style={styles.hint}>Captures are mandatory and chain into multi-jumps. Reach the far row to be kinged.</Text>
    </View>
  );
}
