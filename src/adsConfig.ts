import AsyncStorage from '@react-native-async-storage/async-storage';
// Remote switches: defaults ship in build; optional JSON override fetched from
// EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL (e.g. a Supabase REST row in a SEPARATE
// arcade_ad_config table — never Maya's ad_config row). Offline => cache/defaults.
export const ADS_CONFIG_DEFAULTS = {
  enabled: true,
  bannerHub: true,          // hub bottom only, never during gameplay
  interstitialBetweenGames: true, // returning to hub / starting next game
  rewardedCoins: true,      // opt-in +100 coins on hub
  rewardedHint: true,       // reserved: opt-in hint/undo rewards
} as const;
export type AdsConfig = { -readonly [K in keyof typeof ADS_CONFIG_DEFAULTS]: boolean };
export type AdPlacement = Exclude<keyof AdsConfig, 'enabled'>;
let current: AdsConfig = { ...ADS_CONFIG_DEFAULTS };
const listeners = new Set<() => void>();
export const getAdsConfig = () => current;
export function subscribeAdsConfig(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function apply(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const next: AdsConfig = { ...ADS_CONFIG_DEFAULTS }; let changed = false;
  for (const k of Object.keys(ADS_CONFIG_DEFAULTS) as (keyof AdsConfig)[]) {
    const v = (raw as any)[k]; if (typeof v === 'boolean') next[k] = v;
    if (next[k] !== current[k]) changed = true;
  }
  current = next; if (changed) listeners.forEach(f => { try { f(); } catch {} });
}
export const adPlacementEnabled = (p: AdPlacement) => current.enabled && current[p];
export const anyAdPlacementEnabled = () => current.enabled && (Object.keys(current) as (keyof AdsConfig)[]).some(k => k !== 'enabled' && current[k]);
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
