// The heads of everybody after the first thirteen (utils/cast.ts): hair, hats
// and what is on a face, each drawn once and worn by whoever has it. As in
// portrait.ts, all directions are the actor's own and the light is from the
// right. What somebody is known by goes with them to the Moon, so there they
// have a headset over it and no helmet.
import type { Beard, Figure, Glasses, Hair, Hat } from '@/utils/cast'
import type { Pen } from '../Quayside/paint'
import { CLOTH, HAIR, rim, silver, SKIN, type Ramp } from './palette'
import { wearing } from '../Elsewhere/dress'
import type { Look } from './portrait'

interface Head {
  p:Pen; look:Look; moon:boolean
  /** Their hair, skin, and the hat's own cloth and band. */
  h:Ramp; s:Ramp; c:Ramp; t:Ramp
  front:boolean; back:boolean
  /** The two edges of the face, and how far its middle is to the right. */
  L:number; R:number; d:number
}
type Draw=(k:Head)=>void
const headOf=(p:Pen,who:Figure,look:Look,moon:boolean):Head=>{
  const {view}=look,front=view==='forward',back=view==='away'
  return {p,look,moon,h:HAIR[who.tint],s:SKIN[who.skin],c:CLOTH[who.hatCloth??who.cloth],t:CLOTH[who.trim],front,back,
    L:front||back?-6:view==='near'?-3:0,R:front||back?6:7,d:front||back?0:view==='near'?2:4}
}

/** A round of hair or cloth, with the light on its upper right. */
function mass({p}:Head,h:Ramp,x:number,y:number,rx:number,ry:number):void{
  const {oval,r}=p
  oval(x,y,rx+1,ry+1,rim);oval(x,y,rx,ry,h[0]);oval(x+1,y-1,rx-1,ry-1,h[1])
  if(rx>2)oval(x+Math.ceil(rx*.35),y-Math.ceil(ry*.4),Math.floor(rx*.45),Math.floor(ry*.4),h[2])
  else r(x,y-ry+1,2,1,h[2])
  r(x+1,y-ry+(ry>3?1:0),Math.max(1,rx>>1),1,h[3])
}
/** A fall of hair from `y` to `to`, `w` wide. */
function fall({p}:Head,h:Ramp,x:number,y:number,w:number,to:number,lit=1):void{
  p.r(x-1,y,w+2,to-y+1,rim);p.r(x,y,w,to-y,h[lit]);p.r(x,to-2,w,2,h[0])
  p.r(x+w-1,y,1,to-y-2,h[Math.min(3,lit+1)]);if(w>3)p.r(x+1,y+1,1,to-y-2,h[0])
}
/** The two sides of the head hair can hang from. From an angle the far one is behind the face. */
const sides=({front,back,L}:Head):number[]=>front||back?[-9,7]:[L-6]
/** A coil over an ear. */
function bun(k:Head,x:number):void{
  const {p,h}=k
  mass(k,h,x,0,4,4);p.line(x-2,1,x+1,2,h[0]);p.line(x-2,-1,x+1,-2,h[2]);p.r(x,0,1,1,h[0])
}
/** Strands woven down from one point to another. */
function woven({p}:Head,h:Ramp,x:number,y:number,a:number,b:number,tie:string):void{
  const n=Math.max(1,Math.round((b-y)/3))
  for(let i=0;i<=n;i++){
    const u=x+(a-x)*i/n,v=y+(b-y)*i/n
    p.oval(u,v,3,2,rim);p.oval(u,v,2,1,h[1+i%2]);p.px(u+1,v-1,h[3])
  }
  p.r(a-2,b,4,2,tie);p.r(a-1,b+2,2,1,h[2])
}
function skull({p,back}:Head,h:Ramp):void{
  const {oval,r,line}=p
  oval(0,-2,8,8,rim);oval(0,-2,7,7,h[0]);oval(1,-4,6,5,h[1]);oval(2,-5,5,4,h[2]);r(0,-9,4,1,h[3]);r(4,-8,2,1,h[3])
  line(-6,-5,-4,-7,h[2])
  if(!back)return
  r(-6,0,12,4,h[1]);r(-5,3,10,2,h[0])
}
/** The strands that show from behind. */
function nape({p}:Head,h:Ramp):void{
  for(const [x,u,a,b,c] of [[-5,-6,-5,3,0],[-3,-6,-4,3,1],[-2,-7,-2,4,0],[0,-7,0,3,2],[2,-7,2,4,1],[4,-6,4,3,2],[5,-4,5,2,0]])p.line(x,a,u,b,h[c])
  p.r(1,-9,4,1,h[3]);p.r(3,-7,2,2,h[3])
}
/** Skin where hair would be, and an ear on each side. */
function bare(k:Head):void{
  const {p,s,back,front,L}=k,{oval,r,px}=p
  oval(0,-2,8,8,rim);oval(0,-2,7,7,s[1]);oval(1,-4,6,5,s[2]);r(2,-8,3,2,s[3]);px(5,-7,s[3])
  if(back){r(-6,0,12,3,s[1]);r(-5,3,10,2,s[0]);r(-3,2,7,1,s[0])}
  if(front||back)for(const x of [-9,7]){r(x,-2,3,5,rim);r(x+(x<0?1:0),-1,2,3,s[x<0?1:2])}
  else r(L-3,-6,3,6,s[1])
}
/** Their own hair cut close, over the sides of the head. */
const shaved=({s,h}:Head):Ramp=>[s[0],mixed(s[1],h[0]),mixed(s[1],h[1]),s[2]]
const mixed=(a:string,b:string):string=>'#'+[1,3,5].map(i=>Math.round((parseInt(a.slice(i,i+2),16)+parseInt(b.slice(i,i+2),16))/2).toString(16).padStart(2,'0')).join('')

// What falls over the brow. The eyes are from -1 down, and nothing here reaches them.
const straight:Draw=({p,h,L,R})=>{const w=R-L+3;p.r(L-1,-8,w,5,h[1]);p.r(L,-8,w-2,1,h[2]);p.r(L-1,-3,w,1,h[0]);for(let x=L+1;x<R;x+=3)p.r(x,-7,1,4,h[2]);p.r(R-4,-7,3,1,h[3])}
const swept:Draw=({p,h,L,R})=>{p.r(L-1,-7,R-L+3,3,h[1]);p.line(R,-6,L,-2,h[0],2);p.line(R,-7,L,-3,h[1],2);p.line(R,-7,L+1,-4,h[2]);p.r(R-3,-7,3,1,h[3]);p.r(L-1,-4,2,4,h[1])}
const parted:Draw=({p,h,L,R,d})=>{p.r(L-1,-7,R-L+3,2,h[1]);p.line(d,-7,L-1,-1,h[1],2);p.line(d,-7,L,-3,h[2]);p.line(d+1,-7,R,-2,h[2],2);p.line(d+2,-7,R,-4,h[3]);p.px(d,-7,h[0])}
const curls:Draw=k=>{const {p,h,L,R}=k;for(let x=L;x<=R;x+=3){p.oval(x,-5+(x&1),2,2,h[0]);p.oval(x,-6+(x&1),2,1,h[1]);p.r(x,-7+(x&1),2,1,h[2]);p.px(x+1,-7+(x&1),h[3])}}
const high:Draw=({p,h,L,R})=>{p.r(L-1,-7,R-L+3,2,h[1]);p.r(L+1,-7,R-L-1,1,h[2]);p.px(L-1,-5,h[0]);p.px(R,-5,h[0])}
const tufts:Draw=({p,h,L,R})=>{p.r(L-1,-7,R-L+3,2,h[1]);for(let x=L;x<R;x+=4){p.poly(h[1],x,-6,x+4,-6,x+1,-2);p.px(x+1,-5,h[2])}p.r(R-4,-7,3,1,h[3])}
const lock:Draw=({p,h,L,R})=>{p.r(L-1,-7,2,6,h[1]);p.r(R-1,-7,2,3,h[1])}

