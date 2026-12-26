import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C, FONT } from './theme';
import { adUnitId, getAdsModule, initAds, isAdsReady, onAdsReady } from './ads';
import { adPlacementEnabled, subscribeAdsConfig } from './adsConfig';
// Hub-only banner. Placeholder shows placement in dev/web/QC until real units exist.
export default function AdBanner() {
  const [, force] = useState(0); const [ready, setReady] = useState(isAdsReady());
  useEffect(() => { const u1 = subscribeAdsConfig(() => force(x => x + 1)); const u2 = onAdsReady(() => setReady(true)); void initAds(); return () => { u1(); u2(); }; }, []);
  if (!adPlacementEnabled('bannerHub')) return null;
  const mod = getAdsModule(); const unitId = adUnitId('banner');
  if (mod?.BannerAd && unitId && ready) {
    const { BannerAd, BannerAdSize } = mod;
    return <View style={styles.wrap}><BannerAd unitId={unitId} size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER} requestOptions={{ requestNonPersonalizedAdsOnly: true }} /></View>;
  }
  return <View style={[styles.wrap, styles.placeholder]}><Text style={styles.text}>AD · banner (hub only)</Text></View>;
}
const styles = StyleSheet.create({
  wrap: { alignItems: 'center', marginTop: 18, minHeight: 52, justifyContent: 'center' },
  placeholder: { borderWidth: 1.5, borderColor: C.line, borderStyle: 'dashed', borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.18)', alignSelf: 'stretch' },
  text: { fontFamily: FONT, color: C.muted, fontSize: 13, letterSpacing: 1 },
});
