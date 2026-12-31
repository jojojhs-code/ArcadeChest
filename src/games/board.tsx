import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View, ViewStyle, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, FONT2, GRAD, gloss, shadow } from '../theme';
import { Banner, Btn, Pill, Row, buzz, loadBest, playGameSound, rnd, saveBest, shuffle } from '../ui';
import AdBanner from '../AdBanner';
import { setTension } from '../juice';
import { LevelBar, tierForLevel, useLevel, useMotivation } from '../progress';
import { Icon, RotateMark } from '../icons';
import { BoardTexture, burst } from '../fx';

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

/**
 * Spring pop wrapper: re-pops whenever `tick` changes. Skips the first
 * render (a whole board popping on mount reads as a jump, not an
 * entrance) and starts from 0.72 rather than 0.5 so the motion is a
 * smooth settle instead of a snap. Optional `delay` staggers groups
 * (e.g. revealed water rippling out from a sunk ship).
 */
function Pop({ children, tick = 0, style, delay = 0 }: { children: React.ReactNode; tick?: number; style?: ViewStyle; delay?: number }) {
  const a = useRef(new Animated.Value(1)).current; const prev = useRef(tick); const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; prev.current = tick; return; }
    if (tick === prev.current) return;
    const decreased = tick < prev.current; prev.current = tick;
    if (decreased) return;
    a.setValue(0.72);
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 9, delay }).start();
  }, [tick, a, delay]);
  return <Animated.View style={[style, { transform: [{ scale: a }] }]}>{children}</Animated.View>;
}

/** Looping ease-in-out pulse (1 -> peak -> 1) for aim/hint/destination
 *  markers, so they breathe instead of blinking on and off. */
function usePulse(active: boolean, peak = 1.18, duration = 620) {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active) { a.stopAnimation(); Animated.timing(a, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: peak, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(a, { toValue: 1, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [active, a, peak, duration]);
  return a;
}

/** Entrance wrapper: fades + rises + settles with a spring on mount.
 *  Key it by content identity so replaced content (shuffled fleet,
 *  refilled tray piece) animates in instead of teleporting. */
function RiseIn({ children, style, delay = 0, rise = 14 }: { children: React.ReactNode; style?: ViewStyle; delay?: number; rise?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 7, delay }).start();
  }, [a, delay]);
  return (
    <Animated.View style={[style, {
      opacity: a.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] }) },
        { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) },
      ],
    }]}>{children}</Animated.View>
  );
}

