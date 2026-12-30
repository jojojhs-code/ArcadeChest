import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { C, FONT, GRAD } from './theme';

/**
 * Juice layer: combo banners, a drawn treasure-chest mascot, tension
 * vignette, star reward reveal, idle bobbing and a progress-shifting
 * backdrop. Games fire tiny trigger calls (noteCombo / mascotReact /
 * setTension / rewardReveal / haptic) or raw emitJuice events; one
 * <JuiceOverlay/> mounted near the app root renders everything.
 *
 * Perf rules: Animated native driver only (transform + opacity), capped
 * particle counts, no per-frame setState (state changes only on events),
 * every effect self-removes. No emoji — the mascot, stars and chest are
 * all drawn Views.
 *
 * Mascot visibility: by default the mascot only appears while reacting
 * and leaves again, so it never covers game controls. Pass mascotIdle
 * on the hub to keep it idle-bobbing in the corner.
 */

export type JuiceMood = 'idle' | 'happy' | 'cheer' | 'gasp' | 'sad' | 'sleep';

export type JuiceEvent =
  | { type: 'combo'; count: number; label?: string }
  | { type: 'mascot'; mood: JuiceMood; text?: string }
  | { type: 'tension'; level: number } // 0..1
  | { type: 'reward'; stars: number }
  | { type: 'nearMiss' };

/* ---------------- event bus ---------------- */

const listeners = new Set<(e: JuiceEvent) => void>();

