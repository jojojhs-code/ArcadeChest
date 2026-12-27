import React from 'react';
import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
/* Own drawn icons (Views/gradients, no emoji/stickers). */
export type IconName='hint'|'undo'|'add'|'trophy'|'palette'|'calendar'|'flame'|'sound'|'mute'|'crown'|'lock'|'star'|'play'|'check'|'back'|'compass'|'medal';
export function Icon({name,size=22,color='#F5C542'}:{name:IconName;size?:number;color?:string}){
 const s=size,u=s/24;
 const box=(style:any,children?:any)=><View style={[{width:s,height:s,alignItems:'center',justifyContent:'center'},style]}>{children}</View>;
 switch(name){
  case 'hint': return box({},<><LinearGradient colors={['#FFF3B0','#F5C542','#D99A16']} style={{width:15*u,height:15*u,borderRadius:8*u,borderWidth:1.5*u,borderColor:'#8A5E08'}}/><View style={{width:8*u,height:4*u,backgroundColor:'#8E9AAF',borderRadius:2*u,marginTop:-1*u}}/><View style={{width:5*u,height:3*u,backgroundColor:'#5B6B7C',borderRadius:1.5*u}}/></>);
  case 'undo': return box({},<><View style={{width:16*u,height:16*u,borderRadius:8*u,borderWidth:3.5*u,borderColor:color,borderRightColor:'transparent',transform:[{rotate:'-35deg'}]}}/><View style={{position:'absolute',left:1*u,top:2*u,width:0,height:0,borderTopWidth:5*u,borderBottomWidth:5*u,borderRightWidth:8*u,borderTopColor:'transparent',borderBottomColor:'transparent',borderRightColor:color}}/></>);
  case 'add': return box({},<><View style={{position:'absolute',width:17*u,height:5.5*u,borderRadius:3*u,backgroundColor:color}}/><View style={{position:'absolute',width:5.5*u,height:17*u,borderRadius:3*u,backgroundColor:color}}/></>);
  case 'play': return box({},<View style={{width:0,height:0,borderTopWidth:8*u,borderBottomWidth:8*u,borderLeftWidth:13*u,borderTopColor:'transparent',borderBottomColor:'transparent',borderLeftColor:color,marginLeft:3*u}}/>);
  case 'check': return box({},<View style={{width:16*u,height:9*u,borderLeftWidth:4*u,borderBottomWidth:4*u,borderColor:color,transform:[{rotate:'-45deg'}],marginTop:-4*u}}/>);
  case 'star': return box({},<><View style={{position:'absolute',width:15*u,height:15*u,backgroundColor:color,transform:[{rotate:'45deg'}],borderRadius:3*u}}/><View style={{position:'absolute',width:15*u,height:15*u,backgroundColor:color,borderRadius:3*u}}/></>);
  case 'crown': return box({},<><View style={{flexDirection:'row',alignItems:'flex-end',gap:1*u}}>{[9,14,9].map((h,i)=><View key={i} style={{width:6*u,height:h*u,backgroundColor:color,borderTopLeftRadius:3*u,borderTopRightRadius:3*u}}/>)}</View><View style={{width:20*u,height:5*u,backgroundColor:color,borderRadius:2*u}}/></>);
  case 'trophy': return box({},<><LinearGradient colors={['#FFE9A8','#F5C542','#B97E10']} style={{width:15*u,height:13*u,borderBottomLeftRadius:8*u,borderBottomRightRadius:8*u,borderTopLeftRadius:3*u,borderTopRightRadius:3*u}}/><View style={{width:5*u,height:5*u,backgroundColor:'#B97E10'}}/><View style={{width:14*u,height:3.5*u,backgroundColor:'#8A5E08',borderRadius:2*u}}/></>);
  case 'flame': return box({},<><View style={{width:14*u,height:18*u,backgroundColor:'#FF7A29',borderTopLeftRadius:10*u,borderTopRightRadius:2*u,borderBottomLeftRadius:9*u,borderBottomRightRadius:9*u,transform:[{rotate:'8deg'}]}}/><View style={{position:'absolute',bottom:2*u,width:7*u,height:10*u,backgroundColor:'#FFD23F',borderRadius:6*u}}/></>);
  case 'calendar': return box({},<><View style={{width:19*u,height:17*u,backgroundColor:'#FFF7E0',borderRadius:3*u,overflow:'hidden'}}><View style={{height:6*u,backgroundColor:'#E05252'}}/></View></>);
  case 'palette': return box({},<><View style={{width:20*u,height:20*u,borderRadius:10*u,backgroundColor:'#FF8FAB'}}/>{['#2FE6A8','#F5C542','#4D96FF'].map((c,i)=><View key={c} style={{position:'absolute',width:6*u,height:6*u,borderRadius:3*u,backgroundColor:c,left:(4+i*6)*u,top:(5+(i%2)*7)*u}}/>)}</>);
  case 'sound': case 'mute': return box({},<><View style={{flexDirection:'row',alignItems:'center'}}><View style={{width:6*u,height:9*u,backgroundColor:color}}/><View style={{width:0,height:0,borderTopWidth:8*u,borderBottomWidth:8*u,borderLeftWidth:8*u,borderTopColor:'transparent',borderBottomColor:'transparent',borderLeftColor:color}}/></View>{name==='mute'&&<View style={{position:'absolute',width:22*u,height:3.5*u,backgroundColor:'#E05252',transform:[{rotate:'-40deg'}],borderRadius:2*u}}/>}</>);
  case 'back': return box({},<View style={{width:11*u,height:11*u,borderLeftWidth:4*u,borderBottomWidth:4*u,borderColor:color,transform:[{rotate:'45deg'}],marginLeft:4*u}}/>);
  case 'compass': return box({},<><View style={{width:20*u,height:20*u,borderRadius:10*u,borderWidth:2.5*u,borderColor:color,alignItems:'center',justifyContent:'center'}}><View style={{width:0,height:0,borderLeftWidth:4*u,borderRightWidth:4*u,borderBottomWidth:11*u,borderLeftColor:'transparent',borderRightColor:'transparent',borderBottomColor:'#E05252',transform:[{rotate:'35deg'}]}}/></View></>);
  case 'medal': return box({},<><View style={{flexDirection:'row',gap:2*u}}><View style={{width:6*u,height:10*u,backgroundColor:'#E05252',transform:[{rotate:'18deg'}]}}/><View style={{width:6*u,height:10*u,backgroundColor:'#4D96FF',transform:[{rotate:'-18deg'}]}}/></View><LinearGradient colors={['#FFE9A8','#F5C542','#B97E10']} style={{width:16*u,height:16*u,borderRadius:8*u,marginTop:-3*u,borderWidth:2*u,borderColor:'#8A5E08'}}/></>);
  case 'lock': return box({},<><View style={{width:12*u,height:10*u,borderWidth:3*u,borderColor:'#8E9AAF',borderBottomWidth:0,borderTopLeftRadius:7*u,borderTopRightRadius:7*u}}/><View style={{width:17*u,height:13*u,backgroundColor:'#F5C542',borderRadius:3*u,alignItems:'center',justifyContent:'center'}}><View style={{width:5*u,height:5*u,borderRadius:3*u,backgroundColor:'#083E4A'}}/></View></>);
 }
}

