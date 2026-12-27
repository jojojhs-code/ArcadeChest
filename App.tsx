import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import AdBanner from './src/AdBanner';
import Paywall from './src/Paywall';
import { initPurchases, useNoAds } from './src/purchases';
import { initAds, noteGamePlayed, showInterstitialAdAsync, showRewardedAd } from './src/ads';
import { startAdsConfigSync } from './src/adsConfig';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';
import { C, FONT, FONT2, shadow } from './src/theme';
import { buzz, loadJSON, saveJSON, setSoundOn } from './src/ui';
import { peekLevel } from './src/progress';
import { Icon } from './src/icons';
import { ACHIEVEMENTS, DAILY_GOAL_XP, HubModal, THEMES, computeStats, metaStyles, useDaily, Stats } from './src/meta';
import { SnakeGame, Game2048, MemoryGame, TicTacToeGame, Connect4Game } from './src/games/arcade';
import { SudokuGame, MinesweeperGame, SolitaireGame, WordGame, HangmanGame } from './src/games/puzzle';
import { MatchingNumbersGame, WarshipGame, WoodBlocksGame, CheckersGame } from './src/games/board';
import { BoltSortGame, PetQueensGame, ArenaSnakeGame } from './src/games/newgames1';
import { ArrowEscapeGame, MazeRollerGame, HelixBounceGame } from './src/games/newgames2';