function ModeToggle({ twoPlayer, onChange, disabled, gameId }: { twoPlayer: boolean; onChange: (v: boolean) => void; disabled?: boolean; gameId?: string }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: 'rgba(4,40,48,0.45)', borderRadius: 18, borderWidth: 1.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.45)', padding: 3, gap: 3, ...shadow }}>
      {[{ v: false, label: 'vs AI' }, { v: true, label: '2 Players' }].map((o) => (
        <Pressable key={o.label} disabled={disabled} onPress={() => { buzz('light'); if (gameId) playGameSound(gameId, 'flip'); onChange(o.v); }}
          accessibilityRole="button" accessibilityState={{ selected: twoPlayer === o.v }}
          style={{ paddingVertical: 8, paddingHorizontal: 16, borderRadius: 14, minHeight: 40, justifyContent: 'center', overflow: 'hidden',
            backgroundColor: twoPlayer === o.v ? C.gold : 'transparent', opacity: disabled ? 0.5 : 1 }}>
          {twoPlayer === o.v ? <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
          {twoPlayer === o.v ? <View pointerEvents="none" style={gloss} /> : null}
          <Text style={{ fontFamily: FONT, fontSize: 14, color: twoPlayer === o.v ? C.ink : C.cream }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8, paddingVertical: 4, alignSelf: 'center' },
  hint: { fontFamily: FONT, color: C.muted, fontSize: 13, textAlign: 'center' },
  board: { backgroundColor: C.panel, borderWidth: 2.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.6)', borderBottomWidth: 5, borderBottomColor: 'rgba(3,38,46,0.65)', borderRadius: 23, padding: 6, ...shadow },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 15, textAlign: 'center', minHeight: 20 },
});

/**
 * Approximate window-fraction origin for a board cell (burst x/y). Boards
 * are horizontally centred, so column maps across most of the width; row
 * maps around each game's typical board centre. Deliberately not measured:
 * a few percent of drift is invisible in a particle burst, and measuring
 * would put layout callbacks on fragile drag/touch containers.
 * NOTE on ordering: playGameSound centrally fires a generic sparkle/stars
 * for merge/eat/success, and burst() throttles small kinds for 650ms — so
 * every local burst below fires BEFORE its playGameSound call, which
 * pre-empts (throttles away) the generic one. Net effect is one burst,
 * themed and positioned, never a duplicate.
 */
const fxAt = (col: number, row: number, cols: number, rows: number, yMid = 0.45, ySpan = 0.36, xSpan = 0.82) => ({
  x: 0.5 + ((col + 0.5) / cols - 0.5) * xSpan,
  y: yMid + ((row + 0.5) / rows - 0.5) * ySpan,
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
/** Level tier (0..9) slowly hardens the board: +1 row every 2 tiers,
 *  one fewer Add/Hint every 3 tiers (never below 1 of each). */
function mConfig(diff: MDifficulty, tier: number) {
  const base = MCONFIG[diff];
  return {
    rows: Math.min(12, base.rows + Math.floor(tier / 2)),
    adds: Math.max(1, base.adds - Math.floor(tier / 3)),
    hints: Math.max(1, base.hints - Math.floor(tier / 3)),
    undos: base.undos,
    label: base.label,
  };
}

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

/* Resume-an-unfinished-game persistence + coin hint tokens (hub shop). */
const M_SAVE_KEY = 'ac-matching-game';
const HINT_TOKENS_KEY = 'ac-hint-tokens';
const mIsInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
function mValidCells(v: unknown): v is MCell[] {
  if (!Array.isArray(v) || v.length < MCOLS || v.length > MCOLS * M_MAX_ROWS || v.length % MCOLS !== 0) return false;
  return v.every((c) => !!c && typeof c === 'object'
    && mIsInt((c as MCell).v, 0, 9) && typeof (c as MCell).cleared === 'boolean'
    && ((c as MCell).added === undefined || typeof (c as MCell).added === 'boolean')
    && ((c as MCell).v > 0 || (c as MCell).cleared)); // 0 is only row padding
}
function mValidSnap(v: unknown): v is MSnap {
  if (!v || typeof v !== 'object') return false;
  const s = v as MSnap;
  return mValidCells(s.cells) && mIsInt(s.score, 0, 100000) && mIsInt(s.adds, 0, 99)
    && mIsInt(s.hints, 0, 99) && mIsInt(s.stage, 1, 100000);
}
type MSave = MSnap & {
  difficulty: MDifficulty; undos: number; undoStack: MSnap[];
  awardedScore: number; awardedStages: number[];
};
function mParseSave(raw: string | null): MSave | null {
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as Partial<MSave>;
    if (!g || typeof g !== 'object' || !mValidSnap(g as unknown)) return null;
    if (g.difficulty !== 'easy' && g.difficulty !== 'normal' && g.difficulty !== 'hard') return null;
    if (!mIsInt(g.undos, 0, 99) || !mIsInt(g.awardedScore, 0, 100000)) return null;
    if (!Array.isArray(g.undoStack) || g.undoStack.length > 20 || !g.undoStack.every(mValidSnap)) return null;
    if (!Array.isArray(g.awardedStages) || !g.awardedStages.every((n) => mIsInt(n, 1, 100000))) return null;
    // Only unfinished games resume: some numbers left and a way to move.
    if (!g.cells!.some((c) => !c.cleared)) return null;
    if (!mFindPair(g.cells!) && (g.adds === 0 || g.cells!.length >= MCOLS * M_MAX_ROWS)) return null; // stuck = game over
    return g as MSave;
  } catch { return null; }
}
/** Token balance is stored as a plain number; tolerate a JSON-encoded one. */
async function loadHintTokens(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(HINT_TOKENS_KEY);
    if (raw == null) return 0;
    let v: unknown = raw;
    try { v = JSON.parse(raw); } catch {}
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { return 0; }
}

/**
 * One Matching number disc, fully animated on the native driver:
 *  - mount: staggered fade/rise deal-in (new Add rows cascade in too)
 *  - selected / in the pair line: spring lift; hint: breathing pulse
 *  - cleared: swells then settles back as a faint ghost (no snap)
 *  - value changes under it (a collapsed row shifted this cell up,
 *    undo, redeal): slides up from one row below while fading in, so
 *    rows glide into the gap instead of teleporting.
 */
function MCellDisc({ c, cs, rowH, index, isSel, isHint, inLine }: {
  c: MCell; cs: number; rowH?: number; index: number; isSel: boolean; isHint: boolean; inLine: boolean;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(1)).current;
  const clear = useRef(new Animated.Value(1)).current;
  const shift = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const pulse = usePulse(isHint && !isSel && !inLine, 1.14, 560);
  const prev = useRef({ v: c.v, cleared: c.cleared });
  useEffect(() => {
    Animated.spring(enter, {
      toValue: 1, useNativeDriver: true, speed: 18, bounciness: 6,
      delay: Math.min(Math.floor(index / MCOLS), 6) * 45 + (index % MCOLS) * 22,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    Animated.spring(lift, { toValue: isSel || inLine ? 1.16 : 1, useNativeDriver: true, speed: 24, bounciness: 10 }).start();
  }, [isSel, inLine, lift]);
  useEffect(() => {
    const p = prev.current;
    if (c.cleared && !p.cleared) {
      // Pair just cleared: swell, then ease down to ghost size/opacity.
      Animated.sequence([
        Animated.timing(clear, { toValue: 1.28, duration: 90, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(clear, { toValue: 1, useNativeDriver: true, speed: 13, bounciness: 8 }),
      ]).start();
      Animated.timing(fade, { toValue: 0.5, duration: 540, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else if (!c.cleared && p.cleared) {
      Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
      Animated.sequence([
        Animated.timing(clear, { toValue: 0.78, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(clear, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 9 }),
      ]).start();
    } else if (c.v !== p.v) {
      // A different number slid into this slot (row collapse / undo):
      // start one row low and transparent-ish, glide up into place.
      shift.setValue(rowH ?? cs);
      Animated.timing(shift, { toValue: 0, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      clear.setValue(0.55);
      Animated.timing(clear, { toValue: 1, duration: 340, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }
    prev.current = { v: c.v, cleared: c.cleared };
  }, [c.v, c.cleared, cs, clear, shift, fade]);
  const highlighted = isSel || inLine || isHint;
  return (
    <Animated.View style={{
      width: cs * 0.86, height: cs * 0.86, borderRadius: cs * 0.43, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      backgroundColor: inLine && c.cleared ? 'rgba(30,127,224,0.45)' : isSel || inLine ? '#1E7FE0' : isHint ? C.gold : 'transparent',
      borderWidth: highlighted ? 1.5 : 0, borderColor: 'rgba(255,255,255,0.75)',
      borderBottomWidth: highlighted ? 3 : 0, borderBottomColor: 'rgba(6,50,80,0.45)',
      ...(highlighted ? shadow : null),
      opacity: Animated.multiply(fade, Animated.multiply(
        enter.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
        clear.interpolate({ inputRange: [0.55, 1], outputRange: [0.25, 1], extrapolate: 'clamp' }),
      )),
      transform: [
        { translateY: Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [cs * 0.45, 0] }), shift) },
        { scale: Animated.multiply(Animated.multiply(lift, pulse), Animated.multiply(clear, enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }))) },
      ],
    }}>
      {highlighted ? <View pointerEvents="none" style={{ position: 'absolute', left: cs * 0.14, top: cs * 0.07, width: cs * 0.42, height: cs * 0.2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.5)', transform: [{ rotate: '-14deg' }] }} /> : null}
      <Text style={{ fontFamily: FONT2, fontSize: Math.round(cs * 0.58), lineHeight: Math.round(cs * 0.66),
        color: isSel || inLine ? '#FFFFFF' : c.cleared ? 'rgba(70,110,140,0.28)' : c.added ? '#1E7FE0' : '#17323B' }}>{c.v}</Text>
    </Animated.View>
  );
}

export function MatchingNumbersGame() {
  const prog = useLevel('matching');
  const { noteSolve, splash } = useMotivation();
  const { width, height } = useWindowDimensions();
  const [difficulty, setDifficulty] = useState<MDifficulty>('normal');
  const [cells, setCells] = useState<MCell[]>(() => mNewBoard(mConfig('normal', prog.tier).rows));
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [stage, setStage] = useState(1);
  const [adds, setAdds] = useState(mConfig('normal', prog.tier).adds);
  const [hints, setHints] = useState(mConfig('normal', prog.tier).hints);
  const [undos, setUndos] = useState(mConfig('normal', prog.tier).undos);
  const [hintPair, setHintPair] = useState<[number, number] | null>(null);
  const [line, setLine] = useState<{ a: number; b: number; pts: number } | null>(null);
  const [msg, setMsg] = useState('Pair equal or sum-to-10 — diagonals count!');
  const [undoStack, setUndoStack] = useState<MSnap[]>([]);
  const [hintTokens, setHintTokens] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const dirtyRef = useRef(false);     // player acted before the save loaded
  const restoredRef = useRef(false);  // resumed game: tier re-deal must not wipe it
  const winPendingRef = useRef(false); // stage cleared, next board not dealt yet
  const hintBusyRef = useRef(false);
  const lineAnim = useRef(new Animated.Value(0)).current;
  const popAnim = useRef(new Animated.Value(0)).current;
  const timers = useRef<any[]>([]);
  const busy = useRef(false);
  // XP guards: score high-water mark (undo + re-pair earns nothing twice)
  // and one stage-clear bonus per stage per run.
  const awardedScore = useRef(0);
  const awardedStages = useRef<Set<number>>(new Set());
  const appliedTier = useRef(prog.tier);
  const [stageCleared, setStageCleared] = useState(false);
  const pendingStage = useRef<{ fromStage: number; tier: number; advancePromise: Promise<number> } | null>(null);
  // Generation guards: a hint/line expiry timer must only clear the
  // hint/line it was scheduled for, never a newer one shown meanwhile.
  const hintGen = useRef(0);
  const lineGen = useRef(0);
  const advancing = useRef(false);

  useEffect(() => { loadBest('matching').then(setBest); return () => timers.current.forEach(clearTimeout); }, []);
  // Restore an unfinished game (and the hint-token balance) on mount.
  useEffect(() => {
    let alive = true;
    loadHintTokens().then((n) => { if (alive) setHintTokens(n); });
    AsyncStorage.getItem(M_SAVE_KEY)
      .then((raw) => {
        if (!alive || dirtyRef.current) return;
        const g = mParseSave(raw);
        if (!g) { if (raw) AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); return; }
        restoredRef.current = true;
        awardedScore.current = g.awardedScore;
        awardedStages.current = new Set(g.awardedStages);
        setDifficulty(g.difficulty); setCells(mClone(g.cells)); setScore(g.score);
        setStage(g.stage); setAdds(g.adds); setHints(g.hints); setUndos(g.undos);
        setUndoStack(g.undoStack.map((s) => ({ ...s, cells: mClone(s.cells) })));
        setSel(null); setHintPair(null); setLine(null);
        setMsg('Welcome back — game resumed!');
      })
      .catch(() => {})
      .finally(() => { if (alive) setHydrated(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (score > best) { setBest(score); saveBest('matching', score); } }, [score, best]);

  const alive = cells.filter((c) => !c.cleared).length;
  const won = alive === 0;
  const pair = useMemo(() => (won ? null : mFindPair(cells)), [cells, won]);
  // No pair and no way to add more (out of Adds OR board full) is game
  // over — otherwise a full board soft-locks with no Retry shown.
  const stuck = !won && !pair && (adds === 0 || cells.length >= MCOLS * M_MAX_ROWS);
  useEffect(() => { setTension(stuck ? 0.9 : !pair && adds<=1 && !won ? 0.65 : 0); return () => setTension(0); }, [stuck, pair, adds, won]);

  // Persist the full game on every change; a won/stuck game clears the save
  // instead, so only unfinished games ever resume.
  useEffect(() => {
    if (!hydrated) return;
    if (won || stuck || winPendingRef.current) {
      AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {});
      return;
    }
    const save: MSave = {
      difficulty, cells, score, stage, adds, hints, undos, undoStack,
      awardedScore: awardedScore.current, awardedStages: [...awardedStages.current],
    };
    AsyncStorage.setItem(M_SAVE_KEY, JSON.stringify(save)).catch(() => {});
  }, [hydrated, won, stuck, difficulty, cells, score, stage, adds, hints, undos, undoStack]);

  // Bigger board (Jad 2026-12-31): width already spans the screen, so
  // the board grows into the vertical space instead. The board lives in
  // a measured flex slot between the header and the Undo/Hint/Add +
  // banner, and cell height fills that slot — capped at 1.3x cell width
  // so cells stay square-ish, never the stretched rectangles Jad
  // rejected. At 390x844: csW=41, slot ~455 high, csH=53 (ratio 1.29),
  // board 369x424 (was 369x328 square cells). On a native notch phone
  // the slot is shorter and csH shrinks to fit — no overflow either way.
  // At least 8 rows show so Add has room without the board jumping;
  // more rows (Add) shrink csH back toward square.
  const boardW = Math.min(width - 20, 440);
  const dataRows = Math.max(1, Math.ceil(cells.length / MCOLS));
  const displayRows = Math.max(8, dataRows);
  const csW = Math.max(26, Math.floor(boardW / MCOLS));
  const [slotH, setSlotH] = useState(0);
  const onSlotLayout = useCallback((e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    setSlotH((prev) => (Math.abs(prev - h) < 0.5 ? prev : h));
  }, []);
  const csH = slotH > 0
    ? Math.max(26, Math.min(Math.floor(csW * 1.3), Math.floor(slotH / displayRows)))
    : csW; // pre-measure fallback: square cells
  const gridW = csW * MCOLS, gridH = csH * displayRows;
  // Disc/number scale: as large as the cell width allows (was 0.86*41
  // disc, 24pt number; now ~38pt disc, 26pt number at 390 wide).
  const discCs = Math.min(csW * 1.09, csH * 1.02);
  const center = (i: number) => ({ x: (i % MCOLS) * csW + csW / 2, y: Math.floor(i / MCOLS) * csH + csH / 2 });

  const reset = (diff: MDifficulty = difficulty, keepScore = false, tierOverride?: number) => {
    if (hintBusyRef.current) return; // token spend in flight
    dirtyRef.current = true; restoredRef.current = false; winPendingRef.current = false;
    pendingStage.current = null; setStageCleared(false); advancing.current = false;
    AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); // clear old save; effect saves the fresh game
    timers.current.forEach(clearTimeout); busy.current = false;
    appliedTier.current = tierOverride ?? prog.tier;
    const cfg = mConfig(diff, tierOverride ?? prog.tier);
    setDifficulty(diff); setCells(mNewBoard(cfg.rows)); setSel(null);
    if (!keepScore) { setScore(0); setStage(1); awardedScore.current = 0; awardedStages.current = new Set(); }
    setAdds(cfg.adds); setHints(cfg.hints); setUndos(cfg.undos);
    setHintPair(null); setLine(null); setUndoStack([]);
    setMsg('Pair equal or sum-to-10 — diagonals count!');
  };
  useEffect(() => {
    if (!restoredRef.current && prog.tier !== appliedTier.current && score === 0 && undoStack.length === 0) reset(difficulty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.tier]);
  const cycleMode = () => {
    const order: MDifficulty[] = ['easy', 'normal', 'hard'];
    reset(order[(order.indexOf(difficulty) + 1) % 3]);
  };
  const snap = (): MSnap => ({ cells: mClone(cells), score, adds, hints, stage });

  /** Deal the next stage at the advanced level's tier (once only). */
  const goNextStage = async () => {
    const pending = pendingStage.current;
    if (!pending || advancing.current) return;
    advancing.current = true;
    // Wait for the level advance so the new stage deals at the harder tier
    // even on a fast Next Level tap (bounded: never hang the button).
    try {
      const level = await Promise.race([
        pending.advancePromise,
        new Promise<number>((res) => setTimeout(() => res(-1), 900)),
      ]);
      if (level > 0) pending.tier = tierForLevel(level);
    } catch {}
    if (pendingStage.current !== pending) { advancing.current = false; return; }
    pendingStage.current = null;
    advancing.current = false;
    timers.current.forEach(clearTimeout);
    winPendingRef.current = false;
    setStageCleared(false);
    setStage(pending.fromStage + 1);
    appliedTier.current = pending.tier;
    const cfg = mConfig(difficulty, pending.tier);
    setCells(mNewBoard(cfg.rows));
    setAdds(cfg.adds); setHints((h) => Math.min(cfg.hints + 1, h + 1)); setUndos((u) => u + 1);
    setUndoStack([]); setLine(null); setSel(null); setHintPair(null); busy.current = false;
    setMsg(`Stage ${pending.fromStage + 1} — pair equal or sum-to-10!`);
  };

  const tap = (i: number) => {
    if (busy.current || hintBusyRef.current || won || stuck || cells[i]?.cleared) return;
    dirtyRef.current = true;
    hintGen.current += 1; setHintPair(null);
    if (sel == null || sel === i) { setSel(sel === i ? null : i); buzz('light'); playGameSound('matching', 'tap'); return; }
    if (!mPairOk(cells, sel, i)) {
      const hasPartner = cells.some((c, j) => !c.cleared && mPairOk(cells, i, j));
      if (hasPartner) setSel(i);
      else { buzz('error'); playGameSound('matching', 'error'); setMsg('No partner for that one yet — try Add.'); }
      return;
    }
    const a = sel, b = i, pts = mPoints(cells, a, b);
    setUndoStack((s) => [...s.slice(-19), snap()]);
    busy.current = true; setLine({ a, b, pts }); setSel(null);
    const myLineGen = ++lineGen.current;
    noteSolve();
    lineAnim.setValue(0); popAnim.setValue(0);
    // Line draws A->B with an ease-out (fast launch, gentle landing),
    // holds while the pair clears, then fades — see renderLine's
    // interpolations. Points popup floats up on the same clock.
    Animated.parallel([
      Animated.timing(lineAnim, { toValue: 1, duration: 720, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(popAnim, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start();
    // Pair cleared: sparkle at the line's midpoint; a diagonal or long
    // through-ghosts line earns the bigger stars burst.
    const diag = Math.floor(a / MCOLS) !== Math.floor(b / MCOLS) && a % MCOLS !== b % MCOLS;
    const longLine = Math.max(Math.abs(Math.floor(b / MCOLS) - Math.floor(a / MCOLS)), Math.abs((b % MCOLS) - (a % MCOLS))) > 1;
    const mid = fxAt(((a % MCOLS) + (b % MCOLS)) / 2, (Math.floor(a / MCOLS) + Math.floor(b / MCOLS)) / 2, MCOLS, displayRows, 0.48, 0.5, 0.9);
    if (diag || longLine) burst('stars', { ...mid, count: 26, power: 1.1 });
    else burst('sparkle', { ...mid, count: 16, power: 0.7 });
    buzz('success'); playGameSound('matching', 'merge');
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
      const gained = pts + collapsed * 2;
      // Award only score beyond the high-water mark, so undo/re-pair
      // (or replaying a collapsed row) cannot farm XP.
      const newScore = score + gained;
      if (newScore > awardedScore.current) { prog.award(newScore - awardedScore.current); awardedScore.current = newScore; }
      setScore(newScore);
      setMsg(collapsed > 0 ? `Row cleared! +${pts + collapsed * 2}` : `+${pts}`);
      if (clearedAll) {
        winPendingRef.current = true;
        AsyncStorage.removeItem(M_SAVE_KEY).catch(() => {}); // won: nothing to resume
        playGameSound('matching', 'win');
        if (!awardedStages.current.has(stage)) { awardedStages.current.add(stage); prog.award(15 + stage * 5); }
        setMsg(`Stage ${stage} cleared!`);
        setStageCleared(true);
        // Stage clear advances the actual level too; the next stage is
        // dealt at the new level's (harder) tier. Auto-advances after a
        // beat, or immediately via the Next Level button.
        const advancePromise = prog.advance();
        pendingStage.current = { fromStage: stage, tier: prog.tier, advancePromise };
        void advancePromise.then((level) => {
          if (pendingStage.current?.fromStage === stage) pendingStage.current.tier = tierForLevel(level);
        }).catch(() => {});
        timers.current.push(setTimeout(() => goNextStage(), 1400));
      } else { setCells(kept); busy.current = false; }
      timers.current.push(setTimeout(() => { if (lineGen.current === myLineGen) setLine(null); }, 420));
    }, 340));
  };

  const undo = () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current || stageCleared || won || undos === 0 || undoStack.length === 0) { if (undos === 0 && !stageCleared) setMsg('No undos left.'); return; }
    const s = undoStack[undoStack.length - 1];
    setUndoStack(undoStack.slice(0, -1));
    setCells(mClone(s.cells)); setScore(s.score); setAdds(s.adds); setHints(s.hints); setStage(s.stage);
    setUndos(undos - 1); setSel(null); hintGen.current += 1; setHintPair(null); lineGen.current += 1; setLine(null); playGameSound('matching', 'move');
    setMsg('Undone.');
  };

  const addNumbers = () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current || adds === 0 || won || stuck || stageCleared) return;
    const rest = cells.filter((c) => !c.cleared);
    if (!rest.length) return;
    const room = MCOLS * M_MAX_ROWS - cells.length;
    if (room < MCOLS) { buzz('error'); playGameSound('matching', 'error'); setMsg('Board full — clear pairs before adding.'); return; }
    setUndoStack((s) => [...s.slice(-19), snap()]);
    const addCount = Math.min(rest.length, room);
    const added = rest.slice(rest.length - addCount).map((c) => ({ v: c.v, cleared: false, added: true }));
    const next = [...mClone(cells), ...added];
    while (next.length % MCOLS !== 0) next.push({ v: 0, cleared: true });
    if (!mFindPair(next) && addCount >= 2) {
      // Two equal neighbours in reading order always pair; merely copying
      // the last number once did not guarantee a legal pair.
      next[cells.length] = { v: rest[rest.length - 1].v, cleared: false, added: true };
      next[cells.length + 1] = { v: rest[rest.length - 1].v, cleared: false, added: true };
    }
    setCells(next); setAdds(adds - 1); setSel(null); hintGen.current += 1; setHintPair(null); playGameSound('matching', 'drop');
    setMsg('Numbers added below (blue).');
  };

  const useHint = async () => {
    dirtyRef.current = true;
    if (busy.current || hintBusyRef.current || won || stuck || stageCleared) return;
    if (hintPair) { setMsg('Hint already showing.'); return; }
    if (!pair) { setMsg(adds > 0 ? 'No pairs left — tap Add!' : 'No pairs left.'); return; }
    if (hints > 0) {
      setHints(hints - 1);
    } else {
      // Free hints exhausted: spend 1 coin hint token (fresh read, so a
      // hub-shop purchase is honoured), else point at the shop.
      hintBusyRef.current = true;
      const tokens = await loadHintTokens();
      setHintTokens(tokens);
      if (tokens <= 0) {
        hintBusyRef.current = false;
        buzz('error'); playGameSound('matching', 'error');
        setMsg('No hints left — buy hint tokens in the hub shop.');
        return;
      }
      await AsyncStorage.setItem(HINT_TOKENS_KEY, String(tokens - 1)).catch(() => {});
      setHintTokens(tokens - 1);
      hintBusyRef.current = false;
    }
    setHintPair(pair); setSel(null); playGameSound('matching', 'tap');
    setMsg('Hint: pair the two gold numbers.');
    const myHintGen = ++hintGen.current;
    timers.current.push(setTimeout(() => { if (hintGen.current === myHintGen) setHintPair(null); }, 3000));
  };

  const lineGeom = (a: number, b: number) => {
    const p = center(a), q = center(b);
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    return { p, q, len, ang, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 };
  };
  const renderLine = (a: number, b: number, color: string, animated: boolean) => {
    const g = lineGeom(a, b);
    const inner = (
      <>
        <Animated.View style={{
          position: 'absolute', left: g.p.x, top: g.p.y - 3.5, width: g.len, height: 7, borderRadius: 4,
          backgroundColor: color,
          // Draw on in the first ~45% of the clock, hold, then fade out
          // as the cleared pair settles into ghosts.
          opacity: animated
            ? lineAnim.interpolate({ inputRange: [0, 0.12, 0.68, 1], outputRange: [0, 1, 1, 0] })
            : 0.85,
          transform: [{ translateX: -g.len / 2 }, { rotate: `${g.ang}rad` }, { translateX: g.len / 2 },
            ...(animated ? [{ scaleX: lineAnim.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 1, 1] }) }] : [])],
        }} />
        {[g.p, g.q].map((pt, k) => (
          <Animated.View key={k} style={{
            position: 'absolute', left: pt.x - 7, top: pt.y - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: color,
            opacity: animated ? lineAnim.interpolate({ inputRange: [0, 0.12, 0.68, 1], outputRange: [0, 1, 1, 0] }) : 0.85,
            transform: animated
              ? [{ scale: lineAnim.interpolate({ inputRange: [0, k === 0 ? 0.18 : 0.45, 0.68, 1], outputRange: [0.2, 1.25, 1, 0.6] }) }]
              : [{ scale: 1 }],
          }} />
        ))}
      </>
    );
    // Hint line fades/rises in; the pair line runs its own clock.
    return animated ? (
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: gridW, height: gridH }}>{inner}</View>
    ) : (
      <RiseIn rise={0} style={{ position: 'absolute', left: 0, top: 0, width: gridW, height: gridH }}>{inner}</RiseIn>
    );
  };

  const bigBtn = (label: string, count: number | null, onPress: () => void, disabled: boolean) => (
    <View style={{ alignItems: 'center', width: 84 }}>
      <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
        style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: disabled ? 'rgba(255,201,60,0.35)' : C.gold,
          alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFF3C4', borderBottomWidth: 5, borderBottomColor: '#9A6A06', ...shadow }}>
        {!disabled ? <LinearGradient pointerEvents="none" colors={GRAD.gold} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 31 }} /> : null}
        {!disabled ? <View pointerEvents="none" style={{ position: 'absolute', left: 10, top: 5, width: 26, height: 13, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.55)', transform: [{ rotate: '-14deg' }] }} /> : null}
        <Icon name={label.startsWith('Undo')?'undo':label.startsWith('Hint')?'hint':'add'} size={32} color={C.ink} />
        {count != null && (
          <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11,
            backgroundColor: C.cream, borderWidth: 1.5, borderColor: '#B97F06', borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, ...shadow }}>
            <Text style={{ fontFamily: FONT2, fontSize: 13, color: C.ink }}>{count}</Text>
          </View>
        )}
      </Pressable>
      <Text style={{ fontFamily: FONT, fontSize: 13, color: C.cream, marginTop: 3 }}>{label}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', gap: 6 }}>
      <View style={{ width: gridW }}><LevelBar gameId="matching" /></View>
      {/* Stage / mode / score header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: gridW, justifyContent: 'center' }}>
        <Pressable onPress={cycleMode} accessibilityRole="button" accessibilityLabel="change mode, starts a new game"
          style={{ backgroundColor: '#123B45', borderRadius: 15, paddingVertical: 4, paddingHorizontal: 13, alignItems: 'center', borderWidth: 1.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.45)', overflow: 'hidden', ...shadow }}>
          <LinearGradient pointerEvents="none" colors={GRAD.deep} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <View pointerEvents="none" style={gloss} />
          <Text style={{ fontFamily: FONT, fontSize: 10, color: C.muted, letterSpacing: 1 }}>{MCONFIG[difficulty].label} MODE</Text>
          <Text style={{ fontFamily: FONT2, fontSize: 19, color: C.cream, lineHeight: 21 }}>{score}</Text>
        </Pressable>
        <View style={{ backgroundColor: '#123B45', borderRadius: 15, paddingVertical: 4, paddingHorizontal: 13, alignItems: 'center', borderWidth: 1.5, borderColor: C.gold, borderTopColor: '#FFF3C4', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.45)', overflow: 'hidden', ...shadow }}>
          <LinearGradient pointerEvents="none" colors={GRAD.deep} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <View pointerEvents="none" style={gloss} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="crown" size={13} color={C.gold} />
            <Text style={{ fontFamily: FONT, fontSize: 10, color: C.gold, letterSpacing: 1 }}>ALL TIME</Text>
          </View>
          <Text style={{ fontFamily: FONT2, fontSize: 19, color: C.tealBright, lineHeight: 21 }}>{best}</Text>
        </View>
        <Pressable onPress={() => reset()} accessibilityRole="button" accessibilityLabel="restart"
          style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: C.pink, borderTopColor: 'rgba(255,255,255,0.7)', borderBottomWidth: 4, borderBottomColor: 'rgba(120,20,70,0.6)', backgroundColor: 'rgba(255,143,199,0.16)', alignItems: 'center', justifyContent: 'center', ...shadow }}>
          <RotateMark size={21} color={C.pink} />
        </Pressable>
      </View>
      <Text style={{ fontFamily: FONT, fontSize: 13, color: C.muted }}>Stage {stage} · {alive} left</Text>
      {stageCleared || won ? <Banner text={`Stage ${stage} cleared!`} tone="teal" />
        : stuck ? <Banner text="No moves left — game over" tone="red" />
        : <Text style={[styles.msg, { fontSize: 14, minHeight: 18 }]}>{msg}</Text>}
      {(stageCleared || won) ? (
        <Row><Btn label="Next Level" small gold onPress={goNextStage} /></Row>
      ) : stuck ? (
        <Row>
          <Btn label="Retry" small gold onPress={() => reset(difficulty, true)} />
          <Btn label="New Game" small onPress={() => reset()} />
        </Row>
      ) : null}

      {/* Tall full-width board, centred in the measured flex slot */}
      <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }} onLayout={onSlotLayout}>
      <View style={{ width: gridW, height: gridH, backgroundColor: '#FFFDF4', borderRadius: 19, borderWidth: 2.5, borderColor: C.gold, borderTopColor: '#FFF3C4', borderBottomWidth: 5, borderBottomColor: '#9A6A06', overflow: 'hidden', ...shadow }}>
        <LinearGradient pointerEvents="none" colors={['#FFFFFF', '#FFF7DE', '#F3E3B8']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        {/* After the opaque cream gradient (it would hide the texture),
            still behind every cell. Parent already clips (overflow hidden). */}
        <BoardTexture tint="rgba(18,59,69,0.08)" radius={19} />
        {Array.from({ length: displayRows * MCOLS }, (_, i) => {
          const c = cells[i];
          const isSel = sel === i;
          const isHint = hintPair != null && (hintPair[0] === i || hintPair[1] === i);
          const inLine = line != null && (line.a === i || line.b === i);
          return (
            <Pressable key={i} disabled={!c || c.cleared} onPress={() => tap(i)}
              accessibilityRole="button" accessibilityLabel={!c ? 'empty' : c.cleared ? `cleared ${c.v}` : `number ${c.v}`}
              style={{ position: 'absolute', left: (i % MCOLS) * csW, top: Math.floor(i / MCOLS) * csH, width: csW, height: csH,
                borderRightWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(18,59,69,0.13)',
                alignItems: 'center', justifyContent: 'center' }}>
              {c && c.v > 0 && (
                <MCellDisc c={c} cs={discCs} rowH={csH} index={i} isSel={isSel} isHint={isHint} inLine={inLine} />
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
            <View style={{ backgroundColor: '#1E7FE0', borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', borderBottomWidth: 3, borderBottomColor: 'rgba(6,50,80,0.55)', paddingHorizontal: 9, paddingVertical: 2, ...shadow }}>
              <Text style={{ fontFamily: FONT2, fontSize: 16, color: '#FFF' }}>+{line.pts}</Text>
            </View>
          </Animated.View> ); })()}
      </View>
      </View>

      {/* Big Undo / Hint / Add */}
      <View style={{ flexDirection: 'row', width: gridW, justifyContent: 'space-between', paddingHorizontal: 6 }}>
        {bigBtn('Undo', undos, undo, undos === 0 || undoStack.length === 0 || stageCleared || won)}
        <View style={{ flexDirection: 'row', gap: 2 }}>
          {bigBtn(hints > 0 ? 'Hint' : `Hint·${hintTokens}`, hints > 0 ? hints : hintTokens, useHint, won || stuck || stageCleared)}
          {bigBtn('Add', adds, addNumbers, adds === 0 || won || stuck || stageCleared)}
        </View>
      </View>

      <View style={{ width: gridW }}><AdBanner placement="bannerBottom" /></View>
      {splash}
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
        // Hits may span two ships (hit one, later hit another before
        // sinking either), so requiring one placement to cover EVERY hit
        // returned no hint at all. Require covering at least one hit and
        // weight by how many hits it explains.
        const covered = hits.filter((h) => cells.includes(h)).length;
        if (hits.length > 0 && covered === 0) return;
        cells.forEach((x) => { if (!shots[x] && !revealed[x]) scores[x] += 1 + covered * 3; });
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

function aiChooseTarget(myShips: number[][], aiShots: boolean[], aiRevealed: boolean[], difficulty: WDifficulty, tier = 0): number {
  const free = (i: number) => i >= 0 && i < WS * WS && !aiShots[i] && !aiRevealed[i];
  // Tier 0..9 slowly sharpens shot selection: Normal/Easy lean on the
  // probability-density target more often, Easy's random shots fade out.
  const densityChance = difficulty === 'hard' ? 100 : difficulty === 'normal' ? tier * 9 : Math.max(0, (tier - 3) * 7);
  if (rnd(100) < densityChance) {
    const t = densityTarget(myShips, aiShots, aiRevealed);
    if (t != null) return t;
  }
  if (difficulty === 'easy' && rnd(100) < Math.max(5, 35 - tier * 4)) {
    const pool: number[] = [];
    for (let i = 0; i < WS * WS; i++) if (free(i)) pool.push(i);
    if (pool.length > 0) return pool[rnd(pool.length)];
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
    // Only extend a line when the hits are one contiguous ship segment;
    // hits on two ships in one row must not invent ends beyond both.
    const contiguous = (v: number[]) => Math.max(...v) - Math.min(...v) === v.length - 1;
    if (unsunkHits.length >= 2 && rows.every((r) => r === rows[0]) && contiguous(cols)) {
      if (Math.min(...cols) > 0) ends.push(rows[0] * WS + Math.min(...cols) - 1);
      if (Math.max(...cols) < WS - 1) ends.push(rows[0] * WS + Math.max(...cols) + 1);
    } else if (unsunkHits.length >= 2 && cols.every((c) => c === cols[0]) && contiguous(rows)) {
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
  const pool = difficulty === 'easy' && tier < 4 ? [...parity, ...rest] : parity.length > 0 ? parity : rest;
  if (pool.length > 0) return pool[rnd(pool.length)];
  // Never soft-lock the AI turn: any unshot square beats returning undefined.
  const anyFree = Array.from({ length: WS * WS }, (_, i) => i).find((i) => free(i));
  return anyFree ?? 0;
}


/**
 * Illustrated ship silhouette spanning its cells (drawn with Views, no
 * emoji): pointed bow, flat stern with wake, deck, bridge, mast and
 * turrets with barrels. Drawn once in canonical horizontal form (bow to
 * the right) and rotated 90 degrees for vertical ships. Hit cells get a
 * drawn burst; sunk ships go dark red/grey, tilt, and smoke.
 * Only ever rendered for ships the viewer may see whole: their own fleet,
 * or enemy ships already sunk (an unsunk enemy hull would leak position).
 */
function HitBurst({ size }: { size: number }) {
  const d = size * 0.58;
  return (
    <View pointerEvents="none" style={{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: d, height: d, borderRadius: d / 2, backgroundColor: '#F97316', borderWidth: Math.max(1, size * 0.06), borderColor: '#DC2626' }} />
      <View style={{ position: 'absolute', width: d * 0.55, height: d * 0.55, borderRadius: d * 0.28, backgroundColor: '#FACC15' }} />
      {[45, -45].map((deg) => (
        <View key={deg} style={{
          position: 'absolute', width: d * 0.92, height: Math.max(2, size * 0.09), borderRadius: 2,
          backgroundColor: '#FFF7E0', transform: [{ rotate: `${deg}deg` }],
        }} />
      ))}
    </View>
  );
}

function ShipHull({ ship, cell, gap, hull, deck, trim, hits, sunk }: {
  ship: number[]; cell: number; gap: number;
  hull: string; deck: string; trim: string;
  hits?: boolean[]; sunk?: boolean;
}) {
  const rows = ship.map((i) => Math.floor(i / WS));
  const cols = ship.map((i) => i % WS);
  const horiz = rows.every((r) => r === rows[0]);
  const len = ship.length;
  const lengthPx = len * cell + (len - 1) * gap;
  const minR = Math.min(...rows), minC = Math.min(...cols);
  const hullColor = sunk ? '#7F1D1D' : hull;
  const deckColor = sunk ? '#57534E' : deck;
  const trimColor = sunk ? '#FCA5A5' : trim;
  const turretAt = len >= 4 ? [0.2, 0.5, 0.8] : len === 3 ? [0.26, 0.74] : [0.64];
  const turretD = cell * 0.46;
  // Index of each cell along the ship axis (0 = stern, len-1 = bow).
  const axisIndex = (i: number) => (horiz ? (i % WS) - minC : Math.floor(i / WS) - minR);
  // Entrance: hulls glide/fade in on mount (keyed by their cells at the
  // call site, so a shuffle re-deals them smoothly instead of teleporting).
  const enter = useRef(new Animated.Value(0)).current;
  // Sinking: tilt + settle downward on a slow spring rather than snapping
  // to the wreck pose. Enemy hulls only mount once sunk, so for them this
  // plays as the wreck surfacing and settling.
  const sink = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 6 }).start();
  }, [enter]);
  useEffect(() => {
    Animated.spring(sink, { toValue: sunk ? 1 : 0, useNativeDriver: true, speed: 7, bounciness: 5 }).start();
  }, [sunk, sink]);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', zIndex: 5,
      left: minC * (cell + gap), top: minR * (cell + gap),
      width: horiz ? lengthPx : cell, height: horiz ? cell : lengthPx,
      opacity: enter.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
      transform: [{ translateY: Animated.add(
        enter.interpolate({ inputRange: [0, 1], outputRange: [-cell * 0.35, 0] }),
        sink.interpolate({ inputRange: [0, 1], outputRange: [0, cell * 0.09] }),
      ) }],
    }}>
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', width: lengthPx, height: cell,
        left: horiz ? 0 : (cell - lengthPx) / 2,
        top: horiz ? 0 : (lengthPx - cell) / 2,
        opacity: sink.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }),
        transform: [{ rotate: sink.interpolate({
          inputRange: [0, 1],
          outputRange: [`${horiz ? 0 : 90}deg`, `${(horiz ? 0 : 90) + 3.5}deg`],
        }) }],
      }}>
        {/* Wake trailing the stern */}
        {[0.3, 0.62].map((f, k) => (
          <View key={k} style={{
            position: 'absolute', left: -cell * 0.72, top: cell * f,
            width: cell * 0.78, height: Math.max(2, cell * 0.07), borderRadius: 3,
            backgroundColor: 'rgba(224,242,254,0.5)',
            transform: [{ rotate: `${k === 0 ? 15 : -15}deg` }],
          }} />
        ))}
        <View style={{
          position: 'absolute', left: -cell * 0.3, top: cell * 0.34,
          width: cell * 0.42, height: cell * 0.32, borderRadius: cell * 0.16,
          backgroundColor: 'rgba(224,242,254,0.55)',
        }} />
        {/* Hull body: rounded stern, tapering to the bow */}
        <View style={{
          position: 'absolute', left: cell * 0.05, right: cell * 0.34,
          top: cell * 0.15, bottom: cell * 0.15,
          backgroundColor: hullColor, borderWidth: Math.max(1, cell * 0.05), borderColor: trimColor,
          borderTopLeftRadius: cell * 0.2, borderBottomLeftRadius: cell * 0.2,
          borderTopRightRadius: cell * 0.46, borderBottomRightRadius: cell * 0.46,
          ...shadow,
        }} />
        {/* Pointed bow wedge */}
        <View style={{
          position: 'absolute', right: cell * 0.02, top: cell * 0.5 - cell * 0.33,
          width: 0, height: 0,
          borderTopWidth: cell * 0.33, borderBottomWidth: cell * 0.33,
          borderLeftWidth: cell * 0.44,
          borderTopColor: 'transparent', borderBottomColor: 'transparent',
          borderLeftColor: hullColor,
        }} />
        {/* Deck */}
        <View style={{
          position: 'absolute', left: cell * 0.22, right: cell * 0.62,
          top: cell * 0.29, bottom: cell * 0.29, borderRadius: cell * 0.2,
          backgroundColor: deckColor, opacity: 0.92,
        }} />
        <View style={{
          position: 'absolute', left: cell * 0.3, right: cell * 0.78, top: cell * 0.5 - 1,
          height: 2, borderRadius: 1, backgroundColor: 'rgba(0,0,0,0.28)',
        }} />
        {/* Bridge / superstructure with windows, near the stern */}
        <View style={{
          position: 'absolute', left: lengthPx * 0.3, top: cell * 0.23,
          width: cell * 0.44, height: cell * 0.54, borderRadius: cell * 0.1,
          backgroundColor: trimColor, borderWidth: 1, borderColor: 'rgba(0,0,0,0.3)',
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly',
        }}>
          {[0, 1, 2].map((k) => (
            <View key={k} style={{ width: Math.max(2, cell * 0.09), height: Math.max(2, cell * 0.09), borderRadius: cell * 0.05, backgroundColor: '#083344' }} />
          ))}
        </View>
        {/* Mast */}
        <View style={{
          position: 'absolute', left: lengthPx * 0.3 + cell * 0.2, top: cell * 0.06,
          width: Math.max(2, cell * 0.06), height: cell * 0.2, backgroundColor: trimColor, borderRadius: 2,
        }} />
        {/* Turrets with barrels angled toward the bow */}
        {turretAt.map((f, k) => (
          <View key={k} pointerEvents="none" style={{
            position: 'absolute', left: f * lengthPx - turretD / 2, top: (cell - turretD) / 2,
            width: turretD, height: turretD,
          }}>
            <View style={{
              position: 'absolute', left: turretD * 0.42, top: turretD / 2 - Math.max(1, cell * 0.035),
              width: cell * 0.52, height: Math.max(2, cell * 0.07), borderRadius: 2,
              backgroundColor: '#1F2937', transform: [{ rotate: `${k % 2 === 0 ? -16 : 14}deg` }],
            }} />
            <View style={{
              width: turretD, height: turretD, borderRadius: turretD / 2,
              backgroundColor: hullColor, borderWidth: Math.max(1, cell * 0.05), borderColor: trimColor,
              alignItems: 'center', justifyContent: 'center',
            }}>
              <View style={{ width: turretD * 0.4, height: turretD * 0.4, borderRadius: turretD * 0.2, backgroundColor: deckColor }} />
            </View>
          </View>
        ))}
        {/* Hit bursts / sunk smoke on the struck cells */}
        {ship.filter((i) => sunk || hits?.[i]).map((i) => {
          const cx = axisIndex(i) * (cell + gap) + cell / 2;
          return (
            <View key={i} pointerEvents="none" style={{
              position: 'absolute', left: cx - cell / 2, top: 0,
              width: cell, height: cell, alignItems: 'center', justifyContent: 'center',
            }}>
              {sunk && (
                <View style={{
                  position: 'absolute', top: -cell * 0.16, left: cell * 0.18,
                  width: cell * 0.34, height: cell * 0.34, borderRadius: cell * 0.17,
                  backgroundColor: 'rgba(87,83,78,0.75)',
                }} />
              )}
              <HitBurst size={cell} />
            </View>
          );
        })}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * One-shot impact effect for the most recent Warship shot: an expanding
 * shockwave ring, splash droplets arcing up and out (miss) or a burst
 * flash (hit/sunk), and rising smoke for a sinking. Keyed by shot
 * sequence at the call site so each shot replays it; runs entirely on
 * the native driver and leaves nothing behind.
 */
function ShotFx({ size, result }: { size: number; result: 'miss' | 'hit' | 'sunk' }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 780, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a]);
  const ringColor = result === 'miss' ? 'rgba(224,242,254,0.95)' : result === 'sunk' ? '#FCA5A5' : '#FDE68A';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, alignItems: 'center', justifyContent: 'center', zIndex: 8 }}>
      {/* Shockwave ring */}
      <Animated.View style={{
        position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36,
        borderWidth: Math.max(2, size * 0.07), borderColor: ringColor,
        opacity: a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0.95, 0.7, 0] }),
        transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1.55] }) }],
      }} />
      {/* Second, slower ripple */}
      <Animated.View style={{
        position: 'absolute', width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36,
        borderWidth: Math.max(1.5, size * 0.045), borderColor: ringColor,
        opacity: a.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.55, 0] }),
        transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.25] }) }],
      }} />
      {/* Splash / spark droplets arcing out and falling back */}
      {[-0.42, -0.18, 0.05, 0.28, 0.46].map((fx, k) => (
        <Animated.View key={k} style={{
          position: 'absolute', left: size / 2 - size * 0.045, top: size / 2 - size * 0.045,
          width: size * 0.09, height: size * 0.09, borderRadius: size * 0.045,
          backgroundColor: result === 'miss' ? '#E0F2FE' : k % 2 ? '#FACC15' : '#F97316',
          opacity: a.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 0.9, 0] }),
          transform: [
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, fx * size] }) },
            { translateY: a.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, -size * (0.34 + (k % 3) * 0.09), size * 0.16] }) },
            { scale: a.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.6, 1.15, 0.5] }) },
          ],
        }} />
      ))}
      {result !== 'miss' && (
        <Animated.View style={{
          opacity: a.interpolate({ inputRange: [0, 0.3, 0.75, 1], outputRange: [1, 1, 0.85, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 0.35, 0.6, 1], outputRange: [0.3, 1.35, 1.05, 1] }) }],
        }}>
          <HitBurst size={size} />
        </Animated.View>
      )}
      {result === 'sunk' && [0, 1, 2].map((k) => (
        <Animated.View key={`smoke-${k}`} style={{
          position: 'absolute', left: size * (0.3 + k * 0.16), top: size * 0.34,
          width: size * 0.3, height: size * 0.3, borderRadius: size * 0.15,
          backgroundColor: 'rgba(87,83,78,0.8)',
          opacity: a.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.75, 0] }),
          transform: [
            { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -size * (0.55 + k * 0.14)] }) },
            { translateX: a.interpolate({ inputRange: [0, 1], outputRange: [0, (k - 1) * size * 0.12] }) },
            { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.5] }) },
          ],
        }} />
      ))}
    </View>
  );
}