/** Subscribe to juice events. Returns an unsubscribe function. */
export function onJuice(cb: (e: JuiceEvent) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Fire a raw juice event (the trigger helpers below wrap this). */
export function emitJuice(e: JuiceEvent): void {
  listeners.forEach((cb) => {
    try {
      cb(e);
    } catch {
      // one bad listener must not break the game loop
    }
  });
}

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

/* ---------------- combo streaks ---------------- */

const COMBO_WINDOW_MS = 4000;
const comboState = new Map<string, { count: number; last: number }>();

function comboLabel(count: number): string {
  if (count >= 5) return `Unstoppable x${count}`;
  if (count === 4) return 'Amazing x4';
  if (count === 3) return 'Great x3';
  return 'Combo x2';
}

/**
 * Note a success in a game. Successes within 4s of the previous one grow
 * the streak; a longer gap resets it to 1. From x2 a combo banner fires,
 * from x3 the mascot cheers. Returns the current streak count.
 */
export function noteCombo(gameId: string): number {
  const now = Date.now();
  const prev = comboState.get(gameId);
  const count = prev && now - prev.last <= COMBO_WINDOW_MS ? prev.count + 1 : 1;
  comboState.set(gameId, { count, last: now });
  if (count >= 2) {
    emitJuice({ type: 'combo', count, label: comboLabel(count) });
  }
  if (count >= 3) {
    emitJuice({ type: 'mascot', mood: 'cheer' });
  }
  return count;
}

/** Forget a game's streak (round over, mistake, leaving the game). */
export function resetCombo(gameId: string): void {
  comboState.delete(gameId);
}

/* ---------------- trigger helpers ---------------- */

/** Make the mascot react, optionally with a speech bubble line. */
export function mascotReact(mood: JuiceMood, text?: string): void {
  emitJuice({ type: 'mascot', mood, text });
}

/** "So close" moment: mascot gasps. Convenience over emitJuice. */
export function nearMiss(): void {
  emitJuice({ type: 'nearMiss' });
}

let lastTensionAt = 0;
let pendingTension: number | null = null;
let tensionTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Set tension 0..1 (timer running out, one move left, boss health...).
 * Throttled to ~8 emits/sec with a trailing emit so the final value
 * always lands; 0 and 1 go through immediately.
 */
export function setTension(level: number): void {
  const v = clamp01(level);
  const now = Date.now();
  const flush = (val: number) => {
    lastTensionAt = Date.now();
    emitJuice({ type: 'tension', level: val });
  };
  if (v === 0 || v === 1 || now - lastTensionAt >= 120) {
    if (tensionTimer) {
      clearTimeout(tensionTimer);
      tensionTimer = null;
    }
    pendingTension = null;
    flush(v);
    return;
  }
  pendingTension = v;
  if (!tensionTimer) {
    tensionTimer = setTimeout(() => {
      tensionTimer = null;
      if (pendingTension !== null) {
        const p = pendingTension;
        pendingTension = null;
        flush(p);
      }
    }, 120 - (now - lastTensionAt));
  }
}

/** Chest opens centre-screen and stars fly up toward the level bar. */
export function rewardReveal(stars: number = 3): void {
  const n = Number.isFinite(stars) ? Math.round(stars) : 3;
  emitJuice({ type: 'reward', stars: Math.min(5, Math.max(1, n)) });
}

/* ---------------- haptics (no sound) ---------------- */

export type HapticKind = 'tick' | 'thump' | 'buzz' | 'win' | 'drag';

const lastHaptic: Partial<Record<HapticKind, number>> = {};

/**
 * Fire-and-forget haptic. tick/drag are throttled so fast input streams
 * (scrolling values, dragging pieces) feel textured, not buzzy. Safe on
 * web / devices without a taptic engine.
 */
export function haptic(kind: HapticKind): void {
  const now = Date.now();
  const gap = kind === 'tick' ? 45 : kind === 'drag' ? 90 : 0;
  if (gap > 0 && now - (lastHaptic[kind] ?? 0) < gap) return;
  lastHaptic[kind] = now;
  try {
    const p =
      kind === 'tick'
        ? Haptics.selectionAsync()
        : kind === 'drag'
          ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          : kind === 'thump'
            ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
            : kind === 'buzz'
              ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
              : Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    p.catch(() => {});
  } catch {
    // haptics unavailable — never let feel break gameplay
  }
}

/* ---------------- drawn star (no emoji, no glyphs) ---------------- */

function DrawnStar({
  size = 24,
  color = C.gold,
  core = '#FFF9E6',
}: {
  size?: number;
  color?: string;
  core?: string;
}) {
  const bar: ViewStyle = {
    position: 'absolute',
    left: size * 0.39,
    top: 0,
    width: size * 0.22,
    height: size,
    borderRadius: size * 0.11,
    backgroundColor: color,
  };
  const diag: ViewStyle = {
    left: size * 0.43,
    width: size * 0.14,
    opacity: 0.75,
  };
  return (
    <View style={{ width: size, height: size }}>
      <View style={[bar, diag, { transform: [{ rotate: '45deg' }] }]} />
      <View style={[bar, diag, { transform: [{ rotate: '-45deg' }] }]} />
      <View style={bar} />
      <View style={[bar, { transform: [{ rotate: '90deg' }] }]} />
      <View
        style={{
          position: 'absolute',
          left: size * 0.36,
          top: size * 0.36,
          width: size * 0.28,
          height: size * 0.28,
          borderRadius: size * 0.14,
          backgroundColor: core,
        }}
      />
    </View>
  );
}

/* ---------------- mascot: drawn treasure chest ---------------- */

const WOOD_LID = ['#D98E4A', '#B96F2E', '#8A4E18'] as const;
const WOOD_BODY = ['#C97B3D', '#A85B24', '#7E3F14'] as const;
const WOOD_DARK = '#6E3A12';
const WOOD_EDGE = '#54290B';

const ARM_TARGET: Record<JuiceMood, number> = {
  idle: -18,
  happy: 42,
  cheer: 62,
  gasp: 38,
  sad: -52,
  sleep: -30,
};

function Mascot({
  mood,
  speech,
  shown,
}: {
  mood: JuiceMood;
  speech?: string;
  shown: boolean;
}) {
  const pop = useRef(new Animated.Value(0)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(1)).current;
  const act = useRef(new Animated.Value(0)).current;
  const arm = useRef(new Animated.Value(ARM_TARGET.idle)).current;
  const bubble = useRef(new Animated.Value(0)).current;
  const zzz = useRef(new Animated.Value(0)).current;
  const sleeping = mood === 'sleep';

  // enter / exit pop
  useEffect(() => {
    const anim = Animated.spring(pop, {
      toValue: shown ? 1 : 0,
      friction: 6,
      tension: 90,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [shown, pop]);

  // gentle idle bob (slower while sleeping)
  useEffect(() => {
    const dur = sleeping ? 2600 : 1500;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: dur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [sleeping, bob]);

  // blink
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(2300),
        Animated.timing(blink, { toValue: 0.1, duration: 70, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 100, useNativeDriver: true }),
        Animated.delay(420),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);

  // mood action + arms
  useEffect(() => {
    Animated.spring(arm, {
      toValue: ARM_TARGET[mood],
      friction: 5,
      tension: 80,
      useNativeDriver: true,
    }).start();
    act.stopAnimation();
    let anim: Animated.CompositeAnimation;
    if (mood === 'cheer' || mood === 'happy' || mood === 'sleep') {
      const dur = mood === 'cheer' ? 190 : mood === 'happy' ? 300 : 1100;
      act.setValue(0);
      anim = Animated.loop(
        Animated.sequence([
          Animated.timing(act, { toValue: 1, duration: dur, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(act, { toValue: 0, duration: dur, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ]),
      );
    } else if (mood === 'gasp') {
      anim = Animated.spring(act, { toValue: 1, friction: 4, tension: 130, useNativeDriver: true });
    } else if (mood === 'sad') {
      anim = Animated.timing(act, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    } else {
      anim = Animated.timing(act, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    }
    anim.start();
    return () => anim.stop();
  }, [mood, act, arm]);

  // speech bubble pop
  useEffect(() => {
    if (!speech) return;
    bubble.setValue(0.5);
    const anim = Animated.spring(bubble, { toValue: 1, friction: 5, tension: 110, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [speech, mood, bubble]);

  // floating Zzz while sleeping
  useEffect(() => {
    if (!sleeping) {
      zzz.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(zzz, { toValue: 1, duration: 1900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(zzz, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [sleeping, zzz]);

  const actY = act.interpolate({
    inputRange: [0, 1],
    outputRange:
      mood === 'cheer' ? [0, -20]
      : mood === 'happy' ? [0, -9]
      : mood === 'sad' ? [0, 7]
      : mood === 'gasp' ? [0, -4]
      : mood === 'sleep' ? [0, 3]
      : [0, 0],
  });
  const actScale = act.interpolate({
    inputRange: [0, 1],
    outputRange:
      mood === 'gasp' ? [1, 1.14]
      : mood === 'sad' ? [1, 0.95]
      : mood === 'cheer' ? [1, 1.04]
      : mood === 'happy' ? [1, 1.03]
      : [1, 1],
  });
  const actRotate =
    mood === 'cheer' || mood === 'happy'
      ? act.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-3deg', '0deg', '3deg'] })
      : act.interpolate({
          inputRange: [0, 1],
          outputRange: mood === 'sad' ? ['0deg', '-5deg'] : mood === 'sleep' ? ['0deg', '3deg'] : ['0deg', '0deg'],
        });
  const lidLift = act.interpolate({
    inputRange: [0, 1],
    outputRange: mood === 'cheer' || mood === 'happy' || mood === 'gasp' ? [0, -6] : [0, 0],
  });
  const lidTilt = act.interpolate({
    inputRange: [0, 1],
    outputRange: mood === 'cheer' || mood === 'happy' ? ['0deg', '-5deg'] : ['0deg', '0deg'],
  });
  const glowOpacity = act.interpolate({
    inputRange: [0, 1],
    outputRange: mood === 'cheer' || mood === 'happy' || mood === 'gasp' ? [0.25, 1] : [0.15, 0.15],
  });
  const leftArmRotate = arm.interpolate({
    inputRange: [-70, 70],
    outputRange: ['-70deg', '70deg'],
    extrapolate: 'clamp',
  });
  const rightArmRotate = arm.interpolate({
    inputRange: [-70, 70],
    outputRange: ['70deg', '-70deg'],
    extrapolate: 'clamp',
  });
  const bobY = bob.interpolate({
    inputRange: [0, 1],
    outputRange: [0, sleeping ? -2.5 : mood === 'cheer' ? -2 : -5],
  });

  const renderEye = (side: 'left' | 'right') => {
    if (sleeping) {
      return <View style={styles.eyeClosed} />;
    }
    if (mood === 'happy' || mood === 'cheer') {
      return <View style={styles.eyeHappy} />;
    }
    const pupilTop = mood === 'sad' ? 6 : 3;
    const pupilSize = mood === 'gasp' ? 5 : 7;
    return (
      <View style={[styles.eyeWhite, mood === 'gasp' && styles.eyeWide]}>
        <View
          style={{
            position: 'absolute',
            top: pupilTop,
            [side === 'left' ? 'right' : 'left']: 4,
            width: pupilSize,
            height: pupilSize,
            borderRadius: pupilSize / 2,
            backgroundColor: '#2A1608',
          }}
        />
        <View style={styles.eyeGlint} />
      </View>
    );
  };

  const mouth =
    mood === 'gasp' ? (
      <View style={styles.mouthO}>
        <View style={styles.mouthOTongue} />
      </View>
    ) : mood === 'happy' || mood === 'cheer' ? (
      <View style={styles.mouthOpen}>
        <View style={styles.mouthTeeth} />
        <View style={styles.mouthTongue} />
      </View>
    ) : mood === 'sad' ? (
      <View style={styles.mouthFrown} />
    ) : sleeping ? (
      <View style={styles.mouthSleep} />
    ) : (
      <View style={styles.mouthSmile} />
    );

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.mascotWrap,
        {
          opacity: pop,
          transform: [
            { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
            { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
          ],
        },
      ]}
    >
      {speech ? (
        <Animated.View
          style={[
            styles.bubble,
            {
              opacity: bubble,
              transform: [{ scale: bubble }, { rotate: '-2deg' }],
            },
          ]}
        >
          <Text style={styles.bubbleText}>{speech}</Text>
          <View style={styles.bubbleTail} />
        </Animated.View>
      ) : null}

      {sleeping
        ? [0, 1, 2].map((i) => (
            <Animated.Text
              key={i}
              style={[
                styles.zzz,
                {
                  right: 16 + i * 13,
                  bottom: 104 + i * 15,
                  fontSize: 13 + i * 5,
                  opacity: zzz.interpolate({
                    inputRange: [0, 0.25 + i * 0.2, 0.75 + i * 0.08, 1],
                    outputRange: [0, 0.95, 0.7, 0],
                    extrapolate: 'clamp',
                  }),
                  transform: [
                    {
                      translateY: zzz.interpolate({
                        inputRange: [0, 1],
                        outputRange: [6, -12 - i * 4],
                      }),
                    },
                    { rotate: `${-8 + i * 7}deg` },
                  ],
                },
              ]}
            >
              Z
            </Animated.Text>
          ))
        : null}

      <Animated.View style={{ transform: [{ translateY: bobY }] }}>
        <Animated.View
          style={{
            transform: [{ translateY: actY }, { scale: actScale }, { rotate: actRotate }],
          }}
        >
          <View style={styles.chest}>
            {/* arms (behind body) */}
            <Animated.View
              style={[styles.armWrap, { left: -24, transform: [{ rotate: leftArmRotate }] }]}
            >
              <View style={[styles.armBar, { left: 2 }]} />
              <View style={[styles.hand, { left: 0 }]} />
            </Animated.View>
            <Animated.View
              style={[styles.armWrap, { right: -24, transform: [{ rotate: rightArmRotate }] }]}
            >
              <View style={[styles.armBar, { right: 2 }]} />
              <View style={[styles.hand, { right: 0 }]} />
            </Animated.View>

            {/* shadow + feet */}
            <View style={styles.chestShadow} />
            <View style={[styles.foot, { left: 18 }]} />
            <View style={[styles.foot, { right: 18 }]} />

            {/* glow seam under the lid */}
            <Animated.View style={[styles.lidGlow, { opacity: glowOpacity }]} />

            {/* body */}
            <LinearGradient colors={WOOD_BODY} style={styles.chestBody}>
              <View style={[styles.plank, { top: 17 }]} />
              <View style={[styles.plank, { top: 34 }]} />
              <View style={[styles.band, { left: 14 }]} />
              <View style={[styles.band, { right: 14 }]} />
              <View style={[styles.cheek, { left: 7 }]} />
              <View style={[styles.cheek, { right: 7 }]} />
              <Animated.View
                style={[styles.eyesRow, { transform: [{ scaleY: blink }] }]}
              >
                {renderEye('left')}
                {renderEye('right')}
              </Animated.View>
              {mood === 'sad' || mood === 'gasp' ? (
                <>
                  <View
                    style={[
                      styles.brow,
                      { left: 18, transform: [{ rotate: mood === 'sad' ? '-24deg' : '18deg' }] },
                    ]}
                  />
                  <View
                    style={[
                      styles.brow,
                      { right: 18, transform: [{ rotate: mood === 'sad' ? '24deg' : '-18deg' }] },
                    ]}
                  />
                </>
              ) : null}
              <View style={styles.mouthRow}>{mouth}</View>
              {/* lock plate */}
              <View style={styles.lock}>
                <View style={styles.keyhole} />
                <View style={styles.keyStem} />
              </View>
            </LinearGradient>

            {/* lid (lifts when excited); wrapper fills the chest so the
                lid's bottom offset anchors to the chest, not a 0-height box */}
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  zIndex: 2,
                  transformOrigin: '50% 22%',
                  transform: [{ translateY: lidLift }, { rotate: lidTilt }],
                },
              ]}
            >
              <LinearGradient colors={WOOD_LID} style={styles.chestLid}>
                <View style={[styles.band, { left: 18 }]} />
                <View style={[styles.band, { right: 18 }]} />
                <View style={styles.lidTrim} />
                <View style={styles.gem} />
              </LinearGradient>
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/* ---------------- combo banner ---------------- */

const COMBO_COLORS: Record<number, readonly [string, string, string]> = {
  2: ['#3ED6E8', '#17A2B0', '#0B6E7C'],
  3: GRAD.gold,
  4: ['#FFB1D9', '#FF8FC7', '#D95F9E'],
  5: GRAD.red,
};

function ComboBanner({ count, label }: { count: number; label: string }) {
  const pop = useRef(new Animated.Value(0.35)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const target = 1 + Math.min(Math.max(count - 2, 0), 4) * 0.08;

  useEffect(() => {
    pop.setValue(0.35);
    fade.setValue(1);
    const spring = Animated.spring(pop, {
      toValue: target,
      friction: 4.5,
      tension: 140,
      useNativeDriver: true,
    });
    spring.start();
    const out = Animated.sequence([
      Animated.delay(1050),
      Animated.parallel([
        Animated.timing(fade, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        Animated.timing(pop, { toValue: target * 0.9, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    ]);
    out.start();
    return () => {
      spring.stop();
      out.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, label]);

  const colors = COMBO_COLORS[Math.min(count, 5)] ?? GRAD.gold;
  return (
    <View pointerEvents="none" style={styles.comboWrap}>
      <Animated.View
        style={{
          opacity: fade,
          transform: [
            { scale: pop },
            {
              rotate: pop.interpolate({
                inputRange: [0.35, target * 0.85, target],
                outputRange: ['-5deg', '2.5deg', '0deg'],
                extrapolate: 'clamp',
              }),
            },
          ],
        }}
      >
        <LinearGradient colors={colors} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.comboPill}>
          <DrawnStar size={20} color="#FFF3C4" core="#FFFFFF" />
          <Text style={[styles.comboText, count >= 5 && styles.comboTextBig]}>{label}</Text>
          <DrawnStar size={20} color="#FFF3C4" core="#FFFFFF" />
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

/* ---------------- tension vignette ---------------- */

function EdgeGlow({
  top,
  bottom,
  left,
  right,
  opacity,
  framed,
}: {
  top: readonly [string, string];
  bottom: readonly [string, string];
  left: readonly [string, string];
  right: readonly [string, string];
  opacity: Animated.AnimatedInterpolation<number>;
  framed?: boolean;
}) {
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      <LinearGradient colors={top} style={styles.edgeTop} />
      <LinearGradient colors={bottom} style={styles.edgeBottom} />
      <LinearGradient colors={left} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.edgeLeft} />
      <LinearGradient colors={right} start={{ x: 1, y: 0.5 }} end={{ x: 0, y: 0.5 }} style={styles.edgeRight} />
      {framed ? <View style={styles.tensionFrame} /> : null}
    </Animated.View>
  );
}

function TensionVignette({ level }: { level: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const bucket = level > 0.6 ? 'heart' : level > 0.01 ? 'slow' : 'off';

  useEffect(() => {
    if (bucket === 'off') {
      pulse.setValue(0);
      return;
    }
    const beat = (toValue: number, duration: number) =>
      Animated.timing(pulse, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop =
      bucket === 'heart'
        ? Animated.loop(
            Animated.sequence([beat(1, 150), beat(0.35, 130), beat(0.85, 130), beat(0, 380)]),
          )
        : Animated.loop(Animated.sequence([beat(1, 950), beat(0, 950)]));
    loop.start();
    return () => loop.stop();
  }, [bucket, pulse]);

  if (level <= 0.01) return null;

  const goldBase = Math.min(0.5, level * 0.55);
  const redBase = clamp01((level - 0.3) / 0.7) * 0.9;
  const goldOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [goldBase * 0.55, goldBase] });
  const redOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [redBase * 0.6, redBase] });
  const scale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, bucket === 'heart' ? 1.02 : 1.006],
  });

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: [{ scale }] }]}>
      <EdgeGlow
        opacity={goldOpacity}
        top={['rgba(255,201,60,0.7)', 'rgba(255,201,60,0)']}
        bottom={['rgba(255,201,60,0)', 'rgba(255,201,60,0.7)']}
        left={['rgba(255,201,60,0.55)', 'rgba(255,201,60,0)']}
        right={['rgba(255,201,60,0.55)', 'rgba(255,201,60,0)']}
      />
      <EdgeGlow
        framed
        opacity={redOpacity}
        top={['rgba(255,64,42,0.75)', 'rgba(255,64,42,0)']}
        bottom={['rgba(255,64,42,0)', 'rgba(255,64,42,0.75)']}
        left={['rgba(255,64,42,0.6)', 'rgba(255,64,42,0)']}
        right={['rgba(255,64,42,0.6)', 'rgba(255,64,42,0)']}
      />
    </Animated.View>
  );
}

/* ---------------- reward reveal ---------------- */

type StarCfg = { dx: number; dy: number; size: number; spin: number };

function RewardReveal({
  stars,
  height,
  onDone,
}: {
  stars: number;
  height: number;
  onDone: () => void;
}) {
  const t = useRef(new Animated.Value(0)).current;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const anim = Animated.timing(t, {
      toValue: 1,
      duration: 2050,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) doneRef.current();
    });
    return () => anim.stop();
  }, [t]);

  const starCfgs = useMemo<StarCfg[]>(() => {
    const out: StarCfg[] = [];
    for (let i = 0; i < stars; i++) {
      const spread = i - (stars - 1) / 2;
      out.push({
        dx: spread * 66,
        dy: -118 - (i % 2) * 38 - Math.abs(spread) * 6,
        size: 44 - Math.abs(spread) * 5,
        spin: (i % 2 === 0 ? 1 : -1) * (150 + i * 45),
      });
    }
    return out;
  }, [stars]);

  // capped sparkle particles around the chest opening
  const sparkles = useMemo(
    () =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + 0.4;
        const dist = 74 + (i % 3) * 26;
        return {
          dx: Math.cos(a) * dist,
          dy: Math.sin(a) * dist * 0.72 - 46,
          size: 13 + (i % 3) * 4,
        };
      }),
    [],
  );

  const topY = -(height / 2 - 66); // toward the level bar at the top
  const starStyle = (cfg: StarCfg, delay: number, scaleMul: number, opacityMul: number) => ({
    position: 'absolute' as const,
    left: '50%' as const,
    top: '50%' as const,
    marginLeft: -cfg.size / 2,
    marginTop: -cfg.size / 2,
    opacity: t.interpolate({
      inputRange: [0, 0.24 + delay, 0.34 + delay, 0.88, 0.97],
      outputRange: [0, 0, opacityMul, opacityMul, 0],
      extrapolate: 'clamp' as const,
    }),
    transform: [
      {
        translateX: t.interpolate({
          inputRange: [0, 0.24 + delay, 0.54 + delay, 0.8 + delay * 0.5, 0.97],
          outputRange: [0, 0, cfg.dx, cfg.dx * 0.25, 0],
          extrapolate: 'clamp' as const,
        }),
      },
      {
        translateY: t.interpolate({
          inputRange: [0, 0.24 + delay, 0.54 + delay, 0.8 + delay * 0.5, 0.97],
          outputRange: [0, -10, cfg.dy, cfg.dy - 84, topY],
          extrapolate: 'clamp' as const,
        }),
      },
      {
        scale: t.interpolate({
          inputRange: [0, 0.24 + delay, 0.54 + delay, 0.97],
          outputRange: [0, 0, scaleMul, 0.22],
          extrapolate: 'clamp' as const,
        }),
      },
      {
        rotate: t.interpolate({
          inputRange: [0.24 + delay, 0.97],
          outputRange: ['0deg', `${cfg.spin}deg`],
          extrapolate: 'clamp' as const,
        }),
      },
    ],
  });

  const lidRotate = t.interpolate({
    inputRange: [0.1, 0.36],
    outputRange: ['0deg', '-38deg'],
    extrapolate: 'clamp',
  });
  const coinsOpacity = t.interpolate({
    inputRange: [0.18, 0.38, 0.85, 1],
    outputRange: [0, 1, 1, 0],
    extrapolate: 'clamp',
  });

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.rewardCenter]}>
      {/* glow burst */}
      <Animated.View
        style={[
          styles.rewardGlow,
          {
            opacity: t.interpolate({
              inputRange: [0, 0.2, 0.55, 0.9],
              outputRange: [0, 0.85, 0.45, 0],
              extrapolate: 'clamp',
            }),
            transform: [
              {
                scale: t.interpolate({
                  inputRange: [0, 0.5, 0.9],
                  outputRange: [0.4, 1.25, 1.5],
                  extrapolate: 'clamp',
                }),
              },
            ],
          },
        ]}
      >
        <LinearGradient
          colors={['rgba(255,224,130,0.9)', 'rgba(255,201,60,0.35)', 'rgba(255,201,60,0)']}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      {/* chest */}
      <Animated.View
        style={[
          styles.rewardChest,
          {
            opacity: t.interpolate({
              inputRange: [0, 0.08, 0.86, 1],
              outputRange: [0, 1, 1, 0],
              extrapolate: 'clamp',
            }),
            transform: [
              {
                translateY: t.interpolate({
                  inputRange: [0, 0.16, 0.86, 1],
                  outputRange: [34, 0, 0, -14],
                  extrapolate: 'clamp',
                }),
              },
              {
                scale: t.interpolate({
                  inputRange: [0, 0.16, 0.3, 0.86, 1],
                  outputRange: [0.5, 1.14, 1, 1, 0.82],
                  extrapolate: 'clamp',
                }),
              },
            ],
          },
        ]}
      >
        {/* coins spilling from the opening */}
        <Animated.View style={[styles.coins, { opacity: coinsOpacity }]}>
          {[30, 38, 34, 40, 30].map((s, i) => (
            <View
              key={i}
              style={[
                styles.coin,
                { width: s, height: s, borderRadius: s / 2, marginTop: i % 2 === 0 ? 8 : 0 },
              ]}
            />
          ))}
          <View style={styles.rewardGem} />
        </Animated.View>
        <LinearGradient colors={WOOD_BODY} style={styles.rewardBody}>
          <View style={[styles.plank, { top: 26 }]} />
          <View style={[styles.plank, { top: 52 }]} />
          <View style={[styles.band, { left: 24, width: 12 }]} />
          <View style={[styles.band, { right: 24, width: 12 }]} />
          <View style={styles.rewardLock}>
            <View style={styles.keyhole} />
            <View style={styles.keyStem} />
          </View>
        </LinearGradient>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              zIndex: 3,
              // hinge at the lid's bottom-left corner so it swings open
              transformOrigin: '3% 43%',
              transform: [
                { translateX: t.interpolate({ inputRange: [0.1, 0.36], outputRange: [0, -4], extrapolate: 'clamp' }) },
                { translateY: t.interpolate({ inputRange: [0.1, 0.36], outputRange: [0, -6], extrapolate: 'clamp' }) },
                { rotate: lidRotate },
              ],
            },
          ]}
        >
          <LinearGradient colors={WOOD_LID} style={styles.rewardLid}>
            <View style={[styles.band, { left: 29, width: 12 }]} />
            <View style={[styles.band, { right: 29, width: 12 }]} />
            <View style={styles.lidTrim} />
          </LinearGradient>
        </Animated.View>
      </Animated.View>

      {/* sparkles */}
      {sparkles.map((s, i) => (
        <Animated.View
          key={`sp${i}`}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            marginLeft: -s.size / 2,
            marginTop: -s.size / 2,
            opacity: t.interpolate({
              inputRange: [0, 0.26, 0.36, 0.64, 1],
              outputRange: [0, 0, 1, 0, 0],
              extrapolate: 'clamp',
            }),
            transform: [
              { translateX: t.interpolate({ inputRange: [0.26, 0.64], outputRange: [0, s.dx], extrapolate: 'clamp' }) },
              { translateY: t.interpolate({ inputRange: [0.26, 0.64], outputRange: [-16, s.dy], extrapolate: 'clamp' }) },
              { rotate: t.interpolate({ inputRange: [0.26, 0.64], outputRange: ['0deg', '120deg'], extrapolate: 'clamp' }) },
            ],
          }}
        >
          <DrawnStar size={s.size} color={i % 2 === 0 ? C.gold2 : C.tealBright} />
        </Animated.View>
      ))}

      {/* stars with trails: burst out, then stream to the top bar */}
      {starCfgs.map((cfg, i) => (
        <React.Fragment key={`st${i}`}>
          <Animated.View style={starStyle(cfg, 0.09, 0.55, 0.3)}>
            <DrawnStar size={cfg.size} color="#FFE9A8" />
          </Animated.View>
          <Animated.View style={starStyle(cfg, 0.045, 0.75, 0.55)}>
            <DrawnStar size={cfg.size} color="#FFD95E" />
          </Animated.View>
          <Animated.View style={starStyle(cfg, 0, 1.1, 1)}>
            <DrawnStar size={cfg.size} color={C.gold} />
          </Animated.View>
        </React.Fragment>
      ))}
    </View>
  );
}

