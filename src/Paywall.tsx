import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, FONT, FONT2, shadow } from './theme';
import { Icon } from './icons';
import { buyRemoveAds, getRemoveAdsPrice, purchasesConfigured, restorePurchases, useNoAds } from './purchases';
import AdBanner from './AdBanner';

export default function Paywall({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const noAds = useNoAds();
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { if (visible) { setMsg(''); getRemoveAdsPrice().then(setPrice); } }, [visible]);
  const buy = async () => {
    setBusy(true); setMsg('');
    const r = await buyRemoveAds(); setBusy(false);
    if (r.ok) setMsg('Ads removed. Thank you! ');
    else if (r.reason === 'cancelled') setMsg('');
    else if (r.reason === 'not_configured' || r.reason === 'product_unavailable') setMsg('Remove Ads is coming soon — not available yet.');
    else setMsg('Purchase did not complete. Try again.');
  };
  const restore = async () => {
    setBusy(true); setMsg('');
    const r = await restorePurchases(); setBusy(false);
    setMsg(r.noAds ? 'Purchase restored — ads are off.' : r.reason === 'not_configured' ? 'Restore is coming soon — not available yet.' : 'No previous purchase found on this account.');
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <LinearGradient colors={['#FFF6E3', '#DFF4FB']} style={styles.sheet}>
          <View style={{alignItems:'center'}}><Icon name="crown" size={54} /></View>
          <Text style={styles.title}>Remove Ads</Text>
          <Text style={styles.sub}>One payment, forever. No banners, no interruptions between games — just play.</Text>
          {['No banner ads', 'No ads between games', 'All 19 games, fully offline'].map((t) => <View key={t} style={{flexDirection:'row',alignItems:'center',gap:8,marginVertical:2}}><Icon name="check" size={18} color="#2FE6A8" /><Text style={styles.point}>{t}</Text></View>)}
          {noAds ? <View style={{flexDirection:'row',alignItems:'center',gap:8,marginTop:18}}><Icon name="check" size={20} color="#2FE6A8" /><Text style={[styles.owned,{marginTop:0}]}>Ads are already removed on this device</Text></View> : (
            <Pressable disabled={busy} onPress={buy} style={[styles.buy, busy && { opacity: 0.6 }]}>
              {busy ? <ActivityIndicator color={C.ink} /> : <Text style={styles.buyText}>{price ? `Remove Ads · ${price}` : purchasesConfigured() ? 'Remove Ads' : 'Remove Ads · coming soon'}</Text>}
            </Pressable>
          )}
          {!!msg && <Text style={styles.msg}>{msg}</Text>}
          <Pressable disabled={busy} onPress={restore} style={styles.link}><Text style={styles.linkText}>Restore purchase</Text></Pressable>
          <Pressable onPress={onClose} style={styles.link}><Text style={styles.linkText}>Not now</Text></Pressable>
          {/* In-flow at the very bottom, clear of every button; hidden for
              Remove Ads owners and by the bannerBottom remote switch. */}
          <View style={{ alignSelf: 'stretch' }}><AdBanner placement="bannerBottom" /></View>
        </LinearGradient>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 26, paddingBottom: 36, alignItems: 'center', borderWidth: 2, borderColor: C.line },
  title: { fontFamily: FONT2, color: C.cream, fontSize: 32, marginTop: 6 },
  sub: { fontFamily: FONT, color: C.muted, fontSize: 15, textAlign: 'center', marginVertical: 10, lineHeight: 21 },
  point: { fontFamily: FONT, color: C.cream, fontSize: 16, marginVertical: 2 },
  owned: { fontFamily: FONT, color: '#2FE6A8', fontSize: 17, marginTop: 18 },
  buy: { backgroundColor: C.gold, borderRadius: 18, paddingVertical: 15, paddingHorizontal: 34, marginTop: 20, borderWidth: 2, borderColor: '#FFE9A8', minWidth: 260, alignItems: 'center', ...shadow },
  buyText: { fontFamily: FONT, color: C.ink, fontSize: 18 },
  msg: { fontFamily: FONT, color: C.cream, fontSize: 14, textAlign: 'center', marginTop: 14 },
  link: { paddingVertical: 9 },
  linkText: { fontFamily: FONT, color: C.muted, fontSize: 15, textDecorationLine: 'underline' },
});
