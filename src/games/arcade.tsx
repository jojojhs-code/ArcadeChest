import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { C, FONT, FONT2, shadow } from '../theme';
import { Banner, Btn, Pill, Row, buzz, loadBest, rnd, saveBest, shuffle } from '../ui';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

const BW = Math.min(360, Dimensions.get('window').width - 64);

type Dir = 'up' | 'down' | 'left' | 'right';
const DELTA: Record<Dir, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

function useBest(key: string): [number, (v: number) => void] {
  const [best, setBest] = useState(0);
  useEffect(() => {
    let alive = true;
    loadBest(key).then((v) => { if (alive) setBest(v); });
    return () => { alive = false; };
  }, [key]);
  const update = useCallback((v: number) => {
    setBest((b) => Math.max(b, v));
    saveBest(key, v);
  }, [key]);
  return [best, update];
}

/** State persisted to AsyncStorage (difficulty choices, tallies). */
function useStoredState<T,>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(key)
      .then((v) => { if (alive && v != null && !dirty.current) { try { setValue(JSON.parse(v) as T); } catch {} } })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [key]);
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
  }, [key, value, loaded]);
  const set = useCallback<React.Dispatch<React.SetStateAction<T>>>((v) => { dirty.current = true; setValue(v); }, []);
  return [value, set];
}

/** Swipe recogniser: fires once per gesture past a threshold. */
function useSwipe(onSwipe: (d: Dir) => void) {
  const cb = useRef(onSwipe);
  cb.current = onSwipe;
  const handled = useRef(false);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_e,g) => { handled.current=false; (g as any)._lx=g.dx; (g as any)._ly=g.dy; },
      onPanResponderMove: (_e, g) => {
        const lx=(g as any)._lx??0, ly=(g as any)._ly??0;
        const dx=g.dx-lx, dy=g.dy-ly, ax=Math.abs(dx), ay=Math.abs(dy);
        if (Math.max(ax, ay) < 24) return;
        (g as any)._lx=g.dx; (g as any)._ly=g.dy; handled.current=true;
        cb.current(ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
      },
      onPanResponderRelease: (_e, g) => {
        if (handled.current) return;
        const ax = Math.abs(g.dx);
        const ay = Math.abs(g.dy);
        if (Math.max(ax, ay) < 18) return;
        handled.current = true;
        cb.current(ax > ay ? (g.dx > 0 ? 'right' : 'left') : g.dy > 0 ? 'down' : 'up');
      },
    }),
  ).current;
  return responder.panHandlers;
}

/** Small round-ish pressable with a spring squash, used for arrows. */
function PadButton({ glyph, onPress, size = 52 }: { glyph: string; onPress: () => void; size?: number }) {
  const s = useRef(new Animated.Value(1)).current;
  const spring = (to: number) =>
    Animated.spring(s, { toValue: to, useNativeDriver: true, speed: 45, bounciness: 8 }).start();
  return (
    <Pressable
      onPress={() => { buzz(); onPress(); }}
      onPressIn={() => spring(0.88)}
      onPressOut={() => spring(1)}
      hitSlop={4}
    >
      <Animated.View style={[styles.padBtn, { width: size, height: size * 0.82, transform: [{ scale: s }] }]}>
        <Text style={styles.padGlyph}>{glyph}</Text>
      </Animated.View>
    </Pressable>
  );
}

function ArrowPad({ onDir }: { onDir: (d: Dir) => void }) {
  return (
    <View style={styles.pad}>
      <PadButton glyph="▲" onPress={() => onDir('up')} />
      <View style={styles.padRow}>
        <PadButton glyph="◀" onPress={() => onDir('left')} />
        <PadButton glyph="▼" onPress={() => onDir('down')} />
        <PadButton glyph="▶" onPress={() => onDir('right')} />
      </View>
    </View>
  );
}

/** Difficulty selector chips: selected chip is gold, the rest are panel. */
function DiffChips<T extends string>({
  options, value, onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <Row>
      {options.map((o) => (
        <Btn key={o.value} label={o.label} small gold={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </Row>
  );
}

const fmtTime = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

/** Pops its children in with a spring whenever `popKey` changes. */
function Pop({ popKey, children }: { popKey: string | number; children: React.ReactNode }) {
  const s = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    s.setValue(0.4);
    Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 26, bounciness: 14 }).start();
  }, [popKey, s]);
  return <Animated.View style={{ transform: [{ scale: s }] }}>{children}</Animated.View>;
}

/* ------------------------------------------------------------------ */
/* Snake                                                               */
/* ------------------------------------------------------------------ */

const S_COLS = 16;
const S_ROWS = 16;
type Pt = { x: number; y: number };
const S_CELL = Math.floor((BW - 16) / S_COLS);
const S_BOARD = S_CELL * S_COLS;

function snakeFood(snake: Pt[]): Pt {
  const empty: Pt[] = [];
  for (let y=0;y<S_ROWS;y++) for (let x=0;x<S_COLS;x++) if (!snake.some(s=>s.x===x&&s.y===y)) empty.push({x,y});
  return empty.length ? empty[rnd(empty.length)] : {x:-1,y:-1};
}
const freshSnake = (): Pt[] => [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];

type SnakeDiff = 'chill' | 'classic' | 'turbo';
const SNAKE_SPEED: Record<SnakeDiff, { base: number; floor: number }> = {
  chill: { base: 215, floor: 120 },
  classic: { base: 165, floor: 80 },
  turbo: { base: 122, floor: 62 },
};

