/**
 * Puts the harbour together. What stands still is painted once for each
 * layout. A frame then moves the water, adds the boats and the people, and
 * colours what is in sight.
 */

import { type Run, dusk } from './dusk'
import { flow, stir, stirAbove } from './life'
import { type Studio, studio } from './paint'
import { sit, type Sitting } from '../Dwellers'
import { wear } from '../Elsewhere/dress'
import { dressOf } from '../Elsewhere/lands'
import { keyOf, type Place } from '@/utils/project-places'
import { foreground, ground, inFront, openWater } from './quay'
import { lattice, surface, type Pen } from './surface'
import { air } from '../Elsewhere/air'
import { createLands, KEPT, landOf } from '../Elsewhere/kept-lands'

interface Ground {pixels:Uint32Array}
interface Kit {
  place?:Place
  /** Whoever lives at the back of it. */
  dweller?:Sitting
  /** What the land looks like from there: every place in it has the same trees in front and the same light. */
  land:string
  s:Studio
  grounds:Map<boolean,Ground>
  front:OffscreenCanvas
  /** Where the open water is, and where no near tree hides it. Only a moving picture needs it. */
  water?:{all:Uint8Array;seen:Uint8Array}
  frame:ImageData
}
/** What a frame is put together on, whichever place it is of. */
const benches=new Map<boolean,Pick<Kit,'s'|'frame'>>()
function benchFor(phone:boolean):Pick<Kit,'s'|'frame'> {
  let it=benches.get(phone)
  if(!it){
    const s=studio(phone)
    benches.set(phone,it={s,frame:new ImageData(s.p.w,s.p.h)})
  }
  return it
}
/** Dusk remembers the picture it last coloured, so there is one for the land being shown. It takes a few milliseconds to make. */
let light:{land:string;colour:ReturnType<typeof dusk>}|null=null
function lightFor({land,s,place}:Kit):ReturnType<typeof dusk> {
  if(light?.land!==land)light={land,colour:wear(dressOf(place),()=>dusk(s))}
  return light.colour
}
const nearest=createLands('harbour front',(phone,_dry,place)=>wear(dressOf(place),()=>foreground(phone).p.canvas))
const kits=new Map<string,Kit>()

function kitFor(phone:boolean,place?:Place):Kit {
  const key=`${phone} ${keyOf(place)}`
  let kit=kits.get(key)
  if(kit)kits.delete(key)
  else{
    kit=wear(dressOf(place),()=>{
      return {place,land:landOf(phone,false,place),...benchFor(phone),front:nearest(phone,false,place),grounds:new Map(),
        dweller:place?sit(place,false,phone,inFront(phone,place)):undefined}
    })
    if(kits.size>=KEPT)kits.delete(kits.keys().next().value!)
  }
  kits.set(key,kit)
  return kit
}
function groundFor(kit:Kit,phone:boolean,milling:boolean):Ground {
  let it=kit.grounds.get(milling)
  if(!it){
    const {p}=wear(dressOf(kit.place),()=>ground(phone,milling,kit.place))
    it={pixels:new Uint32Array(p.g.getImageData(0,0,p.w,p.h).data.buffer)}
    kit.grounds.set(milling,it)
  }
  return it
}
function waterFor(kit:Kit,phone:boolean):NonNullable<Kit['water']> {
  if(!kit.water){
    const all=wear(dressOf(kit.place),()=>openWater(phone,kit.place)),{width:w,height:h}=kit.front,near=kit.front.getContext('2d')!.getImageData(0,0,w,h).data
    kit.water={all,seen:all.map((wet,i)=>wet&&near[i*4+3]<200?1:0)}
  }
  return kit.water
}
/** The ground with the open water cut out. */
function solidFor(kit:Kit,it:Ground,water:Uint8Array):Pen {
  const {w,h}=kit.s.p,image=new ImageData(w,h),pixels=new Uint32Array(image.data.buffer),solid=surface(w,h)
  for(let i=0;i<pixels.length;i++)if(!water[i])pixels[i]=it.pixels[i]
  solid.g.putImageData(image,0,0)
  return solid
}
/** What a layout needs, in the order it is needed: the first picture takes one step, and moving takes two. */
export const steps=(phone:boolean,milling:boolean,place?:Place):(()=>boolean|void)[]=>[
  ()=>{groundFor(kitFor(phone,place),phone,milling)},
  ()=>makeMovable(phone,place),
  ()=>{groundFor(kitFor(phone,place),phone,!milling)},
]
export const canMove=(phone:boolean,place?:Place):boolean=>kits.get(`${phone} ${keyOf(place)}`)?.water!==undefined
/** Does the next part of what moving needs, and says whether there may be more. */
export function makeMovable(phone:boolean,place?:Place):boolean {
  const kit=kitFor(phone,place)
  if(kit.dweller?.another())return true
  waterFor(kit,phone)
  return false
}