/** Pulsing aim reticle / hint marker (breathes instead of sitting static). */
function AimMark({ size, hint }: { size: number; hint?: boolean }) {
  const pulse = usePulse(true, 1.22, 540);
  return (
    <Animated.Text style={{
      fontFamily: FONT2, fontSize: Math.round(size * (hint ? 0.55 : 0.6)),
      color: hint ? C.cream : C.gold2, transform: [{ scale: pulse }],
    }}>{hint ? '?' : '+'}</Animated.Text>
  );
}

export function WarshipGame() {
  const prog = useLevel('warship');
  const { noteSolve, splash } = useMotivation();
  const { W } = useFit(688, 140);
  const [twoPlayer, setTwoPlayer] = useState(false);
  // fleets[p] = player p's ships; shotsBy[p] = shots p fired at the opponent.
  const [fleets, setFleets] = useState<number[][][]>(() => [placeFleet(), placeFleet()]);
  const [shotsBy, setShotsBy] = useState<boolean[][]>(() => [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  // Water auto-revealed around a sunk ship: known, but NOT a shot fired,
  // so it must not inflate SHOTS / dilute ACCURACY.
  const [revealedBy, setRevealedBy] = useState<boolean[][]>(() => [Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
  const [runTier, setRunTier] = useState(prog.tier);
  const hintAllowance = Math.max(1, 3 - Math.floor(runTier / 3));
  const advancing = useRef(false);
  const [hints, setHints] = useState<[number, number]>(() => [hintAllowance, hintAllowance]);
  const [difficulty, setDifficulty] = useState<WDifficulty>('normal');
  const [hintCell, setHintCell] = useState<number | null>(null);
  const [turn, setTurn] = useState(0);
  const [msg, setMsg] = useState('Tap a square to fire. Shuffle your fleet first if you like.');
  // Pass-and-play privacy: fleets are only ever rendered on their owner's
  // setup screen or as the current player's mini-board. Between turns the
  // pass screen shows nothing, so handing the phone over leaks nothing.
  const [screen, setScreen] = useState<{ kind: 'setup' | 'pass' | 'play'; player: number; then?: 'setup' | 'play'; note?: string }>({ kind: 'play', player: 0 });
  const winAwarded = useRef(false); // one win bonus per battle
  // Most recent shot, for the impact effect (ring/splash/burst/smoke).
  const [lastShot, setLastShot] = useState<{ p: number; i: number; result: 'miss' | 'hit' | 'sunk'; seq: number } | null>(null);
  const shotSeq = useRef(0);
  const smokeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef<Set<string>>(new Set()); // authoritative vs stale-closure double taps
  const advanceGen = useRef(0);
  useEffect(() => () => { if (smokeTimer.current) clearTimeout(smokeTimer.current); }, []);

  const opp = 1 - turn;
  const winner = fleetSunk(fleets[1], shotsBy[0]) ? 0 : fleetSunk(fleets[0], shotsBy[1]) ? 1 : null;
  const over = winner != null;
  const aiTurn = !twoPlayer && turn === 1 && !over && screen.kind === 'play';
  const name = (p: number) => (twoPlayer ? `Player ${p + 1}` : p === 0 ? 'You' : 'Enemy');
  const shotsFired = shotsBy[turn].filter(Boolean).length;
  const hits = shotsBy[turn].filter((sh, i) => sh && shipAt(fleets[opp], i) >= 0).length;
  const accuracy = shotsFired === 0 ? '—' : `${Math.round((hits / shotsFired) * 100)}%`;
  const coord = (i: number) => `${'ABCDEFGH'[i % WS]}${Math.floor(i / WS) + 1}`;

  const reset = (tp: boolean = twoPlayer, tierOverride?: number) => {
    advancing.current = false;
    advanceGen.current += 1;
    firedRef.current = new Set();
    if (smokeTimer.current) { clearTimeout(smokeTimer.current); smokeTimer.current = null; }
    if (tierOverride != null) setRunTier(tierOverride);
    setTwoPlayer(tp);
    setFleets([placeFleet(), placeFleet()]);
    setShotsBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    setRevealedBy([Array(WS * WS).fill(false), Array(WS * WS).fill(false)]);
    const hintsForTier = Math.max(1, 3 - Math.floor((tierOverride ?? runTier) / 3));
    setHints([hintsForTier, hintsForTier]); setHintCell(null); setTurn(0); winAwarded.current = false; setLastShot(null);
    if (tp) {
      setScreen({ kind: 'setup', player: 0 });
      setMsg('Player 1: shuffle until you like your fleet, then tap Ready. Keep it secret!');
    } else {
      setScreen({ kind: 'play', player: 0 });
      setMsg('Tap a square to fire. Shuffle your fleet first if you like.');
    }
  };

  /** Win -> advance the actual level, then a fresh battle at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return; // player already started a new game meanwhile
    reset(twoPlayer, tierForLevel(level));
    if (!twoPlayer) setMsg(`Level ${level} — the enemy aims sharper. Tap a square to fire.`);
  };

  const fire = (p: number, i: number) => {
    const o = 1 - p;
    if (over || shotsBy[p][i] || revealedBy[p][i] || firedRef.current.has(`${p}-${i}`)) return;
    firedRef.current.add(`${p}-${i}`);
    setHintCell(null);
    const nextShots = shotsBy.map((a) => a.slice());
    nextShots[p][i] = true;
    const si = shipAt(fleets[o], i);
    if (si >= 0 && shipSunk(fleets[o][si], nextShots[p])) {
      const nextRev = revealedBy.map((a) => a.slice());
      halo(fleets[o][si]).forEach((x) => { if (!nextShots[p][x]) nextRev[p][x] = true; });
      setRevealedBy(nextRev);
    }
    shotSeq.current += 1;
    setLastShot({ p, i, seq: shotSeq.current, result: si < 0 ? 'miss' : shipSunk(fleets[o][si], nextShots[p]) ? 'sunk' : 'hit' });
    setShotsBy(nextShots);
    const fxPos = fxAt(i % WS, Math.floor(i / WS), WS, WS, 0.4, 0.34);
    // Sunk: big splash now, smoke a beat later (burst throttling would
    // swallow a same-tick second small burst; rising smoke reads better
    // delayed anyway).
    const sunkFx = () => {
      burst('splash', { ...fxPos, count: 30, power: 1.25 });
      if (smokeTimer.current) clearTimeout(smokeTimer.current);
      smokeTimer.current = setTimeout(() => burst('smoke', { ...fxPos, count: 14, power: 1 }), 700);
    };
    if (fleetSunk(fleets[o], nextShots[p])) {
      sunkFx(); // final sinking; the win confetti below is a separate kind
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      playGameSound('warship', p === 0 || twoPlayer ? 'win' : 'error');
      if (!twoPlayer && p === 0) {
        noteSolve();
        if (!winAwarded.current) { winAwarded.current = true; prog.award(25 + runTier * 2); }
      }
      setMsg(`${name(p)} sank the whole fleet!`);
      return;
    }
    if (si >= 0) {
      const sunk = shipSunk(fleets[o][si], nextShots[p]);
      // Hit = splash at the impact cell (whoever fired — it is water, not
      // a celebration); sunk = bigger splash + smoke. Fired before the
      // sound so the central generic sparkle/stars is throttled away.
      if (sunk) sunkFx();
      else burst('splash', { ...fxPos, count: 18, power: 0.8 });
      buzz(p === 0 || twoPlayer ? 'success' : 'error');
      playGameSound('warship', sunk ? 'merge' : 'eat');
      if (p === 0 || twoPlayer) noteSolve();
      if (!twoPlayer && p === 0) prog.award(sunk ? 10 : 3);
      setMsg(twoPlayer
        ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! ${name(p)} fires again.`
        : p === 0
          ? `${coord(i)} — ${sunk ? 'ship sunk' : 'hit'}! Fire again.`
          : sunk ? 'Enemy sank one of your ships! It fires again...' : 'Enemy hit your ship! It fires again...');
      return; // a hit earns another shot — turn stays
    }
    buzz('light');
    playGameSound('warship', 'drop');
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

  // Single-tap fire (Jad: hidden double-tap made Warship unplayable).
  // Tapping any unshot enemy square fires at it immediately.
  const tapCell = (i: number) => {
    if (over || aiTurn || screen.kind !== 'play' || shotsBy[turn][i] || revealedBy[turn][i]) return;
    fire(turn, i);
  };

  const useHint = () => {
    if (over || aiTurn || screen.kind !== 'play' || hints[turn] === 0) return;
    // Density only uses the shooter's own hit/miss knowledge — no peeking,
    // so it is fair in 2-player too (3 each).
    const t = densityTarget(fleets[opp], shotsBy[turn], revealedBy[turn]);
    if (t == null) { setMsg('No hint available.'); return; }
    setHints((h) => (turn === 0 ? [h[0] - 1, h[1]] : [h[0], h[1] - 1]));
    setHintCell(t); playGameSound('warship', 'tap');
    setMsg(`Hint: ${coord(t)} is the most likely ship square. Tap it to fire.`);
  };

  useEffect(() => {
    if (!aiTurn) return;
    const t = setTimeout(() => {
      fire(1, aiChooseTarget(fleets[0], shotsBy[1], revealedBy[1], difficulty, Math.max(runTier, prog.tier)));
    }, 520);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiTurn, shotsBy, revealedBy, fleets, difficulty, runTier]);

  // Square cells sized by WIDTH (the old height budget shrank them to
  // 24px and made the grid hard to tap). 42 = row-number gutter (16) +
  // board padding (12) + cell gaps (14). Controls stay in flow below;
  // the page scrolls rather than cells shrinking or overlapping.
  const cs = Math.max(26, Math.min(48, Math.floor((W - 42) / WS)));
  const mini = Math.max(12, Math.min(17, Math.floor(W * 0.045)));
  const fleetChips = (ships: number[][], shots: boolean[], label: string) => (
    <View style={{ gap: 3 }}>
      <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1 }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
        {ships.map((sh, i) => {
          const sunk = shipSunk(sh, shots);
          const dmg = sh.filter((x) => shots[x]).length;
          return (
            <Pop key={i} tick={sunk ? 1 : 0}>
            <View style={{
              borderRadius: 9, paddingVertical: 3, paddingHorizontal: 8, borderWidth: 1.5,
              borderColor: sunk ? C.red : C.line,
              backgroundColor: sunk ? 'rgba(242,96,76,0.3)' : 'rgba(0,0,0,0.28)',
              opacity: sunk ? 0.8 : 1,
            }}>
              <Text style={{ fontFamily: FONT, fontSize: 12, color: sunk ? C.red : C.cream }}>
                {sunk ? `${sh.length} SUNK` : `${sh.length}${dmg > 0 ? ` (${dmg} hit)` : ''}`}
              </Text>
            </View>
            </Pop>
          );
        })}
      </View>
    </View>
  );

  const header = (
    <>
      <View style={{ width: W }}><LevelBar gameId="warship" /></View>
      <ModeToggle twoPlayer={twoPlayer} gameId="warship" onChange={(tp) => reset(tp)} />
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
              setMsg(`${name(screen.player)} to fire. Tap a square to fire.`);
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
        <Text style={{ fontFamily: FONT, color: C.gold2, fontSize: 13, letterSpacing: 1, textAlign: 'center', width: W }}>{name(p).toUpperCase()} FLEET — ONLY YOU SEE THIS</Text>
        <View style={styles.board}>
          {/* BoardTexture self-clips (own radius + overflow hidden), so the
              parent keeps no overflow: hidden — that would clip the board
              shadow and edge-cell shot rings / hull tilt. */}
          <BoardTexture radius={23} />
          <View style={{ position: 'relative', width: cs * WS + (WS - 1) * 2, height: cs * WS + (WS - 1) * 2 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * WS + (WS - 1) * 2 }}>
              {Array.from({ length: WS * WS }, (_, i) => (
                <View key={i} style={{
                  width: cs, height: cs, borderRadius: 11, borderBottomColor: 'rgba(0,0,0,0.3)',
                  backgroundColor: (Math.floor(i / WS) + (i % WS)) % 2 ? '#155E75' : '#0E7490',
                  borderWidth: 1, borderColor: 'rgba(255,247,224,0.18)',
                }} />
              ))}
            </View>
            {fleets[p].map((ship, si) => (
              <ShipHull key={ship.join('-')} ship={ship} cell={cs} gap={2}
                hull={p === 0 ? '#0F766E' : '#BE185D'}
                deck={p === 0 ? '#5EEAD4' : '#F9A8D4'}
                trim="#FFF7E0" />
            ))}
          </View>
        </View>
        {fleetChips(fleets[p], Array(WS * WS).fill(false), `${name(p).toUpperCase()} FLEET — SHIPS OF 4 · 3 · 3 · 2`)}
        <Row>
          <Btn label="Shuffle Fleet" small onPress={() => {
            setFleets((f) => f.map((fl, k) => (k === p ? placeFleet() : fl)));
            buzz('light'); playGameSound('warship', 'flip');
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
      {over && (twoPlayer || winner === 0) ? (
        <Row>
          <Btn label="Next Level" small gold onPress={nextLevel} />
          <Btn label="New Game" small onPress={() => reset()} />
        </Row>
      ) : over ? (
        <Row><Btn label="New Game" small gold onPress={() => reset()} /></Row>
      ) : null}
      <Text style={{ fontFamily: FONT, color: C.gold2, fontSize: 13, letterSpacing: 1, textAlign: 'center', width: W }}>
        {twoPlayer ? `${name(opp).toUpperCase()} WATERS — ${name(turn).toUpperCase()} TO FIRE` : 'ENEMY WATERS — TAP A SQUARE TO FIRE'}
      </Text>
      <View style={styles.board}>
        <BoardTexture radius={23} />
        <View style={{ flexDirection: 'row', gap: 2, marginBottom: 2, marginLeft: 18 }}>
          {'ABCDEFGH'.split('').map((ch) => (
            <Text key={ch} style={{ width: cs, textAlign: 'center', fontFamily: FONT, fontSize: 11, color: C.muted }}>{ch}</Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 2 }}>
        <View style={{ width: 16, gap: 2 }}>
          {Array.from({ length: WS }, (_, r) => (
            <Text key={r} style={{ height: cs, lineHeight: cs, textAlign: 'center', fontFamily: FONT, fontSize: 11, color: C.muted }}>{r + 1}</Text>
          ))}
        </View>
        <View style={{ position: 'relative', width: cs * WS + (WS - 1) * 2, height: cs * WS + (WS - 1) * 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: cs * WS + (WS - 1) * 2 }}>
          {myShots.map((shot, i) => {
            const known = shot || myRevealed[i];
            const si = shipAt(fleets[opp], i);
            const isHit = shot && si >= 0;
            const isSunk = isHit && shipSunk(fleets[opp][si], myShots);
            const isHint = hintCell === i && !known;
            return (
              <Pressable key={i} onPress={() => tapCell(i)} disabled={known || aiTurn || over} hitSlop={2}
                accessibilityRole="button" accessibilityLabel={`${coord(i)}${isHit ? ' hit' : known ? ' miss' : ''}`}>
                <Pop tick={known ? 1 : 0} delay={myRevealed[i] && !shot ? (Math.abs((i % WS) - 3.5) + Math.abs(Math.floor(i / WS) - 3.5)) * 26 : 0}>
                  <View style={{
                    width: cs, height: cs, borderRadius: 11, borderBottomColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center',
                    backgroundColor: isSunk ? '#450A0A' : isHit ? '#F97316' : known ? '#083344' : isHint ? 'rgba(168,85,247,0.55)' : ((Math.floor(i / WS) + (i % WS)) % 2 ? '#155E75' : '#0E7490'),
                    borderWidth: isSunk || isHint ? 2.5 : 1,
                    borderColor: isSunk ? C.gold2 : isHint ? C.pink : 'rgba(255,247,224,0.18)',
                  }}>
                    {isHit && !isSunk && <HitBurst size={cs} />}
                    {known && !isHit && <View style={{ width: shot ? 9 : 5, height: shot ? 9 : 5, borderRadius: 5, backgroundColor: C.cream, opacity: shot ? 0.9 : 0.45 }} />}
                    {isHint && <AimMark size={cs} hint />}
                    {lastShot && lastShot.p === turn && lastShot.i === i && (
                      <ShotFx key={lastShot.seq} size={cs} result={lastShot.result} />
                    )}
                  </View>
                </Pop>
              </Pressable>
            );
          })}
        </View>
        {fleets[opp].filter((ship) => shipSunk(ship, myShots)).map((ship, si) => (
          <ShipHull key={ship.join('-')} ship={ship} cell={cs} gap={2} sunk hits={myShots}
            hull="#991B1B" deck="#57534E" trim="#FCA5A5" />
        ))}
        </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start', width: W }}>
        <View>
          <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 11, letterSpacing: 1, marginBottom: 4 }}>
            {twoPlayer ? `${name(turn).toUpperCase()} FLEET` : 'YOUR FLEET'}
          </Text>
          <View style={[styles.board, { padding: 4, borderRadius: 16 }]}>
            <View style={{ position: 'relative', width: mini * WS + (WS - 1) * 2, height: mini * WS + (WS - 1) * 2 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: mini * WS + (WS - 1) * 2 }}>
                {shotsBy[opp].map((shot, i) => {
                  const known = shot || revealedBy[opp][i];
                  const isShip = shipAt(fleets[turn], i) >= 0;
                  return (
                    <View key={i} style={{
                      width: mini, height: mini, borderRadius: 5, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: known && !isShip ? '#083344' : '#155E75',
                    }}>
                      {known && !isShip && <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: C.cream, opacity: shot ? 0.9 : 0.45 }} />}
                      {lastShot && lastShot.p === opp && lastShot.i === i && (
                        <ShotFx key={lastShot.seq} size={mini} result={lastShot.result} />
                      )}
                    </View>
                  );
                })}
              </View>
              {fleets[turn].map((ship, si) => (
                <ShipHull key={ship.join('-')} ship={ship} cell={mini} gap={2}
                  hits={shotsBy[opp]} sunk={shipSunk(ship, shotsBy[opp])}
                  hull={turn === 0 ? '#0F766E' : '#BE185D'}
                  deck={turn === 0 ? '#5EEAD4' : '#F9A8D4'}
                  trim="#FFF7E0" />
              ))}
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
        {!twoPlayer && !started && <Btn label="Shuffle Fleet" small onPress={() => { setFleets((f) => [placeFleet(), f[1]]); playGameSound('warship', 'flip'); setMsg('Fleet repositioned. Fire when ready.'); }} />}
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Text style={styles.hint}>{twoPlayer
        ? 'Pass-and-play: fleets stay hidden, a miss passes the phone, a hit fires again. Water around a sunk ship is revealed for free.'
        : 'Tap a square on the enemy waters to fire. A hit earns another shot. Ships never touch — water around a sunk ship is revealed for free.'}</Text>
      {splash}
    </View>
  );
}

/* ================================================================
   Wood Blocks — place polyominoes, clear full rows and columns.
   ================================================================ */
const BS = 8;

// __WOOD_PURE_START__
/**
 * Pure Wood Blocks piece logic (no React Native imports in this section, so
 * the generator/solver can be unit-tested in Node by extracting it).
 *
 * Tray guarantee: every dealt tray has at least one full placement sequence
 * (some order of the 3 pieces, in their dealt orientations, simulating line
 * clears between placements) on the board it was dealt for. Candidates are
 * sampled with variety weighting and verified by a bounded solver; if no
 * candidate verifies, a constructive rescue builds the tray piece-by-piece
 * against a simulated board, which is solvable by construction.
 */
type Shape = { cells: [number, number][]; color: string; family?: string };
type WoodDifficulty = 'easy' | 'normal' | 'hard';
// Wood tones only (maple, honey oak, cedar, teak, cherry, walnut,
// mahogany, dark walnut) — matte timber shades, no plastic pink/purple.
const WOOD = ['#E0AA6E', '#C68642', '#D18A4A', '#A9713F', '#B5522D', '#8B5A2B', '#7A4A2E', '#5F3D22'];

/**
 * Shape set per Jad's final decision 2026-12-31 (three removal
 * rounds; removed families are listed in the audit, not here).
 * Final set:
 * 14 families, 45 orientations (every rotation + reflection
 * generated, so L deals as J, S as Z). The only pieces over 5 cells
 * are rect-2x3 (6) and block-3x3 (9); the tray
 * solver/rescue below guarantees every dealt tray is placeable in
 * some order regardless. `factor` down-weights the clumsier
 * families within their size.
 */
const SHAPE_PATTERNS: { name: string; rows: string[]; factor?: number }[] = [
  { name: 'single', rows: ['X'] },
  { name: 'domino', rows: ['XX'] },
  { name: 'tri-line', rows: ['XXX'] },
  { name: 'tri-corner', rows: ['XX', 'X.'] },
  { name: 'tetra-line', rows: ['XXXX'] },
  { name: 'square', rows: ['XX', 'XX'] },
  { name: 'tee-4', rows: ['XXX', '.X.'] },
  { name: 'ell-4', rows: ['XXX', 'X..'] },
  { name: 'ess-4', rows: ['.XX', 'XX.'] },
  { name: 'penta-line', rows: ['XXXXX'] },
  { name: 'ell-5', rows: ['XXXX', 'X...'] },
  { name: 'vee-5', rows: ['XXX', 'X..', 'X..'] },
  { name: 'rect-2x3', rows: ['XXX', 'XXX'] },
  { name: 'block-3x3', rows: ['XXX', 'XXX', 'XXX'], factor: 0.8 },
];

function woodNormalize(cells: [number, number][]): [number, number][] {
  const minR = Math.min(...cells.map(([r]) => r));
  const minC = Math.min(...cells.map(([, c]) => c));
  return cells.map(([r, c]): [number, number] => [r - minR, c - minC])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const woodKey = (cells: [number, number][]) => cells.map(([r, c]) => r + ',' + c).join(';');

/** All distinct orientations (rotations + reflections) of a pattern. */
function woodOrientations(rows: string[]): [number, number][][] {
  let cells: [number, number][] = [];
  rows.forEach((row, r) => row.split('').forEach((ch, c) => { if (ch === 'X') cells.push([r, c]); }));
  const seen = new Map<string, [number, number][]>();
  for (const mirror of [false, true]) {
    let cur = mirror ? cells.map(([r, c]): [number, number] => [r, -c]) : cells;
    for (let k = 0; k < 4; k++) {
      const norm = woodNormalize(cur);
      seen.set(woodKey(norm), norm);
      cur = cur.map(([r, c]): [number, number] => [c, -r]);
    }
  }
  return [...seen.values()];
}

type WoodFamily = { name: string; size: number; factor: number; orientations: [number, number][][] };
const SHAPE_FAMILIES: WoodFamily[] = SHAPE_PATTERNS.map((p) => {
  const orientations = woodOrientations(p.rows);
  return { name: p.name, size: orientations[0].length, factor: p.factor ?? 1, orientations };
});
/** Flat catalog of every distinct dealt shape (family + orientation). */
const SHAPE_CATALOG: { family: string; cells: [number, number][] }[] =
  SHAPE_FAMILIES.flatMap((f) => f.orientations.map((cells) => ({ family: f.name, cells })));

function woodFamilyWeight(f: WoodFamily, difficulty: WoodDifficulty, tier: number): number {
  const n = f.size;
  // Per-family weights by size. After Jad's removals the big sizes have
  // exactly one family each — 6 is only rect-2x3, 9 only block-3x3
  // (no 8-cell piece remains) — so their Normal/Hard weights are raised part-way
  // toward the old multi-family aggregate: big pieces stay present on
  // Hard without one rectangle dominating the tray (the variety penalty
  // in woodPickFamily also suppresses repeats). Easy never deals the 9.
  const table: Record<WoodDifficulty, Record<number, number>> = {
    easy:   { 1: 3, 2: 5, 3: 5, 4: 3, 5: 1.2, 6: 0.35, 9: 0 },
    normal: { 1: 1.2, 2: 2.5, 3: 3.5, 4: 4, 5: 3, 6: 2.2, 9: 0.55 },
    hard:   { 1: 0.5, 2: 1.2, 3: 2, 4: 3.5, 5: 4, 6: 4, 9: 1.2 },
  };
  let w = (table[difficulty][n] ?? 0) * f.factor;
  if (w === 0) return 0;
  // Tier 0..9 slowly shifts the tray toward bigger, awkward pieces.
  if (n >= 5) w *= 1 + tier * 0.15;
  else if (n === 4) w *= 1 + tier * 0.1;
  else if (n <= 2) w *= Math.max(0.4, 1 - tier * 0.06);
  return w;
}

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
  return { cells: woodNormalize(shape.cells.map(([r, c]): [number, number] => [c, -r])), color: shape.color, family: shape.family };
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

/* --- Solver: bitmask board (64 cells in a BigInt), placements + clears --- */
const WOOD_ROW_MASKS = Array.from({ length: BS }, (_, r) => ((1n << BigInt(BS)) - 1n) << BigInt(r * BS));
const WOOD_COL_MASKS = Array.from({ length: BS }, (_, c) =>
  Array.from({ length: BS }, (_, r) => 1n << BigInt(r * BS + c)).reduce((a, b) => a | b, 0n));

function woodOccupancy(grid: (string | null)[]): bigint {
  let occ = 0n;
  grid.forEach((v, i) => { if (v != null) occ |= 1n << BigInt(i); });
  return occ;
}
/** Place a mask and clear any full rows/columns; returns new occupancy + lines. */
function woodApplyMask(occ: bigint, mask: bigint): { occ: bigint; lines: number } {
  let next = occ | mask;
  let lines = 0;
  for (const m of WOOD_ROW_MASKS) if ((next & m) === m) { next &= ~m; lines++; }
  // Columns are tested against the pre-clear board too, so a row+column
  // cross clears both (matches placeAt, which collects rows and cols first).
  const before = occ | mask;
  for (const m of WOOD_COL_MASKS) if ((before & m) === m) { next &= ~m; lines++; }
  return { occ: next, lines };
}
function woodPlacementMasks(shape: Shape): bigint[] {
  const maxR = Math.max(...shape.cells.map(([r]) => r));
  const maxC = Math.max(...shape.cells.map(([, c]) => c));
  const masks: bigint[] = [];
  for (let r = 0; r + maxR < BS; r++) for (let c = 0; c + maxC < BS; c++) {
    let m = 0n;
    shape.cells.forEach(([dr, dc]) => { m |= 1n << BigInt((r + dr) * BS + (c + dc)); });
    masks.push(m);
  }
  return masks;
}

/**
 * Is there an order of placing all `pieces` (dealt orientations) on `grid`,
 * simulating line clears, that places every piece? Bounded search: returns
 * false if the node budget runs out (treated as "not verified", never as a
 * proof of impossibility — the generator then tries another tray / rescue).
 */
function traySequenceSolvable(grid: (string | null)[], pieces: Shape[], budget = 8000): boolean {
  const occ0 = woodOccupancy(grid);
  const placements = pieces.map(woodPlacementMasks);
  let nodes = 0;
  // Memoised dead ends keep the bounded search from rejecting good trays.
  const dead = new Set<string>();
  const dfs = (occ: bigint, remaining: number[]): boolean => {
    if (remaining.length === 0) return true;
    if (++nodes > budget) return false;
    const memoKey = occ.toString() + '|' + remaining.join(',');
    if (dead.has(memoKey)) return false;
    // Branch over EVERY remaining piece as the next placement. (The old
    // search forced the fewest-options piece first and pruned any piece
    // with no legal placement right now — but another piece clearing a
    // line can free it, so good trays were wrongly rejected.)
    const options = remaining.map((pi) => ({
      pi,
      legal: placements[pi].filter((m) => (occ & m) === 0n)
        .map((m) => woodApplyMask(occ, m))
        .sort((a, b) => b.lines - a.lines || woodPopcount(a.occ) - woodPopcount(b.occ)),
    })).sort((a, b) => a.legal.length - b.legal.length);
    for (const { pi, legal } of options) {
      const rest = remaining.filter((x) => x !== pi);
      // Dedupe identical resulting boards (symmetric placements).
      const seen = new Set<string>();
      for (const step of legal) {
        const key = step.occ.toString();
        if (seen.has(key)) continue;
        seen.add(key);
        if (dfs(step.occ, rest)) return true;
        if (nodes > budget) return false;
      }
    }
    dead.add(memoKey);
    return false;
  };
  return dfs(occ0, pieces.map((_, i) => i));
}

type WoodRng = () => number;
function woodPickFamily(
  difficulty: WoodDifficulty, tier: number, rng: WoodRng,
  chosen: { family: string; size: number }[],
): WoodFamily {
  const weights = SHAPE_FAMILIES.map((f) => {
    let w = woodFamilyWeight(f, difficulty, tier);
    if (w === 0) return 0;
    // Variety: strongly avoid repeating a family in one tray, mildly avoid
    // three pieces of the same size.
    if (chosen.some((c) => c.family === f.name)) w *= 0.06;
    if (chosen.some((c) => c.size === f.size)) w *= 0.55;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < SHAPE_FAMILIES.length; i++) {
    roll -= weights[i];
    if (roll < 0) return SHAPE_FAMILIES[i];
  }
  return SHAPE_FAMILIES[1];
}
function woodDealColors(rng: WoodRng): string[] {
  const pool = [...WOOD];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}
function woodSampleTray(difficulty: WoodDifficulty, tier: number, rng: WoodRng): Shape[] {
  const colors = woodDealColors(rng);
  const chosen: { family: string; size: number }[] = [];
  return colors.map((color) => {
    const fam = woodPickFamily(difficulty, tier, rng, chosen);
    chosen.push({ family: fam.name, size: fam.size });
    const cells = fam.orientations[Math.floor(rng() * fam.orientations.length)];
    return { cells: cells.map(([r, c]): [number, number] => [r, c]), color, family: fam.name };
  });
}

/**
 * Constructive rescue: build the tray against a simulated board. Each piece
 * is sampled (variety-weighted) from shapes that fit the simulated board,
 * then placed at a spot favouring line clears and open space, and the
 * simulation advances. The construction order is a valid placement
 * sequence, so the tray is guaranteed solvable. A single cell always fits
 * while any cell is empty (a placement that fills the board clears lines),
 * so this cannot get stuck.
 */
function woodRescueTray(grid: (string | null)[], difficulty: WoodDifficulty, tier: number, rng: WoodRng): Shape[] {
  const colors = woodDealColors(rng);
  const tray: Shape[] = [];
  const chosen: { family: string; size: number }[] = [];
  let occ = woodOccupancy(grid);
  for (let slot = 0; slot < 3; slot++) {
    // Sample several candidate families, keep the first that can fit.
    let picked: Shape | null = null;
    let pickedStep: { occ: bigint; lines: number } | null = null;
    for (let attempt = 0; attempt < 40 && !picked; attempt++) {
      const fam = woodPickFamily(difficulty, tier, rng, chosen);
      const orientations = [...fam.orientations];
      for (let i = orientations.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [orientations[i], orientations[j]] = [orientations[j], orientations[i]];
      }
      for (const cells of orientations) {
        const shape: Shape = { cells, color: colors[slot], family: fam.name };
        const legal = woodPlacementMasks(shape).filter((m) => (occ & m) === 0n)
          .map((m) => woodApplyMask(occ, m));
        if (legal.length === 0) continue;
        // Prefer clears, then the emptiest resulting board, with jitter so
        // the simulated placement (and thus the next piece) varies.
        legal.sort((a, b) => (b.lines * 100 - woodPopcount(b.occ) + rng() * 6)
          - (a.lines * 100 - woodPopcount(a.occ) + rng() * 6));
        picked = shape; pickedStep = legal[0];
        break;
      }
    }
    if (!picked || !pickedStep) {
      // Last resort: single cell into any hole.
      const single: Shape = { cells: [[0, 0]], color: colors[slot], family: 'single' };
      const legal = woodPlacementMasks(single).filter((m) => (occ & m) === 0n)
        .map((m) => woodApplyMask(occ, m));
      picked = single;
      pickedStep = legal[0] ?? { occ, lines: 0 };
    }
    tray.push({ cells: picked.cells.map(([r, c]): [number, number] => [r, c]), color: picked.color, family: picked.family });
    chosen.push({ family: picked.family ?? '', size: picked.cells.length });
    occ = pickedStep.occ;
  }
  return tray;
}
function woodPopcount(x: bigint): number {
  let n = 0;
  while (x) { x &= x - 1n; n++; }
  return n;
}

/**
 * Deal a tray for `grid`: variety-weighted candidates verified by the
 * solver, constructive rescue if none verify. Always sequence-solvable.
 */
function generateTray(
  grid: (string | null)[],
  difficulty: WoodDifficulty = 'normal',
  tier = 0,
  rng: WoodRng = Math.random,
): (Shape | null)[] {
  for (let attempt = 0; attempt < 28; attempt++) {
    const tray = woodSampleTray(difficulty, tier, rng);
    if (traySequenceSolvable(grid, tray)) return tray;
  }
  return woodRescueTray(grid, difficulty, tier, rng);
}
const copyTray = (tray: (Shape | null)[]): (Shape | null)[] =>
  tray.map((s) => (s ? { cells: s.cells.map(([r, c]): [number, number] => [r, c]), color: s.color, family: s.family } : null));
// __WOOD_PURE_END__

/**
 * One square cell of a wooden piece, release palette. Cells of one piece
 * sit flush (no gap, no per-cell border/radius/gloss): a dark outline
 * and a faint top/left bevel run ONLY around the piece silhouette
 * (exposed edges), same-colour joins show just a faint seam, so a shape
 * reads as ONE matte joined piece — never jelly tiles with yellow
 * per-cell borders. `join` marks same-piece neighbours (n/s/e/w).
 */
type WoodJoin = { n: boolean; s: boolean; e: boolean; w: boolean };
const NO_JOIN: WoodJoin = { n: false, s: false, e: false, w: false };
function WoodCell({ cs, color, join = NO_JOIN, ghost = false, ghostValid = true, willClear = false, placedTick = 0 }: {
  cs: number; color: string; join?: WoodJoin;
  ghost?: boolean; ghostValid?: boolean; willClear?: boolean; placedTick?: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const prevTick = useRef(placedTick);
  useEffect(() => {
    if (placedTick === prevTick.current) return;
    prevTick.current = placedTick;
    if (!placedTick) return;
    scale.setValue(0.9);
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 7 }).start();
  }, [placedTick, scale]);
  const r = Math.max(3, Math.round(cs * 0.14)); // silhouette corner radius
  const edge = ghost ? (ghostValid ? C.green : C.red) : 'rgba(3,38,46,0.55)';
  const bevel = Math.max(2, Math.round(cs * 0.09));
  return (
    <Animated.View style={{
      width: cs, height: cs, backgroundColor: color,
      opacity: ghost ? 0.55 : 1,
      borderTopLeftRadius: !join.n && !join.w ? r : 0,
      borderTopRightRadius: !join.n && !join.e ? r : 0,
      borderBottomLeftRadius: !join.s && !join.w ? r : 0,
      borderBottomRightRadius: !join.s && !join.e ? r : 0,
      transform: [{ scale }],
    }}>
      {/* Silhouette bevel + outline on exposed edges only (matte: a
          whisper of top light, no gloss blob, no grain stripes). */}
      {!join.n && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: bevel, backgroundColor: ghost ? edge : 'rgba(255,247,224,0.35)' }} />}
      {!join.w && <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: bevel, backgroundColor: ghost ? edge : 'rgba(255,247,224,0.22)' }} />}
      {!join.s && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bevel + 1, backgroundColor: edge }} />}
      {!join.e && <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: bevel, backgroundColor: edge }} />}
      {/* Faint inner seams where the piece continues (once per join). */}
      {join.s && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: 'rgba(3,38,46,0.18)' }} />}
      {join.e && <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(3,38,46,0.18)' }} />}
      {willClear && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,201,60,0.45)' }} />
      )}
    </Animated.View>
  );
}

