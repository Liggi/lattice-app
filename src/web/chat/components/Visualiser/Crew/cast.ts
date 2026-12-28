/** Everyone, with the tools they use, over the ground of either world. */

import { paintPress, planks } from '../Jobs/paint'
import type { Press } from '../Jobs/station'
import {beacon,carving} from '../Camp/carving'
import type {Dweller} from '@/utils/project-places'
import {weather} from './weather'
import { handleTools, handling, heldGlass } from './coordinator'
import { toolFor, type Layout, type Part } from './actors'
import { type Pen, lamp, light, surface } from '../Quayside/paint'
import { measure } from '../Quayside/work'
import { type Frame, pose } from './acting'
import { person,grip } from './crew'
import { headroom } from './portrait'
import { lookOf } from '../Elsewhere/dress'
import { isGesture } from '@/utils/work-gestures'
import { paintFlight, type Flight } from '../Deskwork/fleet'
import { proof, table, telescope } from './instruments'
import { question, thought, words, wordsToo } from './thoughts'
import { gesture, heldSignal } from '../Arrivals/hello'
import { perform, withHands, type Hands } from '../Together/acting'
import { atWork } from '../Together/atwork'
import { eased, setTime } from '../Together/easing'
import { ledger } from '../Together/held'
import { hung, tray } from '../Together/props'

const edge='#1b1833',paper='#fff2cb',mint='#86ffd8',amber='#ffb547'

function cup(p:Pen,a:Part,t:number,moon:boolean,f:Frame):void{
  const {r,px}=p
  const [x,hand]=f.wrist,y=hand-1
  if(moon){
    r(x-1,y-4,6,8,edge);r(x,y-3,4,6,'#396898');r(x,y-2,1,4,mint)
    r(x,y-4,4,1,amber);r(x,y-6,2,2,paper);px(x+3,y-1,mint)
  }else{
    r(x+2,y-1,6,5,edge);r(x+3,y,4,3,paper)
    r(x-1,y-3,7,7,edge);r(x,y-2,5,5,paper)
    r(x,y-2,5,1,'#773442');r(x,y+1,5,1,'#70cbb7')
    for(let i=0;i<7;i++){
      const age=(i+t*4)%7
      px(x+3+Math.sin(age+t*3),y-4-age,'#ffeace88')
    }
  }
  grip(p,a.id,x-1,y+1,moon)
}

/** The ledger with nobody at it. */
function shutLedger(p:Pen,layout:Layout):void{
  const [sx,sy]=layout.stations[1],cx=sx+(layout.moon?19:20),cy=sy-12
  p.r(cx-6,cy-3,13,8,edge)
  p.r(cx-5,cy-2,11,6,'#90394a');p.r(cx-4,cy-1,1,4,amber)
  p.r(cx-1,cy,5,1,amber)
}

/** The ledger as it lies for whoever is at the near end of the desk, with its lines running away from us. It stays open while they are off for something. */
function laidOut(p:Pen,layout:Layout,a:Part,_t:number,f:Frame):void{
  // What they have taken out stands where it lay.
  if(isGesture(a.doing?.kind))return
  const activity=a.doing?.on??a.activity,[sx,sy]=layout.stations[1],{moon}=layout
  if(!activity||toolFor({place:1,bearing:'working',activity})!=='ledger'){shutLedger(p,layout);return}
  light(p,sx+20,sy-12,19,16,moon?'#53dedb':'#ffbb43',.34)
  ledger(p,sx+(moon?12:13),sy-12,moon,f.page??0)
}

/** The table, the easel, the catalogue and the telescope are there when nobody is. */
function away(place:number,{stations}:Layout):Part{
  const [x,y,face]=stations[place]
  return {place,id:place,x,y,face,bearing:'resting',open:0,since:Infinity,replaced:false}
}

