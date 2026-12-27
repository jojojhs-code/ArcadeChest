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
// Shared interstitial cap (ALL interstitial placements + rewarded share it):
//  - at most 1 interstitial per 2 minutes, max 12 shown per day;
//  - session protection: none until 2 games have been entered this session
//    (gamesPlayed counts entries; an enter/swap trigger is judged on the
//    count BEFORE that entry, so the first two entries are always ad-free,
//    while in-game triggers during the 2nd game can qualify) AND none in
//    the first 60s of the session;
//  - Remove Ads entitlement / remote switch off => never (adPlacementEnabled);
//  - no-fill / load error / timeout never blocks gameplay and does not burn
//    the daily quota or start the 2-minute clock (only a shown ad does).
export const INTERSTITIAL_MIN_INTERVAL_MS = 120000;
export const INTERSTITIAL_MAX_PER_DAY = 12;
export const INTERSTITIAL_MIN_GAMES_THIS_SESSION = 2;
export const INTERSTITIAL_MIN_SESSION_MS = 60000;
const sessionStartedAt = Date.now();
let lastAdAt = 0; let gamesPlayed = 0; let interstitialInFlight = false;
export const noteGamePlayed = () => { gamesPlayed++; };
/** Stamp the shared cap clock. Called when any full-screen ad shows/closes
 *  (interstitial + rewarded) so placements can never stack back-to-back. */
export const noteAdShown = () => { lastAdAt = Date.now(); };
async function dailyCount(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem('ac-interstitial-cap');
    const cap = raw ? JSON.parse(raw) : null;
    return cap && cap.day === new Date().toDateString() ? cap.n | 0 : 0;
  } catch { return 0; }
}
async function noteInterstitialShown() {
  try {
    const n = await dailyCount();
    await AsyncStorage.setItem('ac-interstitial-cap', JSON.stringify({ day: new Date().toDateString(), n: n + 1 }));
  } catch {}
}
async function capAllows(gamesAtTrigger: number, triggeredAt: number): Promise<boolean> {
  if (interstitialInFlight) return false;
  if (gamesAtTrigger < INTERSTITIAL_MIN_GAMES_THIS_SESSION) return false;
  if (triggeredAt - sessionStartedAt < INTERSTITIAL_MIN_SESSION_MS) return false;
  if (lastAdAt && triggeredAt - lastAdAt < INTERSTITIAL_MIN_INTERVAL_MS) return false;
  if ((await dailyCount()) >= INTERSTITIAL_MAX_PER_DAY) return false;
  // Re-check after the await: a rewarded/interstitial may have shown meanwhile.
  if (interstitialInFlight) return false;
  if (lastAdAt && Date.now() - lastAdAt < INTERSTITIAL_MIN_INTERVAL_MS) return false;
  return true;
}
export async function showInterstitialAdAsync(placement: AdPlacement): Promise<boolean> {
  // Snapshot session state synchronously at trigger time (before any await),
  // so e.g. App entering a game is judged on games entered before this one.
  const gamesAtTrigger = gamesPlayed; const triggeredAt = Date.now();
  if (!adPlacementEnabled(placement) || !(await capAllows(gamesAtTrigger, triggeredAt))) return false;
  if (interstitialInFlight) return false;
  interstitialInFlight = true;
  try {
    await withTimeout(initAds(), 8000);
    const unitId = adUnitId('interstitial'); if (!adsModule || !unitId) return false;
    const { InterstitialAd, AdEventType } = adsModule;
    return await new Promise<boolean>(resolve => {
      let done = false; const unsubs: (() => void)[] = [];
      const finish = (v: boolean) => { if (!done) { done = true; unsubs.forEach(u => { try { u(); } catch {} }); resolve(v); } };
      const ad = InterstitialAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: true });
      const loadTimer = setTimeout(() => finish(false), 7000);
      unsubs.push(ad.addAdEventListener(AdEventType.LOADED, () => {
        if (done) return; // timed out already: never show late over gameplay
        clearTimeout(loadTimer);
        noteAdShown(); void noteInterstitialShown();
        ad.show().catch(() => finish(false));
      }));
      unsubs.push(ad.addAdEventListener(AdEventType.CLOSED, () => { noteAdShown(); finish(true); }));
      unsubs.push(ad.addAdEventListener(AdEventType.ERROR, () => finish(false)));
      ad.load();
    });
  } catch { return false; } finally { interstitialInFlight = false; }
}
export async function showRewardedAd(placement: AdPlacement): Promise<boolean> {
  if (!adPlacementEnabled(placement)) return false;
  // Stamp at attempt start as well as on close: a power button that opens a
  // rewarded ad fires the powers-interstitial hook right after onPress, and
  // this stamp is what makes the shared cap block that second ad. Restored
  // if the rewarded never actually shows (no-fill must not burn the cap).
  const prevLastAdAt = lastAdAt; noteAdShown();
  let shown = false;
  const restoreIfUnshown = () => { if (!shown && lastAdAt !== prevLastAdAt) lastAdAt = prevLastAdAt; };
  try {
    await withTimeout(initAds(), 8000);
    const unitId = adUnitId('rewarded'); if (!adsModule || !unitId) { restoreIfUnshown(); return false; }
    const { RewardedAd, RewardedAdEventType, AdEventType } = adsModule;
    return await new Promise<boolean>(resolve => {
      let done = false; const unsubs: (() => void)[] = [];
      const finish = (v: boolean) => { if (!done) { done = true; unsubs.forEach(u => { try { u(); } catch {} }); if (!shown) restoreIfUnshown(); resolve(v); } };
      const ad = RewardedAd.createForAdRequest(unitId, { requestNonPersonalizedAdsOnly: true });
      let earned = false;
      unsubs.push(ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => { earned = true; }));
      unsubs.push(ad.addAdEventListener(AdEventType.CLOSED, () => { noteAdShown(); finish(earned); }));
      unsubs.push(ad.addAdEventListener(AdEventType.ERROR, () => finish(false)));
      unsubs.push(ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        if (done) return;
        shown = true; noteAdShown();
        ad.show().catch(() => { shown = false; finish(false); });
      }));
      setTimeout(() => finish(earned), 30000); ad.load();
    });
  } catch { restoreIfUnshown(); return false; }
}
