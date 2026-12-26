/**
 * What moves in the harbour whether or not anyone is working: the falls, the
 * stream and the bay, the boats, the lamps, the fireflies and the gulls. The
 * mill and its chimney move only while the project's jobs do. Everything takes
 * the time in seconds, or null for the still picture.
 */

import { type Studio, clamp, gull, lamp, lattice, light, rope, smallBoat } from './paint'
import { blooms, glints, tuft } from './garden'
import { pennant, smoke, wash, wheel } from './houses'
import { millBank, millWheel, plan } from './places'
import { surface, type Pen } from './surface'
import { wearing } from '../Elsewhere/dress'
import { simmer } from '../Elsewhere/nook'
import type { Place } from '@/utils/project-places'

type Rect=readonly [x:number,y:number,w:number,h:number]
interface Layout {
  falls:Rect
  /** Where the stream runs, from the falls to beyond the bridge. */
  stream:Rect
  boats:{x:number;y:number;flip:boolean;rope:[ax:number,ay:number,bx:number,by:number,drop:number]}[]
  lamps:[x:number,y:number][]
  gulls:[x:number,y:number,mirror:boolean][]
  glints:[x:number,y:number,w:number,h:number,n:number][]
  hearth:[x:number,y:number]
  millChimney:[x:number,y:number]|null
  pennant:[x:number,y:number]
}
const DESKTOP:Layout={
  falls:[312,22,62,46],stream:[312,70,64,136],
  boats:[{x:278,y:294,flip:true,rope:[250,291,228,263,8]},{x:474,y:312,flip:false,rope:[456,307,451,269,7]}],
  lamps:[[66,154],[125,250],[227,246],[351,261],[272,142],[301,129],[386,129],[243,95],[218,63],[508,180]],
  gulls:[[246,223,false],[414,266,true],[175,273,false]],
  glints:[[22,281,63,41,11],[251,39,66,73,16],[491,219,58,74,10]],
  hearth:[63,7],millChimney:[420,22],pennant:[145,11],
}
const PHONE:Layout={
  falls:[148,20,48,43],stream:[153,64,30,140],
  boats:[{x:38,y:337,flip:false,rope:[61,338,78,330,5]}],
  lamps:[[80,333],[162,257],[30,136],[64,265],[148,129],[187,129]],
  gulls:[[196,322,true]],
  glints:[[0,274,43,75,12]],
  hearth:[9,-10],millChimney:[223,17],pennant:[74,-6],
}
const layout=(phone:boolean):Layout=>phone?PHONE:DESKTOP

const FALLING=['#398fb2','#448db1','#3e76a1','#64acc5','#5795bd']
const LIT=['#d5fbf0','#9fdcdf','#2f6f9d']
/** Over the bare water and under everything that stands in it. */
export function flow({p,phone}:Studio,sec:number):void {
  if(wearing()?.near)return
  const {r,px,oval,g}=p,it=layout(phone),{falling=FALLING,lit=LIT,still=false}=wearing()?.falls??{}
  const [x,y,w,h]=it.falls
  // Each thread of the falls drops at its own speed, and faster as it goes.
  if(!still)for(let i=0;i<w;i++){
    r(x+i,y-2,1,h-1,falling[Math.floor(lattice(i,51)*5)])
    const speed=30+lattice(i>>1,52)*16
    for(let k=0;k<3;k++){
      const run=h+16,d=(sec*speed+lattice(i,53+k)*run)%run-12
      const top=y-2+Math.max(0,d<0?0:h*Math.pow(d/h,1.25)),end=Math.min(y+h-3,y-2+d+4+lattice(i,57+k)*10)
      if(end>top)r(x+i,top,1,end-top,lit[k])
    }
  }
  if(!still)for(let i=0;i<34;i++){
    const t=(lattice(i,8)+sec*(.9+lattice(i,9)*.5))%1
    const a=x+w/2+(lattice(i,3)-.5)*w*1.1,b=y+h-4+t*11
    oval(a,b,1+t*3,1+t,i%2?'#d8fbefb0':'#6ccbd78c')
    if(i%2)px(a+(lattice(i,6)-.5)*6*t,b-14*Math.sin(t*Math.PI),'#e4fff3c0')
  }
  light(p,x+w/2,y+h,w,20,'#70ceec',.3)
  const [sx,sy,sw,sh]=it.stream
  for(let i=0;i<(phone?44:84);i++){
    const d=(sec*(13+lattice(i,3)*9)+lattice(i,2)*sh)%sh,t=d/sh
    g.globalAlpha=.6*Math.sin(Math.PI*clamp(t*1.02))*(1-t*.35)
    r(sx+lattice(i,8)*sw+Math.sin(sec*.9+i)*2,sy+d,1+lattice(i,7)*6,1,i%3?'#7ed4d2':'#d5ffea')
  }
  g.globalAlpha=1
}