/* ---------------- overlay ---------------- */

type ComboState = { count: number; label: string; seq: number };
type RewardState = { stars: number; seq: number };

export function JuiceOverlay({ mascotIdle = false }: { mascotIdle?: boolean }) {
  const { height } = useWindowDimensions();
  const [combo, setCombo] = useState<ComboState | null>(null);
  const [mood, setMoodState] = useState<JuiceMood>('idle');
  const [speech, setSpeech] = useState<string | undefined>(undefined);
  const [phase, setPhaseState] = useState<'hidden' | 'in' | 'out'>('hidden');
  const [tension, setTensionLevel] = useState(0);
  const [reward, setReward] = useState<RewardState | null>(null);

  const seqRef = useRef(0);
  const mascotIdleRef = useRef(mascotIdle);
  const phaseRef = useRef<'hidden' | 'in' | 'out'>('hidden');
  const moodRef = useRef<JuiceMood>('idle');
  const comboTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mascotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setPhase = (p: 'hidden' | 'in' | 'out') => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const setMood = (m: JuiceMood) => {
    moodRef.current = m;
    setMoodState(m);
  };
  const clearMascotTimers = () => {
    if (mascotTimer.current) clearTimeout(mascotTimer.current);
    if (exitTimer.current) clearTimeout(exitTimer.current);
    mascotTimer.current = null;
    exitTimer.current = null;
  };
  const startExit = () => {
    setPhase('out');
    exitTimer.current = setTimeout(() => {
      setPhase('hidden');
      setMood('idle');
      setSpeech(undefined);
    }, 280);
  };
  const handleMascot = (m: JuiceMood, text?: string) => {
    clearMascotTimers();
    if (m === 'idle') {
      setMood('idle');
      setSpeech(undefined);
      if (!mascotIdleRef.current && phaseRef.current !== 'hidden') startExit();
      return;
    }
    setMood(m);
    setSpeech(text);
    setPhase('in');
    mascotTimer.current = setTimeout(() => {
      // auto-return to idle after 2.2s; leave entirely unless hub-idle
      if (mascotIdleRef.current) {
        setMood('idle');
        setSpeech(undefined);
      } else {
        startExit();
      }
    }, 2200);
  };

  // hub idle toggle: appear when enabled, leave when disabled mid-idle
  useEffect(() => {
    mascotIdleRef.current = mascotIdle;
    if (mascotIdle) {
      if (phaseRef.current === 'hidden') setPhase('in');
    } else if (moodRef.current === 'idle' && phaseRef.current === 'in') {
      startExit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mascotIdle]);

  useEffect(() => {
    const off = onJuice((e) => {
      switch (e.type) {
        case 'combo': {
          seqRef.current += 1;
          setCombo({ count: e.count, label: e.label ?? comboLabel(e.count), seq: seqRef.current });
          if (comboTimer.current) clearTimeout(comboTimer.current);
          comboTimer.current = setTimeout(() => setCombo(null), 1500);
          break;
        }
        case 'mascot':
          handleMascot(e.mood, e.text);
          break;
        case 'tension':
          setTensionLevel(clamp01(e.level));
          break;
        case 'reward': {
          seqRef.current += 1;
          const n = Number.isFinite(e.stars) ? Math.round(e.stars) : 3;
          setReward({ stars: Math.min(5, Math.max(1, n)), seq: seqRef.current });
          break;
        }
        case 'nearMiss':
          handleMascot('gasp', 'So close!');
          break;
      }
    });
    return () => {
      off();
      if (comboTimer.current) clearTimeout(comboTimer.current);
      clearMascotTimers();
    };
    // handlers only touch refs + stable setState, so subscribe once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderMascot = mascotIdle || phase !== 'hidden';

  return (
    <View pointerEvents="none" style={styles.overlay}>
      <TensionVignette level={tension} />
      {combo ? <ComboBanner key={combo.seq} count={combo.count} label={combo.label} /> : null}
      {reward ? (
        <RewardReveal
          key={reward.seq}
          stars={reward.stars}
          height={height}
          onDone={() =>
            setReward((r) => (r && r.seq === reward.seq ? null : r))
          }
        />
      ) : null}
      {renderMascot ? (
        <Mascot mood={mood} speech={speech} shown={mascotIdle || phase === 'in'} />
      ) : null}
    </View>
  );
}

/* ---------------- IdleBob ---------------- */

/**
 * Gentle bob + breathing scale for hub cards/icons. Stagger a row by
 * passing increasing delay values (defaults to a small random offset).
 */
export function IdleBob({
  children,
  delay,
  amplitude = 6,
  style,
}: {
  children: ReactNode;
  delay?: number;
  amplitude?: number;
  style?: ViewStyle;
}) {
  const v = useRef(new Animated.Value(0)).current;
  const startDelay = useMemo(
    () => delay ?? Math.floor(Math.random() * 650),
    [delay],
  );

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 1650, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const starter = setTimeout(() => loop.start(), startDelay);
    return () => {
      clearTimeout(starter);
      loop.stop();
    };
  }, [v, startDelay]);

  return (
    <Animated.View
      style={[
        style,
        {
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -amplitude] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.03] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/* ---------------- DynamicBackdrop ---------------- */

/**
 * Layered gradient backdrop with slowly drifting orbs. As progress goes
 * 0 -> 1 the palette cross-fades from cool teal/blue to warm gold/pink
 * (opacity interpolation of tint layers, native driver). Place behind
 * screen content; it never takes touches.
 */
/** Fade a hex tint to its own transparent version (no grey fringe). */
function fadeOut(color: string): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!m) return 'rgba(0,0,0,0)';
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},0)`;
}

export function DynamicBackdrop({
  tint = C.teal,
  progress = 0,
  style,
}: {
  tint?: string;
  progress?: number;
  style?: ViewStyle;
}) {
  const prog = useRef(new Animated.Value(clamp01(progress))).current;
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(prog, {
      toValue: clamp01(progress),
      duration: 650,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, prog]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 7200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 7200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift]);

  const coolOpacity = prog.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.15] });
  const warmOpacity = prog.interpolate({ inputRange: [0, 1], outputRange: [0.08, 0.92] });
  const tintOpacity = prog.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.7] });
  const driftX = drift.interpolate({ inputRange: [0, 1], outputRange: [-20, 24] });
  const driftY = drift.interpolate({ inputRange: [0, 1], outputRange: [-12, 18] });
  const driftXRev = drift.interpolate({ inputRange: [0, 1], outputRange: [22, -18] });
  const driftYRev = drift.interpolate({ inputRange: [0, 1], outputRange: [16, -14] });

  const orb = (
    size: number,
    pos: ViewStyle,
    colors: readonly [string, string],
    opacity: Animated.AnimatedInterpolation<number>,
    tx: Animated.AnimatedInterpolation<number>,
    ty: Animated.AnimatedInterpolation<number>,
  ) => (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.orb,
        pos,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          opacity,
          transform: [{ translateX: tx }, { translateY: ty }],
        },
      ]}
    >
      <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, style]}>
      <LinearGradient colors={GRAD.deep} style={StyleSheet.absoluteFill} />
      {orb(300, { left: -90, top: -70 }, ['rgba(79,240,220,0.5)', 'rgba(20,216,196,0)'], coolOpacity, driftX, driftY)}
      {orb(260, { right: -80, bottom: 40 }, ['rgba(90,176,255,0.45)', 'rgba(90,176,255,0)'], coolOpacity, driftXRev, driftYRev)}
      {orb(300, { right: -70, top: -60 }, ['rgba(255,201,60,0.55)', 'rgba(255,201,60,0)'], warmOpacity, driftXRev, driftY)}
      {orb(280, { left: -80, bottom: -30 }, ['rgba(255,143,199,0.5)', 'rgba(255,143,199,0)'], warmOpacity, driftX, driftYRev)}
      {orb(340, { left: '18%', top: '30%' }, [tint, fadeOut(tint)], tintOpacity, driftY, driftXRev)}
      <LinearGradient
        colors={['rgba(3,38,46,0)', 'rgba(185,126,16,0.10)']}
        style={styles.backdropShade}
      />
    </View>
  );
}

/* ---------------- styles ---------------- */

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 70,
  },
  backdrop: { overflow: 'hidden' },
  orb: { position: 'absolute', overflow: 'hidden' },
  backdropShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '42%',
  },

  /* combo */
  comboWrap: {
    position: 'absolute',
    top: 78,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  comboPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'rgba(255,249,230,0.85)',
    shadowColor: '#03262E',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  comboText: {
    fontFamily: FONT,
    fontSize: 26,
    color: '#FFF9E6',
    textShadowColor: 'rgba(4,40,48,0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 3,
  },
  comboTextBig: { fontSize: 30 },

  /* tension */
  edgeTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 96 },
  edgeBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 96 },
  edgeLeft: { position: 'absolute', top: 0, bottom: 0, left: 0, width: 76 },
  edgeRight: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 76 },
  tensionFrame: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 3,
    borderColor: 'rgba(255,80,55,0.75)',
  },

  /* mascot */
  mascotWrap: {
    position: 'absolute',
    right: 14,
    bottom: 16,
    width: 170,
    height: 180,
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
  },
  bubble: {
    position: 'absolute',
    right: 18,
    bottom: 104,
    maxWidth: 158,
    backgroundColor: '#FFF9E6',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,201,60,0.9)',
    paddingHorizontal: 13,
    paddingVertical: 8,
    shadowColor: '#03262E',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
    zIndex: 3,
  },
  bubbleText: {
    fontFamily: FONT,
    fontSize: 14,
    color: C.ink,
    textAlign: 'center',
  },
  bubbleTail: {
    position: 'absolute',
    right: 14,
    bottom: -8,
    width: 14,
    height: 14,
    backgroundColor: '#FFF9E6',
    borderRightWidth: 2,
    borderBottomWidth: 2,
    borderColor: 'rgba(255,201,60,0.9)',
    transform: [{ rotate: '45deg' }],
  },
  zzz: {
    position: 'absolute',
    fontFamily: FONT,
    color: C.muted,
    zIndex: 3,
  },
  chest: {
    position: 'relative',
    width: 84,
    height: 92,
    marginRight: 14,
    transform: [{ scale: 0.88 }],
  },
  chestShadow: {
    position: 'absolute',
    bottom: 0,
    left: 16,
    width: 64,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  foot: {
    position: 'absolute',
    bottom: 5,
    width: 20,
    height: 12,
    borderRadius: 6,
    backgroundColor: WOOD_DARK,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
  },
  armWrap: {
    position: 'absolute',
    top: 34,
    width: 40,
    height: 40,
    zIndex: 0,
  },
  armBar: {
    position: 'absolute',
    top: 15,
    width: 36,
    height: 11,
    borderRadius: 6,
    backgroundColor: WOOD_DARK,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
  },
  hand: {
    position: 'absolute',
    top: 11,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#D98E4A',
    borderWidth: 2,
    borderColor: WOOD_EDGE,
  },
  lidGlow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 62,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.gold2,
  },
  chestBody: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 14,
    height: 52,
    borderRadius: 14,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
    overflow: 'hidden',
    zIndex: 1,
  },
  chestLid: {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 62,
    height: 30,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
    overflow: 'hidden',
    zIndex: 2,
  },
  plank: {
    position: 'absolute',
    left: 6,
    right: 6,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(60,30,5,0.28)',
  },
  band: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 8,
    backgroundColor: C.gold,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(146,96,4,0.65)',
  },
  lidTrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 6,
    backgroundColor: C.gold,
    borderTopWidth: 1,
    borderColor: 'rgba(146,96,4,0.65)',
  },
  gem: {
    position: 'absolute',
    alignSelf: 'center',
    top: 9,
    width: 13,
    height: 13,
    borderRadius: 3,
    backgroundColor: C.tealBright,
    borderWidth: 2,
    borderColor: '#0B6E7C',
    transform: [{ rotate: '45deg' }],
  },
  cheek: {
    position: 'absolute',
    top: 24,
    width: 13,
    height: 9,
    borderRadius: 5,
    backgroundColor: 'rgba(255,143,199,0.75)',
  },
  eyesRow: {
    position: 'absolute',
    top: 15,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
  },
  eyeWhite: {
    width: 16,
    height: 19,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: WOOD_EDGE,
    overflow: 'hidden',
  },
  eyeWide: { width: 18, height: 21, borderRadius: 9 },
  eyeGlint: {
    position: 'absolute',
    top: 2,
    left: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  eyeHappy: {
    width: 16,
    height: 9,
    marginTop: 5,
    borderTopWidth: 4,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderColor: '#2A1608',
    borderTopLeftRadius: 9,
    borderTopRightRadius: 9,
  },
  eyeClosed: {
    width: 15,
    height: 4,
    marginTop: 8,
    borderRadius: 2,
    backgroundColor: '#2A1608',
  },
  brow: {
    position: 'absolute',
    top: 3,
    width: 14,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#2A1608',
  },
  mouthRow: {
    position: 'absolute',
    top: 33,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 3,
  },
  mouthSmile: {
    width: 20,
    height: 11,
    borderBottomWidth: 4,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderColor: '#2A1608',
    borderBottomLeftRadius: 11,
    borderBottomRightRadius: 11,
  },
  mouthOpen: {
    width: 24,
    height: 15,
    borderBottomLeftRadius: 13,
    borderBottomRightRadius: 13,
    backgroundColor: '#5E2413',
    borderWidth: 2,
    borderColor: '#2A1608',
    overflow: 'hidden',
  },
  mouthTeeth: {
    position: 'absolute',
    top: 0,
    left: 3,
    right: 3,
    height: 5,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  mouthTongue: {
    position: 'absolute',
    bottom: -4,
    alignSelf: 'center',
    width: 14,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#FF8FC7',
  },
  mouthO: {
    width: 15,
    height: 18,
    borderRadius: 8,
    backgroundColor: '#5E2413',
    borderWidth: 2,
    borderColor: '#2A1608',
    overflow: 'hidden',
  },
  mouthOTongue: {
    position: 'absolute',
    bottom: -3,
    alignSelf: 'center',
    width: 10,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF8FC7',
  },
  mouthFrown: {
    width: 19,
    height: 10,
    marginTop: 4,
    borderTopWidth: 4,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderColor: '#2A1608',
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
  },
  mouthSleep: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 3,
    borderColor: '#2A1608',
  },
  lock: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: -3,
    width: 19,
    height: 21,
    borderRadius: 6,
    backgroundColor: C.gold,
    borderWidth: 2,
    borderColor: '#926004',
    alignItems: 'center',
    zIndex: 2,
  },
  keyhole: {
    marginTop: 4,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#5E3A04',
  },
  keyStem: {
    marginTop: -1,
    width: 4,
    height: 7,
    borderRadius: 2,
    backgroundColor: '#5E3A04',
  },

  /* reward */
  rewardCenter: { alignItems: 'center', justifyContent: 'center' },
  rewardGlow: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 125,
    overflow: 'hidden',
  },
  rewardChest: { width: 160, height: 140 },
  coins: {
    position: 'absolute',
    top: 30,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    zIndex: 1,
  },
  coin: {
    backgroundColor: C.gold,
    borderWidth: 3,
    borderColor: '#D99A06',
    marginHorizontal: -5,
  },
  rewardGem: {
    position: 'absolute',
    alignSelf: 'center',
    top: -6,
    width: 17,
    height: 17,
    borderRadius: 4,
    backgroundColor: C.pink,
    borderWidth: 2,
    borderColor: '#B84E86',
    transform: [{ rotate: '45deg' }],
  },
  rewardBody: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 6,
    height: 80,
    borderRadius: 16,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
    overflow: 'hidden',
    zIndex: 2,
  },
  rewardLid: {
    position: 'absolute',
    left: 5,
    right: 5,
    top: 6,
    height: 54,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    borderWidth: 2,
    borderColor: WOOD_EDGE,
    overflow: 'hidden',
    zIndex: 3,
  },
  rewardLock: {
    position: 'absolute',
    alignSelf: 'center',
    top: -4,
    width: 24,
    height: 27,
    borderRadius: 7,
    backgroundColor: C.gold,
    borderWidth: 2,
    borderColor: '#926004',
    alignItems: 'center',
    zIndex: 2,
  },
});
