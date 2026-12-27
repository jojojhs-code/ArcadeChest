import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer } from 'expo-audio';
import { C, FONT, shadow } from './theme';
import { showInterstitialAdAsync } from './ads';

let soundOn=true; export const setSoundOn=(v:boolean)=>{soundOn=v}; export const getSoundOn=()=>soundOn;
const players:any={};
const playFile=(key:string,src:any,vol=0.9)=>{ if(!soundOn) return; try{ const pool=players[key]||(players[key]=[]); let p=pool.find((x:any)=>!x.playing); if(!p){ if(pool.length>=3) p=pool[0]; else { p=createAudioPlayer(src); pool.push(p); } } p.volume=vol; p.seekTo(0); p.play(); }catch{} };
export const playSound=(kind:'tap'|'success'|'error'|'win')=>{ playFile('ui-'+kind,kind==='tap'?require('../assets/sounds/tap.wav'):kind==='success'?require('../assets/sounds/success.wav'):kind==='error'?require('../assets/sounds/error.wav'):require('../assets/sounds/win.wav')); };
import { GAME_SOUNDS } from './gameSounds';
export type GameSoundKind='tap'|'move'|'success'|'error'|'win'|'eat'|'merge'|'flip'|'drop';
/** Each game has its own modern sound identity (see tools/gen_sounds.py). */
export const playGameSound=(gameId:string,kind:GameSoundKind='tap')=>{ const map:Record<string,string>={eat:'success',merge:'success',flip:'move',drop:'move'}; const k=map[kind]||kind; const src=GAME_SOUNDS[gameId]?.[k]; if(src) playFile(gameId+'-'+k,src,kind==='tap'?0.65:0.9); else playSound(k as any); };
export const buzz = (kind: 'light' | 'success' | 'error' = 'light') => {
  playSound(kind==='light'?'tap':kind);
  try {
    if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (kind === 'error') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {}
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

export function Btn({ label, onPress, gold, small, disabled }: { label: string; onPress: () => void; gold?: boolean; small?: boolean; disabled?: boolean }) {
  const s = useRef(new Animated.Value(1)).current;
  return (
    <Pressable disabled={disabled} onPress={() => {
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
        <Text style={[styles.btnText, gold && { color: C.ink }, small && { fontSize: 13 }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

export function Pill({ label, value }: { label: string; value: string | number }) {
  return <View style={styles.pill}><Text style={styles.pillLabel}>{label}</Text><Text style={styles.pillValue}>{value}</Text></View>;
}

export function Row({ children }: { children: React.ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function Banner({ text, tone = 'gold' }: { text: string; tone?: 'gold' | 'red' | 'teal' }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.spring(a, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 12 }).start(); }, [text]);
  const bg = tone === 'red' ? C.red : tone === 'teal' ? C.teal : C.gold;
  return <Animated.View style={[styles.banner, { backgroundColor: bg, transform: [{ scale: a }] }]}><Text style={[styles.bannerText, tone !== 'teal' && { color: C.ink }]}>{text}</Text></Animated.View>;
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
  btn: { backgroundColor: C.panel2, borderWidth: 2, borderColor: C.line, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 18, alignItems: 'center', ...shadow },
  btnGold: { backgroundColor: C.gold, borderColor: '#FFE9A8' },
  btnSmall: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12 },
  btnText: { fontFamily: FONT, color: C.cream, fontSize: 16 },
  pill: { backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 12, alignItems: 'center', minWidth: 76 },
  pillLabel: { fontFamily: FONT, color: C.muted, fontSize: 10, letterSpacing: 1 },
  pillValue: { fontFamily: FONT, color: C.gold2, fontSize: 18 },
  row: { flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
  banner: { borderRadius: 16, paddingVertical: 10, paddingHorizontal: 16, alignSelf: 'center', ...shadow },
  bannerText: { fontFamily: FONT, color: '#fff', fontSize: 18, textAlign: 'center' },
});

export async function loadJSON<T>(key:string,fallback:T):Promise<T>{try{const v=await AsyncStorage.getItem('ac-'+key);return v?JSON.parse(v):fallback}catch{return fallback}}
export async function saveJSON(key:string,value:any){try{await AsyncStorage.setItem('ac-'+key,JSON.stringify(value))}catch{}}
