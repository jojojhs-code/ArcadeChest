import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import AdBanner from './src/AdBanner';
import { initAds, noteGamePlayed, showInterstitialAdAsync, showRewardedAd } from './src/ads';
import { startAdsConfigSync } from './src/adsConfig';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';
import { C, FONT, FONT2, shadow } from './src/theme';
import { buzz, loadJSON, saveJSON, setSoundOn } from './src/ui';
import { SnakeGame, Game2048, MemoryGame, TicTacToeGame, Connect4Game } from './src/games/arcade';
import { SudokuGame, MinesweeperGame, SolitaireGame, WordGame, HangmanGame } from './src/games/puzzle';
import { MatchingNumbersGame, WarshipGame, WoodBlocksGame, CheckersGame } from './src/games/board';

type GameDef = { id: string; name: string; tag: string; glyph: string; color: string; cat: string; Comp: React.ComponentType };
const GAMES: GameDef[] = [
  { id: 'matching', name: 'Matching Numbers', tag: 'Pair equal or sum to 10', glyph: '7+3', color: '#00B8C4', cat: 'Numbers', Comp: MatchingNumbersGame },
  { id: 'warship', name: 'Warship', tag: 'Sink the enemy fleet', glyph: '✦', color: '#2E8CFF', cat: '2 Player', Comp: WarshipGame },
  { id: 'snake', name: 'Snake', tag: 'Eat, grow, don’t bite', glyph: '∿', color: '#22C55E', cat: 'Arcade', Comp: SnakeGame },
  { id: '2048', name: '2048', tag: 'Merge tiles to 2048', glyph: '2048', color: '#F5A623', cat: 'Numbers', Comp: Game2048 },
  { id: 'sudoku', name: 'Sudoku', tag: 'Fill every row, box', glyph: '9×9', color: '#7C6CFF', cat: 'Brain', Comp: SudokuGame },
  { id: 'mines', name: 'Minesweeper', tag: 'Flag every mine', glyph: '✹', color: '#E07B39', cat: 'Brain', Comp: MinesweeperGame },
  { id: 'memory', name: 'Memory', tag: 'Find all the pairs', glyph: '◆◆', color: '#F062A8', cat: 'Brain', Comp: MemoryGame },
  { id: 'tictac', name: 'Tic Tac Toe', tag: 'Beat the AI, 3 in a row', glyph: '✕○', color: '#00C2A8', cat: '2 Player', Comp: TicTacToeGame },
  { id: 'connect4', name: 'Connect 4', tag: 'Four discs in a line', glyph: '●●●●', color: '#FF5A45', cat: '2 Player', Comp: Connect4Game },
  { id: 'solitaire', name: 'Solitaire', tag: 'Classic Klondike cards', glyph: 'A♠', color: '#2FBF71', cat: 'Cards', Comp: SolitaireGame },
  { id: 'word', name: 'Word Guess', tag: '5 letters, 6 tries', glyph: 'WORD', color: '#9B6BFF', cat: 'Words', Comp: WordGame },
  { id: 'blocks', name: 'Wood Blocks', tag: 'Fill lines, clear board', glyph: '▦', color: '#E8A33D', cat: 'Arcade', Comp: WoodBlocksGame },
  { id: 'hangman', name: 'Hangman', tag: 'Guess before 6 misses', glyph: 'A_B', color: '#5B9BFF', cat: 'Words', Comp: HangmanGame },
  { id: 'checkers', name: 'Checkers', tag: 'Jump and king your pieces', glyph: '◎', color: '#F05252', cat: '2 Player', Comp: CheckersGame },
];
const HOW:Record<string,string>={matching:'Tap two numbers equal or adding to 10 — across, down or diagonally, even through cleared numbers. Undo, Hint and Add have counts.',warship:'Tap a square to fire. Hit every enemy ship before your shots run out.',snake:'Swipe to steer. Eat food to grow, avoid walls and yourself.', '2048':'Swipe to slide tiles. Equal tiles merge — reach 2048!',sudoku:'Fill 1–9 in every row, column and 3×3 box.',mines:'Reveal safe squares. Numbers count touching mines — flag the mines.',memory:'Flip two cards. Match all pairs in few moves.',tictac:'Get 3 in a row before the AI.',connect4:'Drop discs, connect 4 in any direction.',solitaire:'Build foundations Ace to King by suit.',word:'Guess the 5-letter word in 6 tries. Colors show closeness.',blocks:'Place pieces to fill full lines and clear them.',hangman:'Guess letters before 6 misses.',checkers:'Move diagonally, jump to capture, king your pieces.'};
const CATS = ['All', 'Brain', 'Numbers', '2 Player', 'Arcade', 'Words', 'Cards'];


