// The harbour itself: everything that stands still.
import { type Studio, studio, random, lattice, light, crate, barrel, lamp, rope, post, clamp, ink, noise } from './paint'
import { tree, pot, blooms, ivy, tuft } from './garden'
import { house } from './houses'
import { paving, water, terraces, stairs, bridge, dock, reflection, wall, falls } from './harbour'
import { furnish } from './residents'
import { shade } from './dusk'
import { afloat, behind, beside } from '../Elsewhere/backdrops'
import { wearing } from '../Elsewhere/dress'
import { nook } from '../Elsewhere/nook'
import { createLands } from '../Elsewhere/kept-lands'
import { tent } from '../Camp/tent'
import { tentAt } from '../Camp/places'
import type { Place } from '@/utils/project-places'

function wood(s:Studio):void {
  const {p,phone,padX,padY,width}=s
  // Leave a continuous ribbon of water from the falls to the bridge.
  p.r(-padX,-padY,padX+(phone?151:306),padY+85,'#193049')
  p.r(phone?188:382,-padY,p.w,padY+85,'#193049')
  const randomTree=random(431)
  for(let y=-padY;y<90;y+=20) {
    for(let x=-padX;x<width+padX;x+=23){
      const u=phone?x-155:x-241
      if(Math.abs(u)<24)continue
      if(phone&&x>126&&x<195||!phone&&x>304&&x<385)continue
      tree(p,x+randomTree()*18,y+randomTree()*14,19+randomTree()*16,[0,3,1,0,3,0,5][Math.floor(randomTree()*7)],-1)
    }
  }
  if(!phone){
    const {poly}=p
    poly('#53405b',222,-padY,254,-padY,254,28,272,92,211,103,224,42)
    for(let y=-padY;y<10;y+=11) {
      p.r(222,y,32,1,'#342f4a')
      p.r(229+lattice(y,41)*14,y+2,6,1,'#826071')
      tuft(p,214,y,15,3)
      tuft(p,261,y+5,16,0)
    }
    stairs(p,222,10,25,10)
    tuft(p,205,16,18,3)
    for(let j=0;j<8;j++) {
      tuft(p,209-3*j,40+j*9,15,3)
      tuft(p,264+5*j,42+j*9,19,0)
    }
    tree(p,293,101,36,2)
    tree(p,203,78,28,0)
    tree(p,394,84,34,0)
    wall(p,301,22,89,48)
    falls(p,312,22,62,46)
    for(const x of [307,314,369,380]) {
      tuft(p,x,27,(x===307||x===380)?13:9,0)
      ivy(p,x-4,31,10,24)
    }
    for(let j=0;j<9;j++){
      tuft(p,297+j*11,12+randomTree()*7,11,3)
    }
    pot(p,265,91)
    lamp(p,218,91,23)
    rope(p,176,42,284,65,14,true)
    rope(p,286,65,407,59,18,true)
    light(p,233,19,51,69,'#e98f83',.2)
  } else {
    wall(p,131,20,82,46)
    falls(p,148,20,48,43)
    tree(p,139,45,19,3)
    tree(p,217,47,28,2)
    tree(p,127,82,24,0)
    rope(p,104,46,206,40,15,true)
  }
}

/** What is the same for every place in a land: all that lies behind whatever lives there. */
function far(s:Studio,place?:Place):void {
  if(!s.p.dry)water(s)
  if(!place?.near)terraces(s)
  if(place){behind(s,place.country,!place.near);afloat(s,place.country)}
  else wood(s)
}
/** Everything behind whatever lives there, and without the water where `dry`. */
export const farOff=createLands('harbour',(phone,dry,place)=>{const s=studio(phone,dry);far(s,place);return s.p.canvas})