/* Drawn shape marks (no emoji/pictograph glyphs anywhere): memory-card
   symbols and bolt-nut marks are these plain Views, so they always render
   in the game's own colours instead of falling back to a symbol font.
   `bg` is only used by 'moon', whose cut-out circle is painted in the
   surface colour behind the mark. */
export type MarkKind = 'diamond' | 'dot' | 'tri' | 'square' | 'star' | 'cross' | 'sparkle'
  | 'hex' | 'heart' | 'sun' | 'moon' | 'spade' | 'club' | 'x';
export function Mark({ kind, size, color, bg = 'transparent' }: { kind: MarkKind; size: number; color: string; bg?: string }) {
  const s = size;
  const abs = (left: number, top: number, w: number, h: number, extra: object = {}) => ({
    position: 'absolute' as const, left: left * s, top: top * s, width: w * s, height: h * s, backgroundColor: color, ...extra,
  });
  const disc = (left: number, top: number, d = 0.52) => abs(left, top, d, d, { borderRadius: (d * s) / 2 });
  const diamond = (left: number, top: number, side: number) =>
    abs(left, top, side, side, { borderRadius: 0.06 * s, transform: [{ rotate: '45deg' }] });
  const stem = {
    position: 'absolute' as const, left: 0.33 * s, bottom: 0, width: 0.34 * s, height: 0,
    borderLeftWidth: 0.09 * s, borderRightWidth: 0.09 * s, borderBottomWidth: 0.24 * s,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
  };
  return (
    <View pointerEvents="none" style={{ width: s, height: s, position: 'relative' }}>
      {kind === 'dot' && <View style={disc(0.11, 0.11, 0.78)} />}
      {kind === 'tri' && (
        <View style={{
          position: 'absolute', left: 0.04 * s, top: 0.12 * s, width: 0, height: 0,
          borderLeftWidth: 0.46 * s, borderRightWidth: 0.46 * s, borderBottomWidth: 0.8 * s,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
        }} />
      )}
      {kind === 'square' && <View style={abs(0.14, 0.14, 0.72, 0.72, { borderRadius: 0.1 * s })} />}
      {kind === 'diamond' && <View style={diamond(0.19, 0.19, 0.62)} />}
      {kind === 'star' && (<><View style={diamond(0.19, 0.19, 0.62)} /><View style={abs(0.19, 0.19, 0.62, 0.62, { borderRadius: 0.1 * s })} /></>)}
      {kind === 'cross' && (<>
        <View style={abs(0.35, 0.05, 0.3, 0.9, { borderRadius: 0.08 * s })} />
        <View style={abs(0.05, 0.35, 0.9, 0.3, { borderRadius: 0.08 * s })} />
      </>)}
      {kind === 'sparkle' && (<>
        <View style={abs(0.41, 0, 0.18, 1, { borderRadius: 0.09 * s })} />
        <View style={abs(0, 0.41, 1, 0.18, { borderRadius: 0.09 * s })} />
        <View style={diamond(0.36, 0.36, 0.28)} />
      </>)}
      {kind === 'hex' && (<>
        <View style={{
          position: 'absolute', left: 0.04 * s, top: 0, width: 0, height: 0,
          borderLeftWidth: 0.46 * s, borderRightWidth: 0.46 * s, borderBottomWidth: 0.26 * s,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
        }} />
        <View style={abs(0.04, 0.26, 0.92, 0.48)} />
        <View style={{
          position: 'absolute', left: 0.04 * s, top: 0.74 * s, width: 0, height: 0,
          borderLeftWidth: 0.46 * s, borderRightWidth: 0.46 * s, borderTopWidth: 0.26 * s,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: color,
        }} />
      </>)}
      {kind === 'heart' && (<><View style={disc(0, 0.06)} /><View style={disc(0.48, 0.06)} /><View style={diamond(0.21, 0.3, 0.58)} /></>)}
      {kind === 'spade' && (<><View style={diamond(0.25, 0.1, 0.5)} /><View style={disc(0.02, 0.36)} /><View style={disc(0.46, 0.36)} /><View style={stem} /></>)}
      {kind === 'club' && (<><View style={disc(0.24, 0)} /><View style={disc(0, 0.34)} /><View style={disc(0.48, 0.34)} /><View style={stem} /></>)}
      {kind === 'sun' && (<>
        {[0, 45, 90, 135].map((deg) => (
          <View key={deg} style={abs(0, 0.43, 1, 0.14, { borderRadius: 0.07 * s, transform: [{ rotate: `${deg}deg` }] })} />
        ))}
        <View style={disc(0.22, 0.22, 0.56)} />
      </>)}
      {kind === 'moon' && (<>
        <View style={disc(0.06, 0.06, 0.88)} />
        <View style={{ ...disc(0.34, 0.0, 0.74), backgroundColor: bg }} />
      </>)}
      {kind === 'x' && [45, -45].map((deg) => (
        <View key={deg} style={abs(0.02, 0.4, 0.96, 0.2, { borderRadius: 0.1 * s, transform: [{ rotate: `${deg}deg` }] })} />
      ))}
      {s >= 18 && kind !== 'sparkle' && kind !== 'cross' && kind !== 'x' && (
        <View style={{
          position: 'absolute', left: 0.2 * s, top: 0.1 * s, width: 0.34 * s, height: 0.17 * s,
          borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.38)', transform: [{ rotate: '-14deg' }],
        }} />
      )}
    </View>
  );
}

