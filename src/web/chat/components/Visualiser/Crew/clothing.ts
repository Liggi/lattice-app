// What everybody after the first thirteen (utils/cast.ts) wears, on the same
// frame as the coat in crew.ts: the shoulders at -12, the waist at -6 and the
// ground at 0. On the Moon the same clothes go over the suit in fewer parts.
import type { Coat, Figure } from '@/utils/cast'
import type { Pen } from '../Quayside/paint'
import type { Frame } from './acting'
import { wearing } from '../Elsewhere/dress'
import { CLOTH, rim, silver, SKIN, type Ramp } from './palette'

interface Body {
  p:Pen; f:Frame
  c:Ramp; u:Ramp; t:Ramp
  /** How much wider they are, a side. */
  w:number
  /** The ground, from their shoulders' own height. */
  g:number
  /** The middle of the chest. */
  m:number
  back:boolean
}
type Draw=(b:Body)=>void

function trunk({p,w}:Body,c:Ramp,hem=-3):void{
  const h=hem+10
  p.poly(rim,-5-w,-12,4+w,-12,6+w,-8,7+w,hem,-7-w,hem,-6-w,-9)
  p.r(-5-w,-10,11+w*2,h-1,c[0]);p.r(-3-w,-11,9+w*2,h-1,c[1]);p.r(2,-10,3+w,h-1,c[2]);p.r(4+w,-9,1,h-3,c[3])
}
/** Down to the ground, wider at the foot. */
function skirt({p,w}:Body,c:Ramp,top:number,to:number,wide:number):void{
  p.poly(rim,-6-w,top,6+w,top,wide+1,to+1,-wide-1,to+1)
  p.poly(c[1],-5-w,top,5+w,top,wide,to,-wide,to)
  p.poly(c[2],2,top,5+w,top,wide,to,3,to)
  p.line(-3,top+1,-5,to-1,c[0]);p.line(0,top+1,0,to-1,c[0]);p.line(4+w,top+1,wide-1,to-1,c[3])
}
const collar=({p}:Body,c:Ramp,h=2):void=>{p.r(-5,-12-h+1,11,h+1,rim);p.r(-4,-12-h+1,9,h,c[1]);p.r(1,-12-h+1,4,h,c[2])}
const buttons=({p,m,back}:Body,c:string):void=>{if(!back)for(let y=-9;y<-3;y+=2)p.px(m,y,c)}
const belt=({p,w,m,back}:Body,c:Ramp,buckle:string):void=>{p.r(-6-w,-6,13+w*2,2,rim);p.r(-5-w,-6,11+w*2,1,c[1]);if(!back)p.r(m-1,-6,2,2,buckle)}

