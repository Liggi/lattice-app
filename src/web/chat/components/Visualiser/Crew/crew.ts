import { isGesture } from '@/utils/work-gestures'
import { isSeated, type Part } from './actors'
import type { Frame } from './acting'
import { type Pen, surface } from '../Quayside/paint'
import { wornBefore, wornBehind } from '../Belongings/paint'
import { lookOf, wearing } from '../Elsewhere/dress'
import { figureOf, firstAs, type Figure } from '@/utils/cast'
import { clothing, legs, sleeves } from './clothing'
import { clothes, portrait, rim, silver } from './portrait'
import { footmark } from './footmark'

/** The first thirteen have their coats drawn in here, and only a world with clothes of its own has others for them. */
const dressedAs=(id:number):Figure|null=>figureOf(id)??(wearing()?.wardrobe?firstAs(id):null)

const glove='#fff2cc',glass='#6effef', boot='#282445',peach='#ffc579'
const bright='#fffbe7'

function feet(p:Pen,a:Part,f:Frame,moon:boolean){
  const {r,line}=p
  const {c}=clothes(a.id),who=dressedAs(a.id),own=moon||!who?null:legs(who)
  for(const side of [1,-1]){
    const step=a.step
    const [dx,dy]=step?.feet[side===1?0:1]??[0,0]
    const lift=step?(step.lead===side?step.rise:0):side===1?f.foot:0
    const x=step?(dx+side*2)*(f.flip?-1:1):side*3
    const y=dy-lift+1-(side===1&&f.view==='side'?1:0)
    const sole=moon?silver[1]:c[0]
    const bend=lift?2:0
    const kneeX=Math.round(x*.6)+bend
    const kneeY=Math.round((y-7)/2)
    line(side*2-2,-7,kneeX-2,kneeY-2,rim,5)
    line(kneeX-2,kneeY-2,x-2,y-3,rim,5)
    line(side*2-1,-7,kneeX-1,kneeY-1,moon?silver[1]:own?.[1]??'#493453',3)
    line(kneeX-1,kneeY-1,x-1,y-3,moon?silver[0]:own?.[0]??boot,3)
    r(kneeX-1,kneeY-1,3,1,moon?glove:'#86515a')
    const toe=f.view==='forward'||f.view==='away'?side:1
    r(x-2,y-3,5,4,rim);r(x+toe-2,y-2,5,3,rim)
    r(x-1,y-3,3,2,sole);r(x+toe-1,y-2,3,2,moon?silver[2]:'#613743')
    r(x+toe-1,y-2,2,1,moon?bright:'#d47a51')
    r(x-1,y-1,3,1,moon?silver[1]:'#99553e');r(x+toe-1,y-2,3,1,moon?glove:'#ffb966')
    if(moon)r(x-1,y-3,3,1,c[1])
  }
}