interface Style {behind?:Draw;over?:Draw;/** Drawn over the back of the head, from behind. */nape?:Draw;/** What is on the head itself. */top?:'hair'|'shaved'|'bare'}
const STYLES:Record<Hair,Style>={
  crop:{over:high},
  bald:{top:'bare'},
  afro:{behind:k=>{mass(k,k.h,k.d?-1:0,-5,12,10);for(const [x,y] of [[-10,-10],[-4,-14],[5,-14],[10,-9],[-12,-3],[11,-2]])k.p.oval(x,y,2,2,k.h[1]);k.p.r(4,-13,3,2,k.h[2]);k.p.r(8,-9,2,2,k.h[2])},over:k=>{curls(k)}},
  long:{behind:k=>{for(const x of sides(k))fall(k,k.h,x,-5,k.front||k.back?3:8,10)},over:k=>{parted(k);if(!k.front)k.p.r(k.L-3,-4,2,9,k.h[1])},nape:k=>{fall(k,k.h,-8,-3,16,11);for(const x of [-5,-2,1,4])k.p.r(x,-4,1,13,k.h[x>0?2:0])}},
  bob:{behind:k=>{for(const x of sides(k)){fall(k,k.h,x,-5,k.front||k.back?3:7,5);if(k.front)k.p.r(x<0?-11:9,2,3,3,k.h[x<0?1:2])}},over:straight,nape:k=>fall(k,k.h,-9,-4,18,5)},
  bun:{behind:k=>{mass(k,k.h,k.front||k.back?0:-2,-13,4,4);k.p.r(k.front||k.back?-3:-5,-10,7,1,k.t[2])},over:high,nape:k=>nape(k,k.h)},
  pony:{behind:k=>{const x=k.front||k.back?-9:-10,w=k.look.loose;mass(k,k.h,x,-7,3,3);fall(k,k.h,x-3-w,-5,4,7);k.p.r(x+1,-7,2,3,k.t[2])},over:swept,nape:k=>nape(k,k.h)},
  braids:{behind:k=>{const w=k.look.loose;for(const x of k.front||k.back?[-8,8]:[-7])woven(k,k.h,x,2,x+Math.sign(x)+w,10,k.t[2])},over:parted,nape:k=>{nape(k,k.h);k.p.line(0,-8,0,4,k.s[1])}},
  mohawk:{top:'shaved',behind:k=>{const {p,h,front,back}=k;if(front||back){p.poly(rim,-4,-6,-5,-15,0,-18,4,-15,4,-6);p.poly(h[1],-3,-6,-4,-14,0,-17,3,-14,3,-6);p.r(0,-16,2,9,h[2]);p.r(1,-16,1,4,h[3])}else{p.poly(rim,-11,-1,-12,-9,-6,-16,2,-18,8,-14,8,-6);p.poly(h[1],-9,-2,-10,-9,-5,-14,2,-16,6,-13,6,-6);for(const [x,y] of [[-8,-10],[-4,-13],[0,-15],[4,-14]])p.line(x,y,x+1,-7,h[2]);p.r(0,-15,5,1,h[3])}},over:({p,h,d})=>{p.r(d-2,-9,4,4,h[1]);p.r(d,-9,2,3,h[2])},nape:({p,h})=>{p.r(-2,-9,5,13,h[1]);p.r(0,-9,2,12,h[2])}},
  mop:{behind:k=>{mass(k,k.h,k.d?-1:0,-5,9,7);for(const [x,y] of [[-8,-9],[-3,-12],[3,-12],[8,-8],[-9,-3],[8,-3]])mass(k,k.h,x,y,2,2)},over:k=>{curls(k);k.p.r(k.L-1,-4,2,4,k.h[1])},nape:k=>{for(const [x,y] of [[-5,2],[0,3],[5,2],[-3,-2],[3,-2]])mass(k,k.h,x,y,2,2)}},
  spikes:{behind:({p,h,look})=>{const w=look.loose;for(const [x,y,a,b] of [[-7,-3,-13,-7],[-6,-6,-11,-13],[-3,-8,-5,-16],[1,-8,3,-17],[5,-7,10,-15],[7,-4,12,-8]]){p.poly(rim,x-3,y+2,x+4,y+2,a+w+1,b-1,a+w-1,b-1);p.poly(h[1],x-2,y+2,x+3,y+2,a+w,b+1);p.line(x+1,y+1,a+w,b+2,h[2]);p.px(a+w,b+1,h[3])}},over:tufts,nape:k=>nape(k,k.h)},
  quiff:{behind:k=>{const x=k.d+1;mass(k,k.h,x-3,-9,6,4)},over:k=>{const {p,h,d,L,R}=k;high(k);p.poly(rim,L-1,-6,L,-13,d+1,-16,R+3,-14,R+4,-9,R,-6);p.poly(h[1],L,-6,L+1,-12,d+1,-15,R+2,-13,R+3,-9,R-1,-6);p.line(L+2,-9,R,-13,h[2],2);p.line(L+3,-11,R,-14,h[3]);p.line(L+2,-7,R+1,-9,h[0])},nape:k=>nape(k,k.h)},
  flat:{behind:({p,h})=>{p.poly(rim,-9,-4,-10,-13,-8,-15,8,-15,10,-13,9,-4);p.poly(h[1],-8,-4,-8,-12,-7,-14,7,-14,8,-12,8,-4);p.r(-6,-13,13,2,h[2]);p.r(1,-14,6,1,h[3]);for(let x=-7;x<8;x+=3)for(let y=-11;y<-5;y+=3)p.px(x+(y&1),y,h[x>1?3:0])},over:({p,h,L,R})=>{p.r(L-1,-8,R-L+3,3,h[1]);p.r(L-1,-5,R-L+3,1,h[0]);p.r(R-2,-8,2,2,h[2])},nape:({p,h})=>{p.r(-7,-9,14,8,h[1]);p.r(-7,-1,14,3,h[0]);p.r(2,-9,4,7,h[2])}},
  dreads:{behind:k=>{const {p,h,front,back,look}=k,at=front||back?[-9,-7,7,9]:[-11,-9,-7,-5];mass(k,h,front||back?0:-1,-8,7,4);at.forEach((x,i)=>{const to=6+(i*5)%4+look.loose;p.r(x-1,-6,4,to+7,rim);p.r(x,-5,2,to+5,h[1]);for(let y=-4;y<to;y+=3)p.r(x,y,2,1,h[0]);p.px(x+1,-4,h[3]);p.r(x,to-2,2,1,k.t[2])})},over:({p,h,L,R})=>{p.r(L-1,-8,R-L+3,3,h[1]);for(let x=L-1;x<=R;x+=3){p.r(x,-7,2,4,h[1]);p.px(x+1,-7,h[2]);p.px(x+1,-5,h[3])}},nape:({p,h})=>{for(let x=-8;x<8;x+=3){p.r(x-1,-4,4,12,rim);p.r(x,-5,2,11+(x&1),h[1]);p.r(x+1,-5,1,9,h[2])}}},
  puffs:{behind:k=>{for(const x of k.front||k.back?[-9,9]:[-8,5]){mass(k,k.h,x,-10,5,5);k.p.r(x>0?x-5:x+3,-8,2,3,k.t[2])}},over:parted,nape:k=>{nape(k,k.h);k.p.line(0,-8,0,4,k.s[1])}},
  spacebuns:{behind:k=>{for(const x of k.front||k.back?[-6,6]:[-6,4]){mass(k,k.h,x,-12,3,3);k.p.r(x-2,-9,5,1,k.t[2])}},over:straight,nape:k=>nape(k,k.h)},
  waves:{behind:k=>{const {p,h,front,back}=k;for(const side of front||back?[-1,1]:[-1])for(let i=0;i<4;i++){const x=side*(8+(i>1?2:0)+(i%2));p.oval(x,-5+i*4,4,3,rim);p.oval(x,-5+i*4,3,2,h[1]);p.r(x,-7+i*4,2,2,h[2]);p.px(x+1,-7+i*4,h[3])}},over:k=>{swept(k);if(!k.front){k.p.r(k.L-3,-4,3,9,k.h[1]);k.p.r(k.L-2,-3,1,7,k.h[2])}},nape:k=>{for(let i=0;i<3;i++)for(let x=-8;x<=8;x+=4){k.p.oval(x,-2+i*4,3,2,k.h[i%2]);k.p.r(x,-4+i*4,2,1,k.h[2])}}},
  monk:{top:'bare',behind:k=>{for(const x of k.front||k.back?[-8,8]:[-6])mass(k,k.h,x,0,3,4)},over:k=>{if(!k.front){mass(k,k.h,k.L-4,-1,2,3)}},nape:k=>{for(const x of [-6,-2,2,6])mass(k,k.h,x,1,2,2)}},
  bowl:{behind:({p,h})=>{p.oval(0,-6,10,8,rim);p.r(-10,-6,20,5,rim);p.oval(0,-6,9,7,h[1]);p.r(-9,-6,18,4,h[1])},over:({p,h,L,R})=>{const x=-9;p.r(x-1,-7,19,6,rim);p.oval(0,-7,9,6,h[1]);p.r(x,-7,18,5,h[1]);p.r(x,-3,18,1,h[0]);p.oval(3,-9,5,2,h[2]);p.r(2,-12,4,1,h[3]);for(let i=L;i<R;i+=3)p.r(i,-6,1,3,h[2])},nape:({p,h})=>{p.r(-9,-6,18,7,h[1]);p.r(-9,1,18,1,h[0]);p.r(2,-7,4,6,h[2]);for(const x of [-6,-2])p.r(x,-5,1,5,h[0])}},
  plait:{behind:k=>{if(!k.front)woven(k,k.h,-7,1,-10+k.look.loose,9,k.t[2])},over:k=>{parted(k);if(k.front)woven(k,k.h,-7,3,-6,10,k.t[2])},nape:k=>{nape(k,k.h);woven(k,k.h,0,3,k.look.loose,15,k.t[2])}},
  sweep:{top:'shaved',behind:k=>{if(k.front)fall(k,k.h,6,-6,5,9,2);else if(!k.back)mass(k,k.h,3,-8,7,4)},over:k=>{const {p,h,L,R,front}=k;p.poly(rim,L-1,-6,L,-11,2,-14,R+3,-10,R+4,-2,R+1,-2);p.poly(h[1],L,-6,L+1,-10,2,-13,R+2,-9,R+3,-3,R+1,-3);p.line(L+2,-9,R,-10,h[2],2);p.r(1,-12,5,1,h[3]);if(front)p.r(6,-5,4,11,h[1]);else p.r(R,-5,3,9,h[1]);p.r(R+1,-5,1,8,h[2])},nape:({p,h})=>{p.poly(rim,-3,-9,9,-9,11,8,4,9,1,2);p.poly(h[1],-3,-9,8,-9,10,7,5,8,2,1);p.r(5,-7,2,13,h[2]);p.line(-1,-7,4,6,h[0])}},
  topknot:{top:'shaved',behind:k=>{const x=k.front||k.back?0:-3;mass(k,k.h,x,-13,3,3);k.p.r(x-2,-10,5,2,k.t[2])},over:({p,h,L,R})=>{p.r(L,-9,R-L+1,3,h[1]);for(let x=L+1;x<R;x+=2)p.px(x,-7,h[2]);p.r(R-4,-9,3,1,h[3])},nape:({p,h})=>{p.r(-5,-9,11,5,h[1]);p.r(0,-9,2,5,h[2])}},
  beehive:{behind:k=>{const {p,h}=k,x=k.d?-1:0;mass(k,h,x,-9,8,8);for(const y of [-14,-10,-6])p.line(x-7,y+1,x+6,y-1,h[0]);p.r(x-6,-9,13,2,k.t[1]);p.r(x+1,-9,5,1,k.t[3])},over:swept,nape:k=>{for(const y of [-4,-1,2])k.p.line(-6,y+1,6,y-1,k.h[0]);k.p.r(2,-6,3,7,k.h[2])}},
  windswept:{behind:({p,h,look,front,back})=>{const w=look.loose,x=front||back?-1:0;p.poly(rim,4,-12,-6,-13,-15-w,-9,-11,-6,-15-w,-1,-9,2,-3,3);p.poly(h[1],4,-10,-6,-11,-13-w,-8,-9,-6,-13-w,-1,-8,1,-3,2);p.line(x,-10,-12-w,-8,h[2]);p.line(-2,-5,-12-w,-2,h[2]);p.line(2,-11,-6,-11,h[3])},over:({p,h,L,R})=>{p.r(L-1,-8,R-L+3,3,h[1]);p.line(R+1,-6,L-3,-9,h[2],2);p.line(R,-7,L,-9,h[3]);p.r(L-2,-5,3,3,h[1])},nape:k=>nape(k,k.h)},
  curtain:{behind:k=>{for(const x of k.front||k.back?[-9,6]:[-9])fall(k,k.h,x,-6,k.front||k.back?4:6,2)},over:k=>{const {p,h,d,L,R,front}=k;parted(k);p.oval(d-3,-9,4,3,h[1]);p.oval(d+4,-9,4,3,h[1]);p.r(d-4,-11,4,1,h[2]);p.r(d+3,-11,4,1,h[3]);p.line(d,-12,d,-7,h[0]);p.r(L-1,-4,2,5,h[1]);if(front)p.r(R,-4,2,5,h[2])},nape:k=>{nape(k,k.h);fall(k,k.h,-8,-2,16,4)}},
  triangle:{behind:({p,h})=>{p.poly(rim,-5,-11,5,-11,15,4,10,6,-10,6,-15,4);p.poly(h[1],-5,-10,5,-10,13,3,9,5,-9,5,-13,3);p.poly(h[2],2,-10,5,-10,13,3,8,2);for(const [x,a] of [[-3,-10],[-1,-6],[2,7]])p.line(x,-8,a,4,h[0]);p.line(5,-8,11,1,h[3])},over:straight,nape:({p,h})=>{p.poly(h[1],-6,-6,6,-6,13,3,9,5,-9,5,-13,3);p.poly(h[2],2,-6,6,-6,12,3,5,4);for(const [x,a] of [[-4,-9],[-1,-3],[2,4]])p.line(x,-5,a,4,h[0])}},
  mullet:{behind:k=>{const {p,h,look}=k,w=look.loose;if(k.front||k.back){fall(k,h,-9,-1,4,9);fall(k,h,6,-1,3,9,2)}else{p.poly(rim,-8,-5,-2,-5,-3,8,-9,11,-14-w,9);p.poly(h[1],-7,-4,-3,-4,-4,7,-9,9,-12-w,8);p.line(-6,-2,-10-w,8,h[2]);p.line(-4,0,-6,7,h[0])}},over:tufts,nape:k=>{nape(k,k.h);k.p.poly(rim,-8,0,8,0,6,11,3,8,0,12,-3,8,-6,11);k.p.poly(k.h[1],-7,0,7,0,5,9,3,6,0,10,-3,6,-5,9);k.p.r(2,0,3,6,k.h[2])}},
  sidebuns:{behind:k=>{if(k.front||k.back)for(const x of [-10,10])bun(k,x)},over:k=>{parted(k);if(!k.front)bun(k,k.L-4)},nape:k=>{nape(k,k.h);k.p.line(0,-8,0,4,k.s[1])}},
  twists:{behind:({p,h,front,back,look})=>{const w=look.loose;for(const [x,a] of front||back?[[-4,-10],[4,10]]:[[-4,-9],[4,7]])for(let i=0;i<4;i++){const u=x+(a-x)*i/3+(i===3?w:0),v=-8-Math.round(i*2.3),n=3-(i>1?1:0);p.oval(u,v,n+1,3,rim);p.oval(u,v,n,2,h[1+i%2]);p.px(u+1,v-1,h[3])}},over:swept,nape:k=>nape(k,k.h)},
  rolls:{behind:k=>{for(const x of k.front||k.back?[-6,6]:[-5,4]){mass(k,k.h,x,-10,5,4);k.p.oval(x,-10,2,1,rim);k.p.oval(x,-10,1,0,k.h[2])}for(const x of sides(k))fall(k,k.h,k.front||k.back?x:x+1,0,k.front||k.back?3:5,7)},over:high,nape:k=>fall(k,k.h,-8,-1,16,7)},
  crownbraid:{over:k=>{const {p,h,L,R}=k;parted(k);for(let x=L-2,i=0;x<=R+2;x+=3,i++){const y=-9-Math.round(3*(1-((x-(L+R)/2)/((R-L)/2+3))**2));p.oval(x,y,3,3,rim)}for(let x=L-2,i=0;x<=R+2;x+=3,i++){const y=-9-Math.round(3*(1-((x-(L+R)/2)/((R-L)/2+3))**2));p.oval(x,y,2,2,h[1+i%2]);p.px(x+1,y-1,h[3])}if(!k.front)mass(k,h,L-4,1,3,3)},nape:k=>{nape(k,k.h);for(let x=-8,i=0;x<=8;x+=4,i++){k.p.oval(x,-8,2,2,k.h[1+i%2]);k.p.px(x+1,-9,k.h[3])}}},
  highpony:{behind:k=>{const {p,h,t,look}=k,w=look.loose,x=k.front||k.back?0:-3;p.poly(rim,x-2,-9,x-4,-16,x+1,-18,x-5,-18,x-11,-15,x-11-w,-4,x-10-w,2,x-8,-6,x-6,-12,x+2,-9);mass(k,h,x-5,-13,6,4);p.poly(h[1],x-10,-13,x-11-w,-4,x-10-w,1,x-8,-6,x-6,-11);p.line(x-9,-11,x-10-w,-3,h[2]);p.r(x-2,-11,4,3,t[2])},over:high,nape:k=>nape(k,k.h)},
}