const HARBOUR:Record<Coat,Draw>={
  jumper:b=>{const {p,c,t,w}=b;trunk(b,c,-2);collar(b,c,3);for(let x=-3-w;x<5+w;x+=2)p.r(x,-9,1,4,c[0]);p.r(-5-w,-8,11+w*2,2,t[2]);for(let x=-4-w;x<6+w;x+=2)p.px(x,-8,t[0])},
  stripes:b=>{const {p,c,u,w}=b;trunk(b,u,-2);for(const y of [-10,-7,-4]){p.r(-5-w,y,11+w*2,2,c[1]);p.r(2,y,4+w,2,c[2])}},
  hoodie:b=>{const {p,c,t,m,back,w}=b;if(!back){p.oval(m?-5:0,-12,m?4:8,3,rim);p.oval(m?-5:0,-12,m?3:7,2,c[1])}trunk(b,c,-2);if(back){p.oval(0,-10,6,4,rim);p.oval(0,-10,5,3,c[1]);p.oval(1,-10,3,2,c[0]);return}p.r(m-3,-6,7,3,c[0]);p.r(m-2,-6,5,1,c[3]);p.r(m-1,-11,1,4,t[3]);p.r(m+2,-11,1,3,t[3]);p.r(-5-w,-3,11+w*2,1,c[0])},
  dungarees:b=>{const {p,c,u,t,m,back,w}=b;trunk(b,u,-2);p.r(-6-w,-6,13+w*2,4,rim);p.r(-5-w,-6,11+w*2,4,c[1]);p.r(2,-6,4+w,3,c[2]);if(back){p.line(-4,-12,3,-6,c[1],2);p.line(3,-12,-4,-6,c[1],2);return}p.r(m-3,-10,7,5,rim);p.r(m-2,-9,5,4,c[1]);p.r(m+1,-9,2,4,c[2]);p.r(m-3,-12,2,3,c[2]);p.r(m+2,-12,2,3,c[2]);p.px(m-2,-9,t[3]);p.px(m+2,-9,t[3]);p.r(m-1,-7,3,1,c[0])},
  dress:b=>{const {p,c,t,u,w,g}=b;trunk(b,c,-5);skirt(b,c,-6,Math.min(-1,g-2),10+w);p.r(-5-w,-7,11+w*2,2,t[1]);p.r(1,-7,4+w,1,t[3]);p.r(-4,-12,9,1,u[2]);for(let x=-8;x<10;x+=3)p.px(x,Math.min(-2,g-3),t[2])},
  robe:b=>{const {p,c,t,w,m,back,g}=b;trunk(b,c,-3);skirt(b,c,-6,g-1,7+w);belt(b,t,t[3]);if(back)return;p.line(m,-12,m,g-2,c[0]);p.line(m+1,-12,m+1,-7,t[2]);p.r(m-1,-6,2,6,t[2])},
  poncho:b=>{const {p,c,t,u,w}=b;trunk(b,u,-2);p.poly(rim,-5,-14,6,-14,12+w,-4,1,0,-11-w,-4);p.poly(c[1],-4,-13,5,-13,10+w,-5,1,-2,-9-w,-5);p.poly(c[2],2,-13,5,-13,10+w,-5,3,-3);for(let x=-8-w;x<=9+w;x+=2){const y=-5+(5-Math.abs(x)*.45|0)*.5;p.px(x,y-1,t[2]);p.px(x+1,y-2,t[3])}p.r(-4,-10,10,1,t[1]);p.r(-4,-13,9,1,u[2])},
  suit:b=>{const {p,c,u,t,m,back,w}=b;trunk(b,c,-2);if(back){p.line(0,-5,0,-3,rim);p.r(-4,-12,9,1,u[2]);return}p.poly(u[2],m-3,-12,m+3,-12,m,-6);p.line(m-3,-12,m-1,-6,c[0]);p.line(m+3,-12,m+1,-6,c[3]);p.r(m,-11,1,4,t[2]);p.r(m-1,-12,3,1,t[2]);p.px(m,-5,c[3]);p.r(m-5<-5-w?-5:m-5,-9,2,1,t[3])},
  labcoat:b=>{const {p,c,u,m,back,t,g}=b;trunk(b,c,Math.min(0,g-1));if(back){p.r(-3,-6,7,1,c[0]);p.line(0,-5,0,-2,c[0]);return}p.poly(u[1],m-2,-12,m+3,-12,m+1,-3,m-1,-3);p.r(m,-11,2,6,u[2]);p.line(m-3,-12,m-1,-7,c[3]);p.r(m+3,-8,2,1,t[1]);p.px(m+4,-9,t[2]);p.r(-4,-5,3,1,c[0])},
  puffer:b=>{const {p,c,t}=b,wide={...b,w:b.w+1};trunk(wide,c,-3);for(const y of [-9,-6])p.r(-6-b.w,y,14+b.w*2,1,c[0]);for(const y of [-11,-8,-5])p.r(1,y,5+b.w,1,c[3]);collar(b,c,3);if(!b.back)p.r(b.m,-12,1,9,t[2])},
  cape:b=>{const {p,c,u,t,m,back,w,g}=b,to=Math.min(-1,g-2),wind=b.f.loose;if(!back){p.poly(rim,-5,-13,5,-13,8,to+1,-12-w-wind,to+1);p.poly(c[0],-4,-12,4,-12,7,to,-11-w-wind,to);p.line(-5,-10,-9-w-wind,to,c[1],2);trunk(b,u,-3);belt(b,c,t[3]);p.poly(rim,-7-w,-13,7+w,-13,8+w,-9,-8-w,-9);p.r(-6-w,-12,13+w*2,3,c[1]);p.r(1,-12,5+w,2,c[2]);p.r(m-1,-12,3,3,t[2]);p.px(m,-12,t[3]);return}p.poly(rim,-6-w,-13,6+w,-13,11+w,to+1,-11-w,to+1);p.poly(c[1],-5-w,-12,5+w,-12,10+w,to,-10-w,to);p.poly(c[2],2,-12,5+w,-12,10+w,to,4,to);for(const x of [-3,1])p.line(x,-11,x*2,to,c[0])},
  apron:b=>{const {p,c,u,m,back,t}=b;trunk(b,u,-3);if(back){p.r(-5,-6,11,1,c[2]);p.r(-2,-7,5,3,rim);p.r(-1,-6,3,1,c[3]);return}p.r(m-4,-10,9,10,rim);p.r(m-3,-9,7,8,c[1]);p.r(m,-9,4,8,c[2]);p.line(m-3,-9,m-2,-12,c[2]);p.line(m+3,-9,m+2,-12,c[3]);p.r(m-2,-5,5,3,c[0]);p.r(m-1,-5,3,1,t[2])},
  waistcoat:b=>{const {p,c,u,m,back,t,w}=b;trunk(b,back?c:u,-2);if(back){p.r(-2,-6,5,1,t[2]);return}p.poly(c[1],-5-w,-11,m-2,-11,m,-6,m,-2,-5-w,-3);p.poly(c[2],m+4,-11,5+w,-11,6+w,-3,m+1,-2,m+1,-6);p.r(m,-11,2,4,u[3]);for(const y of [-6,-4])p.px(m,y,t[3]);p.r(-4,-6,3,1,t[2])},
  wrap:b=>{const {p,c,u,t,m,back,g}=b;trunk(b,c,Math.min(-1,g-2));p.r(-6-b.w,-7,13+b.w*2,4,rim);p.r(-5-b.w,-7,11+b.w*2,3,u[1]);p.r(1,-7,5,2,u[2]);p.r(-5,-6,11,1,t[2]);if(back){p.r(-3,-9,7,6,rim);p.r(-2,-8,5,4,u[2]);return}p.line(m-3,-12,m+2,-8,t[2],2);p.line(m+4,-12,m-1,-8,t[3],2);p.r(m,-12,2,2,t[1])},
  trench:b=>{const {p,c,u,t,m,back,g}=b;trunk(b,c,Math.min(0,g-1));belt(b,t,t[3]);if(back){p.r(-5,-10,11,1,c[0]);p.line(0,-4,0,-1,c[0]);return}p.poly(c[3],m-4,-13,m-1,-12,m-2,-8,m-5,-10);p.poly(c[2],m+2,-13,m+5,-12,m+4,-9,m+2,-9);p.r(m,-12,2,3,u[2]);for(const y of [-8,-4])for(const x of [m-2,m+2])p.px(x,y,t[3])},
  shawl:b=>{const {p,c,u,t,w}=b;trunk(b,u,-2);p.poly(rim,-7-w,-13,7+w,-13,9+w,-7,1,-3,-9-w,-7);p.poly(c[1],-6-w,-12,6+w,-12,8+w,-8,1,-4,-8-w,-8);p.poly(c[2],1,-12,6+w,-12,8+w,-8,2,-5);for(let x=-7-w;x<=8+w;x+=2){const y=-6+(8-Math.abs(x))*.35;p.r(x,y,1,2,t[2])}p.line(-5,-10,1,-7,t[1]);p.line(1,-7,7,-10,t[2])},
  jumpsuit:b=>{const {p,c,t,m,back,w}=b;trunk(b,c,-2);collar(b,c,2);belt(b,t,t[3]);p.r(-5-w,-10,2,4,t[1]);p.r(5+w,-10,1,4,t[2]);if(back){p.r(-2,-10,6,2,t[2]);return}p.r(m,-12,1,6,t[3]);p.r(m+2,-9,2,2,t[2])},
  tunic:b=>{const {p,c,t,m,back,w,g}=b,to=Math.min(-1,g-2);trunk(b,c,to);p.r(-6-w,to-2,13+w*2,2,t[1]);for(let x=-5-w;x<6+w;x+=2)p.px(x,to-2,t[3]);if(back)return;p.r(m-1,-12,3,6,t[1]);p.r(m,-12,1,6,t[3]);p.px(m-1,-8,t[3]);p.px(m+1,-8,t[3])},
  cardigan:b=>{const {p,c,u,m,back,t,w}=b;trunk(b,c,-1);if(back){p.r(-5,-3,11,1,c[0]);return}p.poly(u[1],m-2,-12,m+3,-12,m+2,-2,m-1,-2);p.r(m+1,-11,1,8,u[2]);p.r(m-2,-10,1,8,c[3]);p.r(m-5<-4-w?-4:m-4,-5,2,1,c[0]);buttons({...b,m:m-2},t[3])},
  sash:b=>{const {p,c,u,t,w,g,m}=b,to=Math.min(-1,g-2);trunk(b,u,-4);skirt(b,c,-6,to,8+w);p.line(-5-w,-6,m+3,-13,rim,5);p.line(-4-w,-6,m+3,-12,c[1],3);p.line(-3-w,-6,m+4,-12,c[2]);p.line(-5-w,-7,m+2,-13,t[2]);p.poly(rim,-7-w,-10,-4-w,-10,-7-w-b.f.loose,to,-12-w-b.f.loose,to-1);p.poly(c[2],-7-w,-9,-5-w,-9,-8-w-b.f.loose,to-1,-11-w-b.f.loose,to-2);p.r(-8,to-1,17,1,t[2])},
}