function coat(p:Pen,a:Part,f:Frame,moon:boolean,t:number){
  const {r,px,line,oval}=p
  const {c,trim}=clothes(a.id)
  const side=f.view==='side',front=f.view==='forward'
  const {id}=a
  const wind=Math.round(Math.sin(t*2.7+id)*1.2)+f.loose
  const chest=side?3:front?0:2
  const who=dressedAs(id)
  if(moon){
    // A two-piece ceramic shell over the dark flex joint. The folded collar
    // catches sky light. The cylinders sit behind the near shoulder.
    const pack=f.view==='away'?0:front?-6:-7
    r(pack-3,-11,7,10,rim);r(pack-4,-10,8,7,rim)
    r(pack-3,-10,6,7,silver[1]);r(pack-3,-9,5,6,silver[0])
    r(pack-3,-10,6,1,silver[3]);r(pack-3,-8,1,4,silver[2])
    r(pack-2,-6,4,3,'#13253d');r(pack-1,-5,2,1,glass)
    r(pack-2,-3,4,1,c[1])
    if(!front&&id!==5){r(pack-3,-15,1,6,rim);r(pack-3,-16,1,2,glass)}
    oval(0,-8,6,5,rim);r(-5,-10,11,7,rim)
    r(-4,-11,9,7,silver[0]);r(-1,-11,6,6,silver[2]);r(3,-10,2,5,silver[3])
    r(-4,-6,9,2,boot);r(-4,-5,6,1,silver[1])
    r(chest-2,-10,5,4,c[0]);r(chest-2,-10,4,3,c[2]);r(chest,-9,3,1,c[3])
    r(chest-1,-6,3,2,c[0]);r(chest,-6,2,1,glass)
    r(-6,-12,13,2,c[0]);r(-5,-12,11,1,c[2]);r(chest,-12,4,1,trim)
    if(f.view==='away'){
      r(-5,-12,11,10,rim);r(-4,-11,9,8,silver[2]);r(-3,-9,7,6,silver[0])
      r(-2,-8,5,2,glass);r(-1,-5,3,1,c[2])
    }
  }else if(!who){
    // Long oilskin or short waistcoat, with lit pleats and side satchel.
    const long=id===0||id===5||id===11
    const hem=long?-2:-3
    p.poly(rim,-5,-12,4,-12,6,-8,7,hem,-7,hem,-6,-9)
    if(f.view==='away'){
      // The strap comes over the other shoulder from behind, and the satchel hangs on the other hip.
      r(-5,-10,10,7,c[0]);r(-4,-11,9,7,c[1]);r(1,-11,4,6,c[2]);r(4,-9,1,4,c[3])
      r(-5,hem-3,11,2,c[1]);r(-5,hem-1,12,1,rim);r(-4,hem-2,9,1,c[2])
      line(0,-9,0,hem-2,c[0]);r(-4,-6,9,1,c[0])
      line(-3,-11,4,-6,'#6c323a',2);line(-3,-11,4,-6,peach)
      r(3,-8,5,6,rim);r(4,-7,3,4,'#833d41');r(4,-7,3,1,'#f69c52');px(5,-5,sun)
    }else{
    r(-4,-10,9,7,c[0]);r(-2,-11,7,6,c[1])
    r(2,-10,3,6,c[2]);r(4,-9,1,4,c[3])
    r(-5,hem-3,10,2,c[1]);r(-5,hem-1,12,1,rim);r(-4,hem-2,8,1,c[2])
    line(-2,-11,chest+1,-6,'#6c323a',2)
    line(-2,-11,chest+1,-6,peach)
    r(-5,-6,10,2,rim);r(-4,-6,8,1,'#69393e')
    r(chest-1,-6,2,2,peach);px(chest,-6,bright)
    r(-6,-8,5,5,rim);r(-5,-7,4,3,'#833d41');r(-5,-7,4,1,'#f69c52');px(-3,-6,sun)
    if(id===5||id===7){
      r(chest-3,-10,5,7,'#9b423b')
      r(chest-2,-10,4,6,'#fcb760');r(chest-1,-8,3,2,'#ae533d')
      r(chest-2,-5,4,1,'#ffe49f')
    }
    }
  }
  if(who){clothing(p,who,f,moon);return}
  if(id===0||id===9||id===5){
    // Cloth trails the shoulder instead of moving the entire head.
    const scarf=id===5?'#ffe984':trim
    const dx=f.lean>1?1:0
    const end=moon?-10:-12-dx
    line(-3,-11,end,-9+wind,rim,3)
    line(-4,-11,end,-9+wind,id===5?'#c8443e':'#146684',2)
    line(-4,-11,end,-9+wind,scarf)
    px(end-1,-9+wind,scarf)
    r(-5,-13,11,3,rim);r(-5,-12,9,2,id===5?'#ed773c':'#259b9e')
    if(f.view==='away'){r(-4,-12,8,1,scarf);r(-2,-11,3,3,rim);r(-1,-11,2,3,scarf);return}
    r(-3,-12,7,1,scarf)
    r(chest-2,-11,3,2,scarf)
    px(chest,-10,bright)
  }
}

const sun='#ffcc62'
/** One of their hands, over what it holds. */
export const grip=(p:Pen,id:number,x:number,y:number,moon:boolean):void=>hand(p,lookOf(id),x,y,moon)
function hand(p:Pen,id:number,x:number,y:number,moon:boolean):void{
  const {s,c}=clothes(id)
  p.r(x-2,y-1,5,3,rim);p.r(x-1,y-2,3,5,rim)
  p.r(x-1,y-1,3,3,moon?silver[1]:s[1])
  p.r(x-1,y-1,3,2,moon?glove:s[3]);p.px(x-2,y,moon?c[2]:s[2])
}
function arm(p:Pen,a:Part,f:Frame,moon:boolean,near:boolean){
  const {r,line,px}=p
  const {c}=clothes(a.id),who=dressedAs(a.id)
  const [x,y]=near?f.wrist:f.free
  const front=f.view==='forward'||f.view==='away'
  const w=who?.build??0,sx=(front?(near?5+w:-5-w):near?-1:-4-w)+f.lean
  const sy=-10+f.lift-(who?.height??0)
  const dx=x-sx
  const raised=y<sy-2
  const bx=raised&&f.points&&near?Math.round(sx+dx*.45):raised?Math.round(sx+dx*.65)+(near?1:-1):Math.round(sx+dx*.38)
  // A signal is given with a straight arm.
  const by=raised&&(a.act||f.points&&near)?Math.round(sy+(y-sy)*.42):raised?sy-1:Math.round((sy+y)*.5)+2
  const cloth=moon?silver:c,[upper,lower]=who?sleeves(who,moon):[cloth,cloth]
  // Sleeve, elbow, cuff and palm have a shared joint in every pose.
  line(sx-2,sy-2,bx-2,by-2,rim,5)
  line(bx-2,by-2,x-2,y-2,rim,5)
  line(sx-1,sy-1,bx-1,by-1,upper[0],3)
  line(bx-1,by-1,x-1,y-1,lower[1],3)
  line(sx-1,sy-1,bx-1,by-1,upper[2],2)
  line(bx-1,by-1,x-1,y-1,lower[2])
  r(sx-1,sy-1,3,2,c[2]);r(sx-1,sy-2,3,1,c[3])
  px(sx+1,sy-1,moon?bright:c[3])
  if(raised)r(x-1,y+2,3,2,c[1])
  else r(x+(dx>0?-3:2),y-1,2,3,moon?c[2]:c[0])
  hand(p,a.id,x,y,moon)
}