export function SnakeGame() {
  const [snake, setSnake] = useState<Pt[]>(freshSnake);
  const [food, setFood] = useState<Pt>(() => snakeFood(freshSnake()));
  const [score, setScore] = useState(0);
  const [status, setStatus] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready');
  const [won, setWon] = useState(false);
  const [dirUi, setDirUi] = useState<Dir>('right');
  const [diff, setDiff] = useStoredState<SnakeDiff>('ac-snake-diff', 'classic');
  const [best, updateBest] = useBest(diff === 'classic' ? 'snake' : `snake-${diff}`);
  const foodPulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(foodPulse, { toValue: 1.22, duration: 420, useNativeDriver: true }),
      Animated.timing(foodPulse, { toValue: 1, duration: 420, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [foodPulse]);

  const snakeRef = useRef(snake);
  const foodRef = useRef(food);
  const dirRef = useRef<Dir>('right');
  const queueRef = useRef<Dir[]>([]);
  const scoreRef = useRef(0);
  const statusRef = useRef(status);
  statusRef.current = status;

  const speedMs = Math.max(SNAKE_SPEED[diff].floor, SNAKE_SPEED[diff].base - Math.floor(score / 10) * 6);

  const reset = useCallback(() => {
    const s = freshSnake();
    const f = snakeFood(s);
    snakeRef.current = s;
    foodRef.current = f;
    dirRef.current = 'right';
    queueRef.current = [];
    scoreRef.current = 0;
    setSnake(s);
    setFood(f);
    setScore(0);
    setWon(false);
    setDirUi('right');
    setStatus('playing');
  }, []);

  const steer = useCallback((d: Dir) => {
    if (statusRef.current === 'over' || statusRef.current === 'paused') return;
    const last = queueRef.current[queueRef.current.length - 1] ?? dirRef.current;
    if (d !== last && d !== OPPOSITE[last] && queueRef.current.length < 3) queueRef.current.push(d);
    if (statusRef.current === 'ready') setStatus('playing');
  }, []);

  const pan = useSwipe(steer);

  useEffect(() => {
    if (status !== 'playing') return;
    const tick = () => {
      const next = queueRef.current.shift();
      if (next && next !== OPPOSITE[dirRef.current]) { dirRef.current = next; setDirUi(next); }
      const head = snakeRef.current[0];
      const d = DELTA[dirRef.current];
      const nh = { x: head.x + d.x, y: head.y + d.y };
      const eats = nh.x === foodRef.current.x && nh.y === foodRef.current.y;
      const body = eats ? snakeRef.current : snakeRef.current.slice(0, -1);
      const hitWall = nh.x < 0 || nh.y < 0 || nh.x >= S_COLS || nh.y >= S_ROWS;
      const hitSelf = body.some((s) => s.x === nh.x && s.y === nh.y);
      if (hitWall || hitSelf) {
        setStatus('over');
        buzz('error');
        updateBest(scoreRef.current);
        return;
      }
      const grown = [nh, ...body];
      snakeRef.current = grown;
      setSnake(grown);
      if (grown.length >= S_COLS * S_ROWS) {
        if (eats) { scoreRef.current += 10; setScore(scoreRef.current); updateBest(scoreRef.current); }
        setWon(true);
        setStatus('over');
        buzz('success');
        return;
      }
      if (eats) {
        scoreRef.current += 10;
        setScore(scoreRef.current);
        updateBest(scoreRef.current);
        const f = snakeFood(grown);
        foodRef.current = f;
        setFood(f);
        buzz('success');
      }
    };
    const id = setInterval(tick, speedMs);
    return () => clearInterval(id);
  }, [status, speedMs, updateBest]);

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="BEST" value={Math.max(best, score)} />
        <Pill label="LENGTH" value={snake.length} />
      </Row>
      <DiffChips
        options={[{ value: 'chill', label: 'Chill' }, { value: 'classic', label: 'Classic' }, { value: 'turbo', label: 'Turbo' }]}
        value={diff}
        onChange={setDiff}
      />

      <View style={[styles.board, { width: S_BOARD + 16, height: S_BOARD + 16 }]} {...pan}>
        <View style={{ width: S_BOARD, height: S_BOARD }}>
          {food.x >= 0 ? (
            <Animated.View
              style={[
                styles.snakeFood,
                {
                  width: S_CELL - 4, height: S_CELL - 4, borderRadius: (S_CELL - 4) / 2,
                  left: food.x * S_CELL + 2, top: food.y * S_CELL + 2,
                  transform: [{ scale: foodPulse }],
                },
              ]}
            />
          ) : null}
          {snake.map((seg, i) => {
            const taper = i === 0 ? 1 : 1 - (i / Math.max(1, snake.length)) * 0.38;
            const w = (S_CELL - 2) * taper;
            return (
              <View
                key={i}
                style={[
                  styles.snakeSeg,
                  {
                    width: w, height: w,
                    left: seg.x * S_CELL + (S_CELL - w) / 2, top: seg.y * S_CELL + (S_CELL - w) / 2,
                    borderRadius: i === 0 ? S_CELL / 2.4 : w / 2.6,
                    backgroundColor: i === 0 ? C.gold : i % 2 === 0 ? C.tealBright : C.teal,
                    opacity: status === 'over' && !won ? 0.55 : 1,
                  },
                ]}
              >
                {i === 0 ? (
                  <View style={[styles.snakeEyes, dirUi === 'left' || dirUi === 'right' ? styles.snakeEyesCol : null]}>
                    <View style={styles.snakeEye} />
                    <View style={styles.snakeEye} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      {status === 'over' ? (
        <Banner text={won ? `Board cleared — score ${score}!` : `Game over — score ${score}`} tone={won ? 'gold' : 'red'} />
      ) : status === 'paused' ? (
        <Banner text="Paused" tone="teal" />
      ) : status === 'ready' ? (
        <Banner text="Swipe or tap arrows to steer" tone="teal" />
      ) : null}

      <ArrowPad onDir={steer} />
      <Row>
        {status === 'playing' ? (
          <Btn label="Pause" small onPress={() => setStatus('paused')} />
        ) : status === 'paused' ? (
          <Btn label="Resume" small gold onPress={() => setStatus('playing')} />
        ) : (
          <Btn label={status === 'over' ? 'Play Again' : 'Start'} small gold onPress={reset} />
        )}
        <Btn label="New Game" small onPress={reset} />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* 2048                                                                */
/* ------------------------------------------------------------------ */

const TILE_COLORS: Record<number, { bg: string; fg: string }> = {
  2: { bg: '#2A9DB5', fg: C.cream },
  4: { bg: '#25B58F', fg: C.cream },
  8: { bg: '#2A9D8F', fg: '#FFFFFF' },
  16: { bg: '#3ECF6E', fg: C.ink },
  32: { bg: '#8FD14F', fg: C.ink },
  64: { bg: '#F5C542', fg: C.ink },
  128: { bg: '#F2A93B', fg: C.ink },
  256: { bg: '#F27B3B', fg: '#FFFFFF' },
  512: { bg: '#F2604C', fg: '#FFFFFF' },
  1024: { bg: '#F27BB5', fg: '#FFFFFF' },
  2048: { bg: '#FFD970', fg: C.ink },
};
const tileStyle = (v: number) => TILE_COLORS[v] ?? { bg: '#9B7BFF', fg: '#FFFFFF' };

function spawn2048(board: number[]): number[] {
  const empty: number[] = [];
  board.forEach((v, i) => { if (v === 0) empty.push(i); });
  if (empty.length === 0) return board;
  const next = [...board];
  next[empty[rnd(empty.length)]] = Math.random() < 0.9 ? 2 : 4;
  return next;
}
function fresh2048(): number[] {
  return spawn2048(spawn2048(new Array<number>(16).fill(0)));
}
/** Line index groups in travel order for a direction. */
function lines2048(dir: Dir): number[][] {
  const lines: number[][] = [];
  for (let a = 0; a < 4; a++) {
    const line: number[] = [];
    for (let b = 0; b < 4; b++) {
      if (dir === 'left') line.push(a * 4 + b);
      else if (dir === 'right') line.push(a * 4 + (3 - b));
      else if (dir === 'up') line.push(b * 4 + a);
      else line.push((3 - b) * 4 + a);
    }
    lines.push(line);
  }
  return lines;
}
function move2048(board: number[], dir: Dir): { board: number[]; gained: number; moved: boolean } {
  const next = [...board];
  let gained = 0;
  for (const line of lines2048(dir)) {
    const vals = line.map((i) => board[i]).filter((v) => v !== 0);
    const merged: number[] = [];
    for (let i = 0; i < vals.length; i++) {
      if (i + 1 < vals.length && vals[i] === vals[i + 1]) {
        merged.push(vals[i] * 2);
        gained += vals[i] * 2;
        i++;
      } else {
        merged.push(vals[i]);
      }
    }
    while (merged.length < 4) merged.push(0);
    line.forEach((idx, k) => { next[idx] = merged[k]; });
  }
  return { board: next, gained, moved: next.some((v, i) => v !== board[i]) };
}
function canMove2048(board: number[]): boolean {
  if (board.some((v) => v === 0)) return true;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = board[r * 4 + c];
      if (c < 3 && board[r * 4 + c + 1] === v) return true;
      if (r < 3 && board[(r + 1) * 4 + c] === v) return true;
    }
  }
  return false;
}

/** Heuristic best-move hint: merges + empty space + keeping the top tile cornered. */
function hint2048(board: number[]): Dir | null {
  let bestDir: Dir | null = null;
  let bestScore = -Infinity;
  for (const dir of ['left', 'down', 'right', 'up'] as Dir[]) {
    const res = move2048(board, dir);
    if (!res.moved) continue;
    const b = res.board;
    const empty = b.filter((v) => v === 0).length;
    let mergeable = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const v = b[r * 4 + c];
      if (v === 0) continue;
      if (c < 3 && b[r * 4 + c + 1] === v) mergeable++;
      if (r < 3 && b[(r + 1) * 4 + c] === v) mergeable++;
    }
    const top = Math.max(...b);
    const cornered = [0, 3, 12, 15].some((i) => b[i] === top) ? Math.log2(top) * 6 : 0;
    // Prefer building along one edge: reward descending order on the bottom row.
    let edge = 0;
    for (let c = 0; c < 3; c++) if (b[12 + c] >= b[13 + c]) edge += 2;
    const score = res.gained * 1.5 + empty * 14 + mergeable * 18 + cornered + edge;
    if (score > bestScore) { bestScore = score; bestDir = dir; }
  }
  return bestDir;
}
const DIR_ARROW: Record<Dir, string> = { up: '↑', down: '↓', left: '←', right: '→' };

const G_GAP = 8;
const G_CELL = Math.floor((BW - 16 - G_GAP * 3) / 4);

function Tile2048({ value }: { value: number }) {
  const s = useRef(new Animated.Value(1)).current;
  const prev = useRef(value);
  useEffect(() => {
    if (value !== 0 && value !== prev.current) {
      s.setValue(0.55);
      Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 13 }).start();
    }
    prev.current = value;
  }, [value, s]);
  const col = tileStyle(value);
  return (
    <Animated.View
      style={[
        styles.tile2048,
        {
          width: G_CELL, height: G_CELL,
          backgroundColor: value === 0 ? 'rgba(0,0,0,0.25)' : col.bg,
          transform: [{ scale: s }],
        },
      ]}
    >
      {value !== 0 ? (
        <Text style={[styles.tile2048Text, { color: col.fg, fontSize: value >= 1024 ? 24 : value >= 128 ? 30 : 34 }]}>
          {value}
        </Text>
      ) : null}
    </Animated.View>
  );
}

export function Game2048() {
  const [board, setBoard] = useState<number[]>(fresh2048);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const [showWin, setShowWin] = useState(false);
  const [best, updateBest] = useBest('2048');
  const wonRef = useRef(false);
  const [history,setHistory]=useState<{board:number[];score:number}[]>([]);
  const [hint, setHint] = useState<Dir | null>(null);
  const stateRef = useRef({ board, score, over });
  stateRef.current = { board, score, over };

  // Resume an unfinished game across app restarts.
  const loadedRef = useRef(false);
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem('ac-2048-game')
      .then((v) => {
        if (!alive || !v) return;
        try {
          const g = JSON.parse(v) as { board?: unknown; score?: unknown; won?: unknown };
          if (Array.isArray(g.board) && g.board.length === 16 && g.board.every((n) => typeof n === 'number' && n >= 0)) {
            const b = g.board as number[];
            const sc = typeof g.score === 'number' ? g.score : 0;
            wonRef.current = g.won === true || b.some((n) => n >= 2048);
            stateRef.current = { board: b, score: sc, over: !canMove2048(b) };
            setBoard(b);
            setScore(sc);
            setOver(!canMove2048(b));
          }
        } catch {}
      })
      .catch(() => {})
      .finally(() => { loadedRef.current = true; });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!loadedRef.current) return;
    AsyncStorage.setItem('ac-2048-game', JSON.stringify({ board, score, won: wonRef.current })).catch(() => {});
  }, [board, score]);

  const reset = useCallback(() => {
    wonRef.current = false;
    setBoard(fresh2048());
    setScore(0);
    setOver(false);
    setShowWin(false); setHistory([]); setHint(null);
  }, []);

  const doMove = useCallback((dir: Dir) => {
    const cur = stateRef.current;
    if (cur.over) return;
    const res = move2048(cur.board, dir);
    if (!res.moved) { buzz('error'); return; }
    setHint(null);
    setHistory(h=>[...h.slice(-19),{board:cur.board,score:cur.score}]);
    const spawned = spawn2048(res.board);
    stateRef.current={board:spawned,score:cur.score+res.gained,over:false};
    const newScore = cur.score + res.gained;
    setBoard(spawned);
    setScore(newScore);
    updateBest(newScore);
    if (res.gained > 0) buzz('success'); else buzz();
    if (!wonRef.current && spawned.some((v) => v >= 2048)) {
      wonRef.current = true;
      setShowWin(true);
    }
    if (!canMove2048(spawned)) setOver(true);
  }, [updateBest]);

  const pan = useSwipe(doMove);
  const top = Math.max(...board);

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="BEST" value={Math.max(best, score)} />
        <Pill label="TOP TILE" value={top} />
      </Row>

      <View style={[styles.board, styles.board2048]} {...pan}>
        {board.map((v, i) => <Tile2048 key={i} value={v} />)}
      </View>

      {over ? (
        <Banner text={`No moves left — score ${score}`} tone="red" />
      ) : showWin ? (
        <Banner text="You made 2048! Keep going" />
      ) : hint ? (
        <Banner text={`Hint: swipe ${DIR_ARROW[hint]}`} tone="teal" />
      ) : null}

      <ArrowPad onDir={doMove} />
      <Row>
        {showWin && !over ? <Btn label="Continue" small gold onPress={() => setShowWin(false)} /> : null}
        <Btn label="Hint" small disabled={over} onPress={() => setHint(hint2048(stateRef.current.board))} />
        <Btn label="Undo" small disabled={!history.length} onPress={()=>{const h=history[history.length-1]; if(!h)return; setHistory(history.slice(0,-1)); setBoard(h.board); setScore(h.score); setOver(false); setHint(null); if (Math.max(...h.board) < 2048) setShowWin(false); stateRef.current={board:h.board,score:h.score,over:false};}} />
        <Btn label="New Game" small gold={!showWin || over} onPress={reset} />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Memory                                                              */
/* ------------------------------------------------------------------ */

const MEM_SYMBOLS = ['◆', '●', '▲', '■', '★', '✚', '✦', '⬢', '♥', '☀', '☾', '♠'];
const MEM_COLORS = [C.gold, C.pink, C.tealBright, C.blue, C.gold2, C.green, C.purple, C.red, C.pink, C.gold2, C.cream, C.teal];

type MemLevel = 'easy' | 'classic' | 'hard';
const MEM_PAIRS: Record<MemLevel, number> = { easy: 6, classic: 8, hard: 12 };

type MemCard = { id: number; sym: number; flipped: boolean; matched: boolean };
function freshMemory(pairCount: number): MemCard[] {
  const pool = shuffle([...Array(pairCount).keys()]);
  const syms = shuffle([...pool, ...pool]);
  return syms.map((sym, id) => ({ id, sym, flipped: false, matched: false }));
}

const M_GAP = 8;
const M_CELL = Math.floor((BW - M_GAP * 3) / 4);

function MemoryCardView({ card, size, peek, onPress }: { card: MemCard; size: number; peek: boolean; onPress: () => void }) {
  const faceUp = card.flipped || card.matched || (peek && !card.matched);
  const scaleX = useRef(new Animated.Value(1)).current;
  const [showFace, setShowFace] = useState(faceUp);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; setShowFace(faceUp); return; }
    Animated.timing(scaleX, { toValue: 0, duration: 110, useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      setShowFace(faceUp);
      Animated.spring(scaleX, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 9 }).start();
    });
    return () => { scaleX.stopAnimation(); };
  }, [faceUp, scaleX]);

  return (
    <Pressable onPress={onPress} disabled={faceUp}>
      <Animated.View
        style={[
          styles.memCard,
          {
            width: size, height: size,
            backgroundColor: showFace ? C.panel2 : C.panel,
            borderColor: card.matched ? C.gold : C.line,
            borderWidth: card.matched ? 2.5 : 1.5,
            transform: [{ scaleX }],
          },
        ]}
      >
        {showFace ? (
          <Text style={[styles.memGlyph, { color: MEM_COLORS[card.sym], fontSize: size * 0.45 }]}>{MEM_SYMBOLS[card.sym]}</Text>
        ) : (
          <Text style={[styles.memBack, { fontSize: size * 0.4 }]}>?</Text>
        )}
      </Animated.View>
    </Pressable>
  );
}