const panel=({p,w,back}:Body,c:Ramp,to:number):void=>{p.poly(rim,-6-w,-6,7+w,-6,9+w,to+1,-9-w,to+1);p.poly(c[1],-5-w,-6,6+w,-6,8+w,to,-8-w,to);p.poly(c[2],1,-6,6+w,-6,8+w,to,2,to);if(!back)p.line(1,-5,1,to,c[0])}
const mantle=({p,w}:Body,c:Ramp,t:Ramp):void=>{p.r(-7-w,-13,15+w*2,5,rim);p.r(-6-w,-12,13+w*2,3,c[1]);p.r(1,-12,6+w,2,c[2]);p.r(-6-w,-9,13+w*2,1,t[2])}
const chest=({p,w,back}:Body,c:Ramp,u:Ramp):void=>{p.r(-5-w,-11,11+w*2,6,c[1]);p.r(1,-11,5+w,5,c[2]);p.r(4+w,-10,1,4,c[3]);if(!back)p.r(0,-11,3,3,u[2])}
/** Over the suit, by its shape: what hangs from the waist, what lies on the shoulders and what is across the front. */
const MOON:Record<Coat,Draw>={
  jumper:b=>{chest(b,b.c,b.t);collar(b,b.c,3)}, stripes:({p,c,w})=>{for(const y of [-10,-7,-4]){p.r(-5-w,y,11+w*2,2,c[1]);p.r(2,y,4+w,2,c[2])}},
  hoodie:b=>{chest(b,b.c,b.t);mantle(b,b.c,b.c)}, dungarees:b=>{panel(b,b.c,-2);if(!b.back){b.p.r(b.m-3,-10,7,4,b.c[1]);b.p.r(b.m,-10,3,4,b.c[2])}},
  dress:b=>{chest(b,b.c,b.u);panel(b,b.c,-2)}, robe:b=>{chest(b,b.c,b.t);panel(b,b.c,Math.min(0,b.g-1));belt(b,b.t,b.t[3])},
  poncho:b=>HARBOUR.poncho(b), suit:b=>{chest(b,b.c,b.u);if(!b.back)b.p.r(b.m,-11,1,5,b.t[2])},
  labcoat:b=>{panel(b,b.c,-1);if(!b.back)b.p.r(b.m-1,-11,3,5,b.u[1])}, puffer:({p,c,w})=>{for(const y of [-11,-8,-5]){p.r(-7-w,y-1,15+w*2,4,rim);p.r(-6-w,y,13+w*2,2,c[1]);p.r(1,y,6+w,1,c[3])}},
  cape:b=>{HARBOUR.cape({...b,u:silver})}, apron:b=>HARBOUR.apron({...b,u:silver}),
  waistcoat:b=>HARBOUR.waistcoat({...b,u:silver}), wrap:b=>{chest(b,b.c,b.t);panel(b,b.c,-2);b.p.r(-5-b.w,-7,11+b.w*2,3,b.u[1]);b.p.r(-5-b.w,-6,11+b.w*2,1,b.t[2])},
  trench:b=>{chest(b,b.c,b.u);panel(b,b.c,-1);belt(b,b.t,b.t[3])}, shawl:b=>HARBOUR.shawl({...b,u:silver}),
  jumpsuit:b=>HARBOUR.jumpsuit(b), tunic:b=>{chest(b,b.c,b.t);panel(b,b.c,-3);b.p.r(-7-b.w,-4,15+b.w*2,1,b.t[2])},
  cardigan:b=>{const {p,c,m,w,back}=b;p.r(-5-w,-11,back?11+w*2:m+3+w,9,c[1]);if(!back)p.r(m+3,-11,3+w,9,c[2])}, sash:b=>HARBOUR.sash({...b,u:silver}),
}