/** `front` draws only what comes after whatever lives at the back, to find out what hides it. */
function build(s:Studio,printing:boolean,place?:Place,front=false):void {
  const {p,phone}=s
  if(!front)p.g.drawImage(farOff(phone,p.dry,place),-s.padX,-s.padY)
  if(place?.near){
    nook(s,place.near,false,front)
    return
  }
  if(place)beside(s,place,printing)
  if(place?.camp)tent(p,...tentAt(false,phone),false)
  if(phone){
    if(!place){
    house(p,-13,91,136)
    house(p,201,114,110,true,printing)
    tuft(p,142,83,10,0)
    blooms(p,128,85,12,true)
    }
    ivy(p,128,87,16,12)
    ivy(p,4,154,22,17)
    ivy(p,31,156,27,18)
    tree(p,-13,179,24,0)
    ivy(p,111,156,10,12)
    ivy(p,31,286,19,16)
    tuft(p,135,277,9,0)
    blooms(p,132,274,13,false)
    bridge(p,147,156,41)
    stairs(p,72,153,34,5)
    dock(p,157,197,96,42,[6,70])
    dock(p,159,233,56,84,[3,50])
    dock(p,77,269,50,45,[])
    dock(p,75,306,140,44,[4,64,133])
    barrel(p,226,192)
    lamp(p,162,276,15)
    lamp(p,80,352,15)
    reflection(p,80,362,52)
    post(p,124,284,7)
    post(p,80,284,7)
  } else {
    if(!place){
    house(p,41,108,153)
    house(p,398,119,151,true,printing)
    }
    ivy(p,32,175,58,22)
    ivy(p,131,175,36,22)
    ivy(p,215,175,17,18)
    ivy(p,274,175,21,17)
    ivy(p,389,199,15,16)
    ivy(p,512,199,23,16)
    ivy(p,249,251,26,18)
    ivy(p,116,271,27,19)
    ivy(p,188,272,20,18)
    bridge(p,302,150,85)
    reflection(p,311,204,30)
    reflection(p,370,199,32)
    stairs(p,170,175,43,5)
    dock(p,399,197,110,60,[5,101])
    dock(p,346,237,107,41,[3,68,104])
    lamp(p,351,279,13)
    reflection(p,351,293,40)
    lamp(p,508,202,17)
    reflection(p,507,273)
    lamp(p,227,269,18)
    reflection(p,227,296,40)
    lamp(p,125,270,15)
    reflection(p,125,297,45)
    barrel(p,283,119)
    if(!place){
    lamp(p,243,116,16)
    pot(p,264,119)
    crate(p,285,109)
    tree(p,26,104,42,2)
    tuft(p,55,105,10,0)
    blooms(p,43,106,20,true)
    tree(p,5,128,30,0)
    pot(p,200,105)
    tree(p,554,117,42,1)
    tuft(p,537,128,12,0)
    tuft(p,411,127,8,0)
    blooms(p,405,129,12,false)
    tuft(p,203,107,12,4)
    tuft(p,294,115,9,0)
    ivy(p,289,119,10,9)
    }
    tuft(p,536,199,13,1)
    blooms(p,508,199,26,false)
    barrel(p,525,150)
    crate(p,542,148)
    crate(p,521,165)
  }
}

/** The near shore, in each corner: what the closest trees stand on. */
function shore(s:Studio):void {
  const {p,phone,padX}=s,{g,w,h}=p,bottom=h-s.padY
  // Each runs level as far as the last trunk on it, then down to the water by `to`.
  const sides=phone?[[-padX,74,424,26],[166,w-padX,416,206]]:[[-padX,222,368,132],[424,w-padX,376,506]]
  sides.forEach(([from,to,high,level],side)=>{
    // It is highest at the edge of the picture and runs down into the water.
    const top=(x:number):number=>{const u=clamp(side?(level-x)/(level-from):(x-level)/(to-level));return Math.round(high+(bottom-high)*u**1.7+noise(x/17,side+3)*7)}
    const outline=(down:number):void=>{g.beginPath();for(let x=from;x<to;x++)g.rect(x,top(x)+down,1,Math.max(0,bottom-top(x)-down))}
    for(let x=from;x<to;x++){
      const y=top(x)
      if(lattice(x>>2,9)>.35)p.r(x,y-2,1,1,(wearing()?.water?.stream[6]??'#8fd0c8')+'b0')
      p.r(x,y-1,1,bottom-y+1,ink)
    }
    g.save();outline(0);g.clip()
    paving(p,from,high,to-from,bottom-high,false)
    g.restore()
    for(let i=0;i*9<to-from;i++){
      const x=from+i*9+lattice(i,side+5)*5,y=top(x)
      if(y>bottom-6)continue
      tuft(p,x,y+3,5+lattice(i,4)*4,lattice(i,6)>.75?2:0,-1)
      if(i%4===1)blooms(p,x-4,y+9,11,i%8===1)
    }
  })
}