export function MemoryGame() {
  const [level, setLevel] = useStoredState<MemLevel>('ac-memory-level', 'classic');
  const pairCount = MEM_PAIRS[level] ?? 8;
  const cell = pairCount > 8 ? Math.floor((BW - M_GAP * 3) / 4 * 0.74) : M_CELL;
  const [cards, setCards] = useState<MemCard[]>(() => freshMemory(8));
  const [moves, setMoves] = useState(0);
  const [pairs, setPairs] = useState(0); const pairsRef=useRef(0); const [gameId,setGameId]=useState(0);
  const [secs, setSecs] = useState(0);
  const [started, setStarted] = useState(false);
  const [peek, setPeek] = useState(false);
  const [peeksLeft, setPeeksLeft] = useState(1);
  const [best, updateBest] = useBest(level === 'classic' ? 'memory' : `memory-${level}`);
  const openRef = useRef<number[]>([]);
  const lockRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const movesRef = useRef(0);
  const secsRef = useRef(0);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
  }, []);

  const reset = useCallback((pc: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    openRef.current = [];
    lockRef.current = false;
    movesRef.current = 0;
    secsRef.current = 0;
    setCards(freshMemory(pc));
    setMoves(0);
    setSecs(0);
    setStarted(false);
    setPeek(false);
    setPeeksLeft(pc <= 6 ? 2 : 1);
    setPairs(0); pairsRef.current=0; setGameId(g=>g+1);
  }, []);

  // Re-deal when the level changes (including the stored level loading in).
  const firstLevel = useRef(true);
  useEffect(() => {
    if (firstLevel.current) { firstLevel.current = false; if (level === 'classic') return; }
    reset(MEM_PAIRS[level] ?? 8);
  }, [level, reset]);

  const won = pairs === pairCount;

  useEffect(() => {
    if (!started || won) return;
    const id = setInterval(() => { secsRef.current += 1; setSecs(secsRef.current); }, 1000);
    return () => clearInterval(id);
  }, [started, won]);

  const doPeek = () => {
    if (peek || peeksLeft <= 0 || lockRef.current || openRef.current.length > 0 || won) return;
    setPeeksLeft((n) => n - 1);
    movesRef.current += 2; // peek costs 2 moves
    setMoves(movesRef.current);
    setStarted(true);
    setPeek(true);
    lockRef.current = true;
    peekTimerRef.current = setTimeout(() => { setPeek(false); lockRef.current = false; }, 1200);
  };

  const flip = (id: number) => {
    if (lockRef.current || peek) return;
    if (openRef.current.includes(id)) return; // fast double-tap must not pair a card with itself
    const card = cards[id];
    if (!card || card.flipped || card.matched) return;
    buzz();
    setStarted(true);
    const next = cards.map((c) => (c.id === id ? { ...c, flipped: true } : c));
    setCards(next);
    openRef.current = [...openRef.current, id];
    if (openRef.current.length < 2) return;

    const [a, b] = openRef.current;
    openRef.current = [];
    movesRef.current += 1;
    setMoves(movesRef.current);

    if (next[a].sym === next[b].sym) {
      buzz('success');
      const matched = next.map((c) => (c.id === a || c.id === b ? { ...c, matched: true } : c));
      setCards(matched);
      const newPairs = pairsRef.current + 1; pairsRef.current=newPairs;
      setPairs(newPairs);
      if (newPairs === pairCount) {
        updateBest(Math.max(0, pairCount * 25 - movesRef.current * 5 - Math.floor(secsRef.current / 2)));
      }
    } else {
      lockRef.current = true;
      timerRef.current = setTimeout(() => {
        lockRef.current = false;
        setCards((cur) => cur.map((c) => (c.id === a || c.id === b ? { ...c, flipped: false } : c)));
      }, 900);
    }
  };

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="MOVES" value={moves} />
        <Pill label="PAIRS" value={`${pairs}/${pairCount}`} />
        <Pill label="TIME" value={fmtTime(secs)} />
        <Pill label="BEST PTS" value={best} />
      </Row>
      <DiffChips
        options={[{ value: 'easy', label: 'Easy · 6' }, { value: 'classic', label: 'Classic · 8' }, { value: 'hard', label: 'Hard · 12' }]}
        value={level}
        onChange={setLevel}
      />

      <View style={[styles.memGrid, { width: cell * 4 + M_GAP * 3 }]}>
        {cards.map((card) => (
          <MemoryCardView key={`${gameId}-${card.id}`} card={card} size={cell} peek={peek} onPress={() => flip(card.id)} />
        ))}
      </View>

      {won ? (
        <Banner text={`All pairs in ${moves} moves · ${fmtTime(secs)}!`} />
      ) : (
        <Banner text={`Find all ${pairCount} matching pairs`} tone="teal" />
      )}
      <Row>
        <Btn label={`Peek (${peeksLeft})`} small disabled={peeksLeft <= 0 || peek || won} onPress={doPeek} />
        <Btn label="New Game" small gold onPress={() => reset(pairCount)} />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Tic Tac Toe (optimal minimax AI)                                    */