/** What they hold, in the right order with them: `under` is behind their body and `mid` between it and the arm on our side. */
export interface Layers {under?:(p:Pen)=>void;mid?:(p:Pen)=>void;/** Over both arms, for what they hold up between themselves and us. */last?:(p:Pen)=>void;/** It is on the far side of them from us, and so are both arms. */beyond?:boolean;/** The arm on the far side goes up behind their head. */past?:boolean}
export function person(p:Pen,part:Part,f:Frame,moon:boolean,t:number,layers?:Layers):void{
  const a={...part,id:lookOf(part.id)}
  const {id,x,y}=a,tall=figureOf(id)?.height??0
  const seated=isSeated(a.place)
  const scene=p
  // Somebody with half of what two people hold takes up more room.
  // Hats and hair of the later ones go higher and wider.
  // So does a parcel or a lens held up over their head.
  const sole=isGesture(part.doing?.kind)||figureOf(id)?46:36
  p=layers?roomy??=surface(ROOMY,62):sole===46?tallest??=surface(56,62):actor??=surface(48,52)
  const middle=p.w/2
  p.g.clearRect(0,0,p.w,p.h)
  p.at(middle,sole,f.flip,()=>{
    if(seated)p.g.translate(0,2)
    if(layers?.beyond){layers.mid?.(p);arm(p,a,f,moon,false);arm(p,a,f,moon,true)}
    feet(p,a,f,moon)
    if(!layers?.beyond&&(f.free[1]>-13||layers?.past))arm(p,a,f,moon,false)
    layers?.under?.(p)
    p.at(f.lean,-1+f.lift-tall,false,()=>{wornBehind(p,a,f,moon);coat(p,a,f,moon,t);wornBefore(p,a,f,moon)})
    p.at(f.lean+f.turn,-17+f.lift+f.tilt-tall,false,()=>portrait(p,id,moon,f))
    if(layers?.beyond)return
    if(f.free[1]<=-13&&!layers?.past)arm(p,a,f,moon,false)
    layers?.mid?.(p)
    arm(p,a,f,moon,true)
    layers?.last?.(p)
  })
  illuminate(scene,p,a,f.flip,x,y,moon,sole)
}

// Shade a single sprite before it meets the scenery. The first opaque
// pixels pick up rim light and cast a short projected shadow under the feet.
let actor:Pen|undefined,tallest:Pen|undefined,roomy:Pen|undefined
const ROOMY=84
function illuminate(p:Pen,s:Pen,a:Part,flip:boolean,x:number,y:number,moon:boolean,sole:number){
  const {w,h,g}=s
  const img=g.getImageData(0,0,w,h),d=img.data
  const lit=a.open*(a.place===5||a.place===0||a.place===1?1:.35)
  const side=a.face==='left'?-1:1
  const cold=moon&&(a.place===0||a.place===5||a.place===9)
  const strength=(a.tool||a.activity?.45:.24)+lit*.48
  let last=-1
  for(let v=0;v<h;v++){
    let lo=w,hi=0
    for(let u=1;u<w-1;u++){
      const i=(u+v*w)*4
      if(!d[i+3])continue
      if(u<lo)lo=u
      if(u>hi)hi=u
      const close=1-d[i+side*4+3]/255
      const edge=1-d[i-side*4+3]/255
      const up=1-d[i-w*4+3]/255
      const floor=(v-sole+16)*.038
      const band=Math.min(1,Math.max(0,.7+(u-w/2)*side*.04))
      const hot=strength*(.066*band+.39*close+.25*up)*Math.max(.35,1-floor*.67)
      const bounce=edge*.18+up*.13
      const red=d[i],gr=d[i+1],b=d[i+2]
      d[i]=red+(255-red)*(hot*(cold?.4:1)+.09*bounce)+5
      d[i+1]=gr+(255-gr)*(hot*(cold?.94:.65)+.64*bounce)+4
      d[i+2]=b+(255-b)*(hot*(cold?1:.25)+bounce)+4
    }
    if(hi>lo&&v<sole){
      const row=Math.round((sole-v)*.26)
      if(row===last)continue
      last=row
      const off=Math.round((sole-v)*side*(.28+.13*lit))
      p.r(x+lo-w/2-off,y+row,hi-lo+1,1,'#0e113b63')
    }
  }
  g.putImageData(img,0,0)
  p.oval(x,y+1,11,3,'#140d3159');p.oval(x,y+1,7,2,'#0e10277f')
  // Somebody still in the boat or the shuttle has no ground under them.
  if(a.marked&&!a.aboard?.in)footmark(p,a,flip,moon)

  p.add(s,x-w/2,y-sole)
}