/** A whole tray/drag piece at a given square cell size: cells flush,
 *  joined silhouette, soft offset silhouette shadow (never a
 *  rectangular box shadow around an L/T shape). */
function WoodPieceView({ shape, cell, muted = false }: { shape: Shape; cell: number; muted?: boolean }) {
  const rows = Math.max(...shape.cells.map(([dr]) => dr)) + 1;
  const cols = Math.max(...shape.cells.map(([, dc]) => dc)) + 1;
  const has = new Set(shape.cells.map(([dr, dc]) => dr + ',' + dc));
  const joinFor = (dr: number, dc: number): WoodJoin => ({
    n: has.has((dr - 1) + ',' + dc), s: has.has((dr + 1) + ',' + dc),
    e: has.has(dr + ',' + (dc + 1)), w: has.has(dr + ',' + (dc - 1)),
  });
  return (
    <View pointerEvents="none" style={{ width: cols * cell, height: rows * cell, opacity: muted ? 0.55 : 1 }}>
      {shape.cells.map(([dr, dc], k) => (
        <View key={'sh' + k} pointerEvents="none" style={{
          position: 'absolute', left: dc * cell, top: dr * cell + Math.max(2, cell * 0.1),
          width: cell, height: cell, backgroundColor: 'rgba(3,38,46,0.35)',
          borderRadius: Math.max(3, Math.round(cell * 0.14)),
        }} />
      ))}
      {shape.cells.map(([dr, dc], k) => (
        <View key={k} pointerEvents="none" style={{ position: 'absolute', left: dc * cell, top: dr * cell }}>
          <WoodCell cs={cell} color={shape.color} join={joinFor(dr, dc)} />
        </View>
      ))}
    </View>
  );
}

