import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * Particle + atmosphere layer (Jad 2026-12-27, "next level" layering):
 * fake-3D depth over the flat 2D games — confetti / sparkle / splash /
 * smoke bursts, textured boards, glass shine, glow + vignette, and a
 * zoom/shake punch on big moments. Perf rules: one Animated.Value per
 * burst drives every particle by interpolation (native driver, transform
 * + opacity only, zero per-frame React renders), particle counts are
 * capped, and bursts self-remove. No emoji — every particle is a drawn
 * View shape.
 */

export type BurstKind = 'confetti' | 'sparkle' | 'splash' | 'smoke' | 'stars';
export type BurstOpts = {
  /** origin as 0..1 fractions of the window; default centre-ish */
  x?: number; y?: number;
  colors?: string[];
  count?: number;
  /** travel distance multiplier */
  power?: number;
};

const PALETTES: Record<BurstKind, string[]> = {
  confetti: ['#FFC93C', '#4FF0DC', '#FF8FC7', '#5AB0FF', '#4CE07A', '#FFF3C4'],
  sparkle: ['#FFE082', '#FFF9E6', '#4FF0DC', '#FFC93C'],
  splash: ['#5AB0FF', '#4FF0DC', '#BDEFFF', '#2E8CFF'],
  smoke: ['rgba(210,240,242,0.55)', 'rgba(160,200,205,0.45)', 'rgba(255,255,255,0.4)'],
  stars: ['#FFC93C', '#FFE082', '#FFF9E6', '#FF8FC7'],
};

/* ---- tiny event bus: games/ui fire, App + overlay listen ---- */
type FxEvent = { type: 'burst'; kind: BurstKind; opts: BurstOpts } | { type: 'big' };
const listeners = new Set<(e: FxEvent) => void>();
export const onFx = (cb: (e: FxEvent) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const emit = (e: FxEvent) => listeners.forEach((cb) => { try { cb(e); } catch {} });

let lastSmall = 0;
/** Fire a particle burst anywhere. Small kinds are throttled so rapid
 *  successes (snake eats, merges) sparkle without flooding the screen. */
export function burst(kind: BurstKind, opts: BurstOpts = {}) {
  if (kind !== 'confetti') {
    const now = Date.now();
    if (now - lastSmall < 650) return;
    lastSmall = now;
  }
  emit({ type: 'burst', kind, opts });
}
/** Big-moment punch: confetti + flash ring + screen zoom/shake. */
export function celebrate(opts: BurstOpts = {}) {
  emit({ type: 'burst', kind: 'confetti', opts });
  emit({ type: 'big' });
}

/* ---- one burst ---- */
type P = { dx: number; dy: number; size: number; color: string; rot: number; delay: number; round: boolean };
function makeParticles(kind: BurstKind, count: number, colors: string[], power: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const dist = (kind === 'smoke' ? 34 + Math.random() * 60 : 70 + Math.random() * 170) * power;
    let dx = Math.cos(a) * dist;
    let dy = Math.sin(a) * dist;
    if (kind === 'confetti') dy = -Math.abs(dy) * 0.9 - 40; // fountain up, gravity via curve below
    if (kind === 'splash') dy = -Math.abs(dy) * 0.75;
    if (kind === 'smoke') dy = -Math.abs(dy) - 26; // puffs rise
    out.push({
      dx, dy,
      size: kind === 'smoke' ? 22 + Math.random() * 28 : kind === 'confetti' ? 8 + Math.random() * 8 : 7 + Math.random() * 8,
      color: colors[i % colors.length],
      rot: (Math.random() - 0.5) * 720,
      delay: Math.random() * 0.16,
      round: kind !== 'confetti' && kind !== 'sparkle' && kind !== 'stars',
    });
  }
  return out;
}

