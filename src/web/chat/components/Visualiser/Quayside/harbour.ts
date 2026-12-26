import { type Studio, type Pen, noise, clamp, random, mix, rgb, ink, deep, light, post, lamp } from './paint'
import { ivy } from './garden'
import { wearing } from '../Elsewhere/dress'
import { millBank } from './places'

// Blue water in the narrows. In the sheltered bay, the blue gives way to the reflection of dusk.
export function water({p,phone,padX,padY,width}:Studio):void {
  const {r}=p,R=random(808)
  const x0=phone?158:330, y0=phone?263:205
  const dress=wearing()?.water
  const cols=dress?.stream??['#19314f','#214362','#285677','#2d6a82','#357c89','#448b90','#539b98']
  const [deepest,bright_,gleaming]=dress?.bay??[[24,32,68],[48,119,141],[219,103,109]]
  const sparks=dress?.sparks??['#ffbc79a1','#ff8f68b8','#ffdb9abb','#ff79758c']
  for(let y=-padY;y<p.h-padY;y++){
    for(let x=-padX;x<width+padX;){
      const w=Math.round(2+R()*6)
      const n=noise(x/32,y/8)*.28+noise(x/180,y/65)*.48+noise(x/9,y/2)*.1+R()*.14
      const bright=clamp(1-Math.abs(x-x0)/60)*clamp(1-(y-y0)/60)
      const k=Math.min(6,Math.max(0,Math.round(n*5+bright*2-1.7)))
      r(x,y,w,1,cols[k])
      x+=w
    }
    if (y<y0)continue
    const t=clamp((y-y0)/94)
    const reflected=x0+Math.sin((y-y0)/42)*5
    for(let x=-padX;x<width+padX;){
      const w=Math.round(2+R()*9)
      const n=noise(x/38,y/6)*.64+noise(x/13,y/2)*.22+R()*.22
      const gleam=Math.pow(clamp(1-Math.abs(x-reflected)/(32+t*71)),1.85)
      const c=mix(deepest,bright_,n*.72+(1-t)*.26)
      const dusk=mix(c,gleaming,gleam*.88*n+t*.1)
      r(x,y,w,1,rgb(dusk))
      x+=w
    }
    const mid=reflected+(R()-.5)*(14+42*t)
    if(R()<.61)r(mid-R()*13,y,2+R()*(4+18*t),1,sparks[Math.floor(R()*4)])
  }
  for(let k=0;k<1100;k++){
    const x=R()*p.w-padX,y=R()*p.h-padY
    r(x,y,1+R()*6,1,R()<.5?'#b2e9de52':'#628dbd73')
  }
}
export function reflection(p:Pen,x:number,y:number,length=50):void {
  if(p.dry)return
  const R=random(334+x)
  light(p,x,y+3,19,42,'#ff7440',.24)
  for(let i=0;i<length;i++){
    const b=R()
    if(b<.48)continue
    const d=i/length
    p.r(x+(R()-.5)*(6+12*d)-3,y+i,2+R()*6,1,b>.84?'#ffd78fbd':d<.62?'#f58552c2':'#ec706388')
  }
}

export function paving(p:Pen,x:number,y:number,w:number,h:number,warm:boolean):void {
  const own=wearing()?.floor
  if(own){own(p,x,y,w,h,warm);return}
  const {r,px}=p,R=random(x+2707+y*3137)
  const cobbles=warm?['#765465','#805967','#86606c','#8d626b','#9a6b6b','#a5726b']:['#51455e','#58495f','#655166','#71596a','#7b5e69','#93696b']
  r(x,y,w,h,cobbles[2])
  for(let j=0;j<h;j+=6){
    const rowH=Math.min(h-j,6)
    for(let i=0;i<w;){
      const a=x+i,b=y+j,len=Math.min(w-i,Math.round(6+R()*11))
      const field=noise(a/58,b/22)
      const n=Math.floor(clamp(field*4+R()*2-.28,0,5))
      r(a,b,len,rowH,cobbles[n])
      if(R()<.67)r(a,b,len-1,1,'#352b4a42')
      if(R()<.7)r(a,b,1,rowH,'#3725393f')
      if(R()<.66)r(a+1,b+1,Math.max(1,R()*(len-1)),1,'#e7b09642')
      if(R()<.41)px(a+1,b+2,'#ffd09653')
      if(R()<.22)r(a+len*.54,b+3,2,1,'#3f2d493b')
      i+=len
    }
  }
}

