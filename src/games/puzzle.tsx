import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Btn, Pill, Row, buzz, rnd, saveBest, shuffle } from '../ui';

const BW = Math.min(Dimensions.get('window').width - 32, 380);

/** Spring pop whenever `dep` changes (and on mount). */
function Pop({ children, dep }: { children: React.ReactNode; dep: string | number | boolean }) {
  const s = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    s.setValue(0.6);
    Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 14 }).start();
  }, [dep, s]);
  return <Animated.View style={{ transform: [{ scale: s }], alignItems: 'center', justifyContent: 'center' }}>{children}</Animated.View>;
}

/* ---------------- Sudoku ---------------- */

type SudokuDiff = 'Easy' | 'Medium' | 'Hard';
const SUDOKU_REMOVE: Record<SudokuDiff, number> = { Easy: 32, Medium: 40, Hard: 48 };

function makeSudoku(removeTarget = 40) {
  const bandOrder = () => shuffle([0, 1, 2]).flatMap((b) => shuffle([0, 1, 2]).map((i) => b * 3 + i));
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
  const countSolutions=(b:number[],limit=2):number=>{const i=b.indexOf(0); if(i<0)return 1; let total=0; const r=Math.floor(i/9),c=i%9;
    for(let d=1;d<=9;d++){let ok=true; for(let k=0;k<9;k++){if(b[r*9+k]===d||b[k*9+c]===d||b[(Math.floor(r/3)*3+Math.floor(k/3))*9+Math.floor(c/3)*3+(k%3)]===d){ok=false;break;}}
      if(!ok)continue; b[i]=d; total+=countSolutions(b,limit); b[i]=0; if(total>=limit)return total;} return total;};
  let removed=0;
  for(const i of shuffle(Array.from({length:81},(_,i)=>i))){ if(removed>=removeTarget)break; const keep=board[i]; board[i]=0;
    if(countSolutions([...board])!==1){board[i]=keep;} else {given[i]=false; removed++;} }
  return { solution, board, given };
}