type GameDef = { id: string; name: string; tag: string; glyph: string; color: string; cat: string; Comp: React.ComponentType; art?: any };
const GAMES: GameDef[] = [
  { id: 'matching', name: 'Matching Numbers', tag: 'Pair equal or sum to 10', glyph: '7+3', color: '#00B8C4', cat: 'Numbers', Comp: MatchingNumbersGame, art: require('./assets/cards/matching.jpg') },
  { id: 'warship', name: 'Warship', tag: 'Sink the enemy fleet', glyph: '✦', color: '#2E8CFF', cat: '2 Player', Comp: WarshipGame, art: require('./assets/cards/warship.jpg') },
  { id: 'snake', name: 'Snake', tag: 'Eat, grow, don’t bite', glyph: '∿', color: '#22C55E', cat: 'Arcade', Comp: SnakeGame, art: require('./assets/cards/snake.jpg') },
  { id: '2048', name: '2048', tag: 'Merge tiles to 2048', glyph: '2048', color: '#F5A623', cat: 'Numbers', Comp: Game2048, art: require('./assets/cards/2048.jpg') },
  { id: 'sudoku', name: 'Sudoku', tag: 'Fill every row, box', glyph: '9×9', color: '#7C6CFF', cat: 'Brain', Comp: SudokuGame, art: require('./assets/cards/sudoku.jpg') },
  { id: 'mines', name: 'Minesweeper', tag: 'Flag every mine', glyph: '✹', color: '#E07B39', cat: 'Brain', Comp: MinesweeperGame, art: require('./assets/cards/mines.jpg') },
  { id: 'memory', name: 'Memory', tag: 'Find all the pairs', glyph: '◆◆', color: '#F062A8', cat: 'Brain', Comp: MemoryGame, art: require('./assets/cards/memory.jpg') },
  { id: 'tictac', name: 'Tic Tac Toe', tag: 'Beat the AI, 3 in a row', glyph: '✕○', color: '#00C2A8', cat: '2 Player', Comp: TicTacToeGame, art: require('./assets/cards/tictac.jpg') },
  { id: 'connect4', name: 'Connect 4', tag: 'Four discs in a line', glyph: '●●●●', color: '#FF5A45', cat: '2 Player', Comp: Connect4Game, art: require('./assets/cards/connect4.jpg') },
  { id: 'solitaire', name: 'Solitaire', tag: 'Classic Klondike cards', glyph: 'A♠', color: '#2FBF71', cat: 'Cards', Comp: SolitaireGame, art: require('./assets/cards/solitaire.jpg') },
  { id: 'word', name: 'Word Guess', tag: '5 letters, 6 tries', glyph: 'WORD', color: '#9B6BFF', cat: 'Words', Comp: WordGame, art: require('./assets/cards/word.jpg') },
  { id: 'blocks', name: 'Wood Blocks', tag: 'Fill lines, clear board', glyph: '▦', color: '#E8A33D', cat: 'Arcade', Comp: WoodBlocksGame, art: require('./assets/cards/blocks.jpg') },
  { id: 'hangman', name: 'Hangman', tag: 'Guess before 6 misses', glyph: 'A_B', color: '#5B9BFF', cat: 'Words', Comp: HangmanGame, art: require('./assets/cards/hangman.jpg') },
  { id: 'checkers', name: 'Checkers', tag: 'Jump and king your pieces', glyph: '◎', color: '#F05252', cat: '2 Player', Comp: CheckersGame, art: require('./assets/cards/checkers.jpg') },
  { id: 'boltsort', name: 'Bolt Sort', tag: 'Sort nuts by color', glyph: '', color: '#8E9AAF', cat: 'Brain', Comp: BoltSortGame, art: require('./assets/cards/boltsort.jpg') },
  { id: 'petqueens', name: 'Pet Queens', tag: 'A pet in every row & column', glyph: '', color: '#FF8FAB', cat: 'Brain', Comp: PetQueensGame, art: require('./assets/cards/petqueens.jpg') },
  { id: 'arenasnake', name: 'Arena Snake', tag: 'Grow, dodge rival snakes', glyph: '', color: '#00C853', cat: 'Arcade', Comp: ArenaSnakeGame, art: require('./assets/cards/arenasnake.jpg') },
  { id: 'arrowescape', name: 'Arrow Escape', tag: 'Slide every arrow out', glyph: '➤', color: '#FFB300', cat: 'Brain', Comp: ArrowEscapeGame, art: require('./assets/cards/arrowescape.jpg') },
  { id: 'mazeroller', name: 'Maze Roller', tag: 'Paint every path', glyph: '', color: '#26C6DA', cat: 'Brain', Comp: MazeRollerGame, art: require('./assets/cards/mazeroller.jpg') },
  { id: 'helixbounce', name: 'Helix Bounce', tag: 'Bounce down the tower', glyph: '', color: '#AB47BC', cat: 'Arcade', Comp: HelixBounceGame, art: require('./assets/cards/helixbounce.jpg') },
];
const HOW:Record<string,string>={matching:'Tap two numbers equal or adding to 10 — across, down or diagonally, even through cleared numbers. Undo, Hint and Add have counts.',warship:'Tap a square to fire. Hit every enemy ship before your shots run out.',snake:'Swipe to steer. Eat food to grow, avoid walls and yourself.', '2048':'Swipe to slide tiles. Equal tiles merge — reach 2048!',sudoku:'Fill 1–9 in every row, column and 3×3 box.',mines:'Reveal safe squares. Numbers count touching mines — flag the mines.',memory:'Flip two cards. Match all pairs in few moves.',tictac:'Get 3 in a row before the AI.',connect4:'Drop discs, connect 4 in any direction.',solitaire:'Build foundations Ace to King by suit.',word:'Guess the 5-letter word in 6 tries. Colors show closeness.',blocks:'Place pieces to fill full lines and clear them.',hangman:'Guess letters before 6 misses.',checkers:'Move diagonally, jump to capture, king your pieces.',boltsort:'Tap a bolt, then another to move top nuts. Sort each color onto one bolt.',petqueens:'Place one pet in every row, column and color region. Pets cannot touch, even diagonally.',arenasnake:'Steer with swipe or drag. Eat orbs to grow, avoid rival snakes and walls.',arrowescape:'Tap an arrow to slide it out. Blocked arrows cannot move — clear the board.',mazeroller:'Swipe to roll. You paint every cell you cross — paint the whole maze.',helixbounce:'Drag or tap sides to rotate the tower. Fall through gaps, avoid red.'};
const CATS = ['All', 'Brain', 'Numbers', '2 Player', 'Arcade', 'Words', 'Cards'];