/* ------------------------------------------------------------------ */

type Mark = '' | 'X' | 'O';
const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
function tttWinner(b: Mark[]): { mark: Mark; line: number[] } | null {
  for (const line of TTT_LINES) {
    const [a, c, d] = line;
    if (b[a] !== '' && b[a] === b[c] && b[a] === b[d]) return { mark: b[a], line };
  }
  return null;
}
function tttMinimax(b: Mark[], isAI: boolean, depth: number): number {
  const w = tttWinner(b);
  if (w) return w.mark === 'O' ? 10 - depth : depth - 10;
  if (b.every((v) => v !== '')) return 0;
  let best = isAI ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    b[i] = isAI ? 'O' : 'X';
    const score = tttMinimax(b, !isAI, depth + 1);
    b[i] = '';
    best = isAI ? Math.max(best, score) : Math.min(best, score);
  }
  return best;
}
function tttBestMove(b: Mark[]): number {
  let bestScore = -Infinity;
  let choices: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    const copy = [...b];
    copy[i] = 'O';
    const score = tttMinimax(copy, false, 0);
    if (score > bestScore) { bestScore = score; choices = [i]; }
    else if (score === bestScore) choices.push(i);
  }
  return choices[rnd(choices.length)];
}

/** Best move for the player (X): minimise the O-centric minimax score. */
function tttHintMove(b: Mark[]): number {
  let bestScore = Infinity;
  let choices: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (b[i] !== '') continue;
    const copy = [...b];
    copy[i] = 'X';
    const score = tttMinimax(copy, true, 0);
    if (score < bestScore) { bestScore = score; choices = [i]; }
    else if (score === bestScore) choices.push(i);
  }
  return choices.length ? choices[rnd(choices.length)] : -1;
}