export function SudokuGame() {
  const [diff, setDiff] = useState<SudokuDiff>('Medium');
  const [game, setGame] = useState(() => makeSudoku(SUDOKU_REMOVE.Medium));
  const [board, setBoard] = useState<number[]>(game.board);
  const [notes, setNotes] = useState<number[][]>(() => Array.from({ length: 81 }, () => []));
  const [notesMode, setNotesMode] = useState(false);
  const [hints, setHints] = useState(0);
  const [secs, setSecs] = useState(0);
  const [sel, setSel] = useState(-1);
  const [mistakes, setMistakes] = useState(0);
  const [history, setHistory] = useState<{ board: number[]; notes: number[][]; mistakes: number; hints: number }[]>([]);
  const wonRef = useRef(false);
  const pushHistory = () => setHistory((h) => [...h.slice(-99), { board, notes, mistakes, hints }]);
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setBoard(last.board);
    setNotes(last.notes);
    setMistakes(last.mistakes);
    setHints(last.hints);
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

  useEffect(() => {
    if (won && !wonRef.current) {
      wonRef.current = true;
      buzz('success');
      const base = diff === 'Hard' ? 1600 : diff === 'Medium' ? 1200 : 800;
      saveBest('sudoku', Math.max(100, base - mistakes * 50 - hints * 75 - Math.floor(secs / 10)));
    }
  }, [won, mistakes, diff, hints, secs]);

  useEffect(() => {
    if (won) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [won]);

  const newGame = (d: SudokuDiff = diff) => {
    const g = makeSudoku(SUDOKU_REMOVE[d]);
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
    wonRef.current = false;
  };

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

  const place = (d: number) => {
    if (sel < 0 || game.given[sel] || won) return;
    if (notesMode && d !== 0) {
      if (board[sel] !== 0) return;
      pushHistory();
      setNotes((prev) =>
        prev.map((ns, j) => (j !== sel ? ns : ns.includes(d) ? ns.filter((n) => n !== d) : [...ns, d].sort((a, b) => a - b))),
      );
      buzz('light');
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
    const next = [...board];
    next[sel] = d;
    setBoard(next);
    if (d !== 0) setNotes((prev) => clearPeerNotes(sel, d, prev.map((ns, j) => (j === sel ? [] : ns))));
    if (d !== 0 && d !== game.solution[sel]) {
      setMistakes((m) => m + 1);
      buzz('error');
    } else buzz('light');
  };

  const useHint = () => {
    if (won) return;
    // Reveal the selected cell if it is empty/wrong, else the first empty/wrong cell.
    let i = sel >= 0 && !game.given[sel] && board[sel] !== game.solution[sel] ? sel : -1;
    if (i < 0) i = board.findIndex((v, j) => !game.given[j] && v !== game.solution[j]);
    if (i < 0) return;
    pushHistory();
    const d = game.solution[i];
    const next = [...board];
    next[i] = d;
    setBoard(next);
    setNotes((prev) => clearPeerNotes(i, d, prev.map((ns, j) => (j === i ? [] : ns))));
    setSel(i);
    setHints((h) => h + 1);
    buzz('success');
  };

  const cell = Math.floor((BW - 42) / 9);
  const selVal = sel >= 0 ? board[sel] : 0;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <View style={styles.root}>
      <Row>
        <Pill label="TIME" value={clock} />
        <Pill label="MISTAKES" value={mistakes} />
        <Pill label="LEFT" value={81 - filled} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Medium', 'Hard'] as SudokuDiff[]).map((d) => (
          <Pressable key={d} onPress={() => newGame(d)} style={[styles.chip, diff === d && styles.chipOn]}>
            <Text style={[styles.chipText, diff === d && { color: C.ink }]}>{d === 'Medium' ? 'Med' : d}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setNotesMode((n) => !n)} style={[styles.chip, notesMode && styles.chipOn]}>
          <Text style={[styles.chipText, notesMode && { color: C.ink }]}>✎ Notes</Text>
        </Pressable>
        <Pressable onPress={useHint} style={styles.chip}>
          <Text style={styles.chipText}>Hint·{hints}</Text>
        </Pressable>
        <Pressable onPress={undo} style={[styles.chip, !history.length && { opacity: 0.4 }]}>
          <Text style={styles.chipText}>↩ Undo</Text>
        </Pressable>
      </View>
      {won ? <Banner text="Puzzle complete. Brilliant!" tone="gold" /> : null}
      <View style={[styles.sudokuBoard, { width: cell * 9 + 6, height: cell * 9 + 6 }]}>
        {board.map((v, i) => {
          const r = Math.floor(i / 9);
          const c = i % 9;
          const isSel = i === sel;
          const peer = sel >= 0 && (r === Math.floor(sel / 9) || c === sel % 9 || (Math.floor(r/3)===Math.floor(sel/27)&&Math.floor(c/3)===Math.floor((sel%9)/3)));
          const same = v !== 0 && v === selVal;
          const bad = conflicts.has(i);
          return (
            <Pressable
              key={i}
              onPress={() => setSel(i)}
              style={{
                width: cell,
                height: cell,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: bad ? 'rgba(242,96,76,0.55)' : isSel ? C.gold : same ? 'rgba(45,212,191,0.45)' : peer ? 'rgba(255,247,224,0.10)' : 'transparent',
                borderRightWidth: c === 8 ? 0 : c % 3 === 2 ? 2.5 : 0.75,
                borderBottomWidth: r === 8 ? 0 : r % 3 === 2 ? 2.5 : 0.75,
                borderColor: (c%3===2||r%3===2)?'rgba(255,217,112,0.85)':C.line,
              }}>
              {v !== 0 ? (
                <Pop dep={`${i}-${v}`}>
                  <Text
                    style={{
                      fontFamily: game.given[i] ? FONT2 : FONT,
                      fontSize: cell * 0.52,
                      color: bad ? '#fff' : isSel ? C.ink : game.given[i] ? C.cream : C.tealBright,
                    }}>
                    {v}
                  </Text>
                </Pop>
              ) : notes[i].length ? (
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
                        color: isSel ? C.ink : notes[i].includes(d) ? C.gold2 : 'transparent',
                      }}>
                      {d}
                    </Text>
                  ))}
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.hint}>
        {notesMode
          ? 'Notes mode: tap numbers to pencil-mark the gold cell'
          : sel < 0
            ? 'Tap a cell, then tap a number'
            : game.given[sel]
              ? 'That cell is a given clue'
              : 'Tap a number to fill the gold cell'}
      </Text>
      <View style={styles.padRow}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
          const count = board.filter((v) => v === d).length;
          return (
            <Pressable key={d} onPress={() => place(d)} style={[styles.padKey, count >= 9 && { opacity: 0.35 }]}>
              <Text style={styles.padKeyText}>{d}</Text>
              <Text style={styles.padKeySub}>{Math.max(0,9 - count)}</Text>
            </Pressable>
          );
        })}
        <Pressable onPress={() => place(0)} style={[styles.padKey, { backgroundColor: C.red }]}>
          <Text style={[styles.padKeyText, { color: '#fff' }]}>X</Text>
          <Text style={[styles.padKeySub, { color: '#fff' }]}>erase</Text>
        </Pressable>
      </View>
      <Btn label="New Game" gold onPress={() => newGame()} />
    </View>
  );
}

/* ---------------- Minesweeper ---------------- */

type MCell = { mine: boolean; rev: boolean; flag: boolean; n: number };
type MineDiff = 'Easy' | 'Medium' | 'Hard';
const MINE_CFG: Record<MineDiff, { rows: number; cols: number; mines: number; base: number }> = {
  Easy: { rows: 9, cols: 9, mines: 10, base: 1000 },
  Medium: { rows: 12, cols: 12, mines: 24, base: 1600 },
  Hard: { rows: 14, cols: 14, mines: 40, base: 2400 },
};
const MINE_COLORS = ['', C.tealBright, C.green, C.red, C.purple, C.gold, C.pink, C.blue, C.cream];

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