function ChestMark({ size = 54 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size * 0.82, alignItems: 'center' }}>
      <View style={{ width: size, height: size * 0.38, backgroundColor: C.gold, borderTopLeftRadius: size * 0.5, borderTopRightRadius: size * 0.5, borderWidth: 3, borderColor: '#8A5E08' }} />
      <View style={{ width: size, height: size * 0.44, backgroundColor: '#00B8C4', borderBottomLeftRadius: 10, borderBottomRightRadius: 10, borderWidth: 3, borderColor: '#8A5E08', alignItems: 'center' }}>
        <View style={{ width: size * 0.24, height: size * 0.3, backgroundColor: C.gold2, borderRadius: 5, marginTop: -4, borderWidth: 2, borderColor: '#8A5E08', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT, color: C.ink, fontSize: size * 0.2 }}>✦</Text>
        </View>
      </View>
    </View>
  );
}

function GameCard({ g, onPress, index }: { g: GameDef; onPress: () => void; index: number }) {
  const a = useRef(new Animated.Value(0)).current;
  const s = useRef(new Animated.Value(1)).current;
  useEffect(() => { Animated.spring(a, { toValue: 1, delay: index * 35, useNativeDriver: true, speed: 18, bounciness: 8 }).start(); }, []);
  const { width } = useWindowDimensions(); const cardW = (Math.min(width,480) - 48) / 2;
  return (
    <Pressable onPress={() => { buzz(); onPress(); }}
      onPressIn={() => Animated.spring(s, { toValue: 0.95, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 10 }).start()}>
      <Animated.View style={[styles.card, { width: cardW, opacity: a, transform: [{ scale: s }, { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
        <LinearGradient colors={[g.color, '#0E7C86']} style={styles.cardArt}>
          <Text style={styles.cardGlyph}>{g.glyph}</Text>
          <View style={styles.playTag}><Text style={styles.playTagText}>PLAY</Text></View>
        </LinearGradient>
        <Text style={styles.cardName}>{g.name}</Text>
        <Text style={styles.cardTag}>{g.tag}</Text>
      </Animated.View>
    </Pressable>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({ 'Fredoka-Bold': require('./assets/fonts/Fredoka-Bold.ttf'), 'Baloo2-ExtraBold': require('./assets/fonts/Baloo2-ExtraBold.ttf') });
  const [cat, setCat] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showHow,setShowHow]=useState(false); const [sound,setSound]=useState(true);
  const [meta,setMeta]=useState<any>({coins:50,streak:0,lastDay:'',lastPlayed:'',plays:0});
  useEffect(()=>{loadJSON('meta',meta).then((m:any)=>{const todayS=new Date().toDateString(); const y=new Date(Date.now()-864e5).toDateString(); let n={...m}; if(m.lastDay!==todayS){n.streak=m.lastDay===y?(m.streak||0)+1:1;n.coins=(m.coins||0)+25;n.lastDay=todayS;saveJSON('meta',n);} setMeta(n);}); loadJSON('sound',true).then((v:any)=>{setSound(!!v);setSoundOn(!!v)});},[]);
  const { width: winW, height: winH } = useWindowDimensions();
  const compact = winH < 720;
  useEffect(()=>{ try{ const q=new URLSearchParams((globalThis as any).location?.search||''); const g=q.get('game'); if(g&&GAMES.some(x=>x.id===g)) setOpenId(g); }catch{} startAdsConfigSync(); void initAds(); },[]);
  useEffect(()=>{ if(openId){ activateKeepAwakeAsync('arcade-game').catch(()=>{}); return ()=>{ deactivateKeepAwake('arcade-game').catch(()=>{}); }; } },[openId]);
  const fade = useRef(new Animated.Value(1)).current;
  const open = GAMES.find((g) => g.id === openId);
  const today = GAMES[new Date().getDate() % GAMES.length];

  const go = (id: string | null) => { setShowHow(false); if(!id && openId){ void showInterstitialAdAsync('interstitialBetweenGames'); } if(id){ noteGamePlayed();const n={...meta,lastPlayed:id,plays:(meta.plays||0)+1,coins:(meta.coins||0)+2};setMeta(n);saveJSON('meta',n);}
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setOpenId(id);
      Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }).start();
    });
  };

  if (!fontsLoaded) return <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}><Text style={{ color: C.gold, fontSize: 22 }}>Arcade Chest</Text></View>;

  return (
    <LinearGradient colors={['#17A2B0', C.bg, '#083E4A']} style={styles.root}>
      <StatusBar style="light" />
      <Animated.View style={{ flex: 1, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>
        {open ? (
          <View style={[styles.screen,{paddingTop:compact?40:52}]}>
            <View style={styles.gameHeader}>
              <Pressable onPress={() => go(null)} style={styles.backBtn}><Text style={styles.backText}>‹ Games</Text></Pressable>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <Text style={styles.gameTitle}>{open.name}</Text>
                <Text style={styles.gameTag}>{open.tag} · offline</Text>
              </View>
              <Pressable onPress={()=>setShowHow(!showHow)} style={styles.backBtn}><Text style={styles.backText}>? How</Text></Pressable>
            </View>
            <View style={styles.gameBody}>
              {showHow&&<View style={styles.how}><Text style={styles.howText}>{HOW[open.id]}</Text></View>}
              <open.Comp />
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.hub} showsVerticalScrollIndicator={false}>
            <View style={styles.hero}>
              <ChestMark />
              <View style={{ flex: 1 }}>
                <Text style={styles.logo}>{'Arcade '}<Text style={{ color: C.gold }}>Chest</Text></Text>
                <Text style={styles.subtitle}>Offline Games · No WiFi Mini Games</Text>
              </View>
              <View style={styles.countBadge}><Text style={styles.countText}>14{'\n'}games</Text></View>
            </View>

            <Pressable onPress={() => go(today.id)}>
              <LinearGradient colors={['#F5C542', '#D99A16']} style={styles.today}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.todayLabel}>TODAY’S PICK</Text>
                  <Text style={styles.todayName}>{today.name}</Text>
                  <Text style={styles.todayTag}>{today.tag}</Text>
                </View>
                <Text style={styles.todayGlyph}>{today.glyph}</Text>
              </LinearGradient>
            </Pressable>

            <View style={styles.stats}><Text style={styles.stat}>🪙 {meta.coins} coins</Text><Text style={styles.stat}>🔥 {meta.streak} day streak</Text><Pressable onPress={()=>{const v=!sound;setSound(v);setSoundOn(v);saveJSON('sound',v);}}><Text style={styles.stat}>{sound?'🔊 Sound on':'🔇 Muted'}</Text></Pressable></View>
            {meta.lastPlayed?<Text style={styles.last}>Continue: {GAMES.find(g=>g.id===meta.lastPlayed)?.name} · {meta.plays} plays · +25 coins daily</Text>:null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {CATS.map((c) => (
                <Pressable key={c} onPress={() => { buzz(); setCat(c); }} style={[styles.chip, cat === c && styles.chipOn]}>
                  <Text style={[styles.chipText, cat === c && { color: C.ink }]}>{c}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.grid}>
              {GAMES.filter((g) => cat === 'All' || g.cat === cat).map((g, i) => (
                <GameCard key={g.id} g={g} index={i} onPress={() => go(g.id)} />
              ))}
            </View>
            <Pressable onPress={async()=>{ const ok=await showRewardedAd('rewardedCoins'); if(ok){const n={...meta,coins:(meta.coins||0)+100};setMeta(n);saveJSON('meta',n);} }} style={styles.rewardBtn}><Text style={styles.rewardText}>▶ Watch ad · +100 coins</Text></Pressable>
            <AdBanner />
            <Text style={styles.footer}>All 14 games work fully offline · No account needed</Text>
          </ScrollView>
        )}
      </Animated.View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  screen: { flex: 1, paddingTop: 52 },
  hub: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 36, alignSelf: 'center', width: '100%', maxWidth: 480 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  logo: { fontFamily: FONT2, color: C.cream, fontSize: 34, lineHeight: 38 },
  subtitle: { fontFamily: FONT, color: C.muted, fontSize: 13 },
  countBadge: { backgroundColor: 'rgba(0,0,0,0.3)', borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 10 },
  countText: { fontFamily: FONT, color: C.gold2, fontSize: 13, textAlign: 'center', lineHeight: 16 },
  today: { borderRadius: 22, padding: 18, flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: '#FFE9A8', ...shadow },
  todayLabel: { fontFamily: FONT, color: '#7A5200', fontSize: 11, letterSpacing: 2 },
  todayName: { fontFamily: FONT2, color: C.ink, fontSize: 26, lineHeight: 30 },
  todayTag: { fontFamily: FONT, color: '#5E4305', fontSize: 14 },
  todayGlyph: { fontFamily: FONT2, color: 'rgba(8,50,58,0.55)', fontSize: 34 },
  chips: { gap: 8, paddingVertical: 16, paddingRight: 8 },
  chip: { backgroundColor: 'rgba(0,0,0,0.28)', borderWidth: 1.5, borderColor: C.line, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16 },
  chipOn: { backgroundColor: C.gold, borderColor: '#FFE9A8' },
  chipText: { fontFamily: FONT, color: C.cream, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { backgroundColor: C.panel, borderRadius: 20, borderWidth: 1.5, borderColor: C.line, overflow: 'hidden', ...shadow },
  cardArt: { height: 92, alignItems: 'center', justifyContent: 'center' },
  cardGlyph: { fontFamily: FONT2, color: '#FFF7E0', fontSize: 34, textShadowColor: 'rgba(0,0,0,0.4)', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 4 },
  playTag: { position: 'absolute', top: 8, right: 8, backgroundColor: C.gold, borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8 },
  playTagText: { fontFamily: FONT, color: C.ink, fontSize: 10, letterSpacing: 1 },
  cardName: { fontFamily: FONT, color: C.cream, fontSize: 17, paddingHorizontal: 12, paddingTop: 10 },
  cardTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 2 },
  stats:{flexDirection:'row',justifyContent:'space-between',marginTop:14,backgroundColor:'rgba(0,0,0,0.28)',borderWidth:1.5,borderColor:C.line,borderRadius:16,padding:12},
  stat:{fontFamily:FONT,color:C.gold2,fontSize:14}, last:{fontFamily:FONT,color:C.muted,textAlign:'center',marginTop:8,fontSize:13},
  how:{backgroundColor:C.panel,borderWidth:1.5,borderColor:C.gold,borderRadius:16,padding:14,width:'100%'},
  howText:{fontFamily:FONT,color:C.cream,fontSize:16,textAlign:'center',lineHeight:22},
  footer: { fontFamily: FONT, color: C.muted, textAlign: 'center', marginTop: 22, fontSize: 13 },
  gameHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 10 },
  backBtn: { width: 74, backgroundColor: 'rgba(0,0,0,0.3)', borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 9, alignItems: 'center' },
  backText: { fontFamily: FONT, color: C.gold2, fontSize: 15 },
  gameTitle: { fontFamily: FONT2, color: C.cream, fontSize: 25, lineHeight: 29 },
  gameTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5 },
  gameBody: { paddingHorizontal: 12, paddingBottom: 16, flex: 1, justifyContent: 'flex-start', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 520, overflow: 'hidden', gap: 10 },
  rewardBtn:{marginTop:18,backgroundColor:C.gold,borderRadius:16,paddingVertical:13,alignItems:'center',borderWidth:2,borderColor:'#FFE9A8'},
  rewardText:{fontFamily:FONT,color:C.ink,fontSize:16},
});
