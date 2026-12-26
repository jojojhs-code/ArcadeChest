// Web/no-native fallback: ads never block gameplay or QC screenshots.
export type AdKind = 'banner'|'interstitial'|'rewarded';
export const REAL_UNITS = { ios: { banner: null, interstitial: null, rewarded: null }, android: { banner: null, interstitial: null, rewarded: null } };
export const adUnitId = (_k: AdKind): string | null => null;
export const adsAvailable = () => false;
export const getAdsModule = (): any => null;
export const isAdsReady = () => false;
export function onAdsReady(_fn: () => void) { return () => {}; }
export async function initAds() {}
export const noteGamePlayed = () => {};
export async function showInterstitialAdAsync(_p: any): Promise<boolean> { return false; }
export async function showRewardedAd(_p: any): Promise<boolean> { return false; }