export function MinesweeperGame() {
  const [diff, setDiff] = useState<MineDiff>('Easy');
  const cfg = MINE_CFG[diff];
  const total = cfg.rows * cfg.cols;
  const safeTotal = total - cfg.mines;
  const [cells, setCells] = useState<MCell[]>(() =>
    Array.from({ length: 81 }, () => ({ mine: false, rev: false, flag: false, n: 0 })),
  );
  const [started, setStarted] = useState(false);
  const [over, setOver] = useState<'win' | 'lose' | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [secs, setSecs] = useState(0);
  const [hintIdx, setHintIdx] = useState(-1);
  const [hints, setHints] = useState(0);

  useEffect(() => {
    if (!started || over) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [started, over]);

  const flags = cells.filter((c) => c.flag).length;
  const revealed = cells.filter((c) => c.rev && !c.mine).length;

  const newGame = (d: MineDiff = diff) => {
    const c = MINE_CFG[d];
    setDiff(d);
    setCells(Array.from({ length: c.rows * c.cols }, () => ({ mine: false, rev: false, flag: false, n: 0 })));
    setStarted(false);
    setOver(null);
    setFlagMode(false);
    setSecs(0);
    setHintIdx(-1);
    setHints(0);
  };

  const toggleFlag = (i: number) => {
    if (over || cells[i].rev) return;
    if (!cells[i].flag && flags >= cfg.mines) {
      buzz('error');
      return;
    }
    const next = cells.map((c) => ({ ...c }));
    next[i].flag = !next[i].flag;
    setCells(next);
    if (hintIdx === i) setHintIdx(-1);
    buzz('light');
  };

  /** Commit a dug board: handles the loss reveal, the win check and scoring in one update. */
  const commit = (next: MCell[], hitMine: boolean) => {
    if (hitMine) {
      next.forEach((c) => {
        if (c.mine) c.rev = true;
      });
      setCells(next);
      setOver('lose');
      buzz('error');
      return;
    }
    buzz('light');
    if (next.filter((c) => c.rev && !c.mine).length === safeTotal) {
      next.forEach((c) => {
        if (c.mine) c.flag = true;
      });
      setCells(next);
      setOver('win');
      buzz('success');
      saveBest('minesweeper', Math.max(100, cfg.base - secs * 5 - hints * 50));
      return;
    }
    setCells(next);
  };

  const tap = (i: number) => {
    if (over) return;
    setHintIdx(-1);
    // Chord: tapping a satisfied number digs all its unflagged neighbours at once.
    // Done in a single state update — recursing through tap() would read stale cells
    // and each neighbour would overwrite the previous one's reveal.
    if (cells[i].rev && cells[i].n > 0 && !flagMode) {
      const ns = neighbors(i, cfg.rows, cfg.cols);
      if (ns.filter((j) => cells[j].flag).length !== cells[i].n) return;
      const targets = ns.filter((j) => !cells[j].rev && !cells[j].flag);
      if (!targets.length) return;
      const next = cells.map((c) => ({ ...c }));
      if (targets.some((j) => next[j].mine)) return commit(next, true);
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
    if (next[i].mine) return commit(next, true);
    flood(next, i, cfg.rows, cfg.cols);
    commit(next, false);
  };

  const useHint = () => {
    if (over || !started) {
      buzz('error');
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
  };

  const cell = Math.floor((BW - 6) / cfg.cols);
  return (
    <View style={styles.root}>
      <Row>
        <Pill label="MINES LEFT" value={cfg.mines - flags} />
        <Pill label="TIME" value={`${secs}s`} />
        <Pill label="CLEARED" value={`${revealed}/${safeTotal}`} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Medium', 'Hard'] as MineDiff[]).map((d) => (
          <Pressable key={d} onPress={() => newGame(d)} style={[styles.chip, diff === d && styles.chipOn]}>
            <Text style={[styles.chipText, diff === d && { color: C.ink }]}>
              {d === 'Medium' ? 'Med' : d} {MINE_CFG[d].cols}×{MINE_CFG[d].rows}·{MINE_CFG[d].mines}
            </Text>
          </Pressable>
        ))}
      </View>
      {over === 'win' ? <Banner text={`Field cleared in ${secs}s!`} tone="gold" /> : null}
      {over === 'lose' ? <Banner text="Boom! That was a mine." tone="red" /> : null}
      <View style={[styles.mineBoard, { width: cell * cfg.cols + 6, height: cell * cfg.rows + 6 }]}>
        {cells.map((c, i) => (
          <Pressable
            key={i}
            onPress={() => tap(i)}
            onLongPress={() => toggleFlag(i)}
            delayLongPress={250}
            style={{
              width: cell,
              height: cell,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.rev ? (c.mine ? C.red : 'rgba(0,0,0,0.32)') : (Math.floor(i / cfg.cols) + (i % cfg.cols)) % 2 ? C.panel2 : C.panel,
              borderWidth: i === hintIdx ? 3 : 0.75,
              borderColor: i === hintIdx ? C.gold : 'rgba(6,42,48,0.7)',
              borderRadius: 4,
            }}>
            {c.flag && !c.rev ? (
              <Pop dep={`f${i}`}><Text style={{ fontFamily: FONT2, fontSize: cell * 0.55, color: C.gold }}>⚑</Text></Pop>
            ) : c.rev && c.mine ? (
              <Pop dep={`m${i}`}><Text style={{ fontFamily: FONT2, fontSize: cell * 0.6, color: '#fff' }}>✸</Text></Pop>
            ) : c.rev && c.n > 0 ? (
              <Pop dep={`n${i}`}><Text style={{ fontFamily: FONT2, fontSize: cell * 0.55, color: MINE_COLORS[c.n] }}>{c.n}</Text></Pop>
            ) : null}
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>
        {hintIdx >= 0
          ? 'The gold-ringed tile is safe to dig'
          : flagMode
            ? 'Flag mode: tap a tile to plant or lift a flag'
            : 'Tap to dig. Long-press to flag. Tap a satisfied number to chord.'}
      </Text>
      <Row>
        <Btn label={flagMode ? '⚑ Flag: ON' : '⚑ Flag: OFF'} small gold={flagMode} onPress={() => setFlagMode((f) => !f)} />
        <Btn label={`Hint·${hints}`} small onPress={useHint} />
        <Btn label="New Game" small gold onPress={() => newGame()} />
      </Row>
    </View>
  );
}

/* ---------------- Solitaire (Klondike) ---------------- */

type Card = { id: number; suit: number; rank: number; up: boolean };
type Sel = { src: 'waste' | 'tab' | 'found'; col: number; idx: number } | null;
type SolState = { stock: Card[]; waste: Card[]; tab: Card[][]; found: Card[][]; moves: number };

const SUITS = ['♠', '♥', '♦', '♣'];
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

export function SolitaireGame() {
  const [st, setSt] = useState<SolState>(dealSolitaire);
  const [sel, setSel] = useState<Sel>(null);
  const [history, setHistory] = useState<SolState[]>([]);
  const [drawMode, setDrawMode] = useState<1 | 3>(1);
  const [hintMsg, setHintMsg] = useState('');
  // Snapshots share card objects safely: every move replaces cards instead of mutating them.
  const pushHistory = () => setHistory((h) => [...h.slice(-99), cloneSol(st)]);
  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setSt(last);
    setSel(null);
    setHintMsg('');
    wonRef.current = false;
    buzz('light');
  };
  const lastTap = useRef<{ id: number; t: number }>({ id: -1, t: 0 });
  const wonRef = useRef(false);

  const foundCount = st.found.reduce((a, p) => a + p.length, 0);
  const won = foundCount === 52;

  useEffect(() => {
    if (won && !wonRef.current) {
      wonRef.current = true;
      buzz('success');
      saveBest('solitaire', Math.max(100, (drawMode === 3 ? 2600 : 2000) - st.moves * 5));
    }
  }, [won, st.moves, drawMode]);

  const newGame = (mode: 1 | 3 = drawMode) => {
    setDrawMode(mode);
    setSt(dealSolitaire());
    setSel(null);
    setHistory([]);
    setHintMsg('');
    wonRef.current = false;
  };

  const drawStock = () => {
    if (won) return;
    const next = cloneSol(st);
    if (next.stock.length) {
      for (let k = 0; k < drawMode && next.stock.length; k++) {
        const card = next.stock.pop() as Card;
        next.waste.push({ ...card, up: true });
      }
    } else if (next.waste.length) {
      next.stock = next.waste.reverse().map((c) => ({ ...c, up: false }));
      next.waste = [];
    } else return;
    next.moves++;
    pushHistory();
    setSt(next);
    setSel(null);
    setHintMsg('');
    buzz('light');
  };

  const auto = () => {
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
    } else buzz('error');
  };

  /** Tap on a selectable card. Handles double-tap to foundation. */
  const tapCard = (next: NonNullable<Sel>, card: Card) => {
    if (won) return;
    const now = Date.now();
    const isDouble = lastTap.current.id === card.id && now - lastTap.current.t < 380;
    lastTap.current = { id: card.id, t: now };
    if (isDouble) {
      const moved = sendToFoundation(st, next);
      if (moved) {
        pushHistory();
        setSt(moved);
        setSel(null);
        setHintMsg('');
        buzz('success');
        return;
      }
    }
    // If a different card is already selected, tapping a tableau card means "move onto its column".
    if (sel && next.src === 'tab' && !(sel.src === 'tab' && sel.col === next.col)) {
      if (tryMoveToTableau(next.col)) return;
    }
    if (sel && sel.src === next.src && sel.col === next.col && sel.idx === next.idx) setSel(null);
    else {
      setSel(next);
      buzz('light');
    }
  };

  const tryMoveToTableau = (col: number): boolean => {
    if (!sel || won) return false;
    if (sel.src === 'tab' && sel.col === col) return false;
    const cards = selCards(st, sel);
    if (!cards.length || !canTableau(cards[0], st.tab[col])) return false;
    if (!st.tab[col].length && sel.src === 'tab' && sel.idx === 0) return false; // whole King column sideways
    const next = cloneSol(st);
    removeSel(next, sel);
    cards.forEach((c) => next.tab[col].push({ ...c, up: true }));
    next.moves++;
    pushHistory();
    setSt(next);
    setSel(null);
    setHintMsg('');
    buzz('light');
    return true;
  };

  const tapFoundation = (f: number) => {
    if (won) return;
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
        pushHistory();
        setSt(next);
        setSel(null);
        setHintMsg('');
        buzz('success');
        return;
      }
      buzz('error');
      return;
    }
    const pile = st.found[f];
    if (pile.length) tapCard({ src: 'found', col: f, idx: pile.length - 1 }, pile[pile.length - 1]);
  };

  const cardName = (c: Card) => `${RANKS[c.rank]}${SUITS[c.suit]}`;
  const useHint = () => {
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
    } else if (st.stock.length || st.waste.length) {
      setSel(null);
      setHintMsg(st.stock.length ? 'Hint: draw from the stock' : 'Hint: tap the stock slot to recycle the waste');
      buzz('success');
    } else {
      setHintMsg('No moves left — start a New Game');
      buzz('error');
    }
  };

  const gap = 6;
  const cardW = Math.floor((BW - gap * 6) / 7);
  const cardH = Math.round(cardW * 1.38);
  const maxLen = Math.max(1, ...st.tab.map((p) => p.length));
  const offUp = maxLen > 12 ? 13 : maxLen > 9 ? 16 : 20;
  const offDown = 9;
  const colHeight = (pile: Card[]) =>
    pile.length === 0 ? cardH : cardH + pile.slice(0, -1).reduce((a, c) => a + (c.up ? offUp : offDown), 0);
  const tabH = Math.max(cardH, ...st.tab.map(colHeight));

  const isSelected = (src: string, col: number, idx: number) =>
    !!sel && sel.src === src && sel.col === col && idx >= sel.idx;

  const renderCard = (card: Card, selected: boolean, onPress?: () => void) => {
    const red = isRed(card);
    const inner = card.up ? (
      <View style={[styles.cardFace, { width: cardW, height: cardH }, selected && styles.cardSel]}>
        <Text style={[styles.cardRank, { color: red ? C.red : C.ink, fontSize: cardW * 0.34 }]}>{RANKS[card.rank]}</Text>
        <Text style={[styles.cardSuit, { color: red ? C.red : C.ink, fontSize: cardW * 0.42 }]}>{SUITS[card.suit]}</Text>
      </View>
    ) : (
      <View style={[styles.cardBack, { width: cardW, height: cardH }, selected && styles.cardSel]}>
        <Text style={{ color: C.gold2, fontSize: cardW * 0.4, fontFamily: FONT2 }}>◆</Text>
      </View>
    );
    return onPress ? <Pressable onPress={onPress}>{inner}</Pressable> : inner;
  };

  const wasteTop = st.waste[st.waste.length - 1];

  return (
    <View style={styles.root}>
      <Row>
        <Pill label="MOVES" value={st.moves} />
        <Pill label="FOUNDATION" value={`${foundCount}/52`} />
        <Pill label="STOCK" value={st.stock.length} />
      </Row>
      {won ? <Banner text="You win! Every card home." tone="gold" /> : null}

      {/* Top row: stock, waste, spacer, 4 foundations */}
      <View style={{ flexDirection: 'row', gap, width: BW, justifyContent: 'space-between' }}>
        <Pressable onPress={drawStock}>
          {st.stock.length ? (
            renderCard(st.stock[st.stock.length - 1], false)
          ) : (
            <View style={[styles.cardSlot, { width: cardW, height: cardH }]}>
              <Text style={styles.slotText}>↻</Text>
            </View>
          )}
        </Pressable>
        <View style={{ width: cardW, height: cardH }}>
          {wasteTop ? (
            renderCard(wasteTop, isSelected('waste', 0, st.waste.length - 1), () =>
              tapCard({ src: 'waste', col: 0, idx: st.waste.length - 1 }, wasteTop),
            )
          ) : (
            <View style={[styles.cardSlot, { width: cardW, height: cardH }]} />
          )}
        </View>
        <View style={{ width: cardW }} />
        {st.found.map((pile, f) => {
          const top = pile[pile.length - 1];
          return (
            <Pressable key={f} onPress={() => tapFoundation(f)}>
              {top ? (
                renderCard(top, isSelected('found', f, pile.length - 1))
              ) : (
                <View style={[styles.cardSlot, { width: cardW, height: cardH }]}>
                  <Text style={[styles.slotText, { color: f === 1 || f === 2 ? 'rgba(242,96,76,0.7)' : C.muted }]}>{SUITS[f]}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      {/* Tableau */}
      <View style={{ flexDirection: 'row', gap, width: BW, height: tabH }}>
        {st.tab.map((pile, col) => {
          let y = 0;
          const tops = pile.map((c) => {
            const t = y;
            y += c.up ? offUp : offDown;
            return t;
          });
          return (
            <View key={col} style={{ width: cardW, height: tabH }}>
              <Pressable
                onPress={() => {
                  if (!tryMoveToTableau(col) && sel) buzz('error');
                }}
                style={[styles.cardSlot, { width: cardW, height: cardH, position: 'absolute', top: 0, left: 0 }]}>
                <Text style={styles.slotText}>K</Text>
              </Pressable>
              {pile.map((card, idx) => (
                <View key={card.id} style={{ position: 'absolute', top: tops[idx], left: 0 }}>
                  {renderCard(
                    card,
                    isSelected('tab', col, idx),
                    card.up ? () => tapCard({ src: 'tab', col, idx }, card) : undefined,
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </View>

      <Text style={styles.hint}>
        {hintMsg || (sel ? 'Now tap a column or foundation to move there' : 'Tap stock to draw. Tap a card, then its destination. Double-tap sends home.')}
      </Text>
      <View style={styles.chipRow}>
        {([1, 3] as const).map((m) => (
          <Pressable key={m} onPress={() => newGame(m)} style={[styles.chip, drawMode === m && styles.chipOn]}>
            <Text style={[styles.chipText, drawMode === m && { color: C.ink }]}>Draw {m}</Text>
          </Pressable>
        ))}
      </View>
      <Row>
        <Btn label="↩ Undo" small disabled={!history.length} onPress={undo} />
        <Btn label="Hint" small onPress={useHint} />
        <Btn label="AUTO ↑" small onPress={auto} />
        <Btn label="New Game" small gold onPress={() => newGame()} />
      </Row>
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

export function WordGame() {
  const [diff, setDiff] = useState<WordDiff>('Normal');
  const maxTries = WORD_TRIES[diff];
  const [target, setTarget] = useState(() => WORDS[rnd(WORDS.length)]);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [current, setCurrent] = useState('');
  const [message, setMessage] = useState('Green = right spot, gold = wrong spot. Find the hidden word.');
  const [hintText, setHintText] = useState<string | null>(null);
  const shake = useRef(new Animated.Value(0)).current;

  const won = guesses.length > 0 && guesses[guesses.length - 1] === target;
  const lost = !won && guesses.length >= maxTries;
  const over = won || lost;

  const keyStates = useMemo(() => {
    const map: Record<string, LetterState> = {};
    const rank: Record<LetterState, number> = { miss: 1, near: 2, hit: 3 };
    guesses.forEach((g) => {
      const scored = scoreGuess(g, target);
      g.split('').forEach((ch, i) => {
        if (!map[ch] || rank[scored[i]] > rank[map[ch]]) map[ch] = scored[i];
      });
    });
    return map;
  }, [guesses, target]);

  const newGame = (d: WordDiff = diff) => {
    let w = WORDS[rnd(WORDS.length)];
    if (w === target) w = WORDS[(WORDS.indexOf(w) + 1) % WORDS.length];
    setDiff(d);
    setTarget(w);
    setGuesses([]);
    setCurrent('');
    setHintText(null);
    setMessage('Green = right spot, gold = wrong spot. Find the hidden word.');
  };

  const doShake = () => {
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 8, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -8, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 5, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
  };

  const pressKey = (k: string) => {
    if (over) return;
    if (k === 'DEL') return setCurrent((c) => c.slice(0, -1));
    if (k === 'ENTER') {
      if (current.length < 5) {
        setMessage('Type 5 letters first — any letters are accepted.');
        doShake();
        buzz('error');
        return;
      }
      const next = [...guesses, current];
      setGuesses(next);
      setCurrent('');
      if (current === target) {
        setMessage('You found it!');
        buzz('success');
        saveBest('word', Math.max(100, WORD_BASE[diff] - next.length * 80 - (hintText ? 150 : 0)));
      } else if (next.length >= maxTries) {
        setMessage(`Out of tries. The word was ${target}.`);
        buzz('error');
      } else {
        setMessage(`${maxTries - next.length} ${maxTries - next.length === 1 ? 'try' : 'tries'} left.`);
        buzz('light');
      }
      return;
    }
    if (current.length < 5) setCurrent((c) => c + k);
  };

  const tile = Math.min(56, Math.floor((BW - 40) / 5));
  const tileBg = (s?: LetterState) => (s === 'hit' ? C.green : s === 'near' ? C.gold : s === 'miss' ? 'rgba(0,0,0,0.45)' : 'transparent');

  return (
    <View style={styles.root}>
      <Row>
        <Pill label="TRY" value={`${Math.min(guesses.length + (over ? 0 : 1), maxTries)}/${maxTries}`} />
        <Pill label="LETTERS" value={5} />
        <Pill label="HINT" value={hintText ?? '—'} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Normal', 'Hard'] as WordDiff[]).map((d) => (
          <Pressable key={d} onPress={() => newGame(d)} style={[styles.chip, diff === d && styles.chipOn]}>
            <Text style={[styles.chipText, diff === d && { color: C.ink }]}>
              {d}·{WORD_TRIES[d]} tries
            </Text>
          </Pressable>
        ))}
      </View>
      {won ? <Banner text={`Solved in ${guesses.length}! The word was ${target}`} tone="gold" /> : null}
      {lost ? <Banner text={`The word was ${target}`} tone="red" /> : null}

      <View style={{ gap: 6 }}>
        {Array.from({ length: maxTries }, (_, row) => {
          const guess = guesses[row];
          const isCurrent = row === guesses.length && !over;
          const scored = guess ? scoreGuess(guess, target) : null;
          const rowView = (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {Array.from({ length: 5 }, (_, i) => {
                const ch = guess ? guess[i] : isCurrent ? current[i] || '' : '';
                return (
                  <View
                    key={i}
                    style={{
                      width: tile,
                      height: tile,
                      borderRadius: 10,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: scored ? tileBg(scored[i]) : 'rgba(0,0,0,0.25)',
                      borderWidth: 2,
                      borderColor: ch && !scored ? C.gold : C.line,
                    }}>
                    {ch ? (
                      <Pop dep={`${row}-${i}-${ch}-${scored ? scored[i] : 'x'}`}>
                        <Text style={{ fontFamily: FONT2, fontSize: tile * 0.5, color: scored && scored[i] === 'near' ? C.ink : C.cream }}>{ch}</Text>
                      </Pop>
                    ) : null}
                  </View>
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

      <Text style={styles.hint}>{message}</Text>

      <View style={{ gap: 6, width: BW }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 5, justifyContent: 'center' }}>
            {r === 2 ? (
              <Pressable onPress={() => pressKey('ENTER')} style={[styles.key, styles.keyWide, { backgroundColor: C.teal }]}>
                <Text style={[styles.keyText, { fontSize: 12 }]}>ENTER</Text>
              </Pressable>
            ) : null}
            {rowStr.split('').map((k) => {
              const s = keyStates[k];
              return (
                <Pressable
                  key={k}
                  onPress={() => pressKey(k)}
                  style={[styles.key, { backgroundColor: s ? tileBg(s) : C.panel2 }, s === 'miss' && { opacity: 0.55 }]}>
                  <Text style={[styles.keyText, s === 'near' && { color: C.ink }]}>{k}</Text>
                </Pressable>
              );
            })}
            {r === 2 ? (
              <Pressable onPress={() => pressKey('DEL')} style={[styles.key, styles.keyWide, { backgroundColor: C.red }]}>
                <Text style={[styles.keyText, { fontSize: 13 }]}>DEL</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      <Row>
        <Btn
          label="Hint"
          small
          disabled={!!hintText || over}
          onPress={() => {
            const pinned = new Set<number>();
            guesses.forEach((g) => scoreGuess(g, target).forEach((st, i) => st === 'hit' && pinned.add(i)));
            const open = [0, 1, 2, 3, 4].filter((i) => !pinned.has(i));
            const i = open[rnd(open.length)];
            setHintText(`${i + 1}=${target[i]}`);
            setMessage(
              `Hint: letter ${i + 1} is ${target[i]}. The word has ${new Set(target.split('')).size} different letters.`,
            );
            buzz('success');
          }}
        />
        <Btn label="New Game" small gold onPress={() => newGame()} />
      </Row>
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

export function HangmanGame() {
  const [diff, setDiff] = useState<HangDiff>('Normal');
  const maxWrong = HANG_WRONG[diff];
  const [entry, setEntry] = useState<[string, string]>(() => HANGMAN_WORDS[rnd(HANGMAN_WORDS.length)]);
  const [guessed, setGuessed] = useState<string[]>([]);
  const [hintUsed, setHintUsed] = useState(false);
  const scoredRef = useRef(false);
  const word = entry[0];
  const wrong = guessed.filter((g) => !word.includes(g)).length;
  const won = word.split('').every((ch) => guessed.includes(ch));
  const lost = wrong >= maxWrong;
  const over = won || lost;
  // The figure always has 6 parts; map the wrong-guess budget onto them.
  const stage = wrong === 0 ? 0 : Math.ceil((wrong / maxWrong) * 6);

  useEffect(() => {
    if ((won || lost) && !scoredRef.current) {
      scoredRef.current = true;
      if (won) {
        buzz('success');
        saveBest('hangman', Math.max(100, HANG_BASE[diff] - wrong * 60 - (hintUsed ? 150 : 0)));
      } else buzz('error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [won, lost]);

  const newGame = (d: HangDiff = diff) => {
    let e = HANGMAN_WORDS[rnd(HANGMAN_WORDS.length)];
    if (e[0] === word) e = HANGMAN_WORDS[(HANGMAN_WORDS.indexOf(e) + 1) % HANGMAN_WORDS.length];
    setDiff(d);
    setEntry(e);
    setGuessed([]);
    setHintUsed(false);
    scoredRef.current = false;
  };

  const useHint = () => {
    if (over || hintUsed) return;
    const hidden = [...new Set(word.split(''))].filter((ch) => !guessed.includes(ch));
    if (!hidden.length) return;
    setHintUsed(true);
    setGuessed((g) => [...g, hidden[rnd(hidden.length)]]);
    buzz('success');
  };

  const guess = (k: string) => {
    if (over || guessed.includes(k)) return;
    setGuessed((g) => [...g, k]);
    buzz(word.includes(k) ? 'light' : 'error');
  };

  const wood = C.cream;
  const body = C.gold;

  return (
    <View style={styles.root}>
      <Row>
        <Pill label="CATEGORY" value={entry[1]} />
        <Pill label="WRONG" value={`${wrong}/${maxWrong}`} />
        <Pill label="LETTERS" value={word.length} />
      </Row>
      <View style={styles.chipRow}>
        {(['Easy', 'Normal', 'Hard'] as HangDiff[]).map((d) => (
          <Pressable key={d} onPress={() => newGame(d)} style={[styles.chip, diff === d && styles.chipOn]}>
            <Text style={[styles.chipText, diff === d && { color: C.ink }]}>
              {d}·{HANG_WRONG[d]} misses
            </Text>
          </Pressable>
        ))}
      </View>
      {won ? <Banner text={`You saved him! The word was ${word}`} tone="gold" /> : null}
      {lost ? <Banner text={`Out of chances. The word was ${word}`} tone="red" /> : null}

      {/* Gallows + figure, drawn with Views */}
      <View style={{ width: 200, height: 196 }}>
        <View style={{ position: 'absolute', left: 20, bottom: 0, width: 130, height: 7, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, bottom: 0, width: 7, height: 188, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, top: 0, width: 112, height: 7, borderRadius: 4, backgroundColor: wood }} />
        <View style={{ position: 'absolute', left: 38, top: 26, width: 44, height: 6, borderRadius: 3, backgroundColor: wood, transform: [{ rotate: '-38deg' }] }} />
        <View style={{ position: 'absolute', left: 140, top: 0, width: 4, height: 30, backgroundColor: C.muted }} />
        {stage >= 1 ? (
          <View style={{ position: 'absolute', left: 122, top: 30, width: 40, height: 40, borderRadius: 20, borderWidth: 5, borderColor: body }} />
        ) : null}
        {stage >= 2 ? <View style={{ position: 'absolute', left: 139, top: 70, width: 6, height: 52, borderRadius: 3, backgroundColor: body }} /> : null}
        {stage >= 3 ? <View style={{ position: 'absolute', left: 104, top: 88, width: 40, height: 6, borderRadius: 3, backgroundColor: body, transform: [{ rotate: '32deg' }] }} /> : null}
        {stage >= 4 ? <View style={{ position: 'absolute', left: 140, top: 88, width: 40, height: 6, borderRadius: 3, backgroundColor: body, transform: [{ rotate: '-32deg' }] }} /> : null}
        {stage >= 5 ? <View style={{ position: 'absolute', left: 104, top: 138, width: 42, height: 6, borderRadius: 3, backgroundColor: body, transform: [{ rotate: '-38deg' }] }} /> : null}
        {stage >= 6 ? <View style={{ position: 'absolute', left: 140, top: 138, width: 42, height: 6, borderRadius: 3, backgroundColor: body, transform: [{ rotate: '38deg' }] }} /> : null}
      </View>

      {/* Word blanks */}
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', justifyContent: 'center', maxWidth: BW }}>
        {word.split('').map((ch, i) => {
          const show = guessed.includes(ch) || lost;
          const missed = lost && !guessed.includes(ch);
          return (
            <View key={i} style={{ width: Math.min(30,Math.floor((BW-10)/word.length)-5), alignItems: 'center' }}>
              <View style={{ height: 36, justifyContent: 'center' }}>
                {show ? (
                  <Pop dep={`${word}-${i}-${ch}`}>
                    <Text style={{ fontFamily: FONT2, fontSize: 26, color: missed ? C.red : C.cream }}>{ch}</Text>
                  </Pop>
                ) : null}
              </View>
              <View style={{ width: Math.min(28,Math.floor((BW-10)/word.length)-7), height: 4, borderRadius: 2, backgroundColor: show ? C.tealBright : C.gold }} />
            </View>
          );
        })}
      </View>

      <Text style={styles.hint}>
        {over ? 'Tap New Game for another word' : `Guess a letter — ${maxWrong - wrong} wrong ${maxWrong - wrong === 1 ? 'guess' : 'guesses'} left`}
      </Text>

      <View style={{ gap: 6, width: BW }}>
        {KEY_ROWS.map((rowStr, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 5, justifyContent: 'center' }}>
            {rowStr.split('').map((k) => {
              const used = guessed.includes(k);
              const good = used && word.includes(k);
              return (
                <Pressable
                  key={k}
                  disabled={used || over}
                  onPress={() => guess(k)}
                  style={[styles.key, { backgroundColor: good ? C.green : used ? 'rgba(242,96,76,0.55)' : C.panel2 }, used && { opacity: 0.75 }]}>
                  <Text style={styles.keyText}>{k}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <Row>
        <Btn label="Hint" small disabled={hintUsed || over} onPress={useHint} />
        <Btn label="New Game" small gold onPress={() => newGame()} />
      </Row>
    </View>
  );
}

/* ---------------- Shared styles ---------------- */

const styles = StyleSheet.create({
  root: { width: BW, alignSelf: 'center', alignItems: 'center', gap: 10, paddingVertical: 6 },
  hint: { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center', paddingHorizontal: 8 },
  chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center', width: BW },
  chip: {
    backgroundColor: C.panel2,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 12,
    ...shadow,
  },
  chipOn: { backgroundColor: C.gold, borderColor: '#FFE9A8' },
  chipText: { fontFamily: FONT2, color: C.cream, fontSize: 13 },
  sudokuBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderWidth: 3,
    borderColor: C.gold,
    borderRadius: 12,
    overflow: 'hidden',
    ...shadow,
  },
  padRow: { flexDirection: 'row', gap: 5, width: BW, justifyContent: 'center' },
  padKey: {
    flex: 1,
    backgroundColor: C.panel2,
    borderWidth: 1.5,
    borderColor: C.line,
    borderRadius: 10,
    paddingVertical: 7,
    alignItems: 'center',
    ...shadow,
  },
  padKeyText: { fontFamily: FONT2, color: C.cream, fontSize: 19 },
  padKeySub: { fontFamily: FONT, color: C.muted, fontSize: 9 },
  mineBoard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: C.bg2,
    borderWidth: 3,
    borderColor: C.gold,
    borderRadius: 12,
    overflow: 'hidden',
    ...shadow,
  },
  cardFace: {
    backgroundColor: C.cream,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: 'rgba(8,50,58,0.35)',
    paddingLeft: 4,
    paddingTop: 2,
    ...shadow,
  },
  cardBack: {
    backgroundColor: C.panel2,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: C.gold,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  cardSel: { borderColor: C.gold, borderWidth: 3, backgroundColor: '#FFE9A8' },
  cardRank: { fontFamily: FONT2, lineHeight: 20 },
  cardSuit: { fontFamily: FONT2, lineHeight: 22, marginTop: -4 },
  cardSlot: {
    borderRadius: 7,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: C.line,
    backgroundColor: 'rgba(0,0,0,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotText: { fontFamily: FONT2, color: C.muted, fontSize: 18 },
  key: {
    flex: 1,
    maxWidth: 40,
    height: 46,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: C.line,
    ...shadow,
  },
  keyWide: { flex: 1.6, maxWidth: 62 },
  keyText: { fontFamily: FONT2, color: C.cream, fontSize: 16 },
});