interface Worn {behind?:Draw;/** Over the brow, and under it from behind. */on:Draw;/** It goes round the face, and so isn't cut off at the brow. */round?:boolean;/** All of the hair is under it. */hides?:boolean}
/** The round of a hat, which stops at the brow, or its underside would come down over the eyes. */
const dome=(k:Head,rx=8,ry=6,y=-6):void=>{
  const {p,c,back}=k,{g}=p
  g.save()
  if(!back){g.beginPath();g.rect(-24,-24,48,21);g.clip()}
  p.oval(0,y,rx+1,ry+1,rim);p.oval(0,y,rx,ry,c[0]);p.oval(1,y-1,rx-1,ry-1,c[1]);p.oval(3,y-2,rx>>1,ry>>1,c[2]);p.r(1,y-ry+1,4,1,c[3])
  g.restore()
}
/** A flat brim from `a` to `b`. */
const brim=({p}:Head,c:Ramp,a:number,b:number,y=-5,h=2):void=>{p.r(a,y-1,b-a+1,h+2,rim);p.r(a+1,y,b-a-1,h,c[1]);p.r(a+3,y,b-a-4,1,c[2]);p.r(b-6,y,4,1,c[3])}
const HATS:Record<Hat,Worn>={
  hijab:{hides:true,round:true,behind:k=>{const {p,c}=k;mass(k,c,k.d?-1:0,-3,10,9);p.poly(rim,-10,1,9,1,8,7,4,10,-5,10,-10,6);p.poly(c[1],-9,1,8,1,7,6,3,9,-4,9,-9,5);p.r(2,7,5,1,c[2])},on:({p,c,L,R,back})=>{if(back){p.oval(0,-3,9,8,c[1]);p.oval(3,-6,4,3,c[2]);p.poly(c[1],-8,2,8,2,8,9,-8,9);p.line(-5,-6,-2,8,c[0]);p.line(3,-2,1,8,c[0]);return}p.r(L-3,-8,R-L+6,4,c[1]);p.r(L-1,-8,R-L+2,2,c[2]);p.r(L-1,-4,R-L+2,1,c[0]);p.r(L-3,-5,2,11,c[1]);p.r(L-1,-3,1,7,c[0]);p.r(R,-5,2,11,c[2]);p.r(L-2,5,R-L+4,4,c[1]);p.line(L,6,R,7,c[2]);p.r(R-5,-8,4,1,c[3]);p.line(L-1,8,R,5,c[0])}},
  turban:{hides:true,on:k=>{const {p,c,t,d,back}=k;p.oval(0,-8,11,7,rim);p.oval(0,-8,10,6,c[0]);p.oval(1,-9,9,5,c[1]);p.oval(4,-11,5,2,c[2]);for(const [a,b,u,v] of [[-9,-7,4,-13],[-8,-4,8,-11],[-3,-3,10,-7]])p.line(a,b,u,v,c[0]);p.r(2,-14,4,1,c[3]);if(!back){p.oval(d,-9,2,2,rim);p.r(d-1,-10,3,3,t[2]);p.px(d,-10,t[3])}}},
  straw:{on:k=>{const {p,c,t}=k;dome(k,7,7,-8);for(let y=-13;y<-7;y+=2)for(let x=-5+(y&2);x<7;x+=4)p.r(x,y,2,1,c[0]);p.r(-7,-8,15,2,t[1]);p.r(1,-8,7,1,t[2]);p.poly(rim,-15,-5,-12,-8,-7,-6,8,-6,13,-8,16,-5,9,-2,-8,-2);p.poly(c[1],-13,-5,-11,-6,-7,-5,8,-5,12,-6,14,-5,8,-3,-7,-3);p.r(1,-5,11,1,c[2]);p.r(5,-5,5,1,c[3]);for(let x=-10;x<12;x+=3)p.px(x,-4,c[0])}},
  cowboy:{on:k=>{const {p,c,t}=k;p.poly(rim,-7,-5,-7,-14,-4,-16,0,-14,4,-16,8,-14,8,-5);p.r(-6,-13,13,8,c[1]);p.r(-4,-15,3,3,c[1]);p.r(3,-15,3,3,c[2]);p.r(1,-13,5,6,c[2]);p.r(3,-15,3,1,c[3]);p.r(-1,-13,2,4,c[0]);p.r(-6,-8,13,2,t[1]);p.px(4,-8,t[3]);p.line(-13,-8,-8,-4,rim,3);p.line(13,-8,8,-4,rim,3);p.r(-9,-5,19,3,rim);p.line(-12,-8,-8,-4,c[1],2);p.line(12,-8,8,-4,c[2],2);p.r(-8,-4,17,1,c[1])}},
  topper:{on:k=>{const {p,c,t}=k;p.r(-7,-17,15,13,rim);p.r(-6,-16,13,11,c[1]);p.r(2,-16,4,11,c[2]);p.r(5,-15,1,8,c[3]);p.r(-6,-16,13,1,c[2]);p.r(-6,-8,13,2,t[2]);brim(k,c,-11,11,-5,2)}},
  fez:{on:k=>{const {p,c,t}=k;p.poly(rim,-8,-3,-6,-14,7,-14,8,-3);p.poly(c[1],-6,-4,-5,-13,5,-13,7,-4);p.poly(c[2],2,-4,2,-13,5,-13,7,-4);p.r(-4,-13,9,1,c[3]);p.line(0,-14,-8,-12+k.look.loose,t[2]);p.r(-9,-12+k.look.loose,2,5,t[2]);p.px(-8,-8+k.look.loose,t[3])}},
  beanie:{on:k=>{const {p,c,t}=k;p.oval(-3,-10,7,5,rim);p.oval(-3,-10,6,4,c[0]);dome(k,8,6,-7);for(const x of [-5,-2,1,4])p.r(x,-11,1,5,c[0]);p.r(-9,-7,19,5,rim);p.r(-8,-6,17,3,t[1]);for(let x=-7;x<9;x+=2)p.r(x,-6,1,3,t[2])}},
  headband:{round:true,on:k=>{const {p,c,back,look}=k;p.r(-8,-7,17,4,rim);p.r(-7,-6,15,2,c[1]);p.r(0,-6,7,1,c[2]);p.r(-4,-6,2,2,c[3]);if(!back){p.line(-8,-5,-13,-2+look.loose,rim,3);p.line(-8,-5,-13,-2+look.loose,c[2]);p.line(-8,-4,-11,2+look.loose,c[1])}}},
  bandana:{hides:true,round:true,on:k=>{const {p,c,t,look}=k;k.p.g.save();dome(k,8,6,-6);p.r(-8,-6,17,3,c[1]);p.r(-7,-4,15,1,c[0]);for(const [x,y] of [[-5,-8],[-1,-10],[3,-7],[6,-9],[0,-6]])p.r(x,y,2,1,t[3]);p.line(-8,-5,-13,-7+look.loose,rim,3);p.line(-8,-5,-13,-7+look.loose,c[2]);p.line(-8,-4,-13,0+look.loose,rim,3);p.line(-8,-4,-13,0+look.loose,c[1]);p.g.restore()}},
  hood:{hides:true,round:true,behind:k=>{const {p,c}=k;p.poly(rim,-11,8,-11,-6,-5,-14,-6,-17,3,-14,10,-6,10,8);p.poly(c[1],-9,7,-9,-6,-4,-13,-4,-15,2,-13,8,-6,8,7);p.line(3,-12,8,-5,c[2],2)},on:({p,c,L,R,back})=>{if(back){p.poly(c[1],-9,7,-9,-6,-4,-13,-4,-15,2,-13,8,-6,8,7);p.line(0,-13,0,6,c[0]);p.line(3,-12,7,-5,c[2],2);return}p.poly(c[1],L-3,-4,L,-9,R-2,-10,R+2,-4);p.r(L-2,-5,R-L+4,1,c[0]);p.r(L-3,-5,2,11,c[1]);p.r(L-1,-4,1,8,c[0]);p.r(R,-5,2,11,c[2]);p.r(L-2,-7,R-L+3,1,c[2])}},
  cap:{on:k=>{const {p,c,t,back,front}=k;dome(k,8,6);p.r(-7,-6,14,3,c[1]);if(back){p.r(-3,-5,6,3,rim);p.r(-2,-4,4,1,k.h[1]);return}p.r(-1,-13,2,1,t[2]);if(front){p.r(-8,-5,17,3,rim);p.r(-7,-4,15,1,t[1]);p.r(-3,-9,6,3,t[2])}else{p.r(2,-6,14,4,rim);p.r(3,-5,12,2,t[1]);p.r(5,-5,9,1,t[2]);p.r(2,-10,4,3,t[2])}}},
  backcap:{on:k=>{const {p,c,t,back,front,L}=k;dome(k,8,6);p.r(-8,-6,16,3,c[1]);if(front){p.r(-4,-6,8,3,rim);p.r(-3,-5,6,2,k.h[1]);return}if(back){p.r(-9,-4,18,4,rim);p.r(-8,-3,16,2,t[1]);p.r(0,-3,7,1,t[2]);return}p.r(-15,-6,9,4,rim);p.r(-14,-5,8,2,t[1]);p.r(L+3,-6,6,2,t[2])}},
  souwester:{round:true,on:k=>{const {p,c,back}=k;dome(k,8,7,-7);for(const x of [-3,2])p.line(x,-13,x*2.4,-6,c[0]);if(back){p.poly(rim,-9,-6,9,-6,13,4,-13,4);p.poly(c[1],-8,-5,8,-5,11,3,-11,3);p.r(1,-4,6,6,c[2]);return}p.line(-8,-5,k.front?-13:-15,2,rim,5);p.line(-7,-5,k.front?-12:-14,2,c[1],3);p.line(-7,-5,-12,0,c[2]);if(k.front){p.line(8,-5,12,2,rim,4);p.line(8,-5,11,2,c[2],3)}p.r(-9,-7,20,4,rim);p.r(-8,-6,18,2,c[2]);p.r(1,-6,8,1,c[3])}},
  flowers:{round:true,on:({p,c,t})=>{p.line(-8,-6,8,-6,'#2f7a4a',2);const all=[c[2],t[3],c[3],'#ffd75b',c[2]];[-8,-4,0,4,8].forEach((x,i)=>{const y=-7-(2-Math.abs(i-2));p.oval(x,y,3,3,rim);p.oval(x,y,2,2,all[i]);p.r(x,y,1,1,'#fff6cf');p.px(x+1,y-1,'#ffffff')})}},
  muffs:{round:true,on:k=>{const {p,c,front,back}=k;p.line(-8,-5,-4,-11,rim,3);p.line(-4,-11,4,-11,rim,3);p.line(4,-11,7,-6,rim,3);p.line(-7,-5,-3,-10,c[1]);p.r(-3,-10,8,1,c[2]);p.line(5,-10,8,-5,c[3]);for(const x of front||back?[-9,9]:[-6])mass(k,c,x,-1,4,4)}},
  phones:{round:true,on:k=>{const {p,c,front,back}=k;p.line(-8,-5,-5,-12,rim,4);p.r(-5,-13,11,4,rim);p.line(5,-12,8,-5,rim,4);p.line(-7,-5,-4,-11,c[1],2);p.r(-4,-12,9,2,c[2]);p.line(6,-11,9,-5,c[2],2);p.r(1,-12,4,1,c[3]);for(const x of front||back?[-11,7]:[-9]){p.r(x-1,-6,6,10,rim);p.r(x,-5,4,8,c[1]);p.r(x+1,-4,3,5,c[2]);p.r(x+1,-2,2,2,silver[3])}}},
  aviator:{hides:true,round:true,on:k=>{const {p,c,back,front,L,R,d}=k;dome(k,8,6,-6);p.line(1,-12,1,-6,c[0]);p.r(L-4,-6,3,11,rim);p.r(L-3,-6,3,10,c[1]);p.r(L-2,-4,1,7,c[2]);if(front||back){p.r(R,-6,4,11,rim);p.r(R,-6,3,10,c[2])}if(back){p.r(-8,-6,16,8,c[1]);p.r(0,-6,1,8,c[0]);p.r(-9,-7,18,4,rim);p.r(-8,-6,16,2,'#e9b04a');p.r(1,-6,7,1,'#ffe28a');p.r(-2,-7,4,4,rim);p.r(-1,-6,2,2,'#eafffb');return}p.r(-8,-9,17,5,rim);p.r(-7,-8,15,1,c[3]);for(const x of [d-3,d+4]){p.oval(x,-7,4,3,rim);p.oval(x,-7,3,2,'#e9b04a');p.oval(x,-7,2,1,'#2f8fae');p.px(x+1,-8,'#eafffb')}}},
  pointed:{on:k=>{const {p,c,t,look}=k,w=look.loose;p.poly(rim,-8,-4,-6,-12,-11-w,-16,-8-w,-18,2,-17,8,-4);p.poly(c[1],-7,-4,-5,-12,-9-w,-16,-7-w,-17,1,-16,6,-4);p.line(1,-15,5,-6,c[2],2);p.r(-6,-8,13,2,t[2]);p.r(3,-9,3,4,t[3]);p.px(4,-7,rim);brim(k,c,-13,13,-5,1)}},
  sunhat:{on:k=>{const {p,c,t}=k;dome(k,7,7,-7);p.r(-7,-8,15,3,t[1]);p.r(1,-8,6,1,t[2]);p.oval(-6,-8,3,3,rim);p.oval(-6,-8,2,2,t[2]);p.px(-6,-8,t[3]);p.poly(rim,-14,0,-13,-4,-8,-7,9,-7,14,-4,15,0);p.poly(c[1],-13,-2,-8,-5,8,-5,13,-2);p.poly(c[2],0,-5,8,-5,13,-2,3,-3);p.r(2,-5,6,1,c[3])}},
  captain:{on:k=>{const {p,c,t,d,back}=k;p.poly(rim,-9,-6,-11,-12,-6,-15,8,-15,12,-11,8,-6);p.poly(c[2],-8,-7,-9,-12,-5,-14,7,-14,10,-11,7,-7);p.r(-6,-8,12,1,c[1]);p.r(2,-14,5,1,c[3]);p.r(-8,-8,17,5,rim);p.r(-7,-7,15,2,CLOTH.navy[1]);if(back)return;p.r(d-1,-12,4,5,t[2]);p.px(d,-11,t[3]);p.r(d-5,-4,13,2,rim);p.r(d,-4,6,1,'#5a5a78')}},
  toque:{on:k=>{const {p,c}=k;for(const [x,y,w] of [[-6,-13,5],[6,-13,5],[0,-14,5]]){p.oval(x,y,w,4,rim);p.oval(x,y,w-1,3,c[2])}p.oval(5,-14,3,2,c[3]);p.r(-7,-14,14,5,c[2]);p.r(-7,-13,1,4,c[1]);p.r(-3,-13,1,3,c[1]);p.r(3,-13,1,3,c[1]);p.r(-8,-10,17,8,rim);p.r(-7,-9,15,5,c[2]);p.r(-7,-9,4,5,c[1]);p.r(3,-9,4,5,c[3])}},
  headscarf:{hides:true,round:true,behind:({p,c,front,back,look})=>{if(front||back)return;p.poly(rim,-6,-4,-14,2+look.loose,-10,7+look.loose,-3,4);p.poly(c[1],-6,-2,-12,2+look.loose,-9,5+look.loose,-4,3)},on:({p,c,t,L,R,back,front})=>{if(back){p.oval(0,-3,8,7,c[1]);p.poly(rim,-9,-2,9,-2,1,9,-1,9);p.poly(c[1],-7,-3,7,-3,0,8);p.oval(3,-6,4,2,c[2])}else{p.poly(rim,L-4,-2,L-3,-7,L+2,-11,R-1,-11,R+3,-6,R+3,-2,R,-4,L,-4);p.poly(c[1],L-3,-3,L-2,-7,L+2,-10,R-1,-10,R+2,-6,R+2,-3,R,-5,L,-5);p.r(R-4,-10,4,2,c[2]);p.line(L-3,-3,L+1,6,rim,3);p.line(L-3,-3,L+1,6,c[1],2);if(front)p.line(R+2,-3,R-2,6,c[2],2);p.r(L+2,7,R-L-4,3,rim);p.r(L+3,7,R-L-6,2,c[2])}for(const [x,y] of [[-3,-8],[1,-9],[4,-7]])p.r(x,y,1,1,t[3])}},
  ushanka:{round:true,on:k=>{const {p,t,front,back,L}=k;dome(k,8,6,-7);for(const x of front||back?[-9,9]:[L-3])mass(k,t,x,1,3,5);p.r(-10,-11,20,8,rim);p.r(-9,-10,18,6,t[1]);for(let x=-8;x<9;x+=3)p.r(x,-10,2,4,t[2]);p.r(2,-10,6,1,t[3])}},
  boater:{on:k=>{const {p,c,t}=k;p.r(-8,-12,17,8,rim);p.r(-7,-11,15,6,c[2]);p.r(-7,-11,4,6,c[1]);p.r(1,-11,6,1,c[3]);p.r(-7,-8,15,3,t[1]);p.r(1,-8,7,1,t[2]);brim(k,c,-13,13,-5,1)}},
  bowler:{on:k=>{const {p,c,t}=k;dome(k,8,7,-8);p.r(-8,-7,17,2,t[1]);p.line(-12,-7,-8,-4,rim,3);p.line(12,-7,8,-4,rim,3);brim(k,c,-10,10,-5,1);p.px(-11,-6,c[2]);p.px(12,-6,c[3])}},
  visor:{round:true,on:({p,c,front,back})=>{p.r(-8,-7,17,4,rim);p.r(-7,-6,15,2,c[1]);if(back)return;if(front){p.r(-9,-5,19,3,rim);p.r(-8,-4,17,1,c[2]);p.r(2,-4,5,1,c[3])}else{p.r(1,-6,15,4,rim);p.r(2,-5,13,2,c[2]);p.r(6,-5,8,1,c[3])}}},
  tam:{on:k=>{const {p,c,t}=k;p.oval(-3,-9,11,5,rim);p.oval(-3,-9,10,4,c[0]);p.oval(-2,-10,9,3,c[1]);p.oval(1,-11,5,1,c[2]);p.r(-4,-15,3,3,rim);p.r(-3,-15,1,2,t[2]);p.r(-7,-6,15,2,c[0]);p.r(2,-6,5,1,c[2])}},
  tricorn:{on:k=>{const {p,c,t}=k;dome(k,7,5,-8);p.poly(rim,-15,-10,-8,-12,0,-7,8,-12,16,-10,9,-3,-8,-3);p.poly(c[1],-13,-9,-8,-10,0,-5,8,-10,14,-9,8,-4,-7,-4);p.poly(c[2],1,-5,8,-10,14,-9,8,-4);p.line(-13,-10,-7,-11,t[2]);p.line(-7,-10,0,-6,t[2]);p.line(1,-6,8,-11,t[3]);p.line(8,-11,14,-10,t[3])}},
  bucket:{on:k=>{const {p,c,t}=k;p.poly(rim,-8,-5,-6,-13,7,-13,9,-5);p.poly(c[1],-7,-5,-5,-12,6,-12,8,-5);p.poly(c[2],2,-5,2,-12,6,-12,8,-5);p.r(-4,-12,9,1,c[3]);p.r(-6,-8,13,1,t[2]);p.poly(rim,-7,-7,8,-7,12,-1,-11,-1);p.poly(c[1],-7,-6,8,-6,11,-3,-10,-3);p.poly(c[2],2,-6,8,-6,11,-3,3,-3);p.r(-8,-4,17,1,c[0])}},
  bonnet:{hides:true,round:true,behind:k=>{const {p,c}=k,x=k.front||k.back?0:-3;for(let a=0;a<12;a++)p.oval(x+Math.cos(a*Math.PI/6)*9,-3+Math.sin(a*Math.PI/6)*9,3,3,rim);for(let a=0;a<12;a++){const u=x+Math.cos(a*Math.PI/6)*9,v=-3+Math.sin(a*Math.PI/6)*9;p.oval(u,v,2,2,c[a%2?1:2]);p.px(u+1,v-1,c[3])}},on:({p,c,t,L,R,back})=>{if(back){p.oval(0,-3,8,8,c[1]);p.oval(3,-6,4,3,c[2]);p.r(-8,2,16,2,t[1]);return}p.r(L-1,-8,R-L+3,3,c[1]);p.r(L+1,-8,R-L-1,1,c[3]);p.r(L-1,-5,R-L+3,1,t[1]);p.r(L-2,-5,1,8,t[1]);p.r(R,-5,1,8,t[2]);const m=(L+R)>>1;p.r(m-3,8,3,3,rim);p.r(m+1,8,3,3,rim);p.r(m-3,8,2,2,t[2]);p.r(m+2,8,2,2,t[2])}},
  feathered:{on:k=>{const {p,c,t,look}=k,w=look.loose;p.poly(rim,-9,-4,-7,-12,-2,-14,8,-10,15,-5,9,-3);p.poly(c[1],-8,-5,-6,-11,-2,-13,7,-9,13,-5);p.poly(c[2],0,-12,7,-9,13,-5,3,-6);p.r(-8,-6,14,2,c[0]);p.r(1,-11,3,1,c[3]);p.line(-4,-7,-12-w,-15,rim,4);p.line(-4,-7,-11-w,-14,t[1],2);p.line(-3,-7,-10-w,-14,t[3])}},
  mortarboard:{on:k=>{const {p,c,t,look}=k;p.r(-7,-9,15,6,rim);p.r(-6,-8,13,4,c[1]);p.r(2,-8,5,4,c[2]);p.poly(rim,-15,-11,0,-16,16,-11,1,-6);p.poly(c[1],-12,-11,0,-14,13,-11,1,-8);p.poly(c[2],1,-14,13,-11,2,-9);p.line(0,-11,-11,-10,t[2]);p.r(-12,-10+look.loose,3,6,rim);p.r(-11,-10+look.loose,2,5,t[2]);p.px(-11,-6+look.loose,t[3])}},
  circlet:{round:true,on:k=>{const {p,c,t,back}=k;p.poly(rim,-9,-4,-9,-13,-4,-9,0,-15,5,-9,10,-13,10,-4);p.poly(c[1],-8,-5,-8,-10,-4,-7,0,-12,5,-7,9,-10,9,-5);p.poly(c[2],0,-12,5,-7,9,-10,9,-5,1,-5);p.r(-7,-5,15,1,c[3]);for(const [x,y] of [[-8,-11],[0,-13],[9,-11]])p.px(x,y,'#ffffff');if(!back)p.r(0,-8,2,2,t[2])}},
  ears:{round:true,on:k=>{const {p,c,t,front,back}=k;for(const [x,lean] of front||back?[[-6,-1],[6,1]]:[[-5,-1],[4,1]]){p.poly(rim,x-5,-7,x+lean*2,-17,x+5,-7);p.poly(c[1],x-3,-7,x+lean*2,-14,x+3,-7);if(!back)p.poly(t[2],x-1,-7,x+lean,-11,x+2,-7)}p.line(-8,-5,-5,-9,rim,2);p.r(-5,-10,11,3,rim);p.line(6,-9,8,-6,rim,2);p.r(-5,-9,11,1,c[2])}},
  sleepcap:{on:k=>{const {p,c,t,look}=k,w=look.loose;p.poly(rim,-8,-5,-5,-13,1,-16,8,-12,9,-5);p.poly(c[1],-7,-5,-4,-12,1,-14,7,-11,8,-5);p.poly(rim,-3,-15,2,-15,-4,-10,-9,-3,-13-w,-2,-11,-9);p.poly(c[2],-3,-13,1,-13,-5,-9,-10,-3,-11,-5,-9,-9);for(const x of [-4,1,5])p.line(x,-11,x+1,-6,c[3]);p.oval(-11-w,-1,3,3,rim);p.oval(-11-w,-1,2,2,t[2]);p.px(-10-w,-2,t[3]);p.r(-9,-7,19,5,rim);p.r(-8,-6,17,3,t[2]);p.r(1,-6,7,1,t[3])}},
  horned:{on:k=>{const {p,c}=k;for(const side of [-1,1]){p.poly(rim,side*7,-10,side*7,-4,side*14,-8,side*15,-17,side*11,-11);p.poly('#e9dcc0',side*7,-8,side*8,-6,side*12,-9,side*14,-15,side*10,-9);p.px(side*13,-12,'#fffbe6')}p.oval(0,-7,9,6,rim);p.oval(0,-7,8,5,silver[0]);p.oval(1,-8,7,4,silver[1]);p.oval(3,-9,4,2,silver[2]);p.r(0,-12,2,8,c[1]);p.r(1,-12,1,8,c[2]);p.r(-9,-6,19,3,rim);p.r(-8,-5,17,1,c[2]);for(let x=-6;x<9;x+=4)p.px(x,-5,c[3])}},
  propeller:{on:k=>{const {p,c,t,look}=k,w=look.loose;dome(k,8,6,-6);p.poly(t[1],-7,-6,-5,-10,-2,-12,-2,-6);p.poly(t[2],3,-6,3,-12,6,-9,8,-6);p.r(0,-15,2,4,rim);p.r(-8+w,-17,17,4,rim);p.r(-7+w,-16,7,2,'#ffd75b');p.r(1+w,-16,7,2,'#22bdad');p.r(0,-16,2,2,'#fffbe6');p.r(-8,-6,17,2,c[0])}},
  veil:{round:true,hides:true,behind:k=>{const {p}=k;p.poly(rim,-11,-6,11,-6,12,8,8,11,-8,11,-12,8);p.poly('#59607e',-10,-5,10,-5,11,8,7,10,-7,10,-11,8)},on:k=>{const {p,c,t,back,L,R}=k;if(back)p.poly('#59607e',-10,-5,10,-5,11,8,7,10,-7,10,-11,8);for(let y=-3;y<10;y+=2)for(let x=-10+(y&2)/2;x<11;x+=3)if(back||x<L-1||x>R+1||y>7)p.px(x,y,'#a9b6d2');dome(k,8,5,-8);p.r(-8,-8,17,2,t[1]);brim(k,c,-14,14,-5,2)}},
  garrison:{on:k=>{const {p,c,t}=k;p.poly(rim,-10,-4,-8,-10,0,-15,9,-11,10,-4);p.poly(c[1],-9,-4,-7,-9,0,-13,8,-10,9,-4);p.poly(c[2],1,-13,8,-10,9,-4,3,-4);p.line(-8,-5,8,-9,t[2]);p.line(-7,-9,0,-13,c[3]);p.r(4,-7,2,2,'#ffd75b')}},
  mask:{round:true,on:k=>{const {p,c,back,d}=k;p.line(-8,-4,8,-6,rim,3);p.line(-8,-3,8,-5,c[1]);if(back)return;p.r(d-7,-12,15,8,rim);p.r(d-6,-11,13,6,c[2]);p.r(d-5,-10,11,4,'#1c3557');p.r(d-4,-10,6,2,'#52dbe4');p.r(d+3,-9,2,1,'#eefffd');p.line(-9,-16,-9,-1,rim,4);p.line(-8,-16,-8,-2,c[1],2);p.r(-8,-16,2,3,'#ff8218')}},
}