function extras(b:Body,who:Figure,moon:boolean):void{
  const {p,t,c,m,back,f,w}=b,{r,line,oval,px}=p
  switch(who.extra){
    case 'scarf':{const v=f.loose;line(-4,-11,-12,-8+v,rim,4);line(-4,-11,-12,-9+v,t[1],2);line(-4,-11,-12,-9+v,t[2]);r(-6,-14,13,4,rim);r(-5,-13,11,2,t[1]);r(0,-13,6,1,t[2]);r(3,-13,2,1,t[3]);break}
    case 'bow':if(back)break;p.poly(rim,m-5,-14,m,-12,m+5,-14,m+5,-8,m,-10,m-5,-8);p.poly(t[2],m-4,-13,m,-11,m+4,-13,m+4,-9,m,-11,m-4,-9);px(m,-11,t[0]);break
    case 'beads':for(let i=-3;i<=3;i++)if(!back)oval(m+i*1.4,-8-Math.abs(i),1,1,i%2?t[2]:'#ffd75b');break
    case 'satchel':line(-4,-12,5,-6,rim,3);line(-4,-12,5,-6,'#d99358');r(4+w,-7,6,7,rim);r(5+w,-6,4,5,'#a5563c');r(5+w,-6,4,2,'#f0a060');break
    case 'backpack':if(back){r(-6,-12,13,11,rim);r(-5,-11,11,9,t[1]);r(1,-11,5,7,t[2]);r(-3,-7,7,4,c[1])}else if(m){r(-13-w,-13,8,12,rim);r(-12-w,-12,6,10,t[1]);r(-12-w,-12,6,2,t[2]);r(-12-w,-6,4,3,c[1])}else{r(-5,-12,2,7,t[1]);r(4,-12,2,7,t[2])}break
    case 'flower':if(!back){oval(m+4,-10,2,2,rim);oval(m+4,-10,1,1,t[3]);px(m+4,-10,'#e8475a')}break
    case 'camera':if(back)break;line(-3,-12,m,-7,rim);line(5,-12,m+1,-7,rim);r(m-3,-8,7,5,rim);r(m-2,-7,5,3,moon?silver[2]:'#5a5a78');px(m,-6,'#8ff1ec');break
    case 'pendant':if(back)break;line(-3,-12,m,-7,'#ffd75b');line(4,-12,m,-7,'#ffd75b');r(m-1,-8,3,3,rim);px(m,-7,'#69ffe1');break
  }
}

