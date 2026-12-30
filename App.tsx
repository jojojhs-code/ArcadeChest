import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import AdBanner from './src/AdBanner';
import Paywall from './src/Paywall';
import { initPurchases, useNoAds } from './src/purchases';
import { initAds, noteGamePlayed, showInterstitialAdAsync, showRewardedAd } from './src/ads';
import { startAdsConfigSync } from './src/adsConfig';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';
import { C, FONT, FONT2, GRAD, WORLD, gloss, shadow } from './src/theme';
import { buzz, loadJSON, saveJSON, setSoundOn } from './src/ui';
import { peekLevel, setXpBoost, xpBoostGame } from './src/progress';
import { DynamicBackdrop, IdleBob, JuiceOverlay, mascotReact, onJuice, rewardReveal, setTension } from './src/juice';
import { setMusicEnabled, setMusicMood } from './src/music';
import { Icon } from './src/icons';
import { Atmosphere, BoardTexture, FxOverlay, GlassShine, ShineSweep, Vignette, burst, celebrate, onFx } from './src/fx';
import { ACHIEVEMENTS, DAILY_GOAL_XP, HubModal, THEMES, computeStats, metaStyles, useDaily, Stats } from './src/meta';
import { SnakeGame, Game2048, MemoryGame, TicTacToeGame, Connect4Game } from './src/games/arcade';
import { SudokuGame, MinesweeperGame, SolitaireGame, WordGame, HangmanGame } from './src/games/puzzle';
import { MatchingNumbersGame, WarshipGame, WoodBlocksGame, CheckersGame } from './src/games/board';
import { BoltSortGame, PetQueensGame } from './src/games/newgames1';
import { ArrowEscapeGame, MazeRollerGame, HelixBounceGame } from './src/games/newgames2';