function BurstView({ kind, opts, w, h, onDone }: { kind: BurstKind; opts: BurstOpts; w: number; h: number; onDone: () => void }) {
  const t = useRef(new Animated.Value(0)).current;
  const colors = opts.colors?.length ? opts.colors : PALETTES[kind];
  const count = Math.min(opts.count ?? (kind === 'confetti' ? 64 : kind === 'smoke' ? 16 : 26), 72);
  const parts = useMemo(() => makeParticles(kind, count, colors, opts.power ?? 1), []);
  const ox = (opts.x ?? 0.5) * w;
  const oy = (opts.y ?? 0.42) * h;
  const dur = kind === 'confetti' ? 1500 : kind === 'smoke' ? 1100 : 900;
  useEffect(() => {
    const anim = Animated.timing(t, { toValue: 1, duration: dur, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start(({ finished }) => { if (finished) onDone(); });
    const kill = setTimeout(onDone, dur + 250);
    return () => { anim.stop(); clearTimeout(kill); };
  }, []);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {parts.map((p, i) => {
        const gravity = kind === 'confetti' || kind === 'splash' ? 190 : 0;
        const x = t.interpolate({ inputRange: [p.delay, 1], outputRange: [ox, ox + p.dx], extrapolate: 'clamp' });
        const y = t.interpolate({
          inputRange: [p.delay, 0.55, 1],
          outputRange: [oy, oy + p.dy * 0.72, oy + p.dy + gravity],
          extrapolate: 'clamp',
        });
        const opacity = t.interpolate({ inputRange: [p.delay, p.delay + 0.08, 0.7, 1], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' });
        const scale = t.interpolate({
          inputRange: [p.delay, 0.25, 1],
          outputRange: kind === 'smoke' ? [0.4, 1.1, 2.1] : [0.3, 1.15, kind === 'sparkle' || kind === 'stars' ? 0.15 : 0.7],
          extrapolate: 'clamp',
        });
        const rotate = t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot}deg`] });
        const diamond = kind === 'sparkle' || kind === 'stars';
        return (
          <Animated.View key={i} pointerEvents="none" style={{
            position: 'absolute', left: -p.size / 2, top: -p.size / 2,
            width: p.size, height: kind === 'confetti' ? p.size * 0.55 : p.size,
            borderRadius: p.round ? p.size / 2 : diamond ? 2 : 2,
            backgroundColor: p.color,
            opacity, transform: [{ translateX: x }, { translateY: y }, { rotate }, { scale }],
          }} />
        );
      })}
    </View>
  );
}

/** Flash + expanding ring on big moments. */
function BigFlash({ w, h, onDone }: { w: number; h: number; onDone: () => void }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.timing(t, { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    anim.start(({ finished }) => { if (finished) onDone(); });
    const kill = setTimeout(onDone, 900);
    return () => { anim.stop(); clearTimeout(kill); };
  }, []);
  const size = Math.max(w, h) * 0.9;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(255,243,196,0.55)',
        opacity: t.interpolate({ inputRange: [0, 0.18, 1], outputRange: [0, 0.5, 0] }),
      }} />
      <Animated.View pointerEvents="none" style={{
        width: size, height: size, borderRadius: size / 2, borderWidth: 5, borderColor: 'rgba(255,201,60,0.8)',
        opacity: t.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.9, 0.35, 0] }),
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.12, 1] }) }],
      }} />
    </View>
  );
}

let burstId = 0;
/** Mount once at app root, above everything, never blocks touch. */
export function FxOverlay() {
  const { width: w, height: h } = useWindowDimensions();
  const [items, setItems] = useState<{ id: number; kind: BurstKind | 'big'; opts: BurstOpts }[]>([]);
  useEffect(() => onFx((e) => {
    const id = ++burstId;
    setItems((cur) => [...cur.slice(-3), e.type === 'big' ? { id, kind: 'big' as const, opts: {} } : { id, kind: e.kind, opts: e.opts }]);
  }), []);
  const done = (id: number) => setItems((cur) => cur.filter((x) => x.id !== id));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 60 }]}>
      {items.map((it) => it.kind === 'big'
        ? <BigFlash key={it.id} w={w} h={h} onDone={() => done(it.id)} />
        : <BurstView key={it.id} kind={it.kind} opts={it.opts} w={w} h={h} onDone={() => done(it.id)} />)}
    </View>
  );
}

/* ---- atmosphere: glow orbs, dot texture, vignette, light rays ---- */
const Dots = React.memo(function Dots({ color = 'rgba(255,255,255,0.05)' }: { color?: string }) {
  const cells = useMemo(() => {
    const out: { l: string; t: string }[] = [];
    for (let r = 0; r < 18; r++) for (let c = 0; c < 10; c++) out.push({ l: `${(c + (r % 2 ? 0.75 : 0.25)) * 10}%`, t: `${(r + 0.5) * (100 / 18)}%` });
    return out;
  }, []);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {cells.map((p, i) => <View key={i} pointerEvents="none" style={{ position: 'absolute', left: p.l as any, top: p.t as any, width: 5, height: 5, borderRadius: 3, backgroundColor: color }} />)}
    </View>
  );
});

/** Textured board surface: subtle dot weave + top light + inner shade.
 *  Drop as first child of a board container (parent should clip). */
export function BoardTexture({ tint = 'rgba(255,255,255,0.06)', radius = 20 }: { tint?: string; radius?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <Dots color={tint} />
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.13)', 'transparent', 'rgba(185,126,16,0.06)']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** Diagonal glass shine band that sweeps across, rests, repeats.
 *  Parent must clip (overflow hidden) and be position-relative. */
export function ShineSweep({ delay = 0, period = 4200 }: { delay?: number; period?: number }) {
  const t = useRef(new Animated.Value(0)).current;
  const [w, setW] = useState(0);
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
      Animated.delay(period),
      Animated.timing(t, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', top: -40, bottom: -40, width: w * 0.42,
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.55, w * 1.15] }) },
            { rotate: '18deg' },
          ],
        }}>
          <LinearGradient colors={['transparent', 'rgba(255,255,255,0.34)', 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
      )}
    </View>
  );
}

/** Static glass reflection for cards/tiles (cheap, no animation). */
export function GlassShine({ radius = 20 }: { radius?: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0.05) 42%', 'transparent 60%']} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
    </View>
  );
}

function GlowOrb({ size, color, left, top, drift, dur }: { size: number; color: string; left: number; top: number; drift: number; dur: number }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(t, { toValue: 0, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', width: size, height: size, borderRadius: size / 2, left, top,
      transform: [
        { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, drift] }) },
        { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, drift * 0.6] }) },
        { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }) },
      ],
    }}>
      <LinearGradient colors={[color, 'transparent']} start={{ x: 0.5, y: 0.5 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: size / 2 }} />
    </Animated.View>
  );
}

/** Slow-rotating light rays (hub / win atmosphere). */
function LightRays({ tint }: { tint: string }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 60000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, []);
  const rays = useMemo(() => Array.from({ length: 8 }, (_, i) => i * 45), []);
  return (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', width: 720, height: 720, left: '50%', top: -430, marginLeft: -360,
      transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
    }}>
      {rays.map((deg) => (
        <View key={deg} pointerEvents="none" style={{
          position: 'absolute', left: 352, top: 0, width: 16, height: 360,
          backgroundColor: tint, opacity: 0.05, borderRadius: 8,
          transform: [{ rotate: `${deg}deg` }, { translateY: 0 }],
          transformOrigin: '8px 360px' as any,
        }} />
      ))}
    </Animated.View>
  );
}

/**
 * Full-screen atmosphere behind content: drifting glow orbs tinted to the
 * open game, dot texture, optional light rays. Vignette is separate so it
 * can sit above content.
 */
export function Atmosphere({ tint = '#4FF0DC', rays = false }: { tint?: string; rays?: boolean }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <GlowOrb size={380} color={tint + '30'} left={-140} top={-120} drift={36} dur={9000} />
      <GlowOrb size={320} color="rgba(255,201,60,0.16)" left={220} top={420} drift={-30} dur={11000} />
      <GlowOrb size={240} color="rgba(183,156,255,0.15)" left={-90} top={560} drift={26} dur={13000} />
      {rays && <LightRays tint={tint} />}
      <Dots />
    </View>
  );
}

/** Edge vignette above content (never blocks touch). */
export function Vignette() {
  const edge = 'rgba(120,80,20,0.07)';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: 40 }]}>
      <LinearGradient pointerEvents="none" colors={[edge, 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 90 }} />
      <LinearGradient pointerEvents="none" colors={['transparent', edge]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 110 }} />
      <LinearGradient pointerEvents="none" colors={[edge, 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 44 }} />
      <LinearGradient pointerEvents="none" colors={['transparent', edge]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 44 }} />
    </View>
  );
}