export function wall(p:Pen,x:number,y:number,w:number,h:number):void {
  const {r,px}=p,R=random(x*47+y*97)
  const dress=wearing()?.wall
  r(x,y,w,h,deep)
  for(let j=0;j+3<h;j+=5){
    for(let i=0;i<w;){
      const dx=Math.min(w-i,Math.round(6+R()*9))
      r(x+i,y+j,dx-1,4,(dress?.stones??['#54415c','#53465e','#4c3b52','#635164'])[Math.floor(R()*4)])
      r(x+i,y+j,dx-1,1,dress?.edge??'#796071')
      if(R()<.5) px(x+i,y+j+1,'#9e786f')
      i+=dx
    }
  }
  r(x,y,w,5,'#2a19377d');r(x,y+h-4,w,4,'#1213288f')
  r(x,y-4,w,6,ink)
  for(let i=0;i<w;i+=11){
    const len=Math.min(10,w-i)
    const [top,under,shine,back]=dress?.coping??['#b08379','#704e5c','#e8a074','#815762']
    r(x+i,y-4,len,4,top)
    r(x+i,y,len,1,under)
    r(x+i,y-2,len,1,shine)
    r(x+i,y-4,len,1,back)
  }
  if(w>24)for(let k=0;k<w/66;k++){
    const a=x+R()*(w-14)
    ivy(p,a,y-3,6+R()*8,h*.73)
  }
}
function block(p:Pen,x:number,y:number,w:number,h:number,depth:number,warm=false):void {
  const {r}=p
  // Shade underneath the projecting stones, then leave room for the quay face.
  r(x-1,y+5,w+6,h+depth+4,'#13153169')
  r(x-1,y+2,w+3,h+depth+4,'#11162d98')
  paving(p,x,y,w,h,warm)
  for(const side of [0,1]){
    const ax=side?x+w-4:x-1
    r(ax,y,5,h,ink)
    for(let j=0;j<h;j+=8){
      const len=Math.min(h-j,7)
      r(ax,y+j,4,len,'#9e716f')
      r(ax+1,y+j,1,len,'#d8966b')
      r(ax+2,y+j,1,len,'#ad8a81')
    }
  }
  wall(p,x,y+h,w,depth)
}
function lowerQuay(s:Studio,landings:[number,number][]):void{
  const {p,padX}=s
  // At a corner the exposed returns are vertical. Draw only the visible
  // interval of each adjacent slab, so the masonry lines don't run through.
  let start=-padX
  let edge=0
  for(const [x,y] of landings){
    p.g.save()
    p.g.beginPath()
    p.g.rect(start,156,x-start,204)
    p.g.clip()
    // Only the outside face has coping. Carry the same paving through the
    // junction until it actually meets the step down to the water.
    const outermost=x===landings[landings.length-1][0]
    block(p,-padX,156,padX+x+(outermost?0:12),y-156,22)
    p.g.restore()
    if(edge) {
      p.r(start-5,y-4,5,edge-y,ink)
      for(let a=y-4;a<edge-4;a+=7){
        p.r(start-5,a,4,6,'#a37168')
        p.r(start-4,a,1,6,'#e0a77b')
      }
      p.r(start-2,edge,2,22,'#21182b')
    }
    edge=y
    start=x
  }
}
export function terraces(s:Studio):void {
  const {p,phone,padX,padY}=s
  if(phone){
    lowerQuay(s,[[71,288],[151,276]])
    block(p,-padX,-padY,padX+151,padY+157,21,true)
    block(p,millBank(true),-padY,padX+45,padY+199,22)
  } else {
    lowerQuay(s,[[109,294],[235,274],[280,253]])
    block(p,-padX,-padY,padX+306,padY+179,22,true)
    block(p,millBank(false),-padY,padX+181,padY+202,24)
  }
}

export function stairs(p:Pen,x:number,y:number,w:number,count:number):void {
  const {r,poly}=p
  r(x-5,y-2,w+11,6*count+7,'#17163285')
  for(let j=0;j<count;j++){
    const b=y+j*6
    r(x,b,w,6,ink)
    r(x,b,w,3,j%2?'#cc8874':'#bb8075')
    r(x,b+2,w,1,'#f5ae7e');r(x,b+3,w,2,'#795467')
    r(x+w*(j%2?.31:.71),b,1,4,'#58395165')
    r(x,b,4,5,'#51354f4f')
  }
  for(const dx of [x-4,x+w-2]){
    r(dx,y-7,7,count*6+7,ink)
    for(let i=0;i<count*2;i++){
      r(dx+1,y-6+i*3,5,3,'#9e716e')
      r(dx+1,y-6+i*3,2,3,'#edaa78')
    }
    for(const j of [-2,count*6]) {
      r(dx-1,y+j-8,9,8,ink)
      r(dx,y+j-7,7,6,'#714a59')
      r(dx,y+j-7,7,3,'#c8947a')
      r(dx,y+j-5,7,1,'#f6b781')
    }
  }
  poly('#35193833',x-4,y-3,x+6,y+3,x+6,y+count*6,x,y+count*6)
}