/** Their body, from the shoulders to the hem. */
export function clothing(p:Pen,who:Figure,f:Frame,moon:boolean):void{
  const own=wearing()?.wardrobe
  if(own){own.clothing(p,who,f);return}
  const {view}=f,b:Body={p,f,c:CLOTH[who.cloth],u:CLOTH[who.under],t:CLOTH[who.trim],w:who.build??0,g:(who.height??0),m:view==='side'?3:view==='near'?2:0,back:view==='away'}
  if(moon)MOON[who.coat](b)
  else HARBOUR[who.coat](b)
  extras(b,who,moon)
}

/** Their sleeves, from the shoulder and from the elbow. */
const OVER_SHIRT:readonly Coat[]=['dungarees','apron','waistcoat','cape','poncho','shawl','sash']
const SHORT:readonly Coat[]=['dungarees','dress','apron','sash','poncho']
export function sleeves(who:Figure,moon:boolean):readonly [Ramp,Ramp]{
  const own=wearing()?.wardrobe
  if(own)return own.sleeves(who)
  const upper=CLOTH[OVER_SHIRT.includes(who.coat)?who.under:who.cloth]
  if(moon)return [upper,silver]
  return [upper,SHORT.includes(who.coat)&&who.build!==1?SKIN[who.skin]:upper]
}
/** What their legs are in, where it isn't the same dark cloth as everybody's. */
export const legs=(who:Figure):Ramp|null=>wearing()?.wardrobe?wearing()!.wardrobe!.legs?.(who)??null:who.coat==='dungarees'||who.coat==='jumpsuit'?CLOTH[who.cloth]:who.coat==='suit'?CLOTH[who.cloth]:null