/** What somebody walking behind it is hidden by. `y` is where it meets the ground, in the picture's own pixels. */
export interface Screen {y:number;x0:number;y0:number;shape:Pen}
/** Room for anybody, their hat and their shadow. */
const VEIL={w:96,h:72,x:48,y:58}
let veil:Pen|undefined
/** Somebody opening a chart for the person beside them holds it out in front of them both, and of the work they are at. */
const towards=({doing}:Part):number=>doing?.kind==='direct'&&doing.reach&&doing.reach[1]<14?Math.max(0,doing.reach[1])+6:0
/** Whether it is in front of somebody on the move. What they stand in front of at a spot of their own isn't, unless they are further back than that spot: they would only jump out in front of it as they stopped. */
export function hides({y,x0,y0,shape}:Screen,a:Part):boolean{
  return y>a.y+towards(a)&&!a.own?.some(([ox,oy])=>y>oy&&a.y>=oy&&x0<ox+11&&x0+shape.w>ox-11&&y0<oy+12&&y0+shape.h>oy-32)
}
/** Draws someone on the move with whatever stands in front of them left standing in front of them. */
function passing(p:Pen,a:Part,f:Frame,{moon}:Layout,t:number,screens:readonly Screen[],hands?:Hands):void{
  const v=veil??=surface(VEIL.w,VEIL.h),{g}=v,left=a.x-VEIL.x,top=a.y-VEIL.y
  g.clearRect(0,0,VEIL.w,VEIL.h)
  g.save()
  g.translate(-left,-top)
  if(a.aboard?.low){
    // Getting up from behind the side.
    g.beginPath()
    g.rect(left,top,VEIL.w,VEIL.y-a.aboard.low+8)
    g.clip()
  }
  withHands(v,a,f,hands,moon,()=>person(v,a,f,moon,t,hands?.layers))
  heldSignal(v,a,f,moon)
  if(a.aboard?.dim){
    // Out of the light, until they are out of the door.
    g.globalCompositeOperation='source-atop'
    g.globalAlpha=a.aboard.dim
    v.r(left,top,VEIL.w,VEIL.h,'#101a3a')
    g.globalAlpha=1
  }
  g.globalCompositeOperation='destination-out'
  for(const screen of screens){
    const {x0,y0,shape}=screen
    if(hides(screen,a)&&x0<left+VEIL.w&&x0+shape.w>left&&y0<top+VEIL.h&&y0+shape.h>top)v.add(shape,x0,y0)
  }
  g.restore()
  p.add(v,left,top)
}

function someone(p:Pen,layout:Layout,a:Part,f:Frame,t:number,screens:readonly Screen[],hands?:Hands):void{
  const {moon}=layout,{id,x,y,tool,place}=a
  if(a.step||a.aside||a.aboard||a.doing&&place<0){passing(p,a,f,layout,t,screens,hands);return}
  const tools=id===0&&place===0&&!a.act?handling(f,a,t):undefined
  if(a.bearing==='unknown'){
    // Faint, and never moving: nothing says that they are.
    p.g.save();p.g.globalAlpha=.5
    person(p,a,f,moon,0)
    p.g.restore()
  }else{
    if(a.bearing!=='resting')light(p,x,y-5,id?24:32,17,moon?'#719dde':'#ff9950',id?.16:.25)
    withHands(p,a,f,hands,moon,()=>person(p,a,f,moon,t,hands?.layers))
  }
  if(a.act){heldSignal(p,a,f,moon);return}
  if(hands?.layers)return
  if(tools)handleTools(p,a,f,layout,tools,t)
  else if(f.cup!==undefined)p.at(x,y,f.flip,()=>cup(p,a,t,moon,f))
  else if(tool==='pole'){
    measure(p,x,y+f.wrist[1]+8)
    grip(p,id,x-f.wrist[0],y+f.wrist[1],moon)
  }
  else if(tool==='sandglass')p.at(x,y,f.flip,()=>heldGlass(p,a,f,moon,t))
}

/** What is drawn with whoever is at it: the table, the easel and the ledger before them, whose hands are on top of what is there, and the telescope after. */
export type Fitting=(p:Pen,layout:Layout,a:Part,t:number,f:Frame)=>void
const FITTINGS:readonly (readonly [place:number,order:number,draw:Fitting])[]=[[0,-.5,table],[5,-.5,proof],[1,-.5,laidOut],[9,.5,telescope]]

/** What people have put down. */
export interface Lying {/** What the project's jobs run on, which is always there. */machine?:Press;/** What is on the table, and whether each has been opened. */tray:readonly boolean[];/** What the Fleet's couriers have set off with. */flights?:readonly Flight[];left:readonly {x:number;y:number;shows:number}[];/** What whoever the conversation is with keeps, or the lantern of a new project. `foot` is what it stands on meeting the ground. */kept?:{what:'carving'|'light';animal?:Dweller;x:number;y:number;foot:number;shows:number}}
/** Draws the boat or the shuttle. `riders` draws whoever is still in it. */
export type PaintRide=(p:Pen,riders:()=>void)=>void

