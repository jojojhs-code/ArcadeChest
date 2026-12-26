// AdMob wiring, Maya pattern. Arcade Chest AdMob apps created 2026-12-26
// (iOS bundle com.vitaiq.arcadechest + Android same package), units
// banner/interstitial/rewarded below + app.json plugin App IDs, family-safe
// G rating + category blocks in console. __DEV__ uses Google TestIds.
// Never reuse Maya units.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AdPlacement, adPlacementEnabled, anyAdPlacementEnabled } from './adsConfig';
let adsModule: any = null;
try { adsModule = require('react-native-google-mobile-ads'); } catch { adsModule = null; }
export const REAL_UNITS: Record<'ios'|'android', Record<'banner'|'interstitial'|'rewarded', string|null>> = {
  ios: {
    banner: 'ca-app-pub-2656311439085627/9097381804',
    interstitial: 'ca-app-pub-2656311439085627/6471218469',
    rewarded: 'ca-app-pub-2656311439085627/3845055127',
  },
  android: {
    banner: 'ca-app-pub-2656311439085627/8948887198',
    interstitial: 'ca-app-pub-2656311439085627/5241897272',
    rewarded: 'ca-app-pub-2656311439085627/3685273028',
  },
};
export type AdKind = 'banner'|'interstitial'|'rewarded';
export function adUnitId(kind: AdKind): string | null {
  if (!adsModule) return null;
  if (__DEV__) { const { TestIds } = adsModule; return kind === 'rewarded' ? TestIds.REWARDED : kind === 'interstitial' ? TestIds.INTERSTITIAL : TestIds.BANNER; }
  return Platform.OS === 'ios' ? REAL_UNITS.ios[kind] : REAL_UNITS.android[kind];
}
export const adsAvailable = () => !!adsModule;
export const getAdsModule = () => adsModule;
let initPromise: Promise<void>|null = null; let ready = false;
const listeners = new Set<() => void>();
export const isAdsReady = () => ready;
export function onAdsReady(fn: () => void) { if (ready) { fn(); return () => {}; } listeners.add(fn); return () => { listeners.delete(fn); }; }
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<void>(r => setTimeout(r, ms))]);
export function initAds(): Promise<void> {
  if (!adsModule || !anyAdPlacementEnabled()) return Promise.resolve();
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try { await withTimeout(adsModule.AdsConsent?.gatherConsent?.() ?? Promise.resolve(), 5000); } catch {}
    try {
      if (Platform.OS === 'ios') {
        const tracking = require('expo-tracking-transparency');
        const { status } = await tracking.getTrackingPermissionsAsync();
        if (status === 'undetermined') await tracking.requestTrackingPermissionsAsync();
      }
    } catch {}
    try {
      // Family-safe like Maya: G max rating + AdMob category blocks in console.
      await adsModule.default().setRequestConfiguration({ maxAdContentRating: 'G' });
    } catch {}
    try { await withTimeout(adsModule.default().initialize(), 8000); } catch {}
    ready = true; listeners.forEach(f => { try { f(); } catch {} }); listeners.clear();
  })();
  return initPromise;
}
// Shared interstitial cap: 1 per 2 min, max 12/day, first game protected.
let lastAt = 0; let gamesPlayed = 0;
export const noteGamePlayed = () => { gamesPlayed++; };
async function capAllows(): Promise<boolean> {
  if (gamesPlayed < 1) return false;
  if (lastAt && Date.now() - lastAt < 120000) return false;
  try {
    const today = new Date().toDateString();
    const raw = await AsyncStorage.getItem('ac-interstitial-cap');
    const cap = raw ? JSON.parse(raw) : { day: today, n: 0 };
    if (cap.day !== today) { cap.day = today; cap.n = 0; }
    if (cap.n >= 12) return false;
    cap.n++; await AsyncStorage.setItem('ac-interstitial-cap', JSON.stringify(cap));
  } catch {}
  return true;
}
export async function showInterstitialAdAsync(placement: AdPlacement): Promise<boolean> {
  if (!adPlacementEnabled(placement) || !(await capAllows())) return false;
  await withTimeout(initAds(), 8000);
  const unitId = adUnitId('interstitial'); if (!adsModule || !unitId) return false;
  const { InterstitialAd, AdEventType } = adsModule;
  return new Promise(resolve => {
    let done = false; const finish = (v: boolean) => { if (!done) { done = true; resolve(v); } };
    const ad = InterstitialAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: true });
    const u1 = ad.addAdEventListener(AdEventType.LOADED, () => { u1(); lastAt = Date.now(); ad.show().catch(() => finish(false)); });
    const u2 = ad.addAdEventListener(AdEventType.CLOSED, () => { u2(); finish(true); });
    const u3 = ad.addAdEventListener(AdEventType.ERROR, () => { u3(); finish(false); });
    setTimeout(() => finish(false), 7000); ad.load();
  });
}
export async function showRewardedAd(placement: AdPlacement): Promise<boolean> {
  if (!adPlacementEnabled(placement)) return false;
  await withTimeout(initAds(), 8000);
  const unitId = adUnitId('rewarded'); if (!adsModule || !unitId) return false;
  const { RewardedAd, RewardedAdEventType, AdEventType } = adsModule;
  return new Promise(resolve => {
    const ad = RewardedAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: true });
    let earned = false;
    const u1 = ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => { earned = true; });
    const u2 = ad.addAdEventListener(AdEventType.CLOSED, () => { u1(); u2(); resolve(earned); });
    const u3 = ad.addAdEventListener(AdEventType.ERROR, () => { u3(); resolve(false); });
    const u4 = ad.addAdEventListener(RewardedAdEventType.LOADED, () => { u4(); ad.show().catch(() => resolve(false)); });
    setTimeout(() => resolve(earned), 30000); ad.load();
  });
}