function ChestMark({ size = 64 }: { size?: number }) {
  return <Image source={require('./assets/icon.png')} style={{ width: size, height: size, borderRadius: size*0.24, borderWidth:2, borderColor:'#F5C542' }} resizeMode="cover" />;
}

function GameCard({ g, onPress, index, level }: { g: GameDef; onPress: () => void; index: number; level?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  const s = useRef(new Animated.Value(1)).current;
  useEffect(() => { Animated.spring(a, { toValue: 1, delay: index * 35, useNativeDriver: true, speed: 18, bounciness: 8 }).start(); }, []);
  const { width } = useWindowDimensions(); const cardW = (Math.min(width,480) - 48) / 2;
  return (
    <Pressable onPress={() => { buzz(); onPress(); }}
      onPressIn={() => Animated.spring(s, { toValue: 0.95, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 10 }).start()}>
      <Animated.View style={[styles.card, { width: cardW, opacity: a, transform: [{ scale: s }, { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
        <LinearGradient colors={[g.color, '#0E7C86']} style={[styles.cardArt, g.art && {height:118}]}>
          {g.art ? <Image source={g.art} style={styles.cardImg} resizeMode="cover" /> : <Text style={styles.cardGlyph}>{g.glyph}</Text>}
          {g.art ? <LinearGradient colors={['transparent','rgba(4,32,40,0.55)']} style={styles.cardShade} /> : null}
          <View style={styles.playTag}><Text style={styles.playTagText}>PLAY</Text></View>{level&&level>1?<View style={styles.levelTag}><Text style={styles.playTagText}>LEVEL {level}</Text></View>:null}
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
  const [showHow,setShowHow]=useState(false); const [paywall,setPaywall]=useState(false); const [modal,setModal]=useState<null|'badges'|'shop'>(null); const [themeId,setThemeId]=useState('teal'); const [owned,setOwned]=useState<string[]>(['teal']); const [hintTokens,setHintTokens]=useState(0); const [stats,setStats]=useState<Stats|null>(null); const noAds=useNoAds(); const [sound,setSound]=useState(true);
  const [meta,setMeta]=useState<any>({streak:0,lastDay:'',lastPlayed:'',plays:0}); const daily=useDaily(GAMES.map(g=>g.id),()=>{}); const [levels,setLevels]=useState<Record<string,number>>({}); useEffect(()=>{ if(!openId) Promise.all(GAMES.map(async g=>[g.id,(await peekLevel(g.id)).level] as const)).then(p=>setLevels(Object.fromEntries(p))); },[openId]);
  useEffect(()=>{loadJSON('meta',meta).then((m:any)=>{const todayS=new Date().toDateString(); const y=new Date(Date.now()-864e5).toDateString(); let n={...m}; if(m.lastDay!==todayS){n.streak=m.lastDay===y?(m.streak||0)+1:1;n.lastDay=todayS;saveJSON('meta',n);} setMeta(n);}); loadJSON('theme','teal').then((v:any)=>setThemeId(v)); loadJSON('themes-owned',['teal']).then((v:any)=>setOwned(v)); loadJSON('hint-tokens',0).then((v:any)=>setHintTokens(v|0)); loadJSON('sound',true).then((v:any)=>{setSound(!!v);setSoundOn(!!v)});},[]);
  const { width: winW, height: winH } = useWindowDimensions();
  const compact = winH < 720;
  useEffect(()=>{ try{ const q=new URLSearchParams((globalThis as any).location?.search||''); const g=q.get('game'); if(g&&GAMES.some(x=>x.id===g)) setOpenId(g); if(q.get('paywall')) setPaywall(true); if(q.get('shop')) setModal('shop'); if(q.get('badges')){ computeStats(GAMES.map(g=>g.id),0,0,false).then(setStats); setModal('badges'); } }catch{} startAdsConfigSync(); void initPurchases().then(()=>initAds()); },[]);
  const lastGameRef = useRef<string | null>(null);
  // Count an entry when a game actually opens (covers deep links too).
  // Enter/swap interstitials in go() are judged on entries before this one,
  // so the first two entries of a session are always ad-free.
  useEffect(()=>{ if(openId){ noteGamePlayed(); lastGameRef.current=openId; activateKeepAwakeAsync('arcade-game').catch(()=>{}); return ()=>{ deactivateKeepAwake('arcade-game').catch(()=>{}); }; } },[openId]);
  const fade = useRef(new Animated.Value(1)).current;
  const open = GAMES.find((g) => g.id === openId);
  const today = GAMES[new Date().getDate() % GAMES.length];

  const go = (id: string | null) => { setShowHow(false);
    // Exactly one interstitial placement per transition, never both:
    // leaving to hub = betweenGames; entering a different game than the
    // last one played = swapGame; first entry / re-entering same = enterGame.
    // All still gated by remote switch, Remove Ads and the shared cap.
    if(!id && openId){ void showInterstitialAdAsync('interstitialBetweenGames'); }
    if(id){
      void showInterstitialAdAsync(lastGameRef.current && lastGameRef.current!==id ? 'interstitialSwapGame' : 'interstitialEnterGame');
      const n={...meta,lastPlayed:id,plays:(meta.plays||0)+1};setMeta(n);saveJSON('meta',n);
    }
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setOpenId(id);
      Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }).start();
    });
  };

  if (!fontsLoaded) return <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', gap:16 }]}><ChestMark size={150} /><Text style={{ color: C.gold, fontSize: 30, fontFamily:FONT2 }}>Arcade Chest</Text><Text style={{color:C.muted,fontFamily:FONT}}>OFFLINE GAMES</Text></View>;

  const totalLevels=Object.values(levels).reduce((a,b)=>a+Math.max(0,b-1),0);
  const buyTheme=(t:any)=>{ if(owned.includes(t.id)||totalLevels>=(t.unlockLevel||0)){ if(!owned.includes(t.id)){const o=[...owned,t.id];setOwned(o);saveJSON('themes-owned',o);} setThemeId(t.id);saveJSON('theme',t.id);} };
  const claimHints=async()=>{ if(!noAds){ const ok=await showRewardedAd('rewardedHints'); if(!ok) return; } const v=hintTokens+3; setHintTokens(v); saveJSON('hint-tokens',v); };
  const renderModals=()=>(<>
    <HubModal visible={modal==='badges'} onClose={()=>setModal(null)} title="Badges">
      {ACHIEVEMENTS.map(ac=>{ const got=stats?ac.test(stats):false; return <View key={ac.id} style={[metaStyles.row,{opacity:got?1:0.45}]}>{got?<Icon name="trophy" size={30} />:<Icon name="lock" size={30} />}<View style={{flex:1}}><Text style={metaStyles.rowName}>{ac.name}</Text><Text style={metaStyles.rowDesc}>{ac.desc}</Text></View>{got&&<Text style={{color:'#2FE6A8',fontFamily:FONT}}>✓</Text>}</View>; })}
      <AdBanner placement="bannerBottom" />
    </HubModal>
    <HubModal visible={modal==='shop'} onClose={()=>setModal(null)} title="Themes & Hints">
      <View style={metaStyles.row}><Icon name="hint" size={30} /><View style={{flex:1}}><Text style={metaStyles.rowName}>3 Hint Tokens</Text><Text style={metaStyles.rowDesc}>Use in Matching / Sudoku · you have {hintTokens}</Text></View><Pressable onPress={claimHints} style={metaStyles.rowBtn}><Text style={metaStyles.rowBtnText}>{noAds?'Free +3':'▶ Ad +3'}</Text></Pressable></View>
      {THEMES.map(t=><View key={t.id} style={metaStyles.row}><View style={{width:34,height:34,borderRadius:10,backgroundColor:t.colors[0],borderWidth:2,borderColor:t.colors[1]}} /><View style={{flex:1}}><Text style={metaStyles.rowName}>{t.name}</Text><Text style={metaStyles.rowDesc}>{themeId===t.id?'Active theme':owned.includes(t.id)?'Owned':`Reach ${t.unlockLevel} total levels (${totalLevels}/${t.unlockLevel})`}</Text></View><Pressable onPress={()=>buyTheme(t)} style={metaStyles.rowBtn}><Text style={metaStyles.rowBtnText}>{themeId===t.id?'✓':owned.includes(t.id)?'Use':totalLevels>=(t.unlockLevel||0)?'Unlock':`Lv ${t.unlockLevel}`}</Text></Pressable></View>)}
      <AdBanner placement="bannerBottom" />
    </HubModal>
  </>);
  const theme=THEMES.find(t=>t.id===themeId)||THEMES[0];
  return (<>
    <LinearGradient colors={[...theme.colors]} style={styles.root}>
      <StatusBar style="light" />
      <Animated.View style={{ flex: 1, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }}>
        {open ? (
          <View style={[styles.screen,{paddingTop:compact?40:52}]}>
            <View style={styles.gameHeader}>
              <Pressable onPress={() => go(null)} style={styles.backBtn}><Text style={styles.backText}>‹ Games</Text></Pressable>
              <View style={{ flex: 1, alignItems: 'center' }}>
                <View style={{flexDirection:'row',alignItems:'center',gap:8}}><ChestMark size={34} /><Text style={styles.gameTitle}>{open.name}</Text></View>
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
              <ChestMark size={72} />
              <View style={{ flex: 1 }}>
                <Text style={styles.logo}>{'Arcade '}<Text style={{ color: C.gold }}>Chest</Text></Text>
                <Text style={styles.subtitle}>Offline Games · No WiFi Mini Games</Text>
              </View>
              <View style={styles.countBadge}><Text style={styles.countText}>20{'\n'}games</Text></View>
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

            {daily&&<Pressable onPress={()=>go(daily.gameId)} style={styles.daily}><Text style={styles.dailyTitle}> Daily Challenge {daily.done?'✓ Done':`· ${Math.min(daily.xp,DAILY_GOAL_XP)}/${DAILY_GOAL_XP} XP`}</Text><Text style={styles.dailySub}>Earn {DAILY_GOAL_XP} XP in {GAMES.find(g=>g.id===daily.gameId)?.name} today ·  {daily.streak} day streak</Text></Pressable>}
            <View style={styles.hubBtns}><Pressable onPress={async()=>{setStats(await computeStats(GAMES.map(g=>g.id),meta.plays||0,meta.streak||0,noAds));setModal('badges');}} style={styles.hubBtn}><Text style={styles.hubBtnText}> Badges</Text></Pressable><Pressable onPress={()=>setModal('shop')} style={styles.hubBtn}><Text style={styles.hubBtnText}> Themes ·  {hintTokens}</Text></Pressable></View>
            <View style={styles.stats}><Text style={styles.stat}>⭐ {totalLevels} levels</Text><Text style={styles.stat}> {meta.streak} day streak</Text><Pressable onPress={()=>{const v=!sound;setSound(v);setSoundOn(v);saveJSON('sound',v);}}><Text style={styles.stat}>{sound?' Sound on':' Muted'}</Text></Pressable></View>
            {meta.lastPlayed?<Text style={styles.last}>Continue: {GAMES.find(g=>g.id===meta.lastPlayed)?.name} · {meta.plays} plays</Text>:null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {CATS.map((c) => (
                <Pressable key={c} onPress={() => { buzz(); setCat(c); }} style={[styles.chip, cat === c && styles.chipOn]}>
                  <Text style={[styles.chipText, cat === c && { color: C.ink }]}>{c}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.grid}>
              {GAMES.filter((g) => cat === 'All' || g.cat === cat).map((g, i) => (
                <GameCard key={g.id} g={g} index={i} level={levels[g.id]} onPress={() => go(g.id)} />
              ))}
            </View>
            <Pressable onPress={claimHints} style={styles.rewardBtn}><Text style={styles.rewardText}>{noAds?' Claim 3 free hints':'▶ Watch ad · +3 hints / undo'}</Text></Pressable>
            <Pressable onPress={()=>setPaywall(true)} style={styles.noAdsBtn}><Text style={styles.noAdsText}>{noAds?' Ads removed ✓':' Remove Ads'}</Text></Pressable>
            <AdBanner placement="bannerHub" />
            <Text style={styles.footer}>All 20 games work fully offline · No account needed</Text>
          </ScrollView>
        )}
      </Animated.View>
    </LinearGradient>
      <Paywall visible={paywall} onClose={()=>setPaywall(false)} />
      {renderModals()}
  </>);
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
  cardImg: { position:'absolute', top:0,left:0,right:0,bottom:0, width:'100%', height:'100%' }, cardShade:{position:'absolute',left:0,right:0,bottom:0,height:46},
  cardGlyph: { fontFamily: FONT2, color: '#FFF7E0', fontSize: 34, textShadowColor: 'rgba(0,0,0,0.4)', textShadowOffset: { width: 0, height: 3 }, textShadowRadius: 4 },
  levelTag: { position: 'absolute', top: 8, left: 8, backgroundColor: '#2FE6A8', borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8 }, playTag: { position: 'absolute', top: 8, right: 8, backgroundColor: C.gold, borderRadius: 8, paddingVertical: 2, paddingHorizontal: 8 },
  playTagText: { fontFamily: FONT, color: C.ink, fontSize: 10, letterSpacing: 1 },
  cardName: { fontFamily: FONT, color: C.cream, fontSize: 17, paddingHorizontal: 12, paddingTop: 10 },
  cardTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 2 },
  daily:{marginTop:12,backgroundColor:'rgba(0,0,0,0.3)',borderWidth:2,borderColor:'#2FE6A8',borderRadius:18,padding:14}, dailyTitle:{fontFamily:FONT,color:C.cream,fontSize:17}, dailySub:{fontFamily:FONT,color:C.muted,fontSize:13.5,marginTop:2}, hubBtns:{flexDirection:'row',gap:10,marginTop:12}, hubBtn:{flex:1,backgroundColor:'rgba(0,0,0,0.3)',borderWidth:1.5,borderColor:C.line,borderRadius:16,paddingVertical:12,alignItems:'center'}, hubBtnText:{fontFamily:FONT,color:C.gold2,fontSize:15}, stats:{flexDirection:'row',justifyContent:'space-between',marginTop:14,backgroundColor:'rgba(0,0,0,0.28)',borderWidth:1.5,borderColor:C.line,borderRadius:16,padding:12},
  stat:{fontFamily:FONT,color:C.gold2,fontSize:14}, last:{fontFamily:FONT,color:C.muted,textAlign:'center',marginTop:8,fontSize:13},
  how:{backgroundColor:C.panel,borderWidth:1.5,borderColor:C.gold,borderRadius:16,padding:14,width:'100%'},
  howText:{fontFamily:FONT,color:C.cream,fontSize:16,textAlign:'center',lineHeight:22},
  footer: { fontFamily: FONT, color: C.muted, textAlign: 'center', marginTop: 22, fontSize: 13 },
  gameHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 10 },
  backBtn: { width: 74, backgroundColor: 'rgba(0,0,0,0.3)', borderWidth: 1.5, borderColor: C.line, borderRadius: 14, paddingVertical: 9, alignItems: 'center' },
  backText: { fontFamily: FONT, color: C.gold2, fontSize: 15 },
  gameTitle: { fontFamily: FONT2, color: C.cream, fontSize: 25, lineHeight: 29 },
  gameTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5, textAlign: 'center' },
  gameBody: { paddingHorizontal: 12, paddingBottom: 16, flex: 1, justifyContent: 'flex-start', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 520, overflow: 'hidden', gap: 10 },
  rewardBtn:{marginTop:18,backgroundColor:C.gold,borderRadius:16,paddingVertical:13,alignItems:'center',borderWidth:2,borderColor:'#FFE9A8'},
  rewardText:{fontFamily:FONT,color:C.ink,fontSize:16}, noAdsBtn:{marginTop:12,backgroundColor:'rgba(0,0,0,0.3)',borderRadius:16,paddingVertical:13,alignItems:'center',borderWidth:2,borderColor:C.gold}, noAdsText:{fontFamily:FONT,color:C.gold2,fontSize:16},
});
