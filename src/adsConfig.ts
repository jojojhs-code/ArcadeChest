import AsyncStorage from '@react-native-async-storage/async-storage';
// Remote switches: defaults ship in build; optional JSON override fetched from
// EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL (e.g. a Supabase REST row in a SEPARATE
// arcade_ad_config table — never Maya's ad_config row). Offline => cache/defaults.
export const ADS_CONFIG_DEFAULTS = {
  enabled: true,
  bannerHub: true,          // hub bottom only, never during gameplay
  bannerResults: true,      // reserved: shared game-over/results overlay (none exists yet — see ui Banner note)
  bannerBottom: true,       // modal/paywall bottoms, in-flow below controls, never covering gameplay
  interstitialBetweenGames: true, // returning to hub
  interstitialRetry: true,  // Retry/Restart/Play again/New game buttons (central Btn label hook in ui.tsx)
  interstitialNextLevel: true, // level-up in progress.awardXP, after celebration delay
  interstitialPowers: true, // Hint/Undo/Add/Peek/power buttons (central Btn label hook; shared cap blocks rewarded stacking)
  interstitialSwapGame: true, // hub -> a different game than the last one played
  interstitialEnterGame: true, // hub -> game (first entry, or re-entering the same game)
  rewardedHints: true,      // opt-in hints/undo/extra via rewarded ad
  rewardedHint: true,       // reserved: opt-in hint/undo rewards
  // Remote caps (numbers, editable on-air without a new build):
  interstitialMinIntervalMs: 120000,
  interstitialMaxPerDay: 12,
  interstitialMinGamesThisSession: 2,
  interstitialMinSessionMs: 60000,
} as const;
export type AdsConfig = { -readonly [K in keyof typeof ADS_CONFIG_DEFAULTS]: (typeof ADS_CONFIG_DEFAULTS)[K] };
export const getAdsCaps = () => ({ minIntervalMs: current.interstitialMinIntervalMs, maxPerDay: current.interstitialMaxPerDay, minGames: current.interstitialMinGamesThisSession, minSessionMs: current.interstitialMinSessionMs });
export type AdPlacement = Exclude<{[K in keyof AdsConfig]: AdsConfig[K] extends boolean ? K : never}[keyof AdsConfig], 'enabled'>;
let current: AdsConfig = { ...ADS_CONFIG_DEFAULTS };
const listeners = new Set<() => void>();
export const getAdsConfig = () => current;
export function subscribeAdsConfig(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function apply(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const next: AdsConfig = { ...ADS_CONFIG_DEFAULTS }; let changed = false;
  for (const k of Object.keys(ADS_CONFIG_DEFAULTS) as (keyof AdsConfig)[]) {
    const v = (raw as any)[k];
    if (typeof ADS_CONFIG_DEFAULTS[k] === 'boolean' && typeof v === 'boolean') (next as any)[k] = v;
    if (typeof ADS_CONFIG_DEFAULTS[k] === 'number' && typeof v === 'number' && isFinite(v) && v >= 0) (next as any)[k] = Math.floor(v);
    if (next[k] !== current[k]) changed = true;
  }
  current = next; if (changed) listeners.forEach(f => { try { f(); } catch {} });
}
let noAdsEntitlement = false;
export const setNoAdsEntitlement = (v: boolean) => { if (v !== noAdsEntitlement) { noAdsEntitlement = v; listeners.forEach(f => { try { f(); } catch {} }); } };
export const hasNoAdsEntitlement = () => noAdsEntitlement;
// Remove Ads owners: banner/interstitial off, rewarded prompts hidden.
export const adPlacementEnabled = (p: AdPlacement) => !noAdsEntitlement && current.enabled && current[p];
export const anyAdPlacementEnabled = () => !noAdsEntitlement && current.enabled && (Object.keys(current) as (keyof AdsConfig)[]).some(k => k !== 'enabled' && current[k] === true);
const URL = process.env.EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL || '';
const KEY = process.env.EXPO_PUBLIC_ARCADE_ADS_CONFIG_KEY || '';
let started = false;
export async function loadAdsConfig() {
  try { const c = await AsyncStorage.getItem('ac-ads-config'); if (c) apply(JSON.parse(c)); } catch {}
  if (!URL) return;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(URL, { headers: KEY ? { apikey: KEY, Authorization: `Bearer ${KEY}` } : {}, signal: ctrl.signal });
    clearTimeout(t); if (!r.ok) return;
    const j: any = await r.json(); const cfg = Array.isArray(j) ? j[0]?.config : j?.config ?? j;
    if (cfg) { apply(cfg); await AsyncStorage.setItem('ac-ads-config', JSON.stringify(current)); }
  } catch {}
}
export function startAdsConfigSync() { if (started) return; started = true; void loadAdsConfig(); setInterval(() => void loadAdsConfig(), 5 * 60 * 1000); }