/** Everyone, and what they work at, from the back of the scene to the front. */
/** What a world of its own draws among the people: its things in their order, and its own table, press and the rest in place of the harbour's. */
export interface Scenery {
  things:readonly {y:number;draw:(p:Pen,t:number)=>void}[]
  fittings?:Partial<Record<number,Fitting>>
  machine?:(p:Pen,machine:Press,t:number)=>void
}
export function paintCast(p:Pen,layout:Layout,parts:readonly Part[],t:number,screens:readonly Screen[]=[],lying:Lying,ride?:PaintRide,parked=true,scenery?:Scenery):void{
  const {moon,stations}=layout,frames=new Map(parts.map((part)=>[part,gesture(part,pose(part,part.clock??t),moon)]))
  setTime(t)
  const hands=new Map(parts.map((part)=>[part,part.doing||part.holds||part.gait?perform(part,frames.get(part)!,layout,t):atWork(part,frames.get(part)!,layout,part.clock??t)]))
  for(const part of parts)eased(part,frames.get(part)!)
  const draw=(a:Part):void=>someone(p,layout,a,frames.get(a)!,t,screens,hands.get(a))
  // Whoever goes to meet somebody leaves their place as it is.
  const here=[...parts,...parts.flatMap(({back,grown,activity})=>back===undefined?[]:{...away(back,layout),open:1,grown,activity})],at=new Map(here.map((part)=>[part.place,part]))
  if(!scenery)weather(p,layout,here,t,parked)
  const riding=parts.filter(({aboard})=>aboard?.in),off=moon?[]:parts.filter(({aboard})=>aboard&&!aboard.in)
  const items=parts.filter((a)=>!riding.includes(a)&&!off.includes(a)).map((a)=>({y:a.y+towards(a),draw:()=>draw(a)}))
  for(const [place,order,fitting] of FITTINGS){
    const a=at.get(place)??away(place,layout),f=frames.get(a)??pose(a,t)
    items.push({y:stations[place][1]+order,draw:()=>(scenery?.fittings?.[place]??fitting)(p,layout,a,a.clock??t,f)})
  }
  const machine=lying.machine
  // The planks run behind the first lamp on the bridge.
  if(machine&&!moon&&!scenery&&!layout.phone)items.push({y:-Infinity,draw:()=>planks(p)},{y:139,draw:()=>lamp(p,303,139,5)})
  if(machine)items.push({y:machine.y-.3,draw:()=>scenery?.machine?scenery.machine(p,machine,t):paintPress(p,machine,moon,t)})
  for(const {y,draw:thing} of scenery?.things??[])items.push({y,draw:()=>thing(p,t)})
  if(lying.tray.length)items.push({y:stations[0][1]-.4,draw:()=>tray(p,layout,lying.tray)})
  for(const {x,y,shows} of lying.left)items.push({y:y-1,draw:()=>hung(p,x,y,moon,shows)})
  const {kept}=lying
  if(kept)items.push({y:kept.foot,draw:()=>{
    p.g.save();p.g.globalAlpha=kept.shows
    if(kept.what==='light')beacon(p,kept.x,kept.y,.9+.1*Math.sin(t*7.3)*Math.sin(t*2.9),moon)
    else if(kept.animal)carving(p,kept.x,kept.y,kept.animal,moon)
    p.g.restore()
  }})
  // The pad is behind everybody, and the quay's edge in front.
  if(moon)ride?.(p,()=>riding.forEach(draw))
  for(const item of items.sort((a,b)=>a.y-b.y))item.draw()
  if(!moon)ride?.(p,()=>riding.forEach(draw))
  off.forEach(draw)
  for(const flight of lying.flights??[])paintFlight(p,layout,flight)
}

/** Goes on last, so that neither the light nor the foreground covers it. */
export function paintThoughts(p:Pen,layout:Layout,parts:readonly Part[]):void{
  for(const a of parts){
    if(a.bearing==='asking'){const [x,y]=a.asksAt??[a.x,a.y];question(p,x,y-headroom(lookOf(a.id)))}
    else if(a.unheard&&!a.activity)words(p,a.x,a.y-headroom(lookOf(a.id)),layout.moon)
    else{
      const clear=Math.min(1,...parts.map((b)=>b===a||b.place>=0?1:covered(a,b)))
      if(clear===1){thought(p,a,layout.moon);if(a.unheard)wordsToo(p,a,layout.moon);continue}
      const v=veil??=surface(VEIL.w,VEIL.h),left=a.x-VEIL.x,top=a.y-VEIL.y-10
      v.g.clearRect(0,0,VEIL.w,VEIL.h)
      v.g.save()
      v.g.translate(-left,-top)
      thought(v,a,layout.moon)
      if(a.unheard)wordsToo(v,a,layout.moon)
      v.g.restore()
      p.g.save()
      p.g.globalAlpha=clear
      p.add(v,left,top)
      p.g.restore()
    }
  }
}
/** How much of a bubble shows with somebody passing: less and less of it as their face comes behind it. */
const covered=(a:Part,b:Part):number=>1-.75*Math.min(1,Math.max(0,(1.35-Math.max(Math.abs(a.x-b.x)/16,Math.abs(a.y-46-(b.y-22))/19))/.5))
