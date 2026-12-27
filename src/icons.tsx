import React from 'react';
import { View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
/* Own drawn icons (Views/gradients, no emoji/stickers). */
export type IconName='hint'|'undo'|'add'|'trophy'|'palette'|'calendar'|'flame'|'sound'|'mute'|'crown'|'lock'|'star'|'play'|'check';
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
  case 'lock': return box({},<><View style={{width:12*u,height:10*u,borderWidth:3*u,borderColor:'#8E9AAF',borderBottomWidth:0,borderTopLeftRadius:7*u,borderTopRightRadius:7*u}}/><View style={{width:17*u,height:13*u,backgroundColor:'#F5C542',borderRadius:3*u,alignItems:'center',justifyContent:'center'}}><View style={{width:5*u,height:5*u,borderRadius:3*u,backgroundColor:'#083E4A'}}/></View></>);
 }
}
