/**
 * Puts the Moon together: a spaceport among gardens, already in its evening
 * light. What stands still is painted once for each layout. A frame then moves
 * the water and the lights over it and adds the people.
 */

import { lattice, light, studio, type Studio } from '../Quayside/paint'
import { paving, tools } from './apron'
import { sit, type Sitting } from '../Dwellers'
import { air as weatherOf } from '../Elsewhere/air'
import { wear } from '../Elsewhere/dress'
import { dressOf } from '../Elsewhere/lands'
import { nook, simmer } from '../Elsewhere/nook'
import { createLands, KEPT } from '../Elsewhere/kept-lands'
import { aloft, edging } from '../Elsewhere/moonscape'
import { keyOf, type Place } from '@/utils/project-places'
import { tent } from '../Camp/tent'
import { tentAt } from '../Camp/places'
import { evening, pools, tint } from './evening'
import { furnish } from './furnish'
import { greenery } from './gardens'
import { quays } from './quarry'
import { landing } from './shuttle'
import { channel, horizon } from './sky'
import { terminal } from './terminal'

/** What is the same for every place in a land: all that lies behind whoever lives there. */
const farOff=createLands('moon',(phone,_dry,place)=>{
  const s=studio(phone)
  if(place)aloft(s,place.country)
  else horizon(s)
  channel(s)
  if(!place?.near){
    quays(s)
    paving(s)
    pools(s)
    if(!place)terminal(s)
  }
  return s.p.canvas
})

/** What comes after whoever lives at the back of the deck is `front`: by itself with nothing given, and otherwise as it was drawn before. */
function build(phone:boolean,empty:boolean,place?:Place,front:boolean|Studio=false):Studio {
  const s=studio(phone)
  if(front!==true)s.p.g.drawImage(farOff(phone,false,place),-s.padX,-s.padY)
  if(place?.near){
    nook(s,place.near,true,front===true)
    if(front!==true)evening(s)
    return s
  }
  if(typeof front==='object')s.p.g.drawImage(front.p.canvas,-s.padX,-s.padY)
  else{
    landing(s,empty)
    if(place)edging(s)
    greenery(s)
    tools(s)
    furnish(s)
    if(place?.camp)tent(s.p,...tentAt(true,phone),true)
  }
  if(front!==true)evening(s)
  return s
}

interface Kit {s:Studio;ground:OffscreenCanvas;dweller?:Sitting;country?:Place['country']}
/** With the shuttle on its pad, and without. */
const kits=new Map<string,Kit>()
/** Every place is put together on the same one. */
const benches=new Map<boolean,Studio>()
function benchFor(phone:boolean):Studio {
  let s=benches.get(phone)
  if(!s)benches.set(phone,s=studio(phone))
  return s
}
export function portFor(phone:boolean,parked=true,place?:Place):Kit {
  const key=`${phone} ${parked} ${keyOf(place)}`
  let kit=kits.get(key)
  if(kit)kits.delete(key)
  else kit=wear(dressOf(place),()=>{
    const s=benchFor(phone)
    const front=place&&build(phone,!parked,place,true)
    const dweller=place&&front&&sit(place,true,phone,front,(q,left,top)=>tint(s,q,left,top),kits.get(`${phone} ${!parked} ${keyOf(place)}`)?.dweller?.made)
    return {s,ground:build(phone,!parked,place,place?.near?false:front).p.canvas,dweller,country:place?.country}
  })
  if(kits.size>=KEPT*2)kits.delete(kits.keys().next().value!)
  kits.set(key,kit)
  return kit
}

/** What more than the first picture is needed before anything moves: the rest of whoever lives there. */
export const canPortMove=(phone:boolean,place?:Place):boolean=>(portFor(phone,false,place).dweller?.rested()??true)
export const makePortMovable=(phone:boolean,place?:Place):boolean=>portFor(phone,false,place).dweller?.another()??false

/** The slow channel between the decks: rows of water that slide, away from solid edges. */
const CHANNEL:Record<'phone'|'desktop',readonly (readonly [x:number,y:number,w:number,h:number])[]>={
  phone:[[66,351,32,42],[111,386,86,22],[153,263,6,37]],
  desktop:[[298,194,45,100],[300,295,64,26],[154,319,147,36],[380,321,95,32]],
}

/** What moves whether or not anyone is working. */
function air({s,ground}:Kit,t:number):void {
  const {phone,p,padX,padY}=s,{px,r,g}=p
  for(const [x,y,w,h] of CHANNEL[phone?'phone':'desktop'])for(let j=0;j<h;j++){
    const k=Math.round(Math.sin(t*1.5+j*.45)+.6*Math.sin(t*2.4+j))
    if(k)g.drawImage(ground,x+padX+k,y+j+padY,w,1,x,y+j,w,1)
    if(j%6===0){
      const u=(t*.3+lattice(j,x))%1
      g.globalAlpha=.5*Math.sin(u*Math.PI)
      r(x+(w-5)*lattice(x,j)+u*2,y+j,3,1,j%4?'#72d9d6':'#ffcf85')
      g.globalAlpha=1
    }
  }
  light(p,phone?8:309,phone?19:21,24,23,'#ff8b30',.20+.18*Math.sin(2.8*t))
  for(let i=0;i<(phone?13:29);i++){
    const x=Math.floor(lattice(i,59)*(phone?228:552)),y=Math.floor(lattice(i,161)*40)-12
    if(Math.abs(x-(phone?124:117))<41)continue
    g.globalAlpha=Math.max(0,Math.sin((.7+lattice(i,27))*t+i))*.77
    px(x,y,'#ffebe2')
    g.globalAlpha=1
  }
}

export function paintPort(phone:boolean,listening:boolean,target:OffscreenCanvasRenderingContext2D,t:number,draw:(s:Studio)=>void,parked=true,place?:Place):void {
  const kit=portFor(phone,parked,place),{p,padX,padY}=kit.s
  p.g.drawImage(kit.ground,-padX,-padY)
  wear(dressOf(place),()=>{
    kit.dweller?.draw(p,t)
    if(place?.near)simmer(kit.s,listening,t,{near:place.near,moon:true})
    else air(kit,t)
    draw(kit.s)
    if(kit.country)weatherOf(kit.country,kit.s,t,true)
  })
  target.drawImage(p.canvas,0,0)
}