type TttDiff = 'easy' | 'medium' | 'hard';
const TTT_BLUNDER: Record<TttDiff, number> = { easy: 0.65, medium: 0.32, hard: 0 };

const T_CELL = Math.floor(Math.min(BW, 330) / 3) - 6;

export function TicTacToeGame() {
  const [board, setBoard] = useState<Mark[]>(() => new Array<Mark>(9).fill(''));
  const [tally, setTally] = useStoredState('ac-ttt-tally', { w: 0, d: 0, l: 0 });
  const [diff, setDiff] = useStoredState<TttDiff>('ac-ttt-diff', 'medium');
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const [aiTurn, setAiTurn] = useState(false);
  const [hint, setHint] = useState(-1);
  const [history, setHistory] = useState<Mark[][]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null); const lockRef=useRef(false);
  const roundRef = useRef(0);
  const aiStartsNext = useRef(false);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const win = tttWinner(board);
  const full = board.every((v) => v !== '');
  const roundOver = win !== null || full;

  const finishIfOver = useCallback((b: Mark[]): boolean => {
    const w = tttWinner(b);
    if (w) {
      setTally((t) => (w.mark === 'X' ? { ...t, w: t.w + 1 } : { ...t, l: t.l + 1 }));
      buzz(w.mark === 'X' ? 'success' : 'error');
      return true;
    }
    if (b.every((v) => v !== '')) {
      setTally((t) => ({ ...t, d: t.d + 1 }));
      return true;
    }
    return false;
  }, []);

  const scheduleAi = useCallback((from: Mark[]) => {
    setAiTurn(true);
    lockRef.current = true;
    const round = roundRef.current;
    timerRef.current = setTimeout(() => {
      if (roundRef.current !== round) return;
      const empties = from.map((v, idx) => (v === '' ? idx : -1)).filter((x) => x >= 0);
      if (empties.length === 0) { setAiTurn(false); lockRef.current = false; return; }
      const move = Math.random() < TTT_BLUNDER[diffRef.current]
        ? empties[rnd(empties.length)]
        : tttBestMove(from);
      const after = [...from];
      after[move] = 'O';
      setBoard(after);
      setAiTurn(false); lockRef.current=false;
      finishIfOver(after);
    }, 380);
  }, [finishIfOver]);

  const play = (i: number) => {
    if (lockRef.current || aiTurn || roundOver || board[i] !== '') return; lockRef.current=true;
    buzz();
    setHint(-1);
    setHistory((h) => [...h, board]);
    const next = [...board];
    next[i] = 'X';
    setBoard(next);
    if (finishIfOver(next)) {lockRef.current=false; return;}
    scheduleAi(next);
  };

  const undo = () => {
    if (aiTurn || roundOver || history.length === 0) return;
    setBoard(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setHint(-1);
  };

  const newRound = useCallback(() => {
    roundRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    const empty = new Array<Mark>(9).fill('');
    setBoard(empty);
    setHint(-1);
    setHistory([]);
    setAiTurn(false); lockRef.current=false;
    // Alternate who opens each round.
    const aiStarts = aiStartsNext.current;
    aiStartsNext.current = !aiStarts;
    if (aiStarts) scheduleAi(empty);
  }, [scheduleAi]);

  const status = win
    ? win.mark === 'X' ? 'You win this round!' : 'AI wins this round'
    : full ? "It's a draw"
    : aiTurn ? 'AI is thinking…' : board.every((v) => v === '') ? 'Your move — you open (X)' : 'Your move — you are X';

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="WINS" value={tally.w} />
        <Pill label="DRAWS" value={tally.d} />
        <Pill label="LOSSES" value={tally.l} />
      </Row>
      <DiffChips
        options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]}
        value={diff}
        onChange={setDiff}
      />

      <View style={styles.tttGrid}>
        {board.map((mark, i) => {
          const inLine = win !== null && win.line.includes(i);
          return (
            <Pressable key={i} onPress={() => play(i)} disabled={mark !== '' || aiTurn || roundOver}>
              <View
                style={[
                  styles.tttCell,
                  {
                    width: T_CELL, height: T_CELL,
                    backgroundColor: inLine ? C.gold : C.panel,
                    borderColor: inLine ? C.gold2 : i === hint ? C.tealBright : C.line,
                    borderWidth: i === hint && !inLine ? 3.5 : 2,
                  },
                ]}
              >
                {mark !== '' ? (
                  <Pop popKey={`${roundRef.current}-${i}-${mark}`}>
                    <Text style={[styles.tttMark, { color: inLine ? C.ink : mark === 'X' ? C.tealBright : C.pink }]}>
                      {mark}
                    </Text>
                  </Pop>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <Banner text={status} tone={win && win.mark === 'O' ? 'red' : roundOver ? 'gold' : 'teal'} />
      <Row>
        <Btn label="Hint" small disabled={aiTurn || roundOver} onPress={() => setHint(tttHintMove(board))} />
        <Btn label="Undo" small disabled={aiTurn || roundOver || history.length === 0} onPress={undo} />
        <Btn label="New Round" small gold onPress={newRound} />
        <Btn
          label="Reset Tally"
          small
          onPress={() => { setTally({ w: 0, d: 0, l: 0 }); aiStartsNext.current = false; newRound(); }}
        />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Connect 4                                                           */
/* ------------------------------------------------------------------ */

const C4_COLS = 7;
const C4_ROWS = 6;
type Disc = 0 | 1 | 2; // 1 = player, 2 = AI
const c4Idx = (r: number, c: number) => r * C4_COLS + c;

function c4DropRow(b: Disc[], col: number): number {
  for (let r = C4_ROWS - 1; r >= 0; r--) if (b[c4Idx(r, col)] === 0) return r;
  return -1;
}
function c4WinLine(b: Disc[], who: Disc): number[] | null {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      if (b[c4Idx(r, c)] !== who) continue;
      for (const [dr, dc] of dirs) {
        const line = [c4Idx(r, c)];
        for (let k = 1; k < 4; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS || b[c4Idx(rr, cc)] !== who) break;
          line.push(c4Idx(rr, cc));
        }
        if (line.length === 4) return line;
      }
    }
  }
  return null;
}
/** Win check restricted to lines through one disc — the minimax hot path. */
function c4WinThrough(b: Disc[], idx: number, who: Disc): boolean {
  const r0 = Math.floor(idx / C4_COLS);
  const c0 = idx % C4_COLS;
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (const [dr, dc] of dirs) {
    let count = 1;
    for (const sign of [1, -1]) {
      for (let k = 1; k < 4; k++) {
        const r = r0 + dr * k * sign;
        const c = c0 + dc * k * sign;
        if (r < 0 || r >= C4_ROWS || c < 0 || c >= C4_COLS || b[c4Idx(r, c)] !== who) break;
        count++;
      }
    }
    if (count >= 4) return true;
  }
  return false;
}
// All 69 four-cell windows, precomputed once for the evaluator.
const C4_WINDOWS: number[][] = (() => {
  const wins: number[][] = [];
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      for (const [dr, dc] of dirs) {
        const win: number[] = [];
        for (let k = 0; k < 4; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS) { win.length = 0; break; }
          win.push(c4Idx(rr, cc));
        }
        if (win.length === 4) wins.push(win);
      }
    }
  }
  return wins;
})();

