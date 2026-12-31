import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer } from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, GRAD, gloss, shadow } from './theme';
import { showInterstitialAdAsync } from './ads';
import { ShineSweep, burst, celebrate } from './fx';
import { haptic, mascotReact, noteCombo, resetCombo } from './juice';
import { duckMusic } from './music';

let soundOn=true; export const setSoundOn=(v:boolean)=>{soundOn=v}; export const getSoundOn=()=>soundOn;
const players:any={};
const playFile=(key:string,src:any,vol=0.9)=>{ if(!soundOn) return; try{ const pool=players[key]||(players[key]=[]); let p=pool.find((x:any)=>!x.playing); if(!p){ if(pool.length>=3) p=pool[0]; else { p=createAudioPlayer(src); pool.push(p); } } p.volume=vol; p.seekTo(0); p.play(); }catch{} };
export const playSound=(kind:'tap'|'success'|'error'|'win')=>{ playFile('ui-'+kind,kind==='tap'?require('../assets/sounds/tap.wav'):kind==='success'?require('../assets/sounds/success.wav'):kind==='error'?require('../assets/sounds/error.wav'):require('../assets/sounds/win.wav')); };
import { GAME_SOUNDS } from './gameSounds';
export type GameSoundKind='tap'|'move'|'success'|'error'|'win'|'eat'|'merge'|'flip'|'drop';
/** Each game has its own modern sound identity (see tools/gen_sounds.py).
 *  Juice layers ride this hook so all 20 games inherit them:
 *  - layered sound: game voice + UI chime/whoosh stacked with tiny delays
 *  - synced haptics: tick tap, drag tick move, thump success, buzz error,
 *    win pattern — timed with the sound, not after it
 *  - combo streaks: repeated successes within 4s escalate FX + mascot
 *  - mascot reactions: cheer on win/combo, gasp on error (throttled)
 *  - music ducking under win fanfare */
let lastGasp = 0;
export const playGameSound=(gameId:string,kind:GameSoundKind='tap')=>{ const map:Record<string,string>={eat:'success',merge:'success',flip:'move',drop:'move'}; const k=map[kind]||kind; const src=GAME_SOUNDS[gameId]?.[k]; if(src) playFile(gameId+'-'+k,src,kind==='tap'?0.65:0.9); else playSound(k as any);
  if(k==='win'){
    celebrate(); haptic('win'); duckMusic(1400);
    setTimeout(()=>playSound('success'),90); setTimeout(()=>playSound('win'),220);
    mascotReact('cheer','You did it!');
    resetCombo(gameId);
  } else if(k==='success'){
    const combo=noteCombo(gameId);
    haptic(combo>=3?'thump':'tick');
    burst(kind==='eat'?'stars':'sparkle',{count:18+Math.min(30,combo*6),power:0.7+Math.min(0.5,combo*0.08)});
    if(combo>=2) setTimeout(()=>playSound('success'),60);
    if(combo>=4) setTimeout(()=>playSound('win'),160);
  } else if(k==='error'){
    burst('smoke',{count:12,power:0.8}); haptic('buzz'); resetCombo(gameId);
    const now=Date.now(); if(now-lastGasp>6000){ lastGasp=now; mascotReact('gasp','Ouch! Try again'); }
  } else if(k==='move'){
    haptic('drag');
  } else {
    haptic('tick');
  }
};
export const buzz = (kind: 'light' | 'success' | 'error' = 'light') => {
  playSound(kind==='light'?'tap':kind);
  haptic(kind==='success'?'thump':kind==='error'?'buzz':'tick');
};

/**
 * Central, label-based interstitial hook: games need no ad code of their own.
 * Retry-ish labels -> interstitialRetry, a won-state "Next" ->
 * interstitialNextLevel, power labels (Hint/Undo/Add/Peek/power) ->
 * interstitialPowers. Every placement still has to pass its remote switch,
 * the Remove Ads entitlement and the shared cap in ads.native.ts, so most
 * presses show nothing. NOTE: this only covers buttons rendered with Btn —
 * games using their own Chip/ActionBtn/PadBtn are not hooked (by design here;
 * they can call this helper + showInterstitialAdAsync themselves).
 * Banner below is a *message* banner, not an ad — no ad is attached to it,
 * because it renders mid-gameplay / transiently and would cover controls.
 */
export function interstitialPlacementForLabel(label: string): 'interstitialRetry' | 'interstitialNextLevel' | 'interstitialPowers' | null {
  const l = label.trim();
  if (/\b(retry|restart|play again|new game|new puzzle|new round)\b/i.test(l) || /^\W*new\W*$/i.test(l)) return 'interstitialRetry';
  if (/^\W*next\b/i.test(l)) return 'interstitialNextLevel';
  if (/\b(hints?|undo|add|peek|powers?)\b/i.test(l)) return 'interstitialPowers';
  return null;
}

/** No emoji/pictographs anywhere: shared controls strip symbol glyphs that
 * games still pass in labels (play triangles, undo arrows, flags, stars),
 * keeping the words. In-board glyphs are the games' own drawn Views. */
export const cleanLabel = (label: string) =>
  label.replace(/[\u2190-\u21FF\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u{1F000}-\u{1FAFF}]/gu, '').replace(/\s{2,}/g, ' ').trim();