export function bridge(p:Pen,x:number,y:number,w:number):void {
  const {r,px}=p
  // A single shallow stone arch, with two thin balustrades behind the walking surface.
  const rise=(t:number)=>Math.round(Math.sin(Math.PI*t/w)*6)
  for(let i=0;i<w;i++){
    const a=x+i,t=i/w,b=y-rise(i),arch=22-Math.round(20*Math.sqrt(1-Math.pow(2*t-1,2)))
    r(a,b+19,1,16+arch,'#14142d6f')
    r(a,b+24,1,arch+7,ink)
    r(a,b+26,1,arch+4,i%7?'#684b5e':'#3a2c4a')
    r(a,b+28+arch,1,1,'#9d726c')
    r(a,b-1,1,29,ink)
    r(a,b,1,26,i%9?'#98706a':'#745364')
    for(let j=2;j<24;j+=5){
      r(a,b+j,1,1,'#82565a')
      if((i+j)%8===2) px(a,b+j+1,'#d39271')
    }
    for(const j of [0,23]){
      r(a,b+j-6,1,3,'#382437')
      r(a,b+j-6,1,1,'#dd915e')
      r(a,b+j,1,3,'#6d4254')
      px(a,b+j,'#efa965')
      if(i%11<2) r(a,b+j-5,1,6,'#462940')
    }
  }
  for(const i of [1,w-2]){
    for(const d of [0,24])post(p,x+i,y+d,10)
    lamp(p,x+i,y-11,5)
  }
}

export function dock(p:Pen,x:number,y:number,w:number,h:number,anchors:number[]):void {
  const {r,px}=p,R=random(x*28+y*35)
  r(x-3,y+4,w+8,h+14,'#1019316c')
  for(let j=0;j<w;j+=12) r(x+j,y+h,5,14,'#241c33')
  r(x-1,y-1,w+2,h+8,ink)
  r(x,y+h+2,w,3,'#563442')
  for(let i=0;i<h;i+=5){
    const b=y+i,len=Math.min(5,h-i)
    let a=x
    while(a<x+w){
      const size=Math.min(x+w-a,Math.round(33+R()*60))
      const colour=(wearing()?.planks??['#8f5257','#965d59','#89505a','#a5645b','#a7665b'])[Math.floor(R()*5)]
      r(a,b,size-1,len-1,colour)
      r(a,b,size-1,1,'#e89a685e')
      r(a,b+1,1,2,'#ee98744a')
      for(let j=0;j<size/11;j++){
        const start=R()*(size-1)
        r(a+start,b+1+R(),Math.min(2+R()*10,size-start),1,R()<.5?'#fac28240':'#51293d54')
      }
      a+=size
    }
    for(let i=2;i<w-1;i+=30)px(x+i,b+2,'#542d3d')
  }
  r(x,y+h-1,w,1,'#eb9263')
  for(const a of anchors)post(p,x+a,y+h+2)
}

export function falls(p:Pen,x:number,y:number,w:number,h:number):void {
  const {r,px,oval}=p,R=random(313)
  if(p.dry){
    p.g.save()
    p.g.globalCompositeOperation='destination-out'
    oval(x+w/2,y+h,w*.78,11,'#000')
    r(x-4,y-2,w+8,h+2,'#000')
    p.g.restore()
    return
  }
  oval(x+w/2,y+h,w*.78,11,'#4596a9')
  oval(x+w/2,y+h,w*.62,7,'#77c9c9')
  r(x-4,y,w+8,h,'#122946')
  for(let i=0;i<w;i++){
    const col=['#398fb2','#448db1','#3e76a1','#64acc5','#669cc5'][Math.floor(R()*5)]
    const b=y+h-6+R()*8
    r(x+i,y-2,1,b-y,col)
    r(x+i,y-2,1,1+R()*7,'#89c8d2')
    r(x+i,b-6-R()*12,1,4+R()*10,'#95cfd287')
    if(i%3===0)r(x+i,y+R()*h,1,1+R()*5,'#b4efdd')
  }
  for(let i=0;i<30;i++){
    const a=x+R()*w,b=y+h-R()*7
    oval(a,b,1+R()*4,1+R()*2,'#a9e3de')
    px(a,b-R()*7,'#c2fbda')
  }
  for(let i=0;i<35;i++){
    r(x-6+R()*(w+8),y+h+2+R()*27,1+R()*5,1,'#aff7df96')
  }
  light(p,x+w/2,y+h,w,20,'#70ceec',.33)
}