/** A cleared line's blocks bursting away: swell, lift, shrink and fade,
 *  staggered along the line. Pure overlay — game state already cleared. */
function WoodClearCell({ cs, color, delay }: { cs: number; color: string; delay: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 460, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a, delay]);
  return (
    <Animated.View pointerEvents="none" style={{
      width: cs, height: cs,
      opacity: a.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1, 0] }),
      transform: [
        { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -cs * 0.38] }) },
        { scale: a.interpolate({ inputRange: [0, 0.32, 1], outputRange: [1, 1.14, 0.1] }) },
        { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '8deg'] }) },
      ],
    }}>
      <WoodCell cs={cs} color={color} />
    </Animated.View>
  );
}

export function WoodBlocksGame() {
  const prog = useLevel('blocks');
  const { noteSolve, splash } = useMotivation();
  const { W, height } = useFit(653, 145);
  const [grid, setGrid] = useState<(string | null)[]>(() => Array(BS * BS).fill(null));
  const [tray, setTray] = useState<(Shape | null)[]>(() => generateTray(Array(BS * BS).fill(null), 'normal', prog.tier));
  const [hintsLeft, setHintsLeft] = useState(3);
  // Tray dealt on refill, remembered across an Undo so undo+replace onto the
  // SAME board can't reroll it. Keyed by the resulting board: a different
  // board always deals a fresh (solver-verified) tray — an unkeyed cache
  // re-dealt the identical 3 pieces on every refill.
  const refillCache = useRef<{ boardKey: string; tray: (Shape | null)[] } | null>(null);
  // Tier this run was dealt at (Next Level deals at the new tier before the
  // level state round-trips) and the level goal in cleared lines.
  const [runTier, setRunTier] = useState(prog.tier);
  const linesGoal = 5 + runTier;
  const [levelComplete, setLevelComplete] = useState(false);
  const goalCelebrated = useRef(false);
  const advancing = useRef(false);
  const [sel, setSel] = useState<number | null>(0);
  const [preview, setPreview] = useState<{ r: number; c: number } | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [lines, setLines] = useState(0);
  useEffect(() => { setTension(linesGoal-lines===1 ? 0.75 : 0); return () => setTension(0); }, [lines, linesGoal]);
  const [streak, setStreak] = useState(0); // consecutive placements that cleared a line
  const [msg, setMsg] = useState('Drag a piece onto the board — or tap a piece, then tap the board.');
  const [lastPlaced, setLastPlaced] = useState<Set<number>>(new Set());
  const [difficulty, setDifficulty] = useState<WoodDifficulty>('normal');
  const [previewTap, setPreviewTap] = useState<number | null>(null);
  const [undoSnap, setUndoSnap] = useState<{ grid: (string | null)[]; tray: (Shape | null)[]; score: number; lines: number; streak: number } | null>(null);
  const shake = useRef(new Animated.Value(0)).current;
  // Blocks of just-cleared lines, animated away as an overlay (the grid
  // itself is already cleared; this is purely the visual burst).
  const [clearing, setClearing] = useState<{ seq: number; cells: { i: number; color: string }[] } | null>(null);
  const clearSeq = useRef(0);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // XP guard: score high-water mark, so undo + replace earns nothing twice.
  const awardedScore = useRef(0);
  const appliedTier = useRef(prog.tier);
  const overSounded = useRef(false);
  const advanceGen = useRef(0);
  const lastPlace = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => () => { if (clearTimer.current) clearTimeout(clearTimer.current); }, []);

  /* --- Block Blast style drag-and-drop ---
     The tray piece lifts to board size, floats with its bottom edge ~70px
     above the finger (so the finger never hides it), and a ghost snaps to
     board cells (green = fits, red = does not). Release on a valid ghost
     places through the exact same placeAt() logic as tap-to-place; release
     anywhere else animates the piece back into its tray slot.
     Coordinates are page coordinates throughout: at grant time the board /
     wrap origins are derived from the touched tray slot's page origin plus
     the layout-time offsets between them, so a scrolled page (stale cached
     page origins) cannot throw the ghost off by the scroll amount. */
  type DragFrame = {
    ti: number; shape: Shape; wasSel: boolean; moved: boolean;
    startPage: { x: number; y: number };
    boardPage: { x: number; y: number } | null;
    wrapPage: { x: number; y: number } | null;
    trayCenterPage: { x: number; y: number };
    grabOffset: { x: number; y: number }; // finger minus tray-piece centre
    grantTime: number;
    pieceW: number; pieceH: number;
    anchor: { r: number; c: number } | null;
  };
  const [dragTi, setDragTi] = useState<number | null>(null);
  const dragPos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current; // finger, wrap-local
  const dragLift = useRef(new Animated.Value(0)).current; // 0 in tray -> 1 floating above finger
  const dragScale = useRef(new Animated.Value(1)).current;
  const wrapRef = useRef<View | null>(null);
  const boardGridRef = useRef<View | null>(null);
  const trayRefs = useRef<(View | null)[]>([null, null, null]);
  const origins = useRef<{
    wrap: { x: number; y: number } | null;
    board: { x: number; y: number } | null;
    tray: ({ x: number; y: number } | null)[];
  }>({ wrap: null, board: null, tray: [null, null, null] });
  const dragFrame = useRef<DragFrame | null>(null);
  const returning = useRef(false);
  const measureOrigin = (ref: React.RefObject<View | null>, set: (o: { x: number; y: number }) => void) => {
    ref.current?.measureInWindow((x, y) => { if (Number.isFinite(x) && Number.isFinite(y)) set({ x, y }); });
  };
  // Layout-time measure can race the native commit; re-measure next frame.
  const refreshOriginsSoon = () => { requestAnimationFrame(() => refreshOrigins()); };
  // Always re-measure every origin together: grant-time maths uses the
  // offsets between them, so they must come from the same layout/scroll
  // epoch or the ghost would be thrown off by the difference.
  const refreshOrigins = () => {
    measureOrigin(wrapRef, (o) => { origins.current.wrap = o; });
    measureOrigin(boardGridRef, (o) => { origins.current.board = o; });
    trayRefs.current.forEach((v, i) => measureOrigin({ current: v }, (o) => { origins.current.tray[i] = o; }));
  };
  const cancelDrag = () => {
    if (!dragFrame.current) return;
    dragPos.stopAnimation(); dragLift.stopAnimation(); dragScale.stopAnimation();
    dragFrame.current = null; returning.current = false;
    setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
  };
  // One PanResponder per tray slot, created once; each delegates to the
  // latest render's handlers so grid/tray/placeAt closures are never stale
  // and the responder (and its gesture) is never swapped mid-drag.
  const latestDrag = useRef<{
    canStart: (ti: number) => boolean;
    grant: (ti: number, e: any) => void;
    move: (ti: number, e: any) => void;
    release: (ti: number, e: any) => void;
    terminate: (ti: number) => void;
  } | null>(null);
  const trayPans = useRef([0, 1, 2].map((ti) => PanResponder.create({
    // Capture phase: claim the gesture before any child (or ancestor
    // scroller) can take it — bubble-phase claiming lost drags on native.
    onStartShouldSetPanResponderCapture: () => latestDrag.current?.canStart(ti) ?? false,
    onMoveShouldSetPanResponderCapture: () => (dragFrame.current?.ti === ti) || (latestDrag.current?.canStart(ti) ?? false),
    onStartShouldSetPanResponder: () => latestDrag.current?.canStart(ti) ?? false,
    onMoveShouldSetPanResponder: () => dragFrame.current?.ti === ti,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => latestDrag.current?.grant(ti, e),
    onPanResponderMove: (e) => latestDrag.current?.move(ti, e),
    onPanResponderRelease: (e) => latestDrag.current?.release(ti, e),
    onPanResponderTerminate: () => latestDrag.current?.terminate(ti),
  }))).current;

  useEffect(() => { loadBest('blocks').then(setBest); }, []);
  useEffect(() => {
    if (score > best) { setBest(score); saveBest('blocks', score); }
  }, [score, best]);

  const over = tray.every((s) => s == null || !fitsAnyRotation(grid, s));
  useEffect(() => {
    if (over && score > 0 && !overSounded.current) { overSounded.current = true; playGameSound('blocks', 'error'); }
  }, [over, score]);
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

  const reset = (diff: WoodDifficulty = difficulty, tierOverride?: number) => {
    cancelDrag();
    advanceGen.current += 1;
    lastPlace.current = null;
    if (clearTimer.current) { clearTimeout(clearTimer.current); clearTimer.current = null; }
    const tier = tierOverride ?? prog.tier;
    refillCache.current = null; setHintsLeft(3);
    appliedTier.current = tier; awardedScore.current = 0; overSounded.current = false;
    goalCelebrated.current = false; advancing.current = false; setLevelComplete(false);
    setRunTier(tier);
    const empty = Array(BS * BS).fill(null);
    setGrid(empty); setTray(generateTray(empty, diff, tier));
    setSel(0); setPreview(null); setPreviewTap(null); setUndoSnap(null);
    setScore(0); setLines(0); setStreak(0);
    setLastPlaced(new Set()); setClearing(null);
    setMsg('Drag a piece onto the board — or tap a piece, then tap the board.');
  };

  /** Win -> advance the actual level, then deal a harder run at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return;
    reset(difficulty, tierForLevel(level));
    setMsg(`Level ${level} — clear ${5 + tierForLevel(level)} lines! Drag a piece onto the board.`);
  };
  useEffect(() => {
    if (prog.tier !== appliedTier.current && score === 0 && lines === 0 && !undoSnap) reset(difficulty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prog.tier]);
  const rotateSelected = () => {
    if (sel == null || !selShape || over || levelComplete) return;
    cancelDrag();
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
    playGameSound('blocks', 'flip');
    setMsg(same ? 'That piece looks the same rotated.' : 'Piece rotated. Tap the board to preview it.');
  };

  const undoPlace = () => {
    if (!undoSnap) return;
    cancelDrag();
    lastPlace.current = null;
    if (clearTimer.current) { clearTimeout(clearTimer.current); clearTimer.current = null; }
    setGrid(undoSnap.grid.slice());
    setTray(copyTray(undoSnap.tray));
    setScore(undoSnap.score); setLines(undoSnap.lines); setStreak(undoSnap.streak);
    setSel(null); setPreview(null); setPreviewTap(null); setLastPlaced(new Set()); setClearing(null);
    setUndoSnap(null); playGameSound('blocks', 'move');
    if (undoSnap.lines < linesGoal) { goalCelebrated.current = false; setLevelComplete(false); }
    setMsg('Last placement undone.');
  };

  /** Best placement over every piece, rotation and position (lines first). */
  const useHint = () => {
    if (over || levelComplete) return;
    cancelDrag();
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
            const fullRows: number[] = []; const fullCols: number[] = [];
            for (let rr = 0; rr < BS; rr++) if (Array.from({ length: BS }, (_, cc) => sim[rr * BS + cc]).every((v) => v != null)) fullRows.push(rr);
            for (let cc = 0; cc < BS; cc++) if (Array.from({ length: BS }, (_, rr) => sim[rr * BS + cc]).every((v) => v != null)) fullCols.push(cc);
            const cleared = fullRows.length + fullCols.length;
            // Judge the other pieces on the board AFTER the clear, not
            // before it (a clearing move frees the space they need).
            fullRows.forEach((rr) => { for (let cc = 0; cc < BS; cc++) sim[rr * BS + cc] = null; });
            fullCols.forEach((cc) => { for (let rr = 0; rr < BS; rr++) sim[rr * BS + cc] = null; });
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
    setHintsLeft((h) => h - 1); playGameSound('blocks', 'tap');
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

  /** Single placement path for tap-to-place and drag-release alike:
      line clears, streaks, score/XP, sounds and haptics live here only. */
  const placeAt = (ti: number, shape: Shape, r: number, c: number) => {
    // Double-tap / multi-touch with a stale closure must not place the
    // same piece twice (score and lines are functional updates).
    const key = `${ti}-${r}-${c}-${JSON.stringify(shape.cells)}`;
    const now = Date.now();
    if (lastPlace.current && lastPlace.current.key === key && now - lastPlace.current.at < 400) return;
    if (!canPlace(grid, shape, r, c)) return;
    lastPlace.current = { key, at: now };
    setUndoSnap({ grid: grid.slice(), tray: copyTray(tray), score, lines, streak });
    const next = grid.slice();
    const placedIdx: number[] = [];
    shape.cells.forEach(([dr, dc]) => {
      const idx = (r + dr) * BS + (c + dc);
      next[idx] = shape.color;
      placedIdx.push(idx);
    });
    const fullRows: number[] = [];
    const fullCols: number[] = [];
    for (let r = 0; r < BS; r++) if (Array.from({ length: BS }, (_, c) => next[r * BS + c]).every((v) => v != null)) fullRows.push(r);
    for (let c = 0; c < BS; c++) if (Array.from({ length: BS }, (_, r) => next[r * BS + c]).every((v) => v != null)) fullCols.push(c);
    const clearedCells: { i: number; color: string }[] = [];
    fullRows.forEach((r) => { for (let c = 0; c < BS; c++) { const i = r * BS + c; if (next[i]) clearedCells.push({ i, color: next[i]! }); } });
    fullCols.forEach((c) => { for (let r = 0; r < BS; r++) { const i = r * BS + c; if (next[i] && !fullRows.includes(r)) clearedCells.push({ i, color: next[i]! }); } });
    fullRows.forEach((r) => { for (let c = 0; c < BS; c++) next[r * BS + c] = null; });
    fullCols.forEach((c) => { for (let r = 0; r < BS; r++) next[r * BS + c] = null; });
    if (clearedCells.length > 0) {
      clearSeq.current += 1;
      setClearing({ seq: clearSeq.current, cells: clearedCells });
      if (clearTimer.current) clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => setClearing(null), 760);
    }
    const cleared = fullRows.length + fullCols.length;
    const newStreak = cleared > 0 ? streak + 1 : 0;
    const streakMult = cleared > 0 ? Math.min(5, newStreak) : 1;
    const gained = shape.cells.length + (cleared * 40 + (cleared > 1 ? (cleared - 1) * 30 : 0)) * streakMult;
    if (cleared > 0) noteSolve();
    const newScore = score + gained;
    if (newScore > awardedScore.current) {
      prog.award(Math.max(1, Math.round((newScore - awardedScore.current) / 12)));
      awardedScore.current = newScore;
    }
    setStreak(newStreak);
    setScore((s) => s + gained);
    setLines((l) => l + cleared);
    setGrid(next);
    setLastPlaced(new Set(placedIdx));
    let nextTray = tray.slice();
    nextTray[ti] = null;
    if (nextTray.every((s) => s == null)) {
      const boardKey = next.map((v) => (v ? '1' : '0')).join('');
      nextTray = refillCache.current?.boardKey === boardKey
        ? copyTray(refillCache.current.tray)
        : generateTray(next, difficulty, runTier);
      refillCache.current = { boardKey, tray: copyTray(nextTray) };
    }
    setTray(nextTray);
    const nxt=nextTray.findIndex(s=>s!=null && fitsAnyRotation(next,s)); setSel(nxt>=0?nxt:null);
    setPreview(null); setPreviewTap(null);
    if (cleared > 0) {
      // Line clear: sparkle at the cleared cells' centroid in their own
      // colours; a multi-line clear earns the bigger stars burst. Before
      // the merge sound, so the central generic sparkle is throttled away.
      const avgC = clearedCells.reduce((s, x) => s + (x.i % BS), 0) / clearedCells.length;
      const avgR = clearedCells.reduce((s, x) => s + Math.floor(x.i / BS), 0) / clearedCells.length;
      const colors = [...new Set(clearedCells.map((x) => x.color))];
      const pos = fxAt(avgC, avgR, BS, BS, 0.42, 0.36);
      if (cleared > 1) burst('stars', { ...pos, count: 28, power: 1.15, colors });
      else burst('sparkle', { ...pos, count: 18, power: 0.8, colors });
    }
    buzz(cleared > 0 ? 'success' : 'light'); playGameSound('blocks', cleared > 0 ? 'merge' : 'drop');
    if (lines + cleared >= linesGoal && !goalCelebrated.current) {
      goalCelebrated.current = true;
      setLevelComplete(true);
      playGameSound('blocks', 'win');
      setMsg(`Level goal reached — ${linesGoal} lines cleared!`);
      return;
    }
    setMsg(cleared > 0 && streakMult > 1
      ? `Streak x${streakMult}! ${cleared > 1 ? `${cleared} lines at once!` : 'Line cleared!'} +${gained}`
      : cleared > 1 ? `${cleared} lines at once! +${gained}` : cleared === 1 ? `Line cleared! +${gained}` : `Placed. +${gained}`);
  };

  const place = () => {
    if (sel == null || !selShape || !preview) return;
    if (!previewValid) { doShake(); playGameSound('blocks', 'error'); setMsg('That piece does not fit there.'); return; }
    placeAt(sel, selShape, preview.r, preview.c);
  };

  const tapCell = (i: number) => {
    if (over || levelComplete || dragFrame.current) return;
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
    else { setPreview(anchor); setPreviewTap(i); playGameSound('blocks', 'tap'); }
  };

  // Square cells sized by WIDTH, flush (pitch = cs, no gap) so pieces
  // join into one silhouette; the board is exactly cs*8 square. A
  // height cap (500px reserved for header + pills + message + tray +
  // two button rows + footer) only bites on short screens, where it
  // shrinks cells instead of letting the centred game slot clip the
  // LEVEL bar under the header. At 390x844: W=358, width gives
  // floor(342/8)=42, height gives floor(344/8)=43, so cs=42, board
  // 336x336, panel 352 wide centred, tray slots 112 wide.
  // Board + tray live in ONE panel; controls stay in flow below it.
  const cs = Math.max(26, Math.min(48, Math.floor((W - 16) / BS), Math.floor((height - 500) / BS)));
  const pitch = cs;
  const panelW = cs * BS + 16;
  const trayW = Math.floor((cs * BS) / 3);
  const trayH = 116; // piece area (98) + reserved NO FIT label row (18, no jump)
  // Per-piece tray cell size, close to board scale (30 vs board 42 at
  // 390px wide): only pieces wider/taller than 3 cells shrink to fit
  // their 112px slot (4-wide -> 25, 5-wide -> 20, 4-tall -> 23).
  const trayCellFor = (shape: Shape | null) => {
    if (!shape) return 24;
    const rows = Math.max(...shape.cells.map(([dr]) => dr)) + 1;
    const cols = Math.max(...shape.cells.map(([, dc]) => dc)) + 1;
    return Math.max(12, Math.min(30, Math.floor((trayW - 12) / cols), Math.floor((trayH - 22) / rows)));
  };
  const LIFT = 70; // floating piece's bottom edge sits this far above the finger

  const returnToTray = (frame: DragFrame) => {
    returning.current = true;
    setPreview(null); setPreviewTap(null);
    const wrap = frame.wrapPage ?? origins.current.wrap ?? { x: 0, y: 0 };
    Animated.parallel([
      Animated.timing(dragPos, {
        toValue: { x: frame.trayCenterPage.x - wrap.x, y: frame.trayCenterPage.y - wrap.y },
        duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(dragLift, { toValue: 0, duration: 220, useNativeDriver: true }),
      Animated.timing(dragScale, { toValue: trayCellFor(frame.shape) / cs, duration: 220, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (!finished || dragFrame.current !== frame) return;
      // The floating piece lands exactly on the (hidden) tray piece, so
      // swapping back to the tray rendering in the same frame never flashes.
      dragFrame.current = null; returning.current = false;
      setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
    });
  };

  // Ghost anchor from finger page coords vs the measured board origin:
  // floating piece top-left (lifted LIFT above the finger), snapped to the
  // nearest cell. Out-of-board anchors kept so overhang ghosts red.
  const anchorFromPage = (frame: DragFrame, pageX: number, pageY: number) => {
    const board = frame.boardPage ?? origins.current.board;
    if (!board) return null;
    const left = pageX - frame.pieceW / 2;
    const top = pageY - LIFT - frame.pieceH;
    return {
      r: Math.max(-4, Math.min(BS, Math.round((top - board.y) / pitch))),
      c: Math.max(-4, Math.min(BS, Math.round((left - board.x) / pitch))),
    };
  };
  latestDrag.current = {
    canStart: (ti) => !over && !levelComplete && tray[ti] != null && !dragFrame.current && !returning.current,
    grant: (ti, e) => {
      const shape = tray[ti];
      if (!shape || over || dragFrame.current || returning.current) return;
      const { pageX, pageY, locationX, locationY } = e.nativeEvent;
      // Tray content is pointerEvents="none", so location is relative to the
      // slot itself and this is the slot's true page origin right now.
      const trayOrigin = { x: pageX - locationX, y: pageY - locationY };
      const cached = origins.current;
      const rel = (o: { x: number; y: number } | null) =>
        o && cached.tray[ti] ? { x: trayOrigin.x + (o.x - cached.tray[ti]!.x), y: trayOrigin.y + (o.y - cached.tray[ti]!.y) } : o;
      const rows = Math.max(...shape.cells.map(([dr]) => dr)) + 1;
      const cols = Math.max(...shape.cells.map(([, dc]) => dc)) + 1;
      const frame: DragFrame = {
        ti, shape, wasSel: sel === ti, moved: false,
        startPage: { x: pageX, y: pageY },
        boardPage: rel(cached.board), wrapPage: rel(cached.wrap),
        // Piece centre sits above the reserved NO FIT label row.
        trayCenterPage: { x: trayOrigin.x + trayW / 2, y: trayOrigin.y + (trayH - 18) / 2 },
        grabOffset: { x: pageX - (trayOrigin.x + trayW / 2), y: pageY - (trayOrigin.y + (trayH - 18) / 2) },
        grantTime: Date.now(),
        pieceW: cols * pitch, pieceH: rows * pitch,
        anchor: null,
      };
      dragFrame.current = frame;
      // Re-measure board/wrap origins in window coords at grant, every time,
      // and overwrite this frame's copies when they land: layout-time
      // measurements can be stale (scroll, banner appearing, rotation),
      // which threw the ghost off the finger on native.
      measureOrigin(boardGridRef, (o) => {
        origins.current.board = o;
        if (dragFrame.current === frame) frame.boardPage = o;
      });
      measureOrigin(wrapRef, (o) => {
        origins.current.wrap = o;
        if (dragFrame.current === frame) frame.wrapPage = o;
      });
      const wrap = frame.wrapPage ?? { x: 0, y: 0 };
      // Start exactly over the tray piece (same size, via dragScale) so the
      // tray->floater swap is invisible; the grab offset then eases out
      // over the lift as the piece centres itself on the finger.
      dragPos.setValue({ x: frame.trayCenterPage.x - wrap.x, y: frame.trayCenterPage.y - wrap.y });
      dragLift.setValue(0);
      dragScale.setValue(trayCellFor(shape) / cs);
      setDragTi(ti);
      setSel(ti); setPreview(null); setPreviewTap(null);
      buzz('light'); playGameSound('blocks', 'tap');
      Animated.parallel([
        Animated.timing(dragLift, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        // Exactly board size (1.0) so the floater matches the ghost cells.
        Animated.spring(dragScale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 6 }),
      ]).start();
    },
    move: (ti, e) => {
      const frame = dragFrame.current;
      if (!frame || frame.ti !== ti || returning.current) return;
      const { pageX, pageY } = e.nativeEvent;
      const wrap = frame.wrapPage ?? origins.current.wrap ?? { x: 0, y: 0 };
      const grabK = 1 - Math.min(1, (Date.now() - frame.grantTime) / 150);
      dragPos.setValue({
        x: pageX - wrap.x - frame.grabOffset.x * grabK,
        y: pageY - wrap.y - frame.grabOffset.y * grabK,
      });
      if (!frame.moved && Math.hypot(pageX - frame.startPage.x, pageY - frame.startPage.y) < 10) return;
      frame.moved = true;
      const anchor = anchorFromPage(frame, pageX, pageY);
      if (!anchor) { // origin not measured yet: fetch it for the next move
        measureOrigin(boardGridRef, (o) => { origins.current.board = o; frame.boardPage = o; });
        return;
      }
      if (!frame.anchor || frame.anchor.r !== anchor.r || frame.anchor.c !== anchor.c) {
        frame.anchor = anchor;
        setPreview(anchor); // only on cell change: no per-move re-render/flash
      }
    },
    release: (ti, e) => {
      const frame = dragFrame.current;
      if (!frame || frame.ti !== ti || returning.current) return;
      // Recompute the anchor from the release point itself: native move
      // events can be coalesced, so the last move may lag the finger.
      const { pageX, pageY } = e?.nativeEvent ?? {};
      if (Number.isFinite(pageX) && Number.isFinite(pageY)) {
        if (Math.hypot(pageX - frame.startPage.x, pageY - frame.startPage.y) >= 10) frame.moved = true;
        const a = anchorFromPage(frame, pageX, pageY);
        if (a && frame.moved) frame.anchor = a;
      }
      if (!frame.moved) {
        // Tap fallback: toggle selection exactly like the old tray tap.
        if (frame.wasSel) setSel(null);
        returnToTray(frame);
        return;
      }
      const a = frame.anchor;
      if (a && canPlace(grid, frame.shape, a.r, a.c)) {
        dragFrame.current = null;
        setDragTi(null); dragLift.setValue(0); dragScale.setValue(1);
        placeAt(ti, frame.shape, a.r, a.c); // grid fills as the floater unmounts: no flash
        return;
      }
      const overlapsBoard = a != null && a.r > -4 && a.c > -4 && a.r < BS && a.c < BS;
      if (overlapsBoard) { doShake(); playGameSound('blocks', 'error'); setMsg('That piece does not fit there.'); }
      returnToTray(frame);
    },
    terminate: (ti) => {
      const frame = dragFrame.current;
      if (frame && frame.ti === ti && !returning.current) returnToTray(frame);
    },
  };
  const dragShape = dragTi != null ? tray[dragTi] : null;
  const dragRows = dragShape ? Math.max(...dragShape.cells.map(([dr]) => dr)) + 1 : 0;
  const dragCols = dragShape ? Math.max(...dragShape.cells.map(([, dc]) => dc)) + 1 : 0;
  const dragPieceW = dragCols * pitch;
  const dragPieceH = dragRows * pitch;
  const BOARD_BG = '#0A4A57'; // panel colour; board square is a deeper blank shade
  const joinAt = (i: number, color: string | null): WoodJoin => {
    if (!color) return NO_JOIN;
    const r = Math.floor(i / BS), c = i % BS;
    const same = (rr: number, cc: number) =>
      rr >= 0 && rr < BS && cc >= 0 && cc < BS && grid[rr * BS + cc] === color;
    return { n: same(r - 1, c), s: same(r + 1, c), e: same(r, c + 1), w: same(r, c - 1) };
  };
  const ghostJoinAt = (i: number): WoodJoin => {
    const r = Math.floor(i / BS), c = i % BS;
    const has = (rr: number, cc: number) =>
      rr >= 0 && rr < BS && cc >= 0 && cc < BS && ghost.has(rr * BS + cc);
    return { n: has(r - 1, c), s: has(r + 1, c), e: has(r, c + 1), w: has(r, c - 1) };
  };
  return (
    <View ref={wrapRef} onLayout={refreshOriginsSoon}
      style={[styles.wrap, { width: W, gap: 6, paddingVertical: 0 }]}>
      <View style={{ width: W }}><LevelBar gameId="blocks" /></View>
      <Row>
        <Pill label="SCORE" value={score} />
        <Pill label="LINES" value={`${lines}/${linesGoal}`} />
        <Pill label="STREAK" value={streak > 0 ? `x${Math.min(5, streak)}` : '—'} />
        <Pill label="BEST" value={best} />
      </Row>
      {/* Fixed-height message slot: a 1- or 2-line message (or the
          win/over banner) never changes the total height, so the
          centred layout cannot shift up and clip the LEVEL bar.
          Win/over actions replace the control row below instead of
          adding a third button row. */}
      <View style={{ width: W, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        {levelComplete ? <Banner text={`Level complete — ${linesGoal} lines!`} tone="teal" />
          : over ? <Banner text="No piece fits — game over" tone="red" />
          : <Text style={[styles.msg, { fontSize: 14, lineHeight: 17, minHeight: 0 }]}>{msg}</Text>}
      </View>
      <Animated.View style={{ transform: [{ translateX: shake.interpolate({ inputRange: [-1, 1], outputRange: [-7, 7] }) }] }}>
        {/* ONE blank colour for the empty board (Jad): no checker or
            texture. The board itself is a framed square (cs*8 x cs*8)
            in a deeper shade than the panel, with only faint cell
            seams, so it reads as an 8x8 board and not as one tall
            empty rectangle running into the tray below it. */}
        <View style={{
          backgroundColor: BOARD_BG, borderRadius: 23, padding: 8, width: panelW, alignSelf: 'center',
          borderWidth: 2.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.5)',
          borderBottomWidth: 5, borderBottomColor: 'rgba(3,38,46,0.65)', ...shadow,
        }}>
          <View ref={boardGridRef} onLayout={refreshOriginsSoon}
            pointerEvents={dragTi != null ? 'none' : 'auto'}
            style={{ position: 'relative', flexDirection: 'row', flexWrap: 'wrap', width: cs * BS, height: cs * BS, backgroundColor: '#07333E', borderRadius: 14, overflow: 'hidden' }}>
            {grid.map((v, i) => {
              const g = ghost.get(i);
              const filled = v != null;
              return (
                <Pressable key={i} onPress={() => tapCell(i)} accessibilityRole="button"
                  accessibilityLabel={`row ${Math.floor(i / BS) + 1} column ${(i % BS) + 1}${filled ? ' filled' : ''}`}
                  style={{ width: cs, height: cs, borderRightWidth: 1, borderBottomWidth: 1, borderColor: 'rgba(255,224,130,0.09)' }}>
                  {g !== undefined && selShape ? (
                    <WoodCell cs={cs} color={selShape.color} join={ghostJoinAt(i)}
                      ghost ghostValid={g} willClear={willClear.has(i)} />
                  ) : filled ? (
                    <WoodCell cs={cs} color={v as string} join={joinAt(i, v)}
                      willClear={willClear.has(i)}
                      placedTick={lastPlaced.has(i) ? score : 0} />
                  ) : null}
                </Pressable>
              );
            })}
            {/* Square frame over the grid edge (overlay, so cell size
                and drag-anchor maths stay exactly cs/pitch based). */}
            <View pointerEvents="none" style={{
              position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 14,
              borderWidth: 2, borderColor: 'rgba(255,224,130,0.55)', zIndex: 5,
            }} />
            {clearing && clearing.cells.map(({ i, color }) => (
              <View key={`${clearing.seq}-${i}`} pointerEvents="none" style={{
                position: 'absolute', left: (i % BS) * pitch, top: Math.floor(i / BS) * pitch, zIndex: 6,
              }}>
                <WoodClearCell cs={cs} color={color} delay={(Math.floor(i / BS) + (i % BS)) * 16} />
              </View>
            ))}
          </View>
          {/* Divider: tray is its own zone under the square board,
              integrated into the same panel but visually separate. */}
          <View style={{ height: 10, justifyContent: 'center', paddingHorizontal: 4 }}>
            <View style={{ height: 2, borderRadius: 999, backgroundColor: 'rgba(255,224,130,0.5)' }} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'center', width: cs * BS, backgroundColor: 'rgba(255,247,224,0.05)', borderRadius: 16 }}>
            {tray.map((shape, ti) => {
              const isSel = sel === ti;
              // NO FIT is truthful: rotation is always available, so a
              // piece is only dead when NO rotation fits anywhere.
              const dead = shape != null && !fitsAnyRotation(grid, shape);
              const cell = trayCellFor(shape);
              return (
                // Plain View responder with explicit size: this exact view
                // owns the capture-phase PanResponder, children are
                // pointerEvents="none", grant coords are slot-relative.
                <View
                  key={ti}
                  ref={(v) => { trayRefs.current[ti] = v; }}
                  onLayout={refreshOriginsSoon}
                  {...trayPans[ti].panHandlers}
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={shape == null ? 'empty piece slot' : `piece ${ti + 1}${dead ? ', does not fit' : ''}. Drag onto the board, or tap to select.`}
                  accessibilityState={{ selected: isSel, disabled: shape == null || over }}
                  onAccessibilityTap={() => {
                    if (shape == null || over || levelComplete) return;
                    setSel(isSel ? null : ti); setPreview(null); setPreviewTap(null); playGameSound('blocks', 'tap');
                  }}
                  style={{ width: trayW, height: trayH, alignItems: 'center' }}
                >
                  <View pointerEvents="none" style={{
                    position: 'absolute', left: 4, right: 4, top: 2, bottom: 20, borderRadius: 16,
                    backgroundColor: isSel && shape != null ? 'rgba(255,201,60,0.18)' : 'rgba(255,247,224,0.06)',
                    borderWidth: isSel && shape != null ? 2.5 : 1.5,
                    borderColor: isSel && shape != null ? C.gold : 'rgba(255,224,130,0.25)',
                  }} />
                  <View pointerEvents="none" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', opacity: dragTi === ti ? 0 : 1 }}>
                    <RiseIn key={shape ? `${shape.color}-${shape.family ?? ''}` : 'empty'} delay={ti * 70} rise={16} style={{ alignItems: 'center' }}>
                      {shape && <WoodPieceView shape={shape} cell={cell} muted={dead} />}
                    </RiseIn>
                  </View>
                  {/* Used slot is simply empty. NO FIT label sits in its
                      reserved row, never over the piece. */}
                  <View pointerEvents="none" style={{ height: 18, justifyContent: 'center' }}>
                    {dead && dragTi !== ti && (
                      <View style={{ backgroundColor: '#B3402F', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999 }}>
                        <Text style={{ fontFamily: FONT, color: '#FFF7E8', fontSize: 10 }}>NO FIT</Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      </Animated.View>
      {/* Exactly two button rows in every state (the old layout wrapped
          to three, overflowing the centred slot and clipping the LEVEL
          bar). Win/over actions take over row A; row B is always the
          new-game row, so difficulty buttons stay labelled as resets. */}
      <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', width: W }}>
        {levelComplete ? (
          <>
            <Btn label="Next Level" small gold onPress={nextLevel} />
            <Btn label="Keep Playing" small onPress={() => setLevelComplete(false)} />
            <Btn label="Undo" small onPress={undoPlace} disabled={!undoSnap} />
          </>
        ) : over ? (
          <>
            <Btn label="Undo" small onPress={undoPlace} disabled={!undoSnap} />
            <Btn label="New Game" small gold onPress={() => reset()} />
          </>
        ) : (
          <>
            <Btn label="Rotate" small onPress={rotateSelected} disabled={sel == null} />
            <Btn label={`Hint (${hintsLeft})`} small onPress={useHint} disabled={hintsLeft === 0} />
            <Btn label="Undo" small onPress={undoPlace} disabled={!undoSnap} />
            <Btn label="Place Piece" small gold onPress={place} disabled={!preview || sel == null} />
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', width: W }}>
        <Text style={{ fontFamily: FONT, color: C.muted, fontSize: 12 }}>New:</Text>
        <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { if (difficulty !== 'easy') { setDifficulty('easy'); reset('easy'); } }} />
        <Btn label="Normal" small gold={difficulty === 'normal'} onPress={() => { if (difficulty !== 'normal') { setDifficulty('normal'); reset('normal'); } }} />
        <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { if (difficulty !== 'hard') { setDifficulty('hard'); reset('hard'); } }} />
        <Btn label="New Game" small gold onPress={() => reset()} />
      </View>
      <Text style={[styles.hint, { fontSize: 12 }]}>Clear {linesGoal} lines to finish · Gold = line clears!</Text>
      {dragShape && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: 0, top: 0, width: dragPieceW, height: dragPieceH, zIndex: 50, elevation: 12,
          transform: [
            { translateX: Animated.add(dragPos.x, -dragPieceW / 2) },
            { translateY: Animated.add(Animated.add(dragPos.y, -dragPieceH / 2),
                dragLift.interpolate({ inputRange: [0, 1], outputRange: [0, -(LIFT + dragPieceH / 2)] })) },
            { scale: dragScale },
          ],
        }}>
          <WoodPieceView shape={dragShape} cell={cs} />
        </Animated.View>
      )}
      {splash}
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

function cAiChoose(board: (Piece | null)[], difficulty: Difficulty, tier = 0): CMove[] | null {
  const seqs = cSequences(board, 'teal');
  if (seqs.length === 0) return null;
  // Easy/Medium sometimes play a random legal sequence (captures stay
  // mandatory, since cSequences only yields legal sequences).
  // Tier 0..9 slowly sharpens the AI on top of the chosen difficulty:
  // fewer random moves, less evaluation noise, a little more depth.
  if (difficulty === 'easy' && rnd(100) < Math.max(10, 65 - tier * 7)) return shuffle(seqs)[0];
  if (difficulty === 'medium' && rnd(100) < Math.max(0, 15 - tier * 2)) return shuffle(seqs)[0];
  const depth = difficulty === 'hard' ? 4 + (tier >= 8 ? 1 : 0)
    : difficulty === 'medium' ? 2 + (tier >= 5 ? 1 : 0)
    : (tier >= 4 ? 1 : 0) + (tier >= 8 ? 1 : 0);
  const noise = difficulty === 'hard' ? Math.max(0, 4 - Math.floor(tier / 3))
    : difficulty === 'medium' ? Math.max(2, 12 - tier)
    : Math.max(5, 30 - tier * 3);
  return cBestSequence(board, 'teal', depth, noise);
}

/** One checkers disc; springs up (lift + scale) when selected. */
function CheckerPiece({ p, cs, isSel, canMove, mustCapture }: {
  p: Piece; cs: number; isSel: boolean; canMove: boolean; mustCapture: boolean;
}) {
  const lift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(lift, { toValue: isSel ? 1 : 0, useNativeDriver: true, speed: 24, bounciness: 9 }).start();
  }, [isSel, lift]);
  return (
    <Animated.View style={{
      width: cs * 0.82, height: cs * 0.82, borderRadius: cs * 0.41,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: p.side === 'red' ? '#EF4444' : '#06B6D4',
      borderWidth: isSel ? 4 : canMove && mustCapture ? 3.5 : 2.5,
      borderColor: isSel ? C.gold2 : canMove && mustCapture ? C.gold : 'rgba(255,247,224,0.9)',
      borderBottomWidth: isSel ? 5 : 4, borderBottomColor: p.side === 'red' ? 'rgba(110,10,10,0.65)' : 'rgba(4,60,80,0.65)',
      overflow: 'hidden', ...shadow,
      transform: [
        { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -cs * 0.09] }) },
        { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.13] }) },
      ],
    }}>
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.45)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0.22)']}
        locations={[0, 0.45, 1]} start={{ x: 0.2, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: cs * 0.41 }} />
      <View style={{
        width: cs * 0.56, height: cs * 0.56, borderRadius: cs * 0.28,
        alignItems: 'center', justifyContent: 'center',
        borderWidth: 2, borderColor: 'rgba(0,0,0,0.3)',
        backgroundColor: 'rgba(255,255,255,0.22)',
      }}>
        {p.king && <Icon name="crown" size={Math.round(cs * 0.48)} color={C.gold2} />}
      </View>
    </Animated.View>
  );
}