export function Btn({ label, onPress, gold, small, disabled }: { label: string; onPress: () => void; gold?: boolean; small?: boolean; disabled?: boolean }) {
  const s = useRef(new Animated.Value(1)).current;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={cleanLabel(label)} accessibilityState={{disabled:!!disabled}} hitSlop={{top:6,bottom:6,left:4,right:4}} disabled={disabled} onPress={() => {
      buzz(); onPress();
      const placement = interstitialPlacementForLabel(label);
      if (!placement) return;
      if (placement === 'interstitialPowers') {
        // Defer briefly: if this power opens a rewarded ad, showRewardedAd
        // stamps the shared cap clock, and the cap then blocks this
        // interstitial — a power must never stack rewarded + interstitial.
        setTimeout(() => { void showInterstitialAdAsync(placement); }, 500);
      } else {
        void showInterstitialAdAsync(placement);
      }
    }}
      onPressIn={() => Animated.spring(s, { toValue: 0.94, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 10 }).start()}>
      <Animated.View style={[styles.btn, gold && styles.btnGold, small && styles.btnSmall, disabled && { opacity: 0.45 }, { transform: [{ scale: s }] }]}>
        <LinearGradient pointerEvents="none" colors={gold ? GRAD.gold : GRAD.teal}
          start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <View pointerEvents="none" style={gloss} />
        <Text style={[styles.btnText, gold && { color: C.ink }, small && { fontSize: 13 }]}>{cleanLabel(label)}</Text>
      </Animated.View>
    </Pressable>
  );
}

export function Pill({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={styles.pill}>
      <LinearGradient pointerEvents="none" colors={GRAD.deep} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      <Text style={styles.pillLabel}>{cleanLabel(label)}</Text>
      <Text style={styles.pillValue}>{value}</Text>
    </View>
  );
}

export function Row({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function Banner({ text, tone = 'gold' }: { text: string; tone?: 'gold' | 'red' | 'teal' }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 12 }).start(); }, [text]);
  const colors = tone === 'red' ? GRAD.red : tone === 'teal' ? GRAD.teal : GRAD.gold;
  return (
    <Animated.View style={[styles.banner, tone === 'teal' && styles.bannerTeal, tone === 'red' && styles.bannerRed, { transform: [{ scale: a }] }]}>
      <LinearGradient pointerEvents="none" colors={colors} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
      <View pointerEvents="none" style={gloss} />
      <Text style={[styles.bannerText, tone !== 'teal' && { color: C.ink }]}>{cleanLabel(text)}</Text>
    </Animated.View>
  );
}

export async function loadBest(key: string): Promise<number> {
  try { const v = await AsyncStorage.getItem('ac-best-' + key); return v ? parseInt(v, 10) || 0 : 0; } catch { return 0; }
}
export async function saveBest(key: string, value: number) {
  try { const cur = await loadBest(key); if (value > cur) await AsyncStorage.setItem('ac-best-' + key, String(value)); } catch {}
}

export const shuffle = <T,>(arr: T[]): T[] => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const rnd = (n: number) => Math.floor(Math.random() * n);

const styles = StyleSheet.create({
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  btn: {
    backgroundColor: C.panel2, borderWidth: 2, borderColor: 'rgba(210,245,248,0.65)',
    borderTopColor: 'rgba(255,255,255,0.75)', borderBottomWidth: 4, borderBottomColor: '#084A56',
    borderRadius: 18, paddingVertical: 11, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', minHeight: 44,
    overflow: 'hidden', ...shadow,
  },
  btnGold: { backgroundColor: C.gold, borderColor: '#FFF3C4', borderBottomColor: '#9A6A06' },
  btnSmall: { minHeight: 36, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 14, borderBottomWidth: 3 },
  btnText: { fontFamily: FONT, color: C.cream, fontSize: 16, textShadowColor: 'rgba(4,40,48,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  pill: {
    backgroundColor: '#0A4A57', borderWidth: 1.5, borderColor: C.line,
    borderTopColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.45)',
    borderRadius: 16, paddingVertical: 5, paddingHorizontal: 12, alignItems: 'center', minWidth: 76,
    overflow: 'hidden', ...shadow,
  },
  pillLabel: { fontFamily: FONT, color: C.muted, fontSize: 10, letterSpacing: 1 },
  pillValue: { fontFamily: FONT, color: C.gold2, fontSize: 18, textShadowColor: 'rgba(0,0,0,0.4)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  row: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
  banner: {
    backgroundColor: C.gold, borderWidth: 2, borderColor: '#FFF3C4', borderBottomWidth: 4, borderBottomColor: '#9A6A06',
    borderRadius: 19, paddingVertical: 9, paddingHorizontal: 17, alignSelf: 'center', overflow: 'hidden', ...shadow,
  },
  bannerTeal: { backgroundColor: C.teal, borderColor: 'rgba(210,255,248,0.8)', borderBottomColor: '#084A56' },
  bannerRed: { backgroundColor: C.red, borderColor: '#FFD2C4', borderBottomColor: '#8F1D12' },
  bannerText: { fontFamily: FONT, color: '#fff', fontSize: 18, textAlign: 'center', textShadowColor: 'rgba(255,255,255,0.35)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
});

export async function loadJSON<T>(key:string,fallback:T):Promise<T>{try{const v=await AsyncStorage.getItem('ac-'+key);return v?JSON.parse(v):fallback}catch{return fallback}}
export async function saveJSON(key:string,value:any){try{await AsyncStorage.setItem('ac-'+key,JSON.stringify(value))}catch{}}

/**
 * Score pill that pops (native-driver spring scale) whenever its value
 * changes, instead of the number teleporting. First render is still.
 * Added for arcade games; Pill's API/behaviour are unchanged.
 */
export function AnimatedPill({ label, value }: { label: string; value: string | number }) {
  const s = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    Animated.sequence([
      Animated.timing(s, { toValue: 1.14, duration: 90, useNativeDriver: true }),
      Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 26, bounciness: 12 }),
    ]).start();
  }, [value, s]);
  return (
    <Animated.View style={{ transform: [{ scale: s }] }}>
      <Pill label={label} value={value} />
    </Animated.View>
  );
}