/** Direction triangle drawn with borders (pad buttons, drop/hint arrows). */
export function TriMark({ dir, size, color }: { dir: 'up' | 'down' | 'left' | 'right'; size: number; color: string }) {
  const base = { width: 0, height: 0, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: 'transparent', borderBottomColor: 'transparent' };
  const style = dir === 'up'
    ? { ...base, borderLeftWidth: size / 2, borderRightWidth: size / 2, borderBottomWidth: size * 0.82, borderBottomColor: color }
    : dir === 'down'
      ? { ...base, borderLeftWidth: size / 2, borderRightWidth: size / 2, borderTopWidth: size * 0.82, borderTopColor: color }
      : dir === 'left'
        ? { ...base, borderTopWidth: size / 2, borderBottomWidth: size / 2, borderRightWidth: size * 0.82, borderRightColor: color }
        : { ...base, borderTopWidth: size / 2, borderBottomWidth: size / 2, borderLeftWidth: size * 0.82, borderLeftColor: color };
  return <View pointerEvents="none" style={style} />;
}

/** Circular-arrow mark (restart / rotate pads), mirrored for 'left'. */
export function RotateMark({ dir = 'right', size, color }: { dir?: 'left' | 'right'; size: number; color: string }) {
  const s = size;
  return (
    <View pointerEvents="none" style={{ width: s, height: s, position: 'relative', transform: [{ scaleX: dir === 'left' ? -1 : 1 }] }}>
      <View style={{
        position: 'absolute', left: 0.08 * s, top: 0.08 * s, width: 0.84 * s, height: 0.84 * s,
        borderRadius: 0.42 * s, borderWidth: Math.max(2.5, 0.15 * s), borderColor: color,
        borderTopColor: 'transparent', transform: [{ rotate: '45deg' }],
      }} />
      <View style={{
        position: 'absolute', right: -0.04 * s, top: -0.02 * s, width: 0, height: 0,
        borderTopWidth: 0.3 * s, borderLeftWidth: 0.18 * s, borderRightWidth: 0.18 * s,
        borderTopColor: color, borderLeftColor: 'transparent', borderRightColor: 'transparent',
        transform: [{ rotate: '-35deg' }],
      }} />
    </View>
  );
}