const wire:Record<Exclude<Glasses,'patch'|'monocle'>,readonly [frame:string,lens:string|null]>={round:['#3a2a4a',null],square:['#1d1b33','#9fdcf0'],dark:['#15122c','#2c2850'],half:['#d99a3a',null],big:['#e8475a','#ffe1c8'],cat:['#6a2560',null]}
const DARK:ReadonlySet<Ramp>=new Set([SKIN.brown,SKIN.umber,SKIN.deep])
// The middle of each eye, from in front and from each angle.
const EYES={forward:[-3,3],near:[0,5],side:[4]} as const
function spectacles({p,L,s}:Head,kind:Glasses,view:'forward'|'near'|'side',shut:boolean):void{
  const {r,px,line}=p,eyes=EYES[view]
  if(kind==='patch'){const x=eyes[eyes.length-1];line(L-1,-3,x,-2,rim);r(x-2,-2,5,4,rim);r(x-1,-1,3,1,'#46406a');line(x+1,-2,view==='side'?7:view==='near'?7:6,-4,rim);return}
  if(kind==='monocle'){const x=eyes[eyes.length-1];r(x-1,-2,4,1,'#ffd75b');r(x-1,3,4,1,'#ffd75b');r(x-2,-1,1,4,'#ffd75b');r(x+3,-1,1,4,'#d99a3a');line(x+3,3,x+4,8,'#d99a3a');return}
  const [plain,lens]=wire[kind],// Dark wire is lost on a dark face, and light wire all round the eyes is more of it than the face.
    rimless=(kind==='round'||kind==='square')&&DARK.has(s),frame=rimless?'#f2c98a':plain
  for(const x of eyes){
    if(kind==='half'){r(x-1,3,3,1,frame);px(x-2,2,frame);px(x+2,2,frame);continue}
    if(kind==='dark'){r(x-2,-1,5,4,frame);r(x-1,0,3,2,lens!);r(x+1,0,1,1,'#8ea8e8');continue}
    const w=kind==='big'?3:2,top=kind==='big'?-3:-2
    r(x-w,top,w*2+1,1,frame);r(x-w,top+1,1,2-top,frame);r(x+w,top+1,1,2-top,frame)
    if(!rimless)r(x-w,3,w*2+1,1,frame)
    if(kind==='round'){px(x,top,'#8d78a8')}
    if(kind==='cat'){px(x-w-1,top-1,frame);px(x-w,top-1,frame);px(x+w+1,top-1,frame);px(x+w,top-1,frame);px(x,top,'#f573a8')}
    if(kind==='big')r(x-w+1,top+1,w*2-1,1,lens!)
    if(!shut&&kind!=='big')px(x-w+1,-1,lens??'#aff7ea')
  }
  const y=kind==='half'?2:0
  if(view==='forward')px(0,y,frame);else r(L-2,y,view==='near'?2:4,1,frame)
}