/** Breathing destination marker (bigger/gold for a capture landing). */
function DestDot({ cs, capture }: { cs: number; capture: boolean }) {
  const pulse = usePulse(true, capture ? 1.28 : 1.18, capture ? 460 : 620);
  const d = capture ? cs * 0.5 : cs * 0.36;
  return (
    <Animated.View style={{
      width: d, height: d, borderRadius: cs * 0.25,
      backgroundColor: capture ? C.gold : '#2DD4BF',
      borderWidth: 2.5, borderColor: C.cream, borderBottomWidth: 4, borderBottomColor: 'rgba(6,60,50,0.5)',
      ...shadow, transform: [{ scale: pulse }],
    }} />
  );
}

export function CheckersGame() {
  const prog = useLevel('checkers');
  const { noteSolve, splash } = useMotivation();
  const { W, board: boardH } = useFit(478, 230);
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
  // XP guards: captures already paid for (undo + re-capture earns nothing)
  // and one win bonus per game.
  const awardedCaptures = useRef(0);
  const winAwarded = useRef(false);
  const [runTier, setRunTier] = useState(prog.tier);
  const advancing = useRef(false);
  // Sliding-piece overlay: board state updates instantly (logic unchanged)
  // but the moved disc is drawn gliding from->to (hopping over a capture,
  // which shrinks/fades beneath it) while the destination disc stays
  // hidden until it lands. No teleporting pieces.
  const [animMove, setAnimMove] = useState<{ from: number; to: number; capture?: number; piece: Piece; captured?: Piece; seq: number } | null>(null);
  const slide = useRef(new Animated.Value(0)).current;
  const slideSeq = useRef(0);
  const slideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSlideAt = useRef(0);
  const advanceGen = useRef(0);
  useEffect(() => () => { if (slideTimer.current) clearTimeout(slideTimer.current); }, []);
  const startSlide = (m: CMove, boardBefore: (Piece | null)[]) => {
    const piece = boardBefore[m.from];
    if (!piece) return;
    slideSeq.current += 1;
    lastSlideAt.current = Date.now();
    setAnimMove({
      from: m.from, to: m.to, capture: m.capture, seq: slideSeq.current,
      piece: { ...piece },
      captured: m.capture !== undefined && boardBefore[m.capture] ? { ...boardBefore[m.capture]! } : undefined,
    });
    slide.stopAnimation();
    slide.setValue(0);
    const dur = m.capture !== undefined ? 400 : 330;
    Animated.timing(slide, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
    if (slideTimer.current) clearTimeout(slideTimer.current);
    const seq = slideSeq.current;
    slideTimer.current = setTimeout(() => { setAnimMove((cur) => (cur && cur.seq === seq ? null : cur)); }, dur + 30);
  };

  const name = (sd: Side) => (twoPlayer ? (sd === 'red' ? 'Player 1 · Red' : 'Player 2 · Teal') : sd === 'red' ? 'You' : 'Teal');
  const humanTurn = twoPlayer || turn === 'red';
  // Auto-flip puts the player to move at the bottom in 2-player; manual
  // Flip (vs AI, or after turning auto-flip off) is remembered separately.
  const isFlipped = twoPlayer && autoFlip ? turn === 'teal' : flipped;
  // Rendered orientation lags a just-played slide by a beat, so in
  // 2-player the piece lands before the board flips to the next player.
  const [displayFlip, setDisplayFlip] = useState(isFlipped);
  const flipAnim = useRef(new Animated.Value(1)).current;
  const flipMounted = useRef(false);
  useEffect(() => {
    if (displayFlip === isFlipped) return;
    const wait = Date.now() - lastSlideAt.current < 460 ? 440 : 0;
    const t = setTimeout(() => setDisplayFlip(isFlipped), wait);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFlipped]);
  useEffect(() => {
    if (!flipMounted.current) { flipMounted.current = true; return; }
    flipAnim.setValue(0);
    Animated.timing(flipAnim, { toValue: 1, duration: 440, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
  }, [displayFlip, flipAnim]);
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

  const reset = (tp: boolean = twoPlayer, tierOverride?: number) => {
    advancing.current = false;
    advanceGen.current += 1;
    if (tierOverride != null) setRunTier(tierOverride);
    gameId.current += 1; aiRun.current += 1;
    setTwoPlayer(tp);
    setAnimMove(null); slide.stopAnimation();
    setBoard(cInitial()); setTurn('red'); setSel(null); setLocked(false);
    setWinner(null); setLastMove(null); setUndoSnap(null); setFlipped(false);
    setQuietKings(0); setHintMove(null); setHints({ red: 3, teal: 3 }); awardedCaptures.current = 0; winAwarded.current = false;
    setMsg(tp ? 'Player 1 (Red) to move. Captures are mandatory.' : 'You are red. Tap a piece to move.');
  };

  /** Win -> advance the actual level, then a fresh board at its tier. */
  const nextLevel = async () => {
    if (advancing.current) return;
    advancing.current = true;
    const gen = advanceGen.current;
    const level = await prog.advance();
    if (advanceGen.current !== gen) return;
    reset(twoPlayer, tierForLevel(level));
    if (!twoPlayer) setMsg(`Level ${level} — Teal thinks deeper. You are red. Tap a piece to move.`);
  };

  useEffect(() => {
    if (!winner || twoPlayer || winAwarded.current) return;
    winAwarded.current = true;
    if (winner === 'red') { prog.award(30 + runTier * 3); playGameSound('checkers', 'win'); }
    else if (winner === 'teal') playGameSound('checkers', 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winner, twoPlayer]);

  const undoMove = () => {
    if (!undoSnap) return;
    gameId.current += 1; aiRun.current += 1; // cancels any pending / animating AI move
    setAnimMove(null); slide.stopAnimation();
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
      // No double-tap guard needed: after a move sel clears / turn flips,
      // so a stale second tap finds no destination. (A time guard here
      // could silently block a legit fast repeat of the same squares.)
      if (!locked) {
        setUndoSnap({ board: board.map((p) => (p ? { ...p } : null)), turn, lastMove, quietKings });
      }
      const mover = turn;
      const wasKing = !!board[dest.from]?.king;
      const { board: next, kinged } = cApply(board, dest);
      startSlide(dest, board);
      // Capture = sparkle on the landing square; kinging = bigger stars
      // (kinging wins if both). Fired before the eat/success sounds below
      // so the central generic burst is throttled away, not duplicated.
      const fxPos = fxAt(displayFlip ? 7 - colOf(dest.to) : colOf(dest.to),
        displayFlip ? 7 - rowOf(dest.to) : rowOf(dest.to), 8, 8, 0.5, 0.4);
      const moveFx = () => {
        if (kinged) burst('stars', { ...fxPos, count: 26, power: 1.1 });
        else if (dest.capture !== undefined) burst('sparkle', { ...fxPos, count: 18, power: 0.8 });
      };
      setLastMove({ from: dest.from, to: dest.to });
      setHintMove(null);
      if (dest.capture !== undefined && !kinged) {
        const more = cMovesFrom(next, dest.to, true);
        if (more.length > 0) {
          setBoard(next); setSel(dest.to); setLocked(true);
          moveFx();
          buzz('success'); playGameSound('checkers', 'eat'); noteSolve();
          if (!twoPlayer) {
            const taken = 12 - next.filter((q) => q?.side === 'teal').length;
            if (taken > awardedCaptures.current) { prog.award((taken - awardedCaptures.current) * 4); awardedCaptures.current = taken; }
          }
          setMsg(twoPlayer ? `${name(mover)} — jump again!` : 'Jump again!');
          return;
        }
      }
      moveFx();
      buzz(dest.capture !== undefined ? 'success' : 'light');
      playGameSound('checkers', dest.capture !== undefined ? 'eat' : kinged ? 'success' : 'move');
      if (dest.capture !== undefined) {
        noteSolve();
        if (!twoPlayer) {
          const taken = 12 - next.filter((q) => q?.side === 'teal').length;
          if (taken > awardedCaptures.current) { prog.award((taken - awardedCaptures.current) * 4); awardedCaptures.current = taken; }
        }
      }
      const progress = dest.capture !== undefined || !wasKing;
      const quiet = progress ? 0 : quietKings + 1;
      setQuietKings(quiet);
      setBoard(next); setSel(null); setLocked(false); setTurn(other(mover));
      if (quiet >= 80) { setWinner('draw'); setMsg('Draw — 40 king-only moves each with no capture.'); }
      else if (twoPlayer) setMsg(`${kinged ? 'Kinged! ' : dest.capture !== undefined ? 'Captured! ' : ''}${name(other(mover))} to move${autoFlip ? ' — board flipped.' : '.'}`);
      else setMsg(kinged ? 'Kinged! Teal is thinking...' : 'Teal is thinking...');
      return;
    }
    if (locked) { buzz('error'); playGameSound('checkers', 'error'); setMsg('You must keep jumping with that piece.'); return; }
    const p = board[i];
    if (p && p.side === turn) {
      if (legal.some((m) => m.from === i)) { setSel(sel === i ? null : i); setHintMove(null); playGameSound('checkers', 'tap'); }
      else {
        buzz('error'); playGameSound('checkers', 'error');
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
    setHintMove(seq[0]); playGameSound('checkers', 'tap');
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
    const tier = Math.max(runTier, prog.tier);
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(setTimeout(() => {
      const seq = cAiChoose(startBoard, diff, tier);
      if (!seq) return; // win/lose effect handles it
      let b = startBoard;
      seq.forEach((m, step) => {
        timers.push(setTimeout(() => {
          if (gameId.current !== id || aiRun.current !== run) return;
          const res = cApply(b, m);
          startSlide(m, b);
          b = res.board;
          setBoard(b);
          setLastMove({ from: m.from, to: m.to });
          buzz(m.capture !== undefined ? 'error' : 'light'); playGameSound('checkers', m.capture !== undefined ? 'eat' : 'move');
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

  // True square cells: one size for both axes, board exactly 8*cs wide
  // (+8 padding +6 border = W on a normal phone), centred by the wrap.
  const cs = Math.max(26, Math.min(48, Math.floor(Math.min(W - 14, boardH) / 8)));
  const order = displayFlip ? Array.from({ length: 64 }, (_, k) => 63 - k) : Array.from({ length: 64 }, (_, k) => k);
  const disp = (i: number) => displayFlip
    ? { r: 7 - rowOf(i), c: 7 - colOf(i) }
    : { r: rowOf(i), c: colOf(i) };
  return (
    <View style={[styles.wrap, { width: W }]}>
      <View style={{ width: W }}><LevelBar gameId="checkers" /></View>
      <ModeToggle twoPlayer={twoPlayer} gameId="checkers" onChange={(tp) => reset(tp)} />
      <Row>
        <Pill label={twoPlayer ? 'P1 TOOK' : 'YOU TOOK'} value={12 - tealCount} />
        <Pill label={twoPlayer ? 'P2 TOOK' : 'AI TOOK'} value={12 - redCount} />
        <Pill label="TURN" value={winner ? '—' : twoPlayer ? (turn === 'red' ? 'P1 Red' : 'P2 Teal') : turn === 'red' ? 'You' : 'Teal'} />
      </Row>
      {winner === 'red' ? <Banner text={twoPlayer ? 'Player 1 (Red) wins!' : 'You win the board!'} tone="teal" />
        : winner === 'teal' ? <Banner text={twoPlayer ? 'Player 2 (Teal) wins!' : 'Teal wins this time'} tone="red" />
        : winner === 'draw' ? <Banner text="Draw" tone="gold" />
        : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: turn === 'red' ? 'rgba(239,68,68,0.28)' : 'rgba(6,182,212,0.28)', borderWidth: 1.5, borderColor: turn === 'red' ? '#EF4444' : '#06B6D4', borderTopColor: 'rgba(255,255,255,0.55)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.4)', borderRadius: 999, paddingVertical: 6, paddingHorizontal: 15, ...shadow }}>
            <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: turn === 'red' ? '#EF4444' : '#06B6D4', borderWidth: 2, borderColor: C.cream }} />
            <Text style={{ fontFamily: FONT, fontSize: 15, color: C.cream }}>
              {mustCapture && humanTurn && !locked ? `${name(turn)} — capture available, you must jump!` : msg}
            </Text>
          </View>
        )}
      {winner && (twoPlayer || winner === 'red') ? (
        <Row>
          <Btn label="Next Level" small gold onPress={nextLevel} />
          <Btn label="New Game" small onPress={() => reset()} />
        </Row>
      ) : winner ? (
        <Row><Btn label="New Game" small gold onPress={() => reset()} /></Row>
      ) : null}
      <Animated.View style={[styles.board, { padding: 4, borderColor: turn === 'red' ? 'rgba(239,68,68,0.65)' : 'rgba(6,182,212,0.65)', borderWidth: 3,
        transform: [{ perspective: 1100 }, { rotateY: flipAnim.interpolate({ inputRange: [0, 1], outputRange: ['-86deg', '0deg'] }) }] }]}>
        {/* Self-clipping texture; no parent overflow: hidden — it would
            clip the board shadow and the capture hop / kinging lift that
            rises above the top row. */}
        <BoardTexture radius={23} />
        <View style={{ position: 'relative', flexDirection: 'row', flexWrap: 'wrap', width: cs * 8, height: cs * 8 }}>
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
                  {isDest && !p && <DestDot cs={cs} capture={isCaptureDest} />}
                  {p && !(animMove && animMove.to === i) && (
                    <CheckerPiece p={p} cs={cs} isSel={isSel} canMove={canMove} mustCapture={mustCapture} />
                  )}
                </View>
              </Pressable>
            );
          })}
          {animMove && (() => {
            const f = disp(animMove.from), t = disp(animMove.to);
            const cap = animMove.capture !== undefined ? disp(animMove.capture) : null;
            return (
              <>
                {cap && animMove.captured && (
                  <Animated.View pointerEvents="none" style={{
                    position: 'absolute', left: cap.c * cs, top: cap.r * cs, width: cs, height: cs,
                    alignItems: 'center', justifyContent: 'center', zIndex: 4,
                    opacity: slide.interpolate({ inputRange: [0, 0.45, 0.8, 1], outputRange: [1, 1, 0.25, 0] }),
                    transform: [{ scale: slide.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.06, 0.15] }) }],
                  }}>
                    <CheckerPiece p={animMove.captured} cs={cs} isSel={false} canMove={false} mustCapture={false} />
                  </Animated.View>
                )}
                <Animated.View pointerEvents="none" style={{
                  position: 'absolute', left: 0, top: 0, width: cs, height: cs,
                  alignItems: 'center', justifyContent: 'center', zIndex: 6,
                  transform: [
                    { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [f.c * cs, t.c * cs] }) },
                    { translateY: Animated.add(
                      slide.interpolate({ inputRange: [0, 1], outputRange: [f.r * cs, t.r * cs] }),
                      // Capture = hop arc over the taken piece; plain move = slight lift.
                      slide.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, animMove.capture !== undefined ? -cs * 0.34 : -cs * 0.07, 0] }),
                    ) },
                    { scale: slide.interpolate({ inputRange: [0, 0.5, 0.88, 1], outputRange: [1, animMove.capture !== undefined ? 1.16 : 1.06, 1.03, 1] }) },
                  ],
                }}>
                  <CheckerPiece p={animMove.piece} cs={cs} isSel={false} canMove={false} mustCapture={false} />
                </Animated.View>
              </>
            );
          })()}
        </View>
      </Animated.View>
      <Row>
        {!twoPlayer && <Btn label="Easy" small gold={difficulty === 'easy'} onPress={() => { setDifficulty('easy'); if (turn === 'red' && !winner) setMsg('Easy mode — Teal plays loosely.'); }} />}
        {!twoPlayer && <Btn label="Medium" small gold={difficulty === 'medium'} onPress={() => { setDifficulty('medium'); if (turn === 'red' && !winner) setMsg('Medium mode — Teal looks a few moves ahead.'); }} />}
        {!twoPlayer && <Btn label="Hard" small gold={difficulty === 'hard'} onPress={() => { setDifficulty('hard'); if (turn === 'red' && !winner) setMsg('Hard mode — Teal thinks deeper.'); }} />}
        {twoPlayer && <Btn label={autoFlip ? 'Auto-flip: On' : 'Auto-flip: Off'} small gold={autoFlip} onPress={() => setAutoFlip(!autoFlip)} />}
        <Btn label="Flip Board" small onPress={() => { if (twoPlayer) setAutoFlip(false); setFlipped(!isFlipped); playGameSound('checkers', 'flip'); }} />
        <Btn label={twoPlayer ? `Hint (${hints[turn]})` : 'Hint'} small onPress={useHint} disabled={!!winner || !humanTurn || locked || (twoPlayer && hints[turn] === 0)} />
        <Btn label="Undo" small onPress={undoMove} disabled={!undoSnap} />
        <Btn label="New Game" small gold onPress={() => reset()} />
      </Row>
      <Text style={styles.hint}>{twoPlayer
        ? 'Pass-and-play on one phone: captures are mandatory and chain into multi-jumps. Auto-flip puts the player to move at the bottom. Reach the far row to be kinged.'
        : 'Captures are mandatory and chain into multi-jumps. Reach the far row to be kinged.'}</Text>
      {splash}
    </View>
  );
}