type GameDef = { id: string; name: string; tag: string; color: string; cat: string; Comp: React.ComponentType; art?: any };
const GAMES: GameDef[] = [
  { id: 'matching', name: 'Matching Numbers', tag: 'Pair equal or sum to 10', color: '#00B8C4', cat: 'Numbers', Comp: MatchingNumbersGame, art: require('./assets/cards/matching.jpg') },
  { id: 'warship', name: 'Warship', tag: 'Sink the enemy fleet', color: '#2E8CFF', cat: '2 Player', Comp: WarshipGame, art: require('./assets/cards/warship.jpg') },
  { id: 'snake', name: 'Snake', tag: 'Eat, grow, don’t bite', color: '#22C55E', cat: 'Arcade', Comp: SnakeGame, art: require('./assets/cards/snake.jpg') },
  { id: '2048', name: '2048', tag: 'Merge tiles to 2048', color: '#F5A623', cat: 'Numbers', Comp: Game2048, art: require('./assets/cards/2048.jpg') },
  { id: 'sudoku', name: 'Sudoku', tag: 'Fill every row, box', color: '#7C6CFF', cat: 'Brain', Comp: SudokuGame, art: require('./assets/cards/sudoku.jpg') },
  { id: 'mines', name: 'Minesweeper', tag: 'Flag every mine', color: '#E07B39', cat: 'Brain', Comp: MinesweeperGame, art: require('./assets/cards/mines.jpg') },
  { id: 'memory', name: 'Memory', tag: 'Find all the pairs', color: '#F062A8', cat: 'Brain', Comp: MemoryGame, art: require('./assets/cards/memory.jpg') },
  { id: 'tictac', name: 'Tic Tac Toe', tag: 'Beat the AI, 3 in a row', color: '#00C2A8', cat: '2 Player', Comp: TicTacToeGame, art: require('./assets/cards/tictac.jpg') },
  { id: 'connect4', name: 'Connect 4', tag: 'Four discs in a line', color: '#FF5A45', cat: '2 Player', Comp: Connect4Game, art: require('./assets/cards/connect4.jpg') },
  { id: 'solitaire', name: 'Solitaire', tag: 'Classic Klondike cards', color: '#2FBF71', cat: 'Cards', Comp: SolitaireGame, art: require('./assets/cards/solitaire.jpg') },
  { id: 'word', name: 'Word Guess', tag: '5 letters, 6 tries', color: '#9B6BFF', cat: 'Words', Comp: WordGame, art: require('./assets/cards/word.jpg') },
  { id: 'blocks', name: 'Wood Blocks', tag: 'Fill lines, clear board', color: '#E8A33D', cat: 'Arcade', Comp: WoodBlocksGame, art: require('./assets/cards/blocks.jpg') },
  { id: 'hangman', name: 'Hangman', tag: 'Guess before 6 misses', color: '#5B9BFF', cat: 'Words', Comp: HangmanGame, art: require('./assets/cards/hangman.jpg') },
  { id: 'checkers', name: 'Checkers', tag: 'Jump and king your pieces', color: '#F05252', cat: '2 Player', Comp: CheckersGame, art: require('./assets/cards/checkers.jpg') },
  { id: 'boltsort', name: 'Bolt Sort', tag: 'Sort nuts by color', color: '#8E9AAF', cat: 'Brain', Comp: BoltSortGame, art: require('./assets/cards/boltsort.jpg') },
  { id: 'petqueens', name: 'Pet Queens', tag: 'A pet in every row & column', color: '#FF8FAB', cat: 'Brain', Comp: PetQueensGame, art: require('./assets/cards/petqueens.jpg') },
  { id: 'arrowescape', name: 'Arrow Escape', tag: 'Slide every arrow out', color: '#FFB300', cat: 'Brain', Comp: ArrowEscapeGame, art: require('./assets/cards/arrowescape.jpg') },
  { id: 'mazeroller', name: 'Maze Roller', tag: 'Paint every path', color: '#26C6DA', cat: 'Brain', Comp: MazeRollerGame, art: require('./assets/cards/mazeroller.jpg') },
  { id: 'helixbounce', name: 'Helix Bounce', tag: 'Bounce down the tower', color: '#AB47BC', cat: 'Arcade', Comp: HelixBounceGame, art: require('./assets/cards/helixbounce.jpg') },
];
const SCENERY:Record<string,{top:any;bottom:any;bg:any}>={
  'matching':{top:require('./assets/scenery/matching-title.jpg'),bottom:require('./assets/scenery/matching-bottom.jpg'),bg:require('./assets/scenery/matching-bg.jpg')},
  'warship':{top:require('./assets/scenery/warship-title.jpg'),bottom:require('./assets/scenery/warship-bottom.jpg'),bg:require('./assets/scenery/warship-bg.jpg')},
  'snake':{top:require('./assets/scenery/snake-title.jpg'),bottom:require('./assets/scenery/snake-bottom.jpg'),bg:require('./assets/scenery/snake-bg.jpg')},
  '2048':{top:require('./assets/scenery/2048-title.jpg'),bottom:require('./assets/scenery/2048-bottom.jpg'),bg:require('./assets/scenery/2048-bg.jpg')},
  'sudoku':{top:require('./assets/scenery/sudoku-title.jpg'),bottom:require('./assets/scenery/sudoku-bottom.jpg'),bg:require('./assets/scenery/sudoku-bg.jpg')},
  'mines':{top:require('./assets/scenery/mines-title.jpg'),bottom:require('./assets/scenery/mines-bottom.jpg'),bg:require('./assets/scenery/mines-bg.jpg')},
  'memory':{top:require('./assets/scenery/memory-title.jpg'),bottom:require('./assets/scenery/memory-bottom.jpg'),bg:require('./assets/scenery/memory-bg.jpg')},
  'tictac':{top:require('./assets/scenery/tictac-title.jpg'),bottom:require('./assets/scenery/tictac-bottom.jpg'),bg:require('./assets/scenery/tictac-bg.jpg')},
  'connect4':{top:require('./assets/scenery/connect4-title.jpg'),bottom:require('./assets/scenery/connect4-bottom.jpg'),bg:require('./assets/scenery/connect4-bg.jpg')},
  'solitaire':{top:require('./assets/scenery/solitaire-title.jpg'),bottom:require('./assets/scenery/solitaire-bottom.jpg'),bg:require('./assets/scenery/solitaire-bg.jpg')},
  'word':{top:require('./assets/scenery/word-title.jpg'),bottom:require('./assets/scenery/word-bottom.jpg'),bg:require('./assets/scenery/word-bg.jpg')},
  'blocks':{top:require('./assets/scenery/blocks-title.jpg'),bottom:require('./assets/scenery/blocks-bottom.jpg'),bg:require('./assets/scenery/blocks-bg.jpg')},
  'hangman':{top:require('./assets/scenery/hangman-title.jpg'),bottom:require('./assets/scenery/hangman-bottom.jpg'),bg:require('./assets/scenery/hangman-bg.jpg')},
  'checkers':{top:require('./assets/scenery/checkers-title.jpg'),bottom:require('./assets/scenery/checkers-bottom.jpg'),bg:require('./assets/scenery/checkers-bg.jpg')},
  'boltsort':{top:require('./assets/scenery/boltsort-title.jpg'),bottom:require('./assets/scenery/boltsort-bottom.jpg'),bg:require('./assets/scenery/boltsort-bg.jpg')},
  'petqueens':{top:require('./assets/scenery/petqueens-title.jpg'),bottom:require('./assets/scenery/petqueens-bottom.jpg'),bg:require('./assets/scenery/petqueens-bg.jpg')},
  'arrowescape':{top:require('./assets/scenery/arrowescape-title.jpg'),bottom:require('./assets/scenery/arrowescape-bottom.jpg'),bg:require('./assets/scenery/arrowescape-bg.jpg')},
  'mazeroller':{top:require('./assets/scenery/mazeroller-title.jpg'),bottom:require('./assets/scenery/mazeroller-bottom.jpg'),bg:require('./assets/scenery/mazeroller-bg.jpg')},
  'helixbounce':{top:require('./assets/scenery/helixbounce-title.jpg'),bottom:require('./assets/scenery/helixbounce-bottom.jpg'),bg:require('./assets/scenery/helixbounce-bg.jpg')},
};
const BAR_HEADER=new Set(['solitaire','hangman','checkers','boltsort','arrowescape','mazeroller','helixbounce']);
const BAR_PILL_LEFT:Record<string,string>={solitaire:'52%',hangman:'47%',checkers:'40%',boltsort:'43%',arrowescape:'44%',mazeroller:'49%',helixbounce:'47%'};
const HOW:Record<string,string>={matching:'Tap two numbers equal or adding to 10 — across, down or diagonally, even through cleared numbers. Undo, Hint and Add have counts.',warship:'Tap a square to fire. Hit every enemy ship before your shots run out.',snake:'Swipe to steer. Eat food to grow, avoid walls and yourself.', '2048':'Swipe to slide tiles. Equal tiles merge — reach 2048!',sudoku:'Fill 1-9 in every row, column and 3×3 box.',mines:'Reveal safe squares. Numbers count touching mines — flag the mines.',memory:'Flip two cards. Match all pairs in few moves.',tictac:'Get 3 in a row before the AI.',connect4:'Drop discs, connect 4 in any direction.',solitaire:'Build foundations Ace to King by suit.',word:'Guess the 5-letter word in 6 tries. Colors show closeness.',blocks:'Place pieces to fill full lines and clear them.',hangman:'Guess letters before 6 misses.',checkers:'Move diagonally, jump to capture, king your pieces.',boltsort:'Tap a bolt, then another to move top nuts. Sort each color onto one bolt.',petqueens:'Place one pet in every row, column and color region. Pets cannot touch, even diagonally.',arrowescape:'Tap an arrow to slide it out. Blocked arrows cannot move — clear the board.',mazeroller:'Swipe to roll. You paint every cell you cross — paint the whole maze.',helixbounce:'Drag or tap sides to rotate the tower. Fall through gaps, avoid red.'};
const CATS = ['All', 'Brain', 'Numbers', '2 Player', 'Arcade', 'Words', 'Cards'];


function ChestMark({ size = 64 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: 2, borderColor: '#FFE9A8', borderBottomWidth: Math.max(3, size * 0.06), borderBottomColor: '#9A6A06', overflow: 'hidden', backgroundColor: '#0A4A57', ...shadow }}>
      <Image source={require('./assets/icon.png')} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      <View pointerEvents="none" style={gloss} />
    </View>
  );
}