function whiskers({p,h,L,R,front,look}:Head,kind:Beard):void{
  const {r,px,line}=p,m=front?0:L<0?3:5,y=3
  const talking=look.mouth
  if(kind==='stubble'){for(let x=L+1;x<R;x++){if((x&1)===0)px(x,4,h[1]);else px(x,5,h[1])}return}
  if(kind==='full'||kind==='long'){
    const to=kind==='long'?10:8
    r(L-1,1,2,5,h[1]);if(front)r(R,1,1,5,h[2])
    // It leaves the mouth clear.
    r(L-1,4,m-2-L+1,3,h[1]);r(m+2,4,R-m-1,3,h[2])
    r(L,talking?6:5,R-L+1,2,h[1])
    p.poly(rim,L-1,6,R+1,6,R-1,to,m,to+2,L+1,to);p.poly(h[1],L,5,R,5,R-2,to-1,m,to+1,L+2,to-1)
    r(m,talking?7:6,R-m-1,2,h[2]);r(m+1,talking?7:6,2,1,h[3])
    if(kind==='long')for(const x of [m-2,m+1])r(x,8,1,to-8,h[x>m?2:0])
  }
  if(kind==='goatee'){r(m-2,y+2,5,3,rim);r(m-1,y+2,3,3,h[1]);px(m+1,y+2,h[2]);r(m-1,y,3,1,h[1])}
  if(kind!=='goatee'){
    r(m-3,y,7,1,h[1]);if(front)r(m-1,y-1,3,1,h[2]);else r(m,y,2,1,h[2]);px(m+2,y,h[3])
    if(kind==='moustache'){r(m-4,y+1,2,1,h[1]);r(m+3,y+1,2,1,h[1])}
    if(kind==='handlebar'){line(m-3,y+1,m-6,y-1,rim,2);line(m-3,y,m-6,y-1,h[1]);line(m+3,y+1,m+6,y-1,rim,2);line(m+3,y,m+6,y-1,h[2]);px(m-6,y-2,h[2]);px(m+6,y-2,h[3])}
  }
}

