import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { C, FONT } from './theme';
import { adUnitId, getAdsModule, initAds, isAdsReady, onAdsReady } from './ads';
import { AdPlacement, adPlacementEnabled, subscribeAdsConfig } from './adsConfig';
export type BannerPlacement = Extract<AdPlacement, 'bannerHub' | 'bannerResults' | 'bannerBottom'>;
/**
 * In-flow banner: it takes layout space below content/controls and never
 * overlays gameplay. Placements: bannerHub (hub bottom), bannerBottom
 * (modal/paywall bottoms). bannerResults is reserved for a shared
 * game-over/results overlay — none exists yet, and ui.tsx `Banner` is a
 * transient in-game message banner, so no ad is attached to it.
 * Hidden entirely for Remove Ads owners / when its remote switch is off,
 * and collapses on no-fill so it never leaves a blank gap.
 */
export default function AdBanner({ placement = 'bannerHub' }: { placement?: BannerPlacement }) {
  const [, force] = useState(0); const [ready, setReady] = useState(isAdsReady()); const [failed, setFailed] = useState(false);
  useEffect(() => {
    const u1 = subscribeAdsConfig(() => { force(x => x + 1); void initAds(); });
    const u2 = onAdsReady(() => setReady(true));
    void initAds(); return () => { u1(); u2(); };
  }, []);
  if (!adPlacementEnabled(placement) || failed) return null;
  const mod = getAdsModule(); const unitId = adUnitId('banner');
  if (mod?.BannerAd && unitId && ready) {
    const { BannerAd, BannerAdSize } = mod;
    return (
      <View style={styles.wrap}>
        <BannerAd unitId={unitId} size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
          requestOptions={{ requestNonPersonalizedAdsOnly: true }}
          onAdFailedToLoad={() => setFailed(true)} />
      </View>
    );
  }
  // Placeholder only in native dev builds; web/QA collapses like native
  // no-fill so screenshots match the player layout (real banner on native).
  if (Platform.OS === 'web' || !__DEV__) return null;
  return <View style={[styles.wrap, styles.placeholder]}><Text style={styles.text}>AD · banner ({placement})</Text></View>;
}
const styles = StyleSheet.create({
  wrap: { alignItems: 'center', marginTop: 18, minHeight: 52, justifyContent: 'center', alignSelf: 'stretch' },
  placeholder: { borderWidth: 1.5, borderColor: C.line, borderStyle: 'dashed', borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.18)' },
  text: { fontFamily: FONT, color: C.muted, fontSize: 13, letterSpacing: 1 },
});