/** What a view needs in every frame until something other than time changes. */
export interface Hung {phone:boolean;milling:boolean;crop:Run;kit:Kit;ground:Ground;moving?:{wet:Uint32Array;water:Uint8Array;solid:Pen}}
export function hangHarbour(phone:boolean,milling:boolean,crop:Run,place?:Place):Hung {
  const kit=kitFor(phone,place)
  return {phone,milling,crop,kit,ground:groundFor(kit,phone,milling)}
}
function movingFor(hung:Hung):NonNullable<Hung['moving']> {
  if(!hung.moving){
    const {phone,crop,kit,ground}=hung,{w}=kit.s.p,[cx,cy,cw,ch]=crop,{all,seen}=waterFor(kit,phone)
    const wet:number[]=[]
    for(let y=cy;y<cy+ch;y++)for(let x=cx;x<cx+cw;x++)if(seen[y*w+x])wet.push(y*w+x)
    hung.moving={wet:Uint32Array.from(wet),water:all,solid:solidFor(kit,ground,all)}
  }
  return hung.moving
}

/** Rows of water slide a pixel or two each way, a stretch at a time, so that every reflection wavers. */
const STRETCH=48
function waver({kit,ground}:Hung,wet:Uint32Array,water:Uint8Array,into:Uint32Array,sec:number):void {
  const {w,h}=kit.s.p,stretches=Math.ceil(w/STRETCH),slide=new Int8Array(stretches*h)
  for(let y=0;y<h;y++)for(let k=0;k<stretches;k++)
    slide[y*stretches+k]=Math.round(Math.sin(sec*1.8+y*.78+k*2.1)+.6*Math.sin(sec*2.9+y*.37+k*1.3))
  for(const i of wet){
    const x=i%w,y=(i-x)/w,from=i+slide[y*stretches+Math.floor(x/STRETCH)]
    if(water[from])into[i]=ground.pixels[from]
  }
}
/** Light catches the water in one place and then another, in the colour the water has there. */
function glimmer({kit,ground}:Hung,wet:Uint32Array,p:Pen,sec:number):void {
  if(!wet.length)return
  const {padX,padY}=kit.s
  for(let i=0;i<wet.length/260;i++){
    const lasts=1.6+lattice(i,11)*2.2,u=sec/lasts+lattice(i,12),n=Math.floor(u),t=u-n
    const at=wet[Math.floor(lattice(i*3+1,n)*wet.length)],c=ground.pixels[at]
    const red=c&255,blue=c>>16&255
    p.g.globalAlpha=Math.sin(t*Math.PI)*.62
    p.r(at%p.w-padX+(t-.5)*7,Math.floor(at/p.w)-padY,2+lattice(i,13)*6,1,red>blue?'#ffc894':red>90?'#e9a7a6':'#7fcfe0')
  }
  p.g.globalAlpha=1
}

/** Draws a frame, with the people `draw` puts in it. `sec` is null for the still picture. */
export const paintHarbour=(hung:Hung,target:OffscreenCanvasRenderingContext2D,sec:number|null,draw:(s:Studio)=>void):void=>
  wear(dressOf(hung.kit.place),()=>paint(hung,target,sec,draw))
function paint(hung:Hung,target:OffscreenCanvasRenderingContext2D,sec:number|null,draw:(s:Studio)=>void):void {
  const {milling,crop,kit,ground}=hung,moving=sec===null?null:movingFor(hung),{s,frame,front}=kit,{p,padX,padY}=s,{g}=p
  const pixels=new Uint32Array(frame.data.buffer)
  pixels.set(ground.pixels)
  if(moving&&sec!==null)waver(hung,moving.wet,moving.water,pixels,sec)
  g.putImageData(frame,0,0)
  if(moving&&sec!==null){
    flow(s,sec)
    glimmer(hung,moving.wet,p,sec)
    p.add(moving.solid,-padX,-padY)
  }
  kit.dweller?.draw(p,sec)
  stir(s,milling,sec,kit.place)
  draw(s)
  p.add({canvas:front},-padX,-padY)
  if(kit.place)air(kit.place.country,s,sec)
  stirAbove(s,sec)
  target.putImageData(lightFor(kit)(g.getImageData(...crop),crop),0,0,...crop)
}