/** Theirs, unless nobody wears one like it here. */
const hatOf=(who:Figure):Worn|undefined=>who.hat&&!wearing()?.wardrobe?.without?.has(who.hat)?HATS[who.hat]:undefined

/** Behind the face, and all there is from behind. */
export function behindFace(p:Pen,who:Figure,look:Look,moon:boolean):void{
  const k=headOf(p,who,look,moon),style=STYLES[who.hair],hat=hatOf(who)
  hat?.behind?.(k)
  if(!hat?.hides)style.behind?.(k)
  if(style.top==='bare')bare(k)
  else skull(k,hat?.hides?k.c:style.top==='shaved'?shaved(k):k.h)
  if(!k.back)return
  if(hat?.hides)return
  if(style.nape)style.nape(k)
  else if(!style.top)nape(k,k.h)
}

/** What a face has on it that the eyes and mouth don't. */
export function onFace(p:Pen,who:Figure,look:Look,moon:boolean):void{
  if(look.view==='away')return
  const k=headOf(p,who,look,moon),{s,L,R,front}=k,{r,px,line}=p,{view}=look
  const eyes=EYES[view],m=front?0:L<0?3:5
  switch(who.mark){
    case 'freckles':for(const [x,y] of [[-5,2],[-4,3],[4,3],[5,2]])if(front||x>0)px(x-(front?0:1),y+(front?0:1),s[0]);if(!front){px(L+1,3,s[0]);px(L+2,4,s[0])}break
    case 'blush':r(front?-6:L,3,2,1,'#f0606c');if(view!=='side')r(front?4:R-1,3,2,1,'#ff7a78');break
    case 'scar':{const x=front?5:R-1;line(x,-3,x,-2,'#ffd9c8');line(x-1,3,x-2,5,'#ffd9c8');break}
    case 'lines':r(front?-6:L,3,2,1,s[0]);r(front?5:R-2,3,2,1,s[0]);r(L+3,-3,R-L-5,1,s[1]);break
    case 'dots':for(const x of eyes){px(x-1,4,'#7dffd8');px(x+1,4,'#7dffd8')}px(m,-3,'#ffd75b');break
    case 'vitiligo':r(front?-6:L,1,2,3,'#ffd3b8');r(front?-5:L+1,3,2,2,'#ffd3b8');r(front?2:R-3,-3,4,2,'#ffd3b8');r(m,5,3,2,'#ffd3b8');break
    case 'brows':for(const x of eyes)r(x-2,-2,4,1,k.h[0]);break
    case 'lips':if(!look.mouth){r(m-1,front?4:3,3,1,'#d6304e');px(m,front?5:4,'#ff7a78')}break
    case 'hoops':for(const x of front?[-8,7]:[L-3]){r(x,3,3,4,rim);r(x,3,2,3,'#ffd75b');px(x,4,rim)}break
  }
  if(who.beard)whiskers(k,who.beard)
  if(who.glasses)spectacles(k,who.glasses,view,look.blink)
}