export type CardRect = { x: number; y: number; w: number; h: number };
// Card entrance stagger plays once per app session. Without this every
// return from a game and every category filter remounted the cards at
// opacity 0 and replayed the stagger — a visible hub flash/jump.
let hubEntranceDone = false;
const GameCard = React.memo(function GameCard({ g, onPress, index, level }: { g: GameDef; onPress: (g: GameDef, rect?: CardRect) => void; index: number; level?: number }) {
  const animateIn = useRef(!hubEntranceDone).current;
  const a = useRef(new Animated.Value(animateIn ? 0 : 1)).current;
  const s = useRef(new Animated.Value(1)).current;
  const cardRef = useRef<View>(null);
  useEffect(() => {
    hubEntranceDone = true;
    if (!animateIn) return;
    const anim = Animated.spring(a, { toValue: 1, delay: index * 35, useNativeDriver: true, speed: 18, bounciness: 8 });
    anim.start();
    return () => anim.stop();
  }, []);
  const { width } = useWindowDimensions(); const cardW = (Math.min(width,480) - 48) / 2;
  const handlePress = () => {
    buzz();
    const el: any = cardRef.current;
    if (!el?.measureInWindow) { onPress(g); return; }
    // Measure the untransformed outer view (below), so the rect is the true
    // layout rect — not shrunk/offset by the press-scale + entrance
    // transforms on the inner card, which made the zoom clone start inset.
    let fired = false;
    const fallback = setTimeout(() => { if (!fired) { fired = true; onPress(g); } }, 150);
    el.measureInWindow((x: number, y: number, w: number, h: number) => {
      if (fired) return;
      fired = true; clearTimeout(fallback);
      if ([x, y, w, h].every(Number.isFinite) && w > 10 && h > 10) onPress(g, { x, y, w, h });
      else onPress(g);
    });
  };
  return (
    <Pressable onPress={handlePress}
      onPressIn={() => Animated.spring(s, { toValue: 0.96, useNativeDriver: true, speed: 40, bounciness: 6 }).start()}
      onPressOut={() => Animated.spring(s, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 10 }).start()}>
      <View ref={cardRef} style={{ width: cardW }}>
      <Animated.View style={[styles.card, { width: cardW, opacity: a, transform: [{ scale: s }, { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>
        <LinearGradient pointerEvents="none" colors={GRAD.panel} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={styles.fill} />
        <LinearGradient colors={[g.color, '#FFF3D6']} style={[styles.cardArt, g.art && {height:118}]}>
          {g.art ? <Image source={g.art} style={styles.cardImg} resizeMode="cover" fadeDuration={0} /> : null}
          {g.art ? <LinearGradient colors={['transparent','rgba(255,255,255,0)']} style={styles.cardShade} /> : null}
          <View pointerEvents="none" style={gloss} />
          <GlassShine radius={0} />
          <ShineSweep delay={index * 260} period={5200} />
          <View style={styles.playTag}><Text style={styles.playTagText}>PLAY</Text></View>{level&&level>1?<View style={styles.levelTag}><Text style={styles.playTagText}>LEVEL {level}</Text></View>:null}
        </LinearGradient>
        <Text style={styles.cardName}>{g.name}</Text>
        <Text style={styles.cardTag}>{g.tag}</Text>
      </Animated.View>
      </View>
    </Pressable>
  );
});

export default function App() {
  const [fontsLoaded] = useFonts({ 'Fredoka-Bold': require('./assets/fonts/Fredoka-Bold.ttf'), 'Baloo2-ExtraBold': require('./assets/fonts/Baloo2-ExtraBold.ttf') });
  const [cat, setCat] = useState('All');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showHow,setShowHow]=useState(false); const [paywall,setPaywall]=useState(false); const [modal,setModal]=useState<null|'badges'|'shop'>(null); const [themeId,setThemeId]=useState('teal'); const [owned,setOwned]=useState<string[]>(['teal']); const [hintTokens,setHintTokens]=useState(0); const [stats,setStats]=useState<Stats|null>(null); const noAds=useNoAds(); const [sound,setSound]=useState(true);
  const [meta,setMeta]=useState<any>({streak:0,lastDay:'',lastPlayed:'',plays:0}); const daily=useDaily(GAMES.map(g=>g.id),()=>{}); const [levels,setLevels]=useState<Record<string,number>>({}); useEffect(()=>{ if(!openId) Promise.all(GAMES.map(async g=>[g.id,(await peekLevel(g.id)).level] as const)).then(p=>setLevels(Object.fromEntries(p))); },[openId]);
  const [surprise,setSurprise]=useState<{day:string;claimed:boolean}|null>(null); const [boostId,setBoostId]=useState<string|null>(null); const [juiceProgress,setJuiceProgress]=useState(0);
  const surpriseGame=GAMES[(new Date().getDate()*7+3)%GAMES.length];
  useEffect(()=>{ loadJSON('surprise',null).then((v:any)=>setSurprise(v&&v.day===new Date().toDateString()?v:{day:new Date().toDateString(),claimed:false})); xpBoostGame().then(setBoostId); },[]);
  useEffect(()=>onJuice((e)=>{ if(e.type==='combo') setJuiceProgress(Math.min(1,e.count/6)); if(e.type==='tension') setJuiceProgress(e.level); }),[]);
  useEffect(()=>{loadJSON('meta',meta).then((m:any)=>{const todayS=new Date().toDateString(); const y=new Date(Date.now()-864e5).toDateString(); let n={...m}; if(m.lastDay!==todayS){n.streak=m.lastDay===y?(m.streak||0)+1:1;n.lastDay=todayS;saveJSON('meta',n);} setMeta(n);}); loadJSON('theme','teal').then((v:any)=>setThemeId(v)); loadJSON('themes-owned',['teal']).then((v:any)=>setOwned(v)); loadJSON('hint-tokens',0).then((v:any)=>setHintTokens(v|0)); loadJSON('sound',true).then((v:any)=>{setSound(!!v);setSoundOn(!!v)});},[]);
  const { width: winW, height: winH } = useWindowDimensions();
  const compact = winH < 720;
  useEffect(()=>{ try{ const q=new URLSearchParams((globalThis as any).location?.search||''); const g=q.get('game'); if(g&&GAMES.some(x=>x.id===g)) setOpenId(g); if(q.get('paywall')) setPaywall(true);
      const fx=q.get('fx'); if(fx){ const fire=()=>fx==='confetti'?celebrate():burst(fx as any,{count:40,power:1.15}); setTimeout(fire,700); setTimeout(fire,1900); }
      const juice=q.get('juice'); if(juice){ const fire=()=>{ if(juice==='combo'){ const {noteCombo}=require('./src/juice'); noteCombo('qc'); noteCombo('qc'); noteCombo('qc'); noteCombo('qc'); } else if(juice==='reward') rewardReveal(5); else if(juice==='mascot') mascotReact('cheer','Lets play!'); else if(juice==='tension') setTension(0.85); else if(juice==='surprise'){ rewardReveal(5); mascotReact('cheer','Daily surprise!'); } }; setTimeout(fire,800); }
      if(q.get('shop')) setModal('shop'); if(q.get('badges')){ computeStats(GAMES.map(g=>g.id),0,0,false).then(setStats); setModal('badges'); } }catch{} startAdsConfigSync(); void initPurchases().then(()=>initAds()); },[]);
  const lastGameRef = useRef<string | null>(null);
  // Count an entry when a game actually opens (covers deep links too).
  // Enter/swap interstitials in go() are judged on entries before this one,
  // so the first two entries of a session are always ad-free.
  useEffect(()=>{ if(openId){ noteGamePlayed(); lastGameRef.current=openId; activateKeepAwakeAsync('arcade-game').catch(()=>{}); return ()=>{ deactivateKeepAwake('arcade-game').catch(()=>{}); }; } },[openId]);
  useEffect(()=>{ setMusicEnabled(sound); const g=GAMES.find(x=>x.id===openId); setMusicMood(!g?'hub':g.cat==='Arcade'?'arcade':'calm'); if(!openId) setTension(0); },[openId,sound]);
  const fade = useRef(new Animated.Value(1)).current;
  // Big-moment zoom/shake punch, fired by celebrate() in fx.tsx.
  const punch = useRef(new Animated.Value(0)).current;
  useEffect(() => onFx((e) => {
    if (e.type !== 'big') return;
    punch.setValue(0);
    Animated.sequence([
      Animated.timing(punch, { toValue: 1, duration: 70, useNativeDriver: true }),
      Animated.spring(punch, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 16 }),
    ]).start();
  }), []);
  const open = GAMES.find((g) => g.id === openId);
  const today = GAMES[new Date().getDate() % GAMES.length];

  const [zoom,setZoom]=useState<{g:GameDef;rect:CardRect;level?:number}|null>(null);
  const zoomA=useRef(new Animated.Value(0)).current; // 0 card rect -> 1 covering screen
  const zoomO=useRef(new Animated.Value(1)).current; // clone+backdrop fade-out over mounted game
  // One navigation at a time: blocks double-taps (double interstitial/meta),
  // tapping another card mid-zoom, and Back during zoom-in (whose late
  // completion used to reopen the game after returning to the hub).
  const navBusy=useRef(false);
  // Hub scroll position survives opening a game (hub unmounts while playing).
  const hubScrollRef=useRef<ScrollView>(null); const hubScrollY=useRef(0); const hubRestore=useRef(false);
  useEffect(()=>()=>{ zoomA.stopAnimation(); zoomO.stopAnimation(); fade.stopAnimation(); },[]);
  const go = (id: string | null, rect?: CardRect) => { if(navBusy.current) return; navBusy.current=true; setShowHow(false);
    // Exactly one interstitial placement per transition, never both:
    // leaving to hub = betweenGames; entering a different game than the
    // last one played = swapGame; first entry / re-entering same = enterGame.
    // All still gated by remote switch, Remove Ads and the shared cap.
    if(!id && openId){ void showInterstitialAdAsync('interstitialBetweenGames'); }
    if(id){
      void showInterstitialAdAsync(lastGameRef.current && lastGameRef.current!==id ? 'interstitialSwapGame' : 'interstitialEnterGame');
      const n={...meta,lastPlayed:id,plays:(meta.plays||0)+1};setMeta(n);saveJSON('meta',n);
    }
    const target=id?GAMES.find(g=>g.id===id):null;
    const rectOk=!!rect&&[rect.x,rect.y,rect.w,rect.h].every(Number.isFinite)&&rect.w>10&&rect.h>10
      &&rect.x>-rect.w&&rect.y>-rect.h&&rect.x<winW&&rect.y<winH;
    if(target&&rect&&rectOk){
      // Card zoom transition, transform-only on the native driver: a clone
      // of the whole card (art + name + tag, exactly as tapped) is laid out
      // once at the measured rect and scaled uniformly about its centre
      // while translating to screen centre until it covers the screen.
      // Uniform scale = art never stretches/re-crops mid-flight; no
      // left/top/width/height interpolation = no JS-thread layout per frame.
      hubRestore.current=true;
      fade.stopAnimation(); fade.setValue(1);
      setZoom({g:target,rect,level:levels[target.id]}); zoomA.setValue(0); zoomO.setValue(1);
      Animated.timing(zoomA,{toValue:1,duration:330,easing:Easing.bezier(0.22,1,0.36,1),useNativeDriver:true}).start(({finished})=>{
        if(!finished){ setZoom(null); navBusy.current=false; return; }
        // Swap hub -> game underneath the now screen-covering opaque clone.
        // fade stays 1: the clone fade below is the reveal, so there is no
        // fade-from-transparent flash of backdrop between hub and game.
        setOpenId(id);
        // Wait two frames so the game has mounted/laid out under the clone
        // before revealing it; mount cost is hidden, not shown as a flash.
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          Animated.timing(zoomO,{toValue:0,duration:240,easing:Easing.out(Easing.quad),useNativeDriver:true}).start(()=>{
            setZoom(null); navBusy.current=false;
          });
        }));
      });
      return;
    }
    if(id) hubRestore.current=true;
    Animated.timing(fade, { toValue: 0, duration: 110, easing:Easing.out(Easing.quad), useNativeDriver: true }).start(({finished}) => {
      if(!finished){ fade.setValue(1); navBusy.current=false; return; }
      setOpenId(id);
      Animated.spring(fade, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }).start(()=>{ navBusy.current=false; });
    });
  };
  // Stable card press handler so memoized GameCards don't re-render on
  // every App render (juice progress, meta, levels…).
  const goRef=useRef(go); goRef.current=go;
  const openFromCard=useCallback((g:GameDef,rect?:CardRect)=>goRef.current(g.id,rect),[]);
  // Memoized so juice/meta re-renders of App don't re-render the open game.
  const gameEl=useMemo(()=>open?<open.Comp />:null,[openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const claimSurprise=async()=>{ if(!surprise||surprise.claimed) return; const v={day:new Date().toDateString(),claimed:true}; setSurprise(v); saveJSON('surprise',v); const hints=hintTokens+3; setHintTokens(hints); saveJSON('hint-tokens',hints); await setXpBoost(surpriseGame.id); setBoostId(surpriseGame.id); rewardReveal(5); mascotReact('cheer',`2x XP in ${surpriseGame.name} today!`); celebrate(); };

  if (!fontsLoaded) return <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', gap:16 }]}><ChestMark size={150} /><Text style={{ color: C.gold, fontSize: 30, fontFamily:FONT2 }}>Arcade Chest</Text><Text style={{color:C.muted,fontFamily:FONT}}>OFFLINE GAMES</Text></View>;

  const totalLevels=Object.values(levels).reduce((a,b)=>a+Math.max(0,b-1),0);
  const buyTheme=(t:any)=>{ if(owned.includes(t.id)||totalLevels>=(t.unlockLevel||0)){ if(!owned.includes(t.id)){const o=[...owned,t.id];setOwned(o);saveJSON('themes-owned',o);} setThemeId(t.id);saveJSON('theme',t.id);} };
  const claimHints=async()=>{ if(!noAds){ const ok=await showRewardedAd('rewardedHints'); if(!ok) return; } const v=hintTokens+3; setHintTokens(v); saveJSON('hint-tokens',v); };
  const renderModals=()=>(<>
    <HubModal visible={modal==='badges'} onClose={()=>setModal(null)} title="Badges">
      {ACHIEVEMENTS.map(ac=>{ const got=stats?ac.test(stats):false; return <View key={ac.id} style={[metaStyles.row,{opacity:got?1:0.45}]}>{got?<Icon name={ac.icon} size={30} />:<Icon name="lock" size={30} />}<View style={{flex:1}}><Text style={metaStyles.rowName}>{ac.name}</Text><Text style={metaStyles.rowDesc}>{ac.desc}</Text></View>{got&&<Icon name="check" size={20} color="#2FE6A8" />}</View>; })}
      <AdBanner placement="bannerBottom" />
    </HubModal>
    <HubModal visible={modal==='shop'} onClose={()=>setModal(null)} title="Themes & Hints">
      <View style={metaStyles.row}><Icon name="hint" size={30} /><View style={{flex:1}}><Text style={metaStyles.rowName}>3 Hint Tokens</Text><Text style={metaStyles.rowDesc}>Use in Matching / Sudoku · you have {hintTokens}</Text></View><Pressable onPress={claimHints} style={metaStyles.rowBtn}>{noAds?<Text style={metaStyles.rowBtnText}>Free +3</Text>:<View style={{flexDirection:'row',alignItems:'center',gap:5}}><Icon name="play" size={13} color={C.ink} /><Text style={metaStyles.rowBtnText}>Ad +3</Text></View>}</Pressable></View>
      {THEMES.map(t=><View key={t.id} style={metaStyles.row}><View style={{width:36,height:36,borderRadius:13,backgroundColor:t.colors[0],borderWidth:2,borderColor:t.colors[1],borderBottomWidth:4}} /><View style={{flex:1}}><Text style={metaStyles.rowName}>{t.name}</Text><Text style={metaStyles.rowDesc}>{themeId===t.id?'Active theme':owned.includes(t.id)?'Owned':`Reach ${t.unlockLevel} total levels (${totalLevels}/${t.unlockLevel})`}</Text></View><Pressable onPress={()=>buyTheme(t)} style={metaStyles.rowBtn}>{themeId===t.id?<Icon name="check" size={16} color={C.ink} />:<Text style={metaStyles.rowBtnText}>{owned.includes(t.id)?'Use':totalLevels>=(t.unlockLevel||0)?'Unlock':`Lv ${t.unlockLevel}`}</Text>}</Pressable></View>)}
      <AdBanner placement="bannerBottom" />
    </HubModal>
  </>);
  const theme=THEMES.find(t=>t.id===themeId)||THEMES[0];
  return (<>
    <LinearGradient colors={open?[...(WORLD[open.id]?.bg||theme.colors)]:[...theme.colors]} style={styles.root}>
      {open&&open.id!=='blocks'&&SCENERY[open.id]&&<><Image source={SCENERY[open.id].bg} style={[styles.fill,{width:'100%',height:'100%',opacity:1}]} resizeMode="cover" /><View pointerEvents="none" style={[styles.fill,{backgroundColor:'rgba(255,255,255,0)'}]} /><Image source={SCENERY[open.id].bottom} style={styles.sceneryBottom} resizeMode="cover" /></>}
      <StatusBar style="dark" />
      <Atmosphere tint={open ? open.color : '#4FF0DC'} rays={!open} />
      <DynamicBackdrop tint={open ? open.color : '#FFC93C'} progress={open ? Math.max(juiceProgress, ((levels[open.id]||1)%10)/10) : juiceProgress} />
      <Animated.View style={{ flex: 1, opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
          { scale: punch.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] }) },
          { translateX: punch.interpolate({ inputRange: [0, 0.35, 0.65, 1], outputRange: [0, -5, 5, 0] }) }] }}>
        {open ? (
          <View style={[styles.screen,{paddingTop:compact?10:16}]}>
            <View style={[styles.titleWrap,BAR_HEADER.has(open.id)&&{height:64}]}>
              {SCENERY[open.id]&&<Image source={SCENERY[open.id].top} style={styles.titleImg} resizeMode="cover" />}
              <Pressable onPress={() => go(null)} style={[styles.backBtn,styles.cornerBtn,{left:8}]}><View style={{flexDirection:'row',alignItems:'center',gap:2}}><Icon name="back" size={12} color={C.cream} /></View></Pressable>
              <Pressable onPress={()=>setShowHow(!showHow)} style={[styles.backBtn,styles.cornerBtn,{right:8}]}><Text style={[styles.backText,{fontSize:13}]}>?</Text></Pressable>
              {BAR_HEADER.has(open.id)&&<View pointerEvents="none" style={[styles.barPills,{left:(BAR_PILL_LEFT[open.id]||'48%') as any,width:undefined}]}>
                <View style={[styles.headPill,{backgroundColor:'#E8FBF7',borderColor:'#BFEFE7'}]}><Text style={styles.levelPillText}>LEVEL {levels[open.id]||1}</Text></View>
                <View style={[styles.headPill,{borderColor:'#FFC93C',flexDirection:'row',gap:5}]}><Text style={styles.starsText}>★★★</Text><Text style={[styles.starsText,{color:'#7A4A00'}]}>{totalLevels*10}</Text></View>
              </View>}
            </View>
            {!BAR_HEADER.has(open.id)&&<View pointerEvents="none" style={styles.pillRowBelow}>
              <View style={[styles.headPill,{backgroundColor:'#0E9B8E',borderColor:'#BFEFE7'}]}><Text style={[styles.levelPillText,{color:'#FFFFFF',fontSize:15}]}>LEVEL {levels[open.id]||1}</Text></View>
              <View style={[styles.headPill,{borderColor:'#FFC93C'}]}><Text style={[styles.starsText,{fontSize:19}]}>★★★</Text></View>
              <View style={[styles.headPill,{borderColor:'#FFC93C',flexDirection:'row',gap:5}]}><View style={{width:20,height:20,borderRadius:10,backgroundColor:'#FFC93C',borderWidth:2,borderColor:'#E09A06',alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:FONT,color:'#8A5A00',fontSize:11}}>★</Text></View><Text style={[styles.starsText,{color:'#7A4A00',fontSize:16}]}>{totalLevels*10}</Text></View>
            </View>}
            <View style={styles.gameBody}>
              <BoardTexture radius={28} />
              {showHow&&<View style={styles.how}><Text style={styles.howText}>{HOW[open.id]}</Text></View>}
              {gameEl}
            </View>
          </View>
        ) : (
          <ScrollView ref={hubScrollRef} contentContainerStyle={styles.hub} showsVerticalScrollIndicator={false}
            scrollEventThrottle={64}
            onScroll={(e)=>{ hubScrollY.current=e.nativeEvent.contentOffset.y; }}
            onContentSizeChange={()=>{ if(hubRestore.current){ hubRestore.current=false; if(hubScrollY.current>0) hubScrollRef.current?.scrollTo({y:hubScrollY.current,animated:false}); } }}>
            <View style={styles.hero}>
              <IdleBob amplitude={4}><ChestMark size={72} /></IdleBob>
              <View style={{ flex: 1 }}>
                <Text style={styles.logo}>{'Arcade '}<Text style={{ color: C.gold }}>Chest</Text></Text>
                <Text style={styles.subtitle}>Offline Games · No WiFi Mini Games</Text>
              </View>
              <View style={styles.countBadge}><Text style={styles.countText}>19{'\n'}games</Text></View>
            </View>

            <Pressable onPress={() => go(today.id)}>
              <LinearGradient colors={GRAD.gold} start={{ x: 0.12, y: 0 }} end={{ x: 0.88, y: 1 }} style={styles.today}>
                <View pointerEvents="none" style={gloss} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.todayLabel}>TODAY’S PICK</Text>
                  <Text style={styles.todayName}>{today.name}</Text>
                  <Text style={styles.todayTag}>{today.tag}</Text>
                </View>
                {today.art ? <IdleBob amplitude={3} delay={400}><Image source={today.art} style={styles.todayArt} resizeMode="cover" /></IdleBob> : null}
              </LinearGradient>
            </Pressable>

            <Pressable onPress={surprise?.claimed?()=>go(surpriseGame.id):claimSurprise} style={styles.surprise}><IdleBob amplitude={3}><ChestMark size={46} /></IdleBob><View style={{flex:1}}><Text numberOfLines={1} style={styles.dailyTitle}>{surprise?.claimed?`Daily Surprise opened · 2x XP ${surpriseGame.name}`:'Daily Surprise chest'}</Text><Text numberOfLines={2} style={styles.dailySub}>{surprise?.claimed?'Tap to play your bonus game — double XP all day':'Tap to open: +3 hints and 2x XP in a bonus game'}</Text></View>{boostId===surpriseGame.id&&<View style={styles.boostTag}><Text style={styles.playTagText}>2x XP</Text></View>}</Pressable>
            {/* Always rendered (invisible until loaded) so the async daily
                state arriving doesn't shove the whole grid down. */}
            <Pressable onPress={()=>{ if(daily) go(daily.gameId); }} style={[styles.daily,{opacity:daily?1:0}]} pointerEvents={daily?'auto':'none'}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><Icon name="calendar" size={20} /><Text numberOfLines={1} style={styles.dailyTitle}>Daily Challenge{daily?(daily.done?' · Done':` · ${Math.min(daily.xp,DAILY_GOAL_XP)}/${DAILY_GOAL_XP} XP`):''}</Text>{daily?.done&&<Icon name="check" size={17} color="#2FE6A8" />}</View><Text numberOfLines={2} style={styles.dailySub}>Earn {DAILY_GOAL_XP} XP in {daily?GAMES.find(g=>g.id===daily.gameId)?.name:'…'} today · {daily?.streak??0} day streak</Text></Pressable>
            <View style={styles.hubBtns}><Pressable onPress={async()=>{setStats(await computeStats(GAMES.map(g=>g.id),meta.plays||0,meta.streak||0,noAds));setModal('badges');}} style={styles.hubBtn}><View style={{flexDirection:'row',alignItems:'center',gap:7}}><Icon name="trophy" size={19} /><Text style={styles.hubBtnText}>Badges</Text></View></Pressable><Pressable onPress={()=>setModal('shop')} style={styles.hubBtn}><View style={{flexDirection:'row',alignItems:'center',gap:7}}><Icon name="palette" size={19} /><Text style={styles.hubBtnText}>Themes</Text><Icon name="hint" size={17} /><Text style={styles.hubBtnText}>{hintTokens}</Text></View></Pressable></View>
            <View style={styles.stats}><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Icon name="star" size={17} /><Text style={styles.stat}>{totalLevels} levels</Text></View><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Icon name="flame" size={17} /><Text style={styles.stat}>{meta.streak} day streak</Text></View><Pressable onPress={()=>{const v=!sound;setSound(v);setSoundOn(v);saveJSON('sound',v);}}><View style={{flexDirection:'row',alignItems:'center',gap:6}}><Icon name={sound?'sound':'mute'} size={17} /><Text style={styles.stat}>{sound?'Sound on':'Muted'}</Text></View></Pressable></View>
            {/* Always rendered (invisible until known): meta loading, or the
                first-ever play being recorded in go(), used to insert this
                line and shift the grid — including under a zooming clone. */}
            <Text numberOfLines={1} style={[styles.last,{opacity:meta.lastPlayed?1:0}]}>Continue: {meta.lastPlayed?GAMES.find(g=>g.id===meta.lastPlayed)?.name:'—'} · {meta.plays||0} plays</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {CATS.map((c) => (
                <Pressable key={c} onPress={() => { buzz(); setCat(c); }} style={[styles.chip, cat === c && styles.chipOn]}>
                  <Text style={[styles.chipText, cat === c && { color: C.ink }]}>{c}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.grid}>
              {GAMES.filter((g) => cat === 'All' || g.cat === cat).map((g, i) => (
                <GameCard key={g.id} g={g} index={i} level={levels[g.id]} onPress={openFromCard} />
              ))}
            </View>
            <Pressable onPress={claimHints} style={styles.rewardBtn}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><Icon name={noAds?'hint':'play'} size={18} color={C.ink} /><Text style={styles.rewardText}>{noAds?'Claim 3 free hints':'Watch ad · +3 hints / undo'}</Text></View></Pressable>
            <Pressable onPress={()=>setPaywall(true)} style={styles.noAdsBtn}><View style={{flexDirection:'row',alignItems:'center',gap:8}}><Icon name={noAds?'check':'crown'} size={19} color={noAds?'#2FE6A8':undefined} /><Text style={styles.noAdsText}>{noAds?'Ads removed':'Remove Ads'}</Text></View></Pressable>
            <AdBanner placement="bannerHub" />
            <Text style={styles.footer}>All 19 games work fully offline · No account needed</Text>
          </ScrollView>
        )}
      </Animated.View>
      <Vignette />
    </LinearGradient>
      <FxOverlay />
      <JuiceOverlay mascotIdle={!open} />
      {zoom&&(()=>{ const {g,rect,level}=zoom;
        // Uniform scale that covers the screen from the card rect (+3%
        // margin so scaled corner radius never exposes a screen corner).
        const cover=Math.max(winW/rect.w,winH/rect.h)*1.03;
        const dx=winW/2-(rect.x+rect.w/2), dy=winH/2-(rect.y+rect.h/2);
        const chromeO=zoomA.interpolate({inputRange:[0,0.4],outputRange:[1,0],extrapolate:'clamp'});
        return (
        <Animated.View pointerEvents="auto" style={[StyleSheet.absoluteFill,{zIndex:80,overflow:'hidden',opacity:zoomO}]}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#FFF6E3',opacity:zoomA.interpolate({inputRange:[0,1],outputRange:[0,0.62]})}]} />
          <Animated.View pointerEvents="none" style={{position:'absolute',left:rect.x,top:rect.y,width:rect.w,height:rect.h,transform:[
            {translateX:zoomA.interpolate({inputRange:[0,1],outputRange:[0,dx]})},
            {translateY:zoomA.interpolate({inputRange:[0,1],outputRange:[0,dy]})},
            {scale:zoomA.interpolate({inputRange:[0,1],outputRange:[1,cover]})}]}}>
            <View style={[styles.card,{width:rect.w,height:rect.h}]}>
              <LinearGradient pointerEvents="none" colors={GRAD.panel} start={{x:0.15,y:0}} end={{x:0.85,y:1}} style={styles.fill} />
              <LinearGradient colors={[g.color,'#0E7C86']} style={[styles.cardArt,g.art&&{height:118}]}>
                {g.art?<Image source={g.art} style={styles.cardImg} resizeMode="cover" fadeDuration={0} />:null}
                {g.art?<LinearGradient colors={['transparent','rgba(255,255,255,0)']} style={styles.cardShade} />:null}
                <View pointerEvents="none" style={gloss} />
                <Animated.View pointerEvents="none" style={[styles.fill,{opacity:chromeO}]}>
                  <View style={styles.playTag}><Text style={styles.playTagText}>PLAY</Text></View>
                  {level&&level>1?<View style={styles.levelTag}><Text style={styles.playTagText}>LEVEL {level}</Text></View>:null}
                </Animated.View>
              </LinearGradient>
              <Animated.View pointerEvents="none" style={{opacity:chromeO}}>
                <Text style={styles.cardName}>{g.name}</Text>
                <Text style={styles.cardTag}>{g.tag}</Text>
              </Animated.View>
            </View>
          </Animated.View>
        </Animated.View>); })()}
      <Paywall visible={paywall} onClose={()=>setPaywall(false)} />
      {renderModals()}
  </>);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  glowA: { position: 'absolute', width: 340, height: 340, borderRadius: 170, right: -130, top: -120, backgroundColor: 'rgba(79,240,220,0.14)' },
  glowB: { position: 'absolute', width: 300, height: 300, borderRadius: 150, left: -140, bottom: -90, backgroundColor: 'rgba(255,201,60,0.12)' },
  glowC: { position: 'absolute', width: 190, height: 190, borderRadius: 95, right: -70, bottom: 130, backgroundColor: 'rgba(183,156,255,0.12)' },
  screen: { flex: 1, paddingTop: 52 },
  hub: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 36, alignSelf: 'center', width: '100%', maxWidth: 480 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  logo: { fontFamily: FONT2, color: C.cream, fontSize: 34, lineHeight: 38, textShadowColor: 'rgba(255,255,255,0.9)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 3 },
  subtitle: { fontFamily: FONT, color: C.muted, fontSize: 13 },
  countBadge: { backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.55)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.4)', borderRadius: 18, paddingVertical: 6, paddingHorizontal: 11, ...shadow },
  countText: { fontFamily: FONT, color: C.cream, fontSize: 13, textAlign: 'center', lineHeight: 16 },
  today: { borderRadius: 27, padding: 18, flexDirection: 'row', alignItems: 'center', borderWidth: 2, borderColor: '#FFF3C4', borderBottomWidth: 5, borderBottomColor: '#9A6A06', overflow: 'hidden', ...shadow },
  todayLabel: { fontFamily: FONT, color: '#7A5200', fontSize: 11, letterSpacing: 2 },
  todayName: { fontFamily: FONT2, color: C.ink, fontSize: 26, lineHeight: 30 },
  todayTag: { fontFamily: FONT, color: '#5E4305', fontSize: 14 },
  todayArt: { width: 104, height: 72, borderRadius: 19, borderWidth: 2, borderColor: 'rgba(255,243,196,0.95)', borderBottomWidth: 4, borderBottomColor: 'rgba(122,82,0,0.55)' },
  chips: { gap: 8, paddingVertical: 16, paddingRight: 8 },
  chip: { backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.42)', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16, ...shadow },
  chipOn: { backgroundColor: C.gold, borderColor: '#FFF3C4', borderBottomColor: '#9A6A06' },
  chipText: { fontFamily: FONT, color: C.cream, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { backgroundColor: C.panel, borderRadius: 25, borderWidth: 2, borderColor: 'rgba(255,201,60,0.65)', borderTopColor: 'rgba(255,255,255,0.65)', borderBottomWidth: 5, borderBottomColor: 'rgba(185,126,16,0.55)', overflow: 'hidden', ...shadow },
  cardArt: { height: 92, alignItems: 'center', justifyContent: 'center' },
  cardImg: { position:'absolute', top:0,left:0,right:0,bottom:0, width:'100%', height:'100%' }, cardShade:{position:'absolute',left:0,right:0,bottom:0,height:46},
  levelTag: { position: 'absolute', top: 9, left: 9, backgroundColor: '#2FE6A8', borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', borderBottomWidth: 3, borderBottomColor: 'rgba(6,80,55,0.55)', paddingVertical: 2, paddingHorizontal: 9, ...shadow }, playTag: { position: 'absolute', top: 9, right: 9, backgroundColor: C.gold, borderRadius: 999, borderWidth: 1.5, borderColor: '#FFF3C4', borderBottomWidth: 3, borderBottomColor: '#9A6A06', paddingVertical: 2, paddingHorizontal: 9, ...shadow },
  playTagText: { fontFamily: FONT, color: C.ink, fontSize: 10, letterSpacing: 1 },
  cardName: { fontFamily: FONT, color: C.cream, fontSize: 17, paddingHorizontal: 12, paddingTop: 10 },
  cardTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 2 },
  surprise:{marginTop:12,flexDirection:'row',alignItems:'center',gap:12,backgroundColor:'rgba(255,240,246,0.95)',borderWidth:2,borderColor:'#FFC93C',borderTopColor:'#FFF3C4',borderBottomWidth:4,borderBottomColor:'rgba(60,30,0,0.6)',borderRadius:22,padding:14,...shadow}, boostTag:{backgroundColor:C.gold,borderRadius:999,paddingVertical:3,paddingHorizontal:9,borderWidth:1.5,borderColor:'#FFF3C4'},
  daily:{marginTop:12,backgroundColor:'rgba(255,255,255,0.92)',borderWidth:2,borderColor:'#2FE6A8',borderTopColor:'rgba(190,255,230,0.85)',borderBottomWidth:4,borderBottomColor:'rgba(6,80,55,0.6)',borderRadius:22,padding:14,...shadow}, dailyTitle:{fontFamily:FONT,color:C.cream,fontSize:17}, dailySub:{fontFamily:FONT,color:C.muted,fontSize:13.5,lineHeight:17,minHeight:34,marginTop:2}, hubBtns:{flexDirection:'row',gap:10,marginTop:12}, hubBtn:{flex:1,backgroundColor:'rgba(255,255,255,0.92)',borderWidth:1.5,borderColor:C.line,borderTopColor:'rgba(255,255,255,0.5)',borderBottomWidth:4,borderBottomColor:'rgba(0,0,0,0.45)',borderRadius:19,paddingVertical:12,alignItems:'center',...shadow}, hubBtnText:{fontFamily:FONT,color:C.cream,fontSize:15}, stats:{flexDirection:'row',justifyContent:'space-between',marginTop:14,backgroundColor:'rgba(255,255,255,0.92)',borderWidth:1.5,borderColor:C.line,borderTopColor:'rgba(255,255,255,0.45)',borderBottomWidth:3,borderBottomColor:'rgba(0,0,0,0.42)',borderRadius:19,padding:12,...shadow},
  stat:{fontFamily:FONT,color:C.cream,fontSize:14}, last:{fontFamily:FONT,color:C.muted,textAlign:'center',marginTop:8,fontSize:13},
  how:{backgroundColor:C.panel,borderWidth:2,borderColor:C.gold,borderTopColor:'#FFF3C4',borderBottomWidth:4,borderBottomColor:'rgba(185,126,16,0.55)',borderRadius:20,padding:14,width:'100%',...shadow},
  howText:{fontFamily:FONT,color:C.cream,fontSize:16,textAlign:'center',lineHeight:22},
  footer: { fontFamily: FONT, color: C.muted, textAlign: 'center', marginTop: 22, fontSize: 13 },
  gameHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 10 },
  titleWrap:{height:84,marginHorizontal:6,borderRadius:24,overflow:'hidden',borderWidth:2,borderColor:'rgba(255,255,255,0.9)',borderBottomWidth:4,borderBottomColor:'rgba(185,126,16,0.5)',...shadow},
  titleImg:{position:'absolute',left:0,right:0,top:0,width:'100%',height:'100%'},
  barPills:{position:'absolute',right:6,top:13,flexDirection:'row',gap:6},
  pillRowBelow:{flexDirection:'row',gap:8,marginHorizontal:10,marginTop:7},
  sceneryHeader:{height:116,marginHorizontal:6,borderRadius:26,overflow:'hidden',borderWidth:2,borderColor:'rgba(255,255,255,0.9)',borderBottomWidth:4,borderBottomColor:'rgba(185,126,16,0.5)',...shadow},
  cornerBtn:{position:'absolute',top:6,width:31,height:31,borderRadius:999,alignItems:'center',justifyContent:'center',paddingVertical:3,opacity:0.88,zIndex:3},
  pillRow:{position:'absolute',left:34,right:34,bottom:5,flexDirection:'row',gap:6},
  headPill:{flex:1,minHeight:34,justifyContent:'center',alignItems:'center',backgroundColor:'rgba(255,255,255,0.97)',borderRadius:999,borderWidth:2,paddingVertical:3,paddingHorizontal:8,...shadow},
  levelPillText:{fontFamily:FONT,color:'#0B7C86',fontSize:13,letterSpacing:0.5},
  starsText:{fontFamily:FONT,color:'#E09A06',fontSize:15},
  sceneryBottom:{position:'absolute',left:0,right:0,bottom:0,width:'100%',height:110,opacity:0.95},
  backBtn: { width: 68, backgroundColor: 'rgba(255,255,255,0.88)', borderWidth: 1.5, borderColor: C.line, borderTopColor: 'rgba(255,255,255,0.5)', borderBottomWidth: 3, borderBottomColor: 'rgba(0,0,0,0.45)', borderRadius: 17, paddingVertical: 9, alignItems: 'center', ...shadow },
  backText: { fontFamily: FONT, color: C.cream, fontSize: 15 },
  gameTitle: { fontFamily: FONT2, color: '#0B7C86', fontSize: 34, lineHeight: 38, textAlign:'center', textShadowColor: 'rgba(255,255,255,0.9)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 3 },
  gameTag: { fontFamily: FONT, color: C.muted, fontSize: 12.5, textAlign: 'center' },
  gameBody: { paddingHorizontal: 4, paddingBottom: 10, paddingTop:5, flex: 1, justifyContent: 'flex-start', alignItems: 'center', alignSelf: 'center', width: '100%', maxWidth: 520, overflow: 'hidden', gap: 6 },
  rewardBtn:{marginTop:18,backgroundColor:C.gold,borderRadius:20,paddingVertical:13,alignItems:'center',borderWidth:2,borderColor:'#FFF3C4',borderBottomWidth:5,borderBottomColor:'#9A6A06',...shadow},
  rewardText:{fontFamily:FONT,color:C.ink,fontSize:16}, noAdsBtn:{marginTop:12,backgroundColor:'rgba(255,255,255,0.92)',borderRadius:20,paddingVertical:13,alignItems:'center',borderWidth:2,borderColor:C.gold,borderTopColor:'#FFF3C4',borderBottomWidth:4,borderBottomColor:'rgba(0,0,0,0.45)',...shadow}, noAdsText:{fontFamily:FONT,color:C.cream,fontSize:16},
});