/** One in the mill's twelve pictures for each three degrees; the next spoke then stands where this one did. */
const TURN=12,wheels=new Map<boolean,Pen[]>()
function turned(phone:boolean,at:number):Pen {
  let all=wheels.get(phone)
  if(!all){
    const {size}=millWheel(phone)
    all=Array.from({length:TURN},(_,i)=>{
      const p=surface(size*2+22,size*2+10)
      wheel(p,size+5,size+4,size,-i*Math.PI/5/TURN)
      return p
    })
    wheels.set(phone,all)
  }
  return all[at%TURN]
}

/** Draws water at the mill. It is painted over the quay and what stands there, so it has to stop at the edge. */
function inStream({p:{g},phone,padX,padY}:Studio,draw:()=>void):void {
  g.save()
  g.beginPath()
  g.rect(-padX,-padY,padX+millBank(phone),padY+plan(phone).height)
  g.clip()
  draw()
  g.restore()
}

export function stir(s:Studio,milling:boolean,sec:number|null,place?:Place):void {
  if(place?.near){simmer(s,milling,sec,{near:place.near,moon:false});return}
  const {p,phone}=s,lived=wearing()?.country!==undefined
  const it=layout(phone),t=sec??0
  // On the phone it lies further out where the packet boat comes in beside the quay.
  const out=phone&&lived?[24,33]:[0,0]
  it.boats.forEach(({x:hx,y:hy,flip,rope:[rx,ry,bx,by,drop]},i)=>{
    const x=hx+out[0],y=hy+out[1],ax=rx+out[0],ay=ry+out[1]
    const bob=sec===null?0:Math.round(Math.sin(t*1.7+i*2)*1.1+.4*Math.cos(t*2.9+i))
    const drift=sec===null?0:Math.round(Math.sin(t*.8+i*1.3)*1.6)
    if(sec!==null)for(const side of [-1,1]){
      // Rings that leave the hull each time it settles.
      const out=(t*.27+i*.4+(side>0?.5:0))%1
      p.g.globalAlpha=.55*(1-out)
      p.r(x+drift+side*(30+out*12)-5,y+8+out*5,10-out*4,1,'#8fd3dd')
      p.g.globalAlpha=1
    }
    smallBoat(p,x+drift,y+bob,flip)
    rope(p,ax+drift,ay+bob,bx,by,drop-bob)
  })
  const {x,y,size}=millWheel(phone)
  if(milling)inStream(s,()=>wash(p,x,y,size,-t*.62))
  p.add(turned(phone,sec===null||!milling?0:Math.floor(t*TURN)),x-size-5,y-size-4)
  if(milling&&sec!==null)inStream(s,()=>{
    for(let i=0;i<20;i++){
      const u=(t*.95+lattice(i,5))%1
      const a=x-size*(.18+lattice(i,8)*.8)+u*4,b=y+size+1-Math.sin(Math.PI*u)*lattice(i,32)*8
      p.px(a,b,'#c7f8ecbb')
      if(u>.71)p.r(a-1,b,3,1,'#8dcdda')
    }
  })
  if(!phone){
    // They stand on the near bank, in front of the paddles.
    tuft(p,411,127,8,0)
    blooms(p,405,129,12,false)
    lamp(p,386,139,5)
  }
  if(!lived)smoke(p,it.hearth[0],it.hearth[1],sec)
  if(milling&&it.millChimney)smoke(p,it.millChimney[0],it.millChimney[1],sec)
  if(!lived)pennant(p,it.pennant[0],it.pennant[1],sec)
}

/** Over everything else, the nearest trees too. */
export function stirAbove({p,phone}:Studio,sec:number|null):void {
  if(wearing()?.near)return
  const it=layout(phone)
  for(const [x,y,w,h,n] of it.glints)glints(p,x,y,w,h,n,sec)
  it.gulls.forEach(([x,y,mirror],i)=>{
    if(sec===null){gull(p,x,y,mirror);return}
    // Mostly it stands. Now and then it turns round, looks down or shakes out a wing.
    const u=sec/(7+i*2.3)+i*.37,n=Math.floor(u),t=(u-n)*(7+i*2.3),what=lattice(n,90+i)
    const dip=what<.4&&t<1.6?Math.floor(t*5)%2*2:0
    gull(p,x,y,lattice(n>>1,95+i)<.35?!mirror:mirror,dip,what>.72&&t<.9&&Math.floor(t*9)%2===0)
  })
  if(sec!==null)for(const [x,y] of it.lamps)
    light(p,x,y,12,11,'#ff9b32',.10+.07*Math.sin(x+sec*4.1)+.03*Math.sin(x*3+sec*9))
}