/** Over the brow, and whatever is on their head. */
export function overFace(p:Pen,who:Figure,look:Look,moon:boolean):void{
  const k=headOf(p,who,look,moon),style=STYLES[who.hair],hat=hatOf(who)
  if(!k.back&&!hat?.hides)(hat&&!hat.round?lock:style.over)?.(k)
  if(hat&&(hat.round||k.back))hat.on(k)
  else if(hat){p.g.save();p.g.beginPath();p.g.rect(-24,-24,48,22);p.g.clip();hat.on(k);p.g.restore()}
  else wearing()?.wardrobe?.headwear?.(p,who,look)
  if(moon)headset(k,who.hat==='muffs'||who.hat==='phones')
}

/** Whoever has something over their ears already has only the microphone. */
function headset({p,front,back,L,c}:Head,covered:boolean):void{
  const {r,oval,px,line}=p
  if(back){if(!covered)for(const x of [-8,7]){oval(x,-1,3,4,rim);oval(x,-1,2,3,silver[1]);r(x-1,-3,2,3,silver[2]);px(x,-1,'#69ffe1')}return}
  const ear=front?-9:L-3
  if(!covered){r(ear-2,-8,2,8,rim);r(ear-2,-9,2,2,'#69ffe1');oval(ear,-1,4,4,rim);oval(ear,-1,3,3,silver[1]);oval(ear,-2,3,2,silver[2]);r(ear-2,-3,3,1,'#eefffd');r(ear-1,-2,3,3,c[0]);r(ear,-2,2,2,c[2])}
  line(ear,3,ear+3,5,'#23213e',2);r(ear+4,5,2,2,'#69ffe1')
}