/** The nearest trees, and the dark at the edges. It goes over everything on the quay. */
export function foreground(phone:boolean):Studio {
  const s=studio(phone),{p,padX,width,height}=s
  if(wearing()?.near) {
    // Nothing near enough to stand in front of them but what grows at the edges.
    for(const [x,y,size,tone] of phone?[[20,300,30,1],[208,306,32,0],[-20,250,30,3],[246,246,30,3]]as const:[[96,300,40,1],[438,304,42,0],[40,240,34,3],[500,236,36,3],[-40,250,40,1],[580,250,40,0]]as const)tree(p,x,y,size,tone,-1)
  } else if(phone) {
    tree(p,-18,316,37,1)
    tree(p,242,315,28,0)
    shore(s)
    tree(p,227,432,37,3,-1)
    tree(p,4,443,39,3,-1)
  } else {
    for(let i=-padX;i<7;i+=23) tree(p,i,232+lattice(i,103)*26,33,3)
    for(let i=547;i<width+padX;i+=25) tree(p,i,236+lattice(i,31)*24,30,0)
    for(let i=-padX;i<23;i+=22) tree(p,i,311+lattice(i,52)*26,32,0,-1)
    for(let i=538;i<width+padX;i+=30) tree(p,i,326+lattice(i,6)*24,35,3,-1)
    tree(p,33,328,28,1)
    tuft(p,50,285,16,0)
    blooms(p,56,286,19,true)
    tuft(p,21,260,14,4)
    tuft(p,9,246,12,0)
    ivy(p,21,263,18,13)
    shore(s)
    tuft(p,521,260,12,0)
    tuft(p,511,256,9,4)
    tree(p,61,376,48,3,-1)
    tree(p,534,388,52,0,-1)
    tree(p,101,379,29,0,-1)
  }
  const {g}=p
  // Let the unlit corners recede into the same inky blue as the landscape on Home.
  g.save()
  g.translate(width*.51,height*.5)
  g.scale(width*.7,height*.7)
  const vignette=g.createRadialGradient(0,0,.35,0,0,1)
  vignette.addColorStop(0,'#100e2900')
  vignette.addColorStop(.53,'#12133110')
  const corners=wearing()?.corners
  if(corners!==undefined)g.globalAlpha=corners
  vignette.addColorStop(1,'#100d2c78')
  g.fillStyle=vignette
  g.fillRect(-2,-2,4,4)
  g.restore()
  return s
}

/** Everything behind the people, with the mill's windows lit or dark. */
export function ground(phone:boolean,printing:boolean,place?:Place):Studio {
  const s=studio(phone)
  build(s,printing,place)
  if(place?.near)return s
  shade(s)
  furnish(s)
  return s
}

/** What stands in front of whatever lives at the back. */
export function inFront(phone:boolean,place:Place):Studio {
  const s=studio(phone)
  build(s,false,place,true)
  if(!place.near)furnish(s)
  return s
}

/** Where nothing stands in the water: 1 for each such pixel of the canvas. */
export function openWater(phone:boolean,place?:Place):Uint8Array {
  const s=studio(phone,true)
  build(s,false,place)
  const {data}=s.p.g.getImageData(0,0,s.p.w,s.p.h)
  // Shadows and lamplight lie on the water. Only what is solid hides it.
  return Uint8Array.from({length:data.length/4},(_,i)=>data[i*4+3]<200?1:0)
}
