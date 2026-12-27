// RevenueCat Remove Ads — real purchase/restore, NO fake grants.
// Setup needed (browser): RC project "Arcade Chest", iOS app com.vitaiq.arcadechest
// + Android same package; product remove_ads (non-consumable, price $4.99 (Jad))
// in App Store Connect + Play Console; entitlement "no_ads"; offering "default"
// with remove_ads package; public SDK keys in env
// EXPO_PUBLIC_REVENUECAT_IOS_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
// (Codemagic env / eas.json env). Until keys+products live, paywall shows
// "coming soon" and grants nothing. Entitlement disables banner/interstitial
// and hides rewarded prompts (rewarded coins button replaced by free claim note).
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setNoAdsEntitlement } from './adsConfig';

export const REMOVE_ADS_PRODUCT = 'remove_ads';
export const NO_ADS_ENTITLEMENT = 'no_ads';
const KEY = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
let Purchases: any = null;
try { Purchases = require('react-native-purchases').default; } catch {}

export const purchasesConfigured = () => !!(KEY && Purchases);

let noAds = false;
const listeners = new Set<(v: boolean) => void>();
function applyNoAds(v: boolean) {
  noAds = v; setNoAdsEntitlement(v);
  AsyncStorage.setItem('ac-no-ads', v ? '1' : '0').catch(() => {});
  listeners.forEach((f) => { try { f(v); } catch {} });
}
export const hasNoAds = () => noAds;
export function useNoAds() {
  const [v, setV] = useState(noAds);
  useEffect(() => { listeners.add(setV); return () => { listeners.delete(setV); }; }, []);
  return v;
}

let inited = false;
export async function initPurchases(): Promise<boolean> {
  // Cached entitlement first so ads stay off instantly for owners.
  try { if ((await AsyncStorage.getItem('ac-no-ads')) === '1') applyNoAds(true); } catch {}
  if (!purchasesConfigured()) return false;
  if (inited) return true;
  try {
    await Purchases.configure({ apiKey: KEY });
    inited = true;
    const info = await Purchases.getCustomerInfo();
    applyNoAds(!!info?.entitlements?.active?.[NO_ADS_ENTITLEMENT]);
    Purchases.addCustomerInfoUpdateListener?.((i: any) => applyNoAds(!!i?.entitlements?.active?.[NO_ADS_ENTITLEMENT]));
    return true;
  } catch { return false; }
}

export async function getRemoveAdsPrice(): Promise<string | null> {
  if (!(await initPurchases())) return null;
  try {
    const offerings = await Purchases.getOfferings();
    const pkg = (offerings?.current?.availablePackages || []).find((x: any) => x.product?.identifier === REMOVE_ADS_PRODUCT);
    return pkg?.product?.priceString || null;
  } catch { return null; }
}

export async function buyRemoveAds(): Promise<{ ok: boolean; reason?: string }> {
  if (!(await initPurchases())) return { ok: false, reason: 'not_configured' };
  try {
    const offerings = await Purchases.getOfferings();
    const pkg = (offerings?.current?.availablePackages || []).find((x: any) => x.product?.identifier === REMOVE_ADS_PRODUCT);
    if (!pkg) return { ok: false, reason: 'product_unavailable' };
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    const active = !!customerInfo?.entitlements?.active?.[NO_ADS_ENTITLEMENT];
    if (!active) return { ok: false, reason: 'entitlement_missing' };
    applyNoAds(true);
    return { ok: true };
  } catch (e: any) { return { ok: false, reason: e?.userCancelled ? 'cancelled' : 'failed' }; }
}

export async function restorePurchases(): Promise<{ ok: boolean; noAds: boolean; reason?: string }> {
  if (!(await initPurchases())) return { ok: false, noAds, reason: 'not_configured' };
  try {
    const info = await Purchases.restorePurchases();
    const active = !!info?.entitlements?.active?.[NO_ADS_ENTITLEMENT];
    applyNoAds(active);
    return { ok: true, noAds: active };
  } catch { return { ok: false, noAds, reason: 'failed' }; }
}