function c4Evaluate(b: Disc[]): number {
  let score = 0;
  for (let r = 0; r < C4_ROWS; r++) if (b[c4Idx(r, 3)] === 2) score += 8;
  for (const win of C4_WINDOWS) {
    let mine = 0;
    let theirs = 0;
    for (let k = 0; k < 4; k++) {
      const v = b[win[k]];
      if (v === 2) mine++;
      else if (v === 1) theirs++;
    }
    const empty = 4 - mine - theirs;
    if (mine === 4) score += 100000;
    else if (theirs === 4) score -= 100000;
    else if (mine === 3 && empty === 1) score += 120;
    else if (theirs === 3 && empty === 1) score -= 140;
    else if (mine === 2 && empty === 2) score += 14;
    else if (theirs === 2 && empty === 2) score -= 16;
  }
  return score;
}
const C4_ORDER = [3, 2, 4, 1, 5, 0, 6];
function c4Minimax(b: Disc[], depth: number, alpha: number, beta: number, aiTurn: boolean, lastIdx = -1): number {
  if (lastIdx >= 0) {
    // Only the player who just moved can have completed four.
    if (aiTurn ? c4WinThrough(b, lastIdx, 1) : c4WinThrough(b, lastIdx, 2)) {
      return aiTurn ? -1000000 - depth : 1000000 + depth;
    }
  } else {
    if (c4WinLine(b, 2)) return 1000000 + depth;
    if (c4WinLine(b, 1)) return -1000000 - depth;
  }
  if (depth === 0 || b.every((v) => v !== 0)) return c4Evaluate(b);
  if (aiTurn) {
    let best = -Infinity;
    for (const col of C4_ORDER) {
      const r = c4DropRow(b, col);
      if (r < 0) continue;
      b[c4Idx(r, col)] = 2;
      best = Math.max(best, c4Minimax(b, depth - 1, alpha, beta, false, c4Idx(r, col)));
      b[c4Idx(r, col)] = 0;
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const col of C4_ORDER) {
    const r = c4DropRow(b, col);
    if (r < 0) continue;
    b[c4Idx(r, col)] = 1;
    best = Math.min(best, c4Minimax(b, depth - 1, alpha, beta, true, c4Idx(r, col)));
    b[c4Idx(r, col)] = 0;
    beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  return best;
}
type C4Diff = 'easy' | 'medium' | 'hard';
const C4_AI: Record<C4Diff, { depth: number; blunder: number }> = {
  easy: { depth: 2, blunder: 0.45 },
  medium: { depth: 4, blunder: 0 },
  hard: { depth: 5, blunder: 0 },
};

function c4BestMove(b: Disc[], diff: C4Diff = 'medium'): number {
  const { depth, blunder } = C4_AI[diff];
  const valid = C4_ORDER.filter((col) => c4DropRow(b, col) >= 0);
  if (valid.length === 0) return -1;
  // 1) always take an immediate win.
  for (const col of valid) {
    const copy = [...b];
    copy[c4Idx(c4DropRow(b, col), col)] = 2;
    if (c4WinLine(copy, 2)) return col;
  }
  // Easy sometimes just drops somewhere (and may miss the block).
  if (blunder > 0 && Math.random() < blunder) return valid[rnd(valid.length)];
  // 2) block an immediate loss, 3) alpha-beta search.
  for (const col of valid) {
    const copy = [...b];
    copy[c4Idx(c4DropRow(b, col), col)] = 1;
    if (c4WinLine(copy, 1)) return col;
  }
  let bestScore = -Infinity;
  let choices: number[] = [];
  for (const col of valid) {
    const copy = [...b];
    const idx = c4Idx(c4DropRow(b, col), col);
    copy[idx] = 2;
    const score = c4Minimax(copy, depth, -Infinity, Infinity, false, idx);
    if (score > bestScore) { bestScore = score; choices = [col]; }
    else if (score === bestScore) choices.push(col);
  }
  return choices.length ? choices[rnd(choices.length)] : -1;
}

/** Best column for the player: win, block, else minimise the AI-centric search. */
function c4HintMove(b: Disc[]): number {
  const valid = C4_ORDER.filter((col) => c4DropRow(b, col) >= 0);
  if (valid.length === 0) return -1;
  for (const who of [1, 2] as Disc[]) {
    for (const col of valid) {
      const copy = [...b];
      copy[c4Idx(c4DropRow(b, col), col)] = who;
      if (c4WinLine(copy, who)) return col;
    }
  }
  let bestScore = Infinity;
  let bestCol = valid[0];
  for (const col of valid) {
    const copy = [...b];
    const idx = c4Idx(c4DropRow(b, col), col);
    copy[idx] = 1;
    const score = c4Minimax(copy, 4, -Infinity, Infinity, true, idx);
    if (score < bestScore) { bestScore = score; bestCol = col; }
  }
  return bestCol;
}

const C4_CELL = Math.floor((BW - 16) / C4_COLS);
const C4_DISC = C4_CELL - 8;

function DiscView({ disc, isLast, row, highlighted, ghost }: { disc: Disc; isLast: boolean; row: number; highlighted: boolean; ghost?: boolean }) {
  const ty = useRef(new Animated.Value(isLast ? -(row + 1) * C4_CELL : 0)).current;
  useEffect(() => {
    if (isLast) {
      ty.setValue(-(row + 1) * C4_CELL);
      Animated.sequence([Animated.timing(ty,{toValue:0,duration:260+(row*35),useNativeDriver:true}),Animated.spring(ty,{toValue:0,useNativeDriver:true,speed:30,bounciness:8})]).start();
    }
  }, [isLast, row, ty]);
  return (
    <View style={[styles.c4Slot, { width: C4_CELL, height: C4_CELL }]}>
      <View style={[styles.c4Hole, { width: C4_DISC, height: C4_DISC, borderRadius: C4_DISC / 2 }]} />
      {disc === 0 && ghost ? (
        <View style={[styles.c4Disc, { position: 'absolute', width: C4_DISC, height: C4_DISC, borderRadius: C4_DISC / 2, backgroundColor: C.gold, opacity: 0.35 }]} />
      ) : null}
      {disc !== 0 ? (
        <Animated.View
          style={[
            styles.c4Disc,
            {
              width: C4_DISC, height: C4_DISC, borderRadius: C4_DISC / 2,
              backgroundColor: disc === 1 ? C.gold : C.red,
              borderColor: highlighted ? '#FFFFFF' : disc === 1 ? C.gold2 : '#FF9A8A',
              borderWidth: highlighted ? 3.5 : 2,
              transform: [{ translateY: ty }, { scale: highlighted ? 1.08 : 1 }],
            },
          ]}
        >
          <View style={styles.c4DiscCore} />
        </Animated.View>
      ) : null}
    </View>
  );
}

export function Connect4Game() {
  const [board, setBoard] = useState<Disc[]>(() => new Array<Disc>(C4_COLS * C4_ROWS).fill(0));
  const [tally, setTally] = useStoredState('ac-c4-tally', { w: 0, d: 0, l: 0 });
  const [diff, setDiff] = useStoredState<C4Diff>('ac-c4-diff', 'medium');
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const [aiTurn, setAiTurn] = useState(false);
  const [lastMove, setLastMove] = useState(-1);
  const [hintCol, setHintCol] = useState(-1);
  const [hoverCol, setHoverCol] = useState(-1);
  const [history, setHistory] = useState<{ board: Disc[]; lastMove: number }[]>([]);
  const moveNo = board.filter((v) => v !== 0).length;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null); const lockRef=useRef(false);
  const roundRef = useRef(0);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const playerLine = c4WinLine(board, 1);
  const aiLine = c4WinLine(board, 2);
  const winLine = playerLine ?? aiLine;
  const full = board.every((v) => v !== 0);
  const roundOver = winLine !== null || full;

  const finishIfOver = useCallback((b: Disc[]): boolean => {
    if (c4WinLine(b, 1)) { setTally((t) => ({ ...t, w: t.w + 1 })); buzz('success'); return true; }
    if (c4WinLine(b, 2)) { setTally((t) => ({ ...t, l: t.l + 1 })); buzz('error'); return true; }
    if (b.every((v) => v !== 0)) { setTally((t) => ({ ...t, d: t.d + 1 })); return true; }
    return false;
  }, []);

  const drop = (col: number) => {
    if (lockRef.current || aiTurn || roundOver) return; lockRef.current=true;
    const r = c4DropRow(board, col);
    if (r < 0) { lockRef.current=false; buzz('error'); return; }
    buzz();
    setHintCol(-1);
    setHoverCol(-1);
    setHistory((h) => [...h, { board, lastMove }]);
    const next = [...board];
    next[c4Idx(r, col)] = 1;
    setBoard(next);
    setLastMove(c4Idx(r, col));
    if (finishIfOver(next)) {lockRef.current=false; return;}
    setAiTurn(true);
    const round = roundRef.current;
    timerRef.current = setTimeout(() => {
      if (roundRef.current !== round) return;
      const aiCol = c4BestMove(next, diffRef.current);
      setAiTurn(false); lockRef.current=false;
      if (aiCol < 0) return;
      const ar = c4DropRow(next, aiCol);
      const after = [...next];
      after[c4Idx(ar, aiCol)] = 2;
      setBoard(after);
      setLastMove(c4Idx(ar, aiCol));
      finishIfOver(after);
    }, 420);
  };

  const undo = () => {
    if (aiTurn || roundOver || history.length === 0) return;
    const prev = history[history.length - 1];
    setBoard(prev.board);
    setLastMove(prev.lastMove);
    setHistory(history.slice(0, -1));
    setHintCol(-1);
  };

  const newRound = useCallback(() => {
    roundRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    setBoard(new Array<Disc>(C4_COLS * C4_ROWS).fill(0));
    setAiTurn(false);
    setHintCol(-1);
    setHoverCol(-1);
    setHistory([]);
    setLastMove(-1); lockRef.current=false;
  }, []);

  const status = playerLine
    ? 'Four in a row — you win!'
    : aiLine ? 'AI connects four'
    : full ? "Board full — it's a draw"
    : aiTurn ? 'AI is dropping…' : 'Tap a column to drop';

  return (
    <View style={styles.wrap}>
      <Row>
        <Pill label="WINS" value={tally.w} />
        <Pill label="DRAWS" value={tally.d} />
        <Pill label="LOSSES" value={tally.l} />
      </Row>
      <DiffChips
        options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]}
        value={diff}
        onChange={setDiff}
      />

      <View style={[styles.board, styles.c4Board]}>
        {Array.from({ length: C4_COLS }, (_v, col) => (
          <Pressable
            key={col}
            onPress={() => drop(col)}
            onPressIn={() => setHoverCol(col)}
            onPressOut={() => setHoverCol(-1)}
            disabled={aiTurn || roundOver}
          >
            <View>
              <Text style={[styles.c4Arrow, (col === hoverCol || col === hintCol) && styles.c4ArrowActive]}>▼</Text>
              {Array.from({ length: C4_ROWS }, (_w, row) => {
                const i = c4Idx(row, col);
                return (
                  <DiscView
                    key={`${i}-${moveNo === 0 ? 0 : board[i] !== 0 && i === lastMove ? moveNo : 0}`}
                    disc={board[i]}
                    row={row}
                    isLast={i === lastMove}
                    highlighted={winLine !== null && winLine.includes(i)}
                    ghost={!aiTurn && !roundOver && col === hoverCol && row === c4DropRow(board, col)}
                  />
                );
              })}
            </View>
          </Pressable>
        ))}
      </View>

      <Banner text={status} tone={aiLine ? 'red' : roundOver ? 'gold' : 'teal'} />
      <Row>
        <Btn label="Hint" small disabled={aiTurn || roundOver} onPress={() => setHintCol(c4HintMove(board))} />
        <Btn label="Undo" small disabled={aiTurn || roundOver || history.length === 0} onPress={undo} />
        <Btn label="New Round" small gold onPress={newRound} />
        <Btn label="Reset Tally" small onPress={() => { setTally({ w: 0, d: 0, l: 0 }); newRound(); }} />
      </Row>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  board: {
    backgroundColor: C.panel, borderWidth: 2, borderColor: C.line,
    borderRadius: 20, padding: 8, alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  pad: { alignItems: 'center', gap: 6 },
  padRow: { flexDirection: 'row', gap: 6 },
  padBtn: {
    backgroundColor: C.panel2, borderWidth: 2, borderColor: C.line, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  padGlyph: { fontFamily: FONT, color: C.gold2, fontSize: 19 },

  snakeFood: { position: 'absolute', backgroundColor: C.red, borderWidth: 2, borderColor: '#FFB3A7' },
  snakeSeg: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  snakeEye: { width: 4, height: 4, borderRadius: 2, backgroundColor: C.ink },
  snakeEyes: { flexDirection: 'row', gap: 5 },
  snakeEyesCol: { flexDirection: 'column', gap: 5 },

  board2048: {
    flexDirection: 'row', flexWrap: 'wrap', gap: G_GAP,
    width: G_CELL * 4 + G_GAP * 3 + 20,
  },
  tile2048: { borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tile2048Text: { fontFamily: FONT2 },

  memGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: M_GAP,
    width: M_CELL * 4 + M_GAP * 3, justifyContent: 'center',
  },
  memCard: {
    borderRadius: 16, alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  memGlyph: { fontSize: 38, fontFamily: FONT2 },
  memBack: { fontSize: 34, fontFamily: FONT2, color: C.gold },

  tttGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 8,
    width: T_CELL * 3 + 16, justifyContent: 'center',
  },
  tttCell: {
    borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center', ...shadow,
  },
  tttMark: { fontFamily: FONT2, fontSize: 56 },

  c4Board: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 6 },
  c4Arrow: { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center', height: 18 },
  c4ArrowActive: { color: C.gold, fontSize: 16 },
  c4Slot: { alignItems: 'center', justifyContent: 'center' },
  c4Hole: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.32)' },
  c4Disc: { alignItems: 'center', justifyContent: 'center' },
  c4DiscCore: {
    width: '46%', height: '46%', borderRadius: 999,
    borderWidth: 2, borderColor: 'rgba(255,255,255,0.45)',
  },
});
